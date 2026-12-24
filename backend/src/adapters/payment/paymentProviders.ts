import crypto from 'crypto';
import {
  DepositInitInput,
  DepositInitOutput,
  PaymentProviderAdapter,
  VerifiedWebhookDeposit,
} from '@/seams/payment-provider';

const DEFAULT_USD_TO_NGN_RATE = 1_550;

function getUsdToNgnRate(): number {
  const parsed = Number(process.env.WALLET_USD_TO_NGN_RATE);
  return Number.isFinite(parsed) && parsed > 100 ? parsed : DEFAULT_USD_TO_NGN_RATE;
}

/**
 * PaystackPaymentAdapter (Primary NGN provider — owned by Stripe).
 * Supports card-free Bank Transfer, OPay, PalmPay, USSD, and Naira cards at 1.5%
 * (NGN 100 fixed fee waived under NGN 2,500).
 */
export class PaystackPaymentAdapter implements PaymentProviderAdapter {
  readonly name = 'paystack' as const;
  readonly supportedCurrency = 'NGN' as const;
  readonly channelsLabel = 'Bank Transfer · OPay · USSD · Naira Card (1.5% fee)';

  private getSecretKey(): string {
    return (process.env.PAYSTACK_SECRET_KEY || '').trim();
  }

  isConfigured(): boolean {
    return this.getSecretKey().length > 0;
  }

  async initializeDeposit(input: DepositInitInput): Promise<DepositInitOutput> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      throw new Error('Paystack is not configured on this server (missing PAYSTACK_SECRET_KEY).');
    }

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: input.email,
        amount: input.amountMinor,
        currency: 'NGN',
        reference: input.reference,
        callback_url: input.callbackUrl,
        channels: ['bank_transfer', 'ussd', 'bank', 'card'],
        metadata: {
          userId: input.userId,
          purpose: 'somma_wallet_deposit',
        },
      }),
    });

    const json = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; reference?: string };
    };

    if (!response.ok || !json.status || !json.data?.authorization_url) {
      throw new Error(json.message || 'Could not start Paystack deposit.');
    }

    return {
      provider: 'paystack',
      authorizationUrl: json.data.authorization_url,
      reference: json.data.reference || input.reference,
      currency: 'NGN',
      amountMinor: input.amountMinor,
    };
  }

  verifyWebhook(rawBody: Buffer, signatureHeader: string | undefined): VerifiedWebhookDeposit | null {
    const secretKey = this.getSecretKey();
    if (!secretKey || !signatureHeader) return null;

    const computed = crypto
      .createHmac('sha512', secretKey)
      .update(rawBody)
      .digest('hex');

    const sigBuf = Buffer.from(signatureHeader.trim(), 'utf8');
    const compBuf = Buffer.from(computed, 'utf8');
    if (sigBuf.length !== compBuf.length || !crypto.timingSafeEqual(sigBuf, compBuf)) {
      return null;
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      event?: string;
      data?: {
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
        metadata?: { userId?: string };
      };
    };

    if (event.event !== 'charge.success' || event.data?.status !== 'success') {
      return null;
    }

    const userId = event.data.metadata?.userId?.trim();
    const reference = event.data.reference?.trim();
    const amountKobo = Number(event.data.amount) || 0;
    if (!userId || !reference || amountKobo <= 0) return null;

    return {
      provider: 'paystack',
      reference,
      userId,
      amountKobo,
      originalCurrency: 'NGN',
      originalAmountMinor: amountKobo,
      metadata: { event: event.event },
    };
  }
}

/**
 * StripePaymentAdapter (Secondary USD provider for international $5+ wallet top-ups).
 * Zero external SDK dependency: uses Stripe REST Checkout Sessions API + standard
 * HMAC-SHA256 webhook signature verification (`t=...,v1=...`).
 */
export class StripePaymentAdapter implements PaymentProviderAdapter {
  readonly name = 'stripe' as const;
  readonly supportedCurrency = 'USD' as const;
  readonly channelsLabel = 'International Card · Apple Pay · Google Pay ($5+ USD)';

  private getSecretKey(): string {
    return (process.env.STRIPE_SECRET_KEY || '').trim();
  }

  private getWebhookSecret(): string {
    return (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  }

  isConfigured(): boolean {
    return this.getSecretKey().length > 0;
  }

  async initializeDeposit(input: DepositInitInput): Promise<DepositInitOutput> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      throw new Error('Stripe is not configured on this server (missing STRIPE_SECRET_KEY).');
    }

    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('customer_email', input.email);
    params.set('client_reference_id', input.reference);
    params.set('success_url', `${input.callbackUrl}?deposit=success&provider=stripe`);
    params.set('cancel_url', `${input.callbackUrl}?deposit=cancelled&provider=stripe`);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', 'usd');
    params.set('line_items[0][price_data][unit_amount]', String(input.amountMinor));
    params.set('line_items[0][price_data][product_data][name]', 'Somma Wallet Top-Up');
    params.set('metadata[userId]', input.userId);
    params.set('metadata[reference]', input.reference);

    const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    const json = (await response.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };

    if (!response.ok || !json.url) {
      throw new Error(json.error?.message || 'Could not start Stripe Checkout session.');
    }

    return {
      provider: 'stripe',
      authorizationUrl: json.url,
      reference: json.id || input.reference,
      currency: 'USD',
      amountMinor: input.amountMinor,
    };
  }

  verifyWebhook(rawBody: Buffer, signatureHeader: string | undefined): VerifiedWebhookDeposit | null {
    const webhookSecret = this.getWebhookSecret();
    if (!webhookSecret || !signatureHeader) return null;

    const parts = Object.fromEntries(
      signatureHeader.split(',').map((pair) => {
        const [k, v] = pair.split('=');
        return [k?.trim(), v?.trim()];
      })
    );
    const timestamp = parts.t;
    const v1 = parts.v1;
    if (!timestamp || !v1) return null;

    const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(signedPayload)
      .digest('hex');

    const sigBuf = Buffer.from(v1, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      type?: string;
      data?: {
        object?: {
          id?: string;
          payment_status?: string;
          amount_total?: number;
          currency?: string;
          metadata?: { userId?: string; reference?: string };
        };
      };
    };

    if (event.type !== 'checkout.session.completed' || event.data?.object?.payment_status !== 'paid') {
      return null;
    }

    const obj = event.data.object;
    const userId = obj.metadata?.userId?.trim();
    const reference = (obj.metadata?.reference || obj.id || '').trim();
    const amountCents = Number(obj.amount_total) || 0;
    if (!userId || !reference || amountCents <= 0) return null;

    // Convert USD cents to wallet NGN kobo cleanly (1 USD = rate NGN -> 1 cent = rate kobo)
    const rate = getUsdToNgnRate();
    const amountKobo = Math.round(amountCents * rate);

    return {
      provider: 'stripe',
      reference,
      userId,
      amountKobo,
      originalCurrency: 'USD',
      originalAmountMinor: amountCents,
      metadata: {
        event: event.type,
        stripeSessionId: obj.id,
        usdToNgnRate: rate,
      },
    };
  }
}
