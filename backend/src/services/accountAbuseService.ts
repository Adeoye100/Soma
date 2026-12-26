import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';

/**
 * Curated blocklist of disposable / burner email providers used for multi-account quota farming.
 */
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com', '10minutemail.net', '10minemail.com', '20minutemail.com',
  '33mail.com', 'anonbox.net', 'binkmail.com', 'burnermail.io', 'crazymailing.com',
  'discard.email', 'discardmail.com', 'dispostable.com', 'dodgeit.com',
  'drdrb.net', 'dropmail.me', 'emailondeck.com', 'emailtemporario.com.br',
  'fakeinbox.com', 'fakemail.net', 'fakemailgenerator.com', 'filzmail.com',
  'getairmail.com', 'getnada.com', 'grr.la', 'guerrillamail.biz',
  'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamailblock.com', 'harakirimail.com', 'inboxalias.com',
  'inboxbear.com', 'incognitomail.org', 'jetable.org', 'koszmail.pl',
  'mailcatch.com', 'maildrop.cc', 'mailexpire.com', 'mailinator.com',
  'mailinator.net', 'mailinator.org', 'mailnesia.com', 'mailnull.com',
  'mailsac.com', 'mailtemp.info', 'mintemail.com', 'mohmal.com',
  'moakt.com', 'mytemp.email', 'nada.email', 'nospam.ze.tc',
  'nowmymail.com', 'pokemail.net', 'sharklasers.com', 'spam4.me',
  'spambox.us', 'spamgourmet.com', 'spamherelots.com', 'temp-mail.io',
  'temp-mail.org', 'tempail.com', 'tempemail.net', 'tempinbox.com',
  'tempmail.com', 'tempmail.dev', 'tempmail.net', 'tempmailaddress.com',
  'tempmailo.com', 'throwawaymail.com', 'tmpmail.net', 'tmpmail.org',
  'trashmail.at', 'trashmail.com', 'trashmail.de', 'trashmail.io',
  'trashmail.me', 'trashmail.net', 'wegwerfmail.de', 'yopmail.com',
  'yopmail.fr', 'yopmail.net', 'zippymail.info',
]);

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
const PLUS_ALIAS_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com',
  'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'fastmail.com', 'yahoo.com',
]);

/**
 * Default lifetime starter AI exam cap per unique device across all free accounts
 * (allows a 1-exam roommate/shared-laptop buffer over the 3-exam account cap while
 * blocking 10-account farming on one phone or laptop).
 */
export const DEFAULT_DEVICE_STARTER_LIMIT = 4;

/**
 * Layer 1A: Canonicalize emails so Gmail dot tricks (`j.o.h.n@gmail.com`) and
 * plus-aliases (`john+2@gmail.com`) resolve to the exact same identity bucket.
 */
export function canonicalizeEmail(rawEmail?: string | null): string {
  if (!rawEmail || typeof rawEmail !== 'string') return '';
  const cleaned = rawEmail.trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === cleaned.length - 1) return cleaned;

  let local = cleaned.slice(0, atIndex);
  let domain = cleaned.slice(atIndex + 1);

  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }

  if (PLUS_ALIAS_DOMAINS.has(domain)) {
    const plusIdx = local.indexOf('+');
    if (plusIdx > 0) {
      local = local.slice(0, plusIdx);
    }
  }

  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, '');
  }

  return `${local}@${domain}`;
}

/**
 * Layer 1B: Detect disposable / burner email providers.
 */
export function isDisposableEmail(rawEmail?: string | null): boolean {
  if (!rawEmail || typeof rawEmail !== 'string') return false;
  const cleaned = rawEmail.trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf('@');
  if (atIndex <= 0) return false;
  const domain = cleaned.slice(atIndex + 1);

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  // Also catch subdomains of blocked disposable providers (e.g. sub.mailinator.com)
  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Layer 2: HMAC-SHA256 hash a client device token using server secret so raw
 * device identifiers are never stored in plaintext.
 */
export function hashDeviceToken(rawDeviceToken?: string | null): string | null {
  if (!rawDeviceToken || typeof rawDeviceToken !== 'string') return null;
  const trimmed = rawDeviceToken.trim();
  if (trimmed.length < 8 || trimmed.length > 256) return null;
  const secret = config.jwtSecret || 'soma-device-salt';
  return crypto.createHmac('sha256', secret).update(`device:${trimmed}`).digest('hex');
}

/**
 * Extract or normalize a course code (e.g. "csc301", "CSC 301 Lecture Note" -> "CSC 301").
 */
export function normalizeCourseCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = raw.toUpperCase().replace(/[_.\-/]+/g, ' ');
  const match = normalized.match(/\b([A-Z]{2,5})\s*(\d{3}[A-Z]?)\b/);
  if (!match) return null;
  return `${match[1]} ${match[2]}`;
}

