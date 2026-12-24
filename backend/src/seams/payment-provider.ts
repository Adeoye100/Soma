export type PaymentProviderName = 'paystack' | 'stripe';

export interface DepositInitInput {
  userId: string;
  email: string;
  amountMinor: number; // kobo for NGN (Paystack), cents for USD (Stripe)
  currency: 'NGN' | 'USD';
  callbackUrl: string;
  reference: string;
}

export interface DepositInitOutput {
  provider: PaymentProviderName;
  authorizationUrl: string;
  reference: string;
  currency: 'NGN' | 'USD';
  amountMinor: number;
}

export interface VerifiedWebhookDeposit {
  provider: PaymentProviderName;
  reference: string;
  userId: string;
  amountKobo: number; // normalized to wallet ledger kobo
  originalCurrency: 'NGN' | 'USD';
  originalAmountMinor: number;
  metadata: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly name: PaymentProviderName;
  readonly supportedCurrency: 'NGN' | 'USD';
  readonly channelsLabel: string;
  isConfigured(): boolean;
  initializeDeposit(input: DepositInitInput): Promise<DepositInitOutput>;
  verifyWebhook(rawBody: Buffer, signatureHeader: string | undefined): VerifiedWebhookDeposit | null;
}