/**
 * Privacy-safe creator label for Community Exam Marketplace (never leaks full email or user ID).
 */
export function formatCreatorDisplayName(
  fullName?: string | null,
  email?: string | null,
  username?: string | null
): string {
  const cleanName = (fullName || '').trim();
  if (cleanName && !cleanName.includes('@')) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
    }
    return parts[0].slice(0, 24);
  }
  const cleanUsername = (username || '').trim().replace(/^@+/, '');
  if (cleanUsername && !cleanUsername.includes('@')) {
    return cleanUsername.slice(0, 24);
  }
  const cleanEmail = (email || '').trim();
  if (cleanEmail && !cleanEmail.endsWith('@clerk.local')) {
    const handle = cleanEmail.split('@')[0].replace(/[._+-]+/g, ' ').trim();
    if (handle) {
      const first = handle.split(/\s+/)[0];
      return `${first.charAt(0).toUpperCase()}${first.slice(1, 18)}`;
    }
  }
  return 'Somma Student';
}

export interface DeviceQuotaReservation {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  rollback: () => void;
}

export interface UserTrustStatus {
  emailVerified: boolean;
  canonicalEmail: string;
  isDisposableBlocked: boolean;
  phoneVerified: boolean;
  phoneVerificationRequired: boolean;
  devicePoolUsed: number;
  devicePoolLimit: number;
  devicePoolRemaining: number;
  abuseProtectionMode: '3-layer-zero-sms' | '3-layer-plus-phone';
}

const CLERK_PHONE_CACHE_TTL_MS = 10 * 60 * 1000;

export class AccountAbuseService {
  private readonly deviceLimit: number;
  private readonly useRemoteDb: boolean;
  private supabaseClient: SupabaseClient | null = null;
  private localDeviceCounts = new Map<string, number>();
  private phoneCache = new Map<string, { verified: boolean; fetchedAt: number }>();

  constructor(options?: { deviceLimit?: number; useRemoteDb?: boolean }) {
    const envLimit = process.env.DEVICE_STARTER_EXAM_LIMIT
      ? parseInt(process.env.DEVICE_STARTER_EXAM_LIMIT, 10)
      : NaN;
    this.deviceLimit =
      options?.deviceLimit ??
      (Number.isFinite(envLimit) && envLimit > 0 ? envLimit : DEFAULT_DEVICE_STARTER_LIMIT);
    this.useRemoteDb = options?.useRemoteDb ?? process.env.NODE_ENV !== 'test';
  }

  private getSupabase(): SupabaseClient | null {
    if (!this.useRemoteDb) return null;
    if (this.supabaseClient) return this.supabaseClient;
    const key = config.supabaseServiceKey || config.supabaseAnonKey;
    if (!config.supabaseUrl || !key) return null;

    this.supabaseClient = createClient(config.supabaseUrl, key, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { 'X-Client-Info': 'soma-account-abuse' } },
    });
    return this.supabaseClient;
  }

  isPhoneVerificationRequired(): boolean {
    return process.env.REQUIRE_PHONE_VERIFICATION === 'true';
  }

  /**
   * Optional Layer 3: Checks Clerk Backend API for a verified phone number on the user.
   * Only queries Clerk when CLERK_SECRET_KEY is configured outside tests.
   */
  async hasVerifiedPhone(userId: string): Promise<boolean> {
    if (!userId || process.env.NODE_ENV === 'test') return false;
    const cached = this.phoneCache.get(userId);
    if (cached && Date.now() - cached.fetchedAt < CLERK_PHONE_CACHE_TTL_MS) {
      return cached.verified;
    }

    const secretKey = process.env.CLERK_SECRET_KEY?.trim();
    if (!secretKey) return false;

    try {
      const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(userId)}`, {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: 'application/json',
        },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(3000) : undefined,
      });
      if (!response.ok) return false;

      const user = (await response.json()) as {
        phone_numbers?: Array<{ verification?: { status?: string } }>;
      };
      const verified = Boolean(
        user.phone_numbers?.some((p) => p.verification?.status === 'verified')
      );
      this.phoneCache.set(userId, { verified, fetchedAt: Date.now() });
      return verified;
    } catch (err: any) {
      logger.debug('[AccountAbuseService] Phone status lookup skipped', { error: err?.message });
      return false;
    }
  }

  private reserveDeviceLocal(deviceHash: string): DeviceQuotaReservation {
    const usedBefore = this.localDeviceCounts.get(deviceHash) ?? 0;
    if (usedBefore >= this.deviceLimit) {
      return {
        allowed: false,
        used: usedBefore,
        limit: this.deviceLimit,
        remaining: 0,
        rollback: () => {},
      };
    }

    const nextUsed = usedBefore + 1;
    this.localDeviceCounts.set(deviceHash, nextUsed);
    let rolledBack = false;
    return {
      allowed: true,
      used: nextUsed,
      limit: this.deviceLimit,
      remaining: Math.max(0, this.deviceLimit - nextUsed),
      rollback: () => {
        if (rolledBack) return;
        rolledBack = true;
        const cur = this.localDeviceCounts.get(deviceHash) ?? 0;
        if (cur > 0) this.localDeviceCounts.set(deviceHash, cur - 1);
      },
    };
  }

  async getDeviceQuotaUsedAsync(deviceHash: string | null): Promise<number> {
    if (!deviceHash) return 0;
    const supabase = this.getSupabase();
    if (!supabase) {
      return this.localDeviceCounts.get(deviceHash) ?? 0;
    }
    try {
      const { data, error } = await supabase
        .from('device_exam_quotas')
        .select('used_count')
        .eq('device_hash', deviceHash)
        .single();
      if (!error && data) {
        return Number(data.used_count) || 0;
      }
    } catch {
      // Fallback cleanly to local count
    }
    return this.localDeviceCounts.get(deviceHash) ?? 0;
  }

  async reserveDeviceQuotaAsync(
    deviceHash: string | null,
    userId: string,
    isExempt: boolean
  ): Promise<DeviceQuotaReservation> {
    if (isExempt || !deviceHash) {
      return {
        allowed: true,
        used: 0,
        limit: this.deviceLimit,
        remaining: this.deviceLimit,
        rollback: () => {},
      };
    }

    const supabase = this.getSupabase();
    if (!supabase) {
      return this.reserveDeviceLocal(deviceHash);
    }

    try {
      const { data, error } = await supabase.rpc('reserve_device_exam_quota', {
        p_device_hash: deviceHash,
        p_limit: this.deviceLimit,
        p_user_id: userId,
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (!error && row && typeof row.allowed === 'boolean') {
        const used = Number(row.used_count) || 0;
        let rolledBack = false;
        return {
          allowed: row.allowed,
          used,
          limit: this.deviceLimit,
          remaining: Math.max(0, this.deviceLimit - used),
          rollback: () => {
            if (rolledBack || !row.allowed) return;
            rolledBack = true;
            void Promise.resolve(
              supabase.rpc('release_device_exam_quota', { p_device_hash: deviceHash })
            ).catch((rbErr: any) => {
              logger.warn('[AccountAbuseService] Failed to rollback device quota in DB', {
                error: rbErr?.message,
              });
            });
          },
        };
      }
    } catch (err: any) {
      logger.warn('[AccountAbuseService] Device quota RPC fell back to local store', {
        error: err?.message,
      });
    }

    return this.reserveDeviceLocal(deviceHash);
  }

  async getUserTrustStatus(
    user: { id: string; email?: string },
    rawDeviceToken?: string | null
  ): Promise<UserTrustStatus> {
    const canonical = canonicalizeEmail(user.email);
    const disposable = isDisposableEmail(user.email);
    const phoneRequired = this.isPhoneVerificationRequired();
    const phoneVerified = phoneRequired ? await this.hasVerifiedPhone(user.id) : false;
    const deviceHash = hashDeviceToken(rawDeviceToken);
    const devicePoolUsed = await this.getDeviceQuotaUsedAsync(deviceHash);

    return {
      emailVerified: Boolean(canonical && !canonical.endsWith('@clerk.local')),
      canonicalEmail: canonical,
      isDisposableBlocked: disposable,
      phoneVerified,
      phoneVerificationRequired: phoneRequired,
      devicePoolUsed,
      devicePoolLimit: this.deviceLimit,
      devicePoolRemaining: Math.max(0, this.deviceLimit - devicePoolUsed),
      abuseProtectionMode: phoneRequired ? '3-layer-plus-phone' : '3-layer-zero-sms',
    };
  }

  resetForTesting(): void {
    this.localDeviceCounts.clear();
    this.phoneCache.clear();
  }
}

export const accountAbuseService = new AccountAbuseService();
export default accountAbuseService;
