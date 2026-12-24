import fs from 'fs';
import path from 'path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';
import { canonicalizeEmail } from '@/services/accountAbuseService';

export const STANDARD_MAX_MATERIALS = 3;
export const ADMIN_MAX_MATERIALS = 25;
export const STANDARD_MAX_FILE_SIZE_MB = 50;
export const ADMIN_MAX_FILE_SIZE_MB = 100;
export const STANDARD_MAX_FILE_SIZE_BYTES = STANDARD_MAX_FILE_SIZE_MB * 1024 * 1024;
export const ADMIN_MAX_FILE_SIZE_BYTES = ADMIN_MAX_FILE_SIZE_MB * 1024 * 1024;

export interface DailyExamQuotaStatus {
  limit: number | null; // null indicates unlimited
  used: number;
  remaining: number | null; // null indicates unlimited
  isUnlimited: boolean;
  quotaMode: 'lifetime' | 'daily';
  maxMaterials: number | null; // null indicates unlimited
  maxFileSizeMb: number;
  date: string; // YYYY-MM-DD (UTC)
  resetsAt: string | null; // null when quotaMode === 'lifetime'
}

export interface DailyExamQuotaCheck {
  allowed: boolean;
  status: DailyExamQuotaStatus;
}

export interface DailyExamQuotaReservation extends DailyExamQuotaCheck {
  rollback: () => void;
}

const DEFAULT_DAILY_EXAM_LIMIT = 3;

// Admin & designated testing accounts exempt from the daily 3-exam cap
const BUILTIN_EXEMPT_EMAILS = [
  'adeoyeopeyemi951@gmail.com',
  'adeptswe@gmail.com',
];

interface PersistedUsage {
  date: string;
  counts: Record<string, number>;
}

function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

export class DailyExamLimitService {
  private readonly dailyLimit: number;
  private readonly exemptEmails: Set<string>;
  private readonly exemptUserIds: Set<string>;
  private readonly storageFilePath: string;
  private readonly persistToDisk: boolean;
  private readonly useRemoteDb: boolean;
  private supabaseClient: SupabaseClient | null = null;
  private currentDate: string;
  private counts = new Map<string, number>();

  constructor(options?: {
    dailyLimit?: number;
    exemptEmails?: string[];
    storageFilePath?: string;
    persistToDisk?: boolean;
    useRemoteDb?: boolean;
  }) {
    const envLimit = process.env.DAILY_EXAM_LIMIT ? parseInt(process.env.DAILY_EXAM_LIMIT, 10) : NaN;
    this.dailyLimit =
      options?.dailyLimit ?? (Number.isFinite(envLimit) && envLimit > 0 ? envLimit : DEFAULT_DAILY_EXAM_LIMIT);

    const envExempt = (process.env.UNLIMITED_EXAM_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    const allExempt = [...BUILTIN_EXEMPT_EMAILS, ...envExempt, ...(options?.exemptEmails || [])]
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    this.exemptEmails = new Set(allExempt);
    const envExemptIds = (process.env.ADMIN_EXEMPT_USER_IDS || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    this.exemptUserIds = new Set(envExemptIds);
    this.storageFilePath =
      options?.storageFilePath || path.resolve(process.cwd(), 'logs', 'daily-exam-usage.json');
    const isTest = process.env.NODE_ENV === 'test';
    const isDev = process.env.NODE_ENV === 'development';
    this.persistToDisk = options?.persistToDisk ?? isDev;
    this.useRemoteDb = options?.useRemoteDb ?? !isTest;
    this.currentDate = getUtcDateKey();

    if (this.persistToDisk) {
      this.loadFromDisk();
    }
  }

  private getSupabase(): SupabaseClient | null {
    if (!this.useRemoteDb) return null;
    if (this.supabaseClient) return this.supabaseClient;
    const key = config.supabaseServiceKey || config.supabaseAnonKey;
    if (!config.supabaseUrl || !key) return null;

    this.supabaseClient = createClient(config.supabaseUrl, key, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { 'X-Client-Info': 'soma-daily-quotas' } },
    });
    return this.supabaseClient;
  }

  private rollDateIfNeeded(now = new Date()): void {
    // Free tier uses a 3-exam lifetime starter allowance (no midnight reset).
    // Only update currentDate metadata without wiping starter consumption counts.
    const today = getUtcDateKey(now);
    if (today !== this.currentDate) {
      this.currentDate = today;
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.storageFilePath)) return;
      const raw = fs.readFileSync(this.storageFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedUsage;
      if (parsed && parsed.counts && typeof parsed.counts === 'object') {
        this.counts.clear();
        for (const [key, val] of Object.entries(parsed.counts)) {
          if (typeof val === 'number' && val > 0) {
            this.counts.set(key, val);
          }
        }
      }
    } catch (err: any) {
      logger.warn('[DailyExamLimit] Could not load persisted usage:', { error: err?.message });
    }
  }

  private saveToDisk(): void {
    try {
      const dir = path.dirname(this.storageFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const payload: PersistedUsage = {
        date: this.currentDate,
        counts: Object.fromEntries(this.counts.entries()),
      };
      const tmpPath = `${this.storageFilePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmpPath, this.storageFilePath);
    } catch (err: any) {
      logger.warn('[DailyExamLimit] Could not persist usage:', { error: err?.message });
    }
  }

  private normalizeIdentityKey(userId: string, email?: string): string {
    const canonical = canonicalizeEmail(email);
    if (canonical && !canonical.endsWith('@clerk.local')) {
      return `email:${canonical}`;
    }
    return `uid:${userId}`;
  }

  isExemptEmail(email?: string): boolean {
    if (!email) return false;
    const raw = email.trim().toLowerCase();
    const canonical = canonicalizeEmail(email);
    return this.exemptEmails.has(raw) || this.exemptEmails.has(canonical);
  }

  isExemptUser(user?: { id?: string; email?: string; role?: string } | null): boolean {
    if (!user) return false;
    // Never trust unverified JWT role claims; rely strictly on verified server-side allowlists.
    if (user.id && this.exemptUserIds.has(user.id.trim())) {
      return true;
    }
    return this.isExemptEmail(user.email);
  }

  getQuotaStatus(userId: string, email?: string, now = new Date(), _role?: string): DailyExamQuotaStatus {
    this.rollDateIfNeeded(now);
    const key = this.normalizeIdentityKey(userId, email);
    const used = this.counts.get(key) ?? 0;
    const isUnlimited = this.isExemptUser({ id: userId, email });

    return {
      limit: isUnlimited ? null : this.dailyLimit,
      used,
      remaining: isUnlimited ? null : Math.max(0, this.dailyLimit - used),
      isUnlimited,
      quotaMode: 'lifetime',
      maxMaterials: isUnlimited ? null : STANDARD_MAX_MATERIALS,
      maxFileSizeMb: isUnlimited ? ADMIN_MAX_FILE_SIZE_MB : STANDARD_MAX_FILE_SIZE_MB,
      date: this.currentDate,
      resetsAt: null,
    };
  }

  checkQuota(userId: string, email?: string, now = new Date(), role?: string): DailyExamQuotaCheck {
    const status = this.getQuotaStatus(userId, email, now, role);
    if (status.isUnlimited) {
      return { allowed: true, status };
    }
    return {
      allowed: status.used < this.dailyLimit,
      status,
    };
  }

  /**
   * Atomically check and reserve one exam quota slot synchronously before starting async AI work,
   * preventing concurrent requests from bypassing the daily limit. Call `rollback()` on failure.
   */
  reserveQuotaSlot(userId: string, email?: string, now = new Date(), role?: string): DailyExamQuotaReservation {
    this.rollDateIfNeeded(now);
    const statusBefore = this.getQuotaStatus(userId, email, now, role);
    const key = this.normalizeIdentityKey(userId, email);

    if (statusBefore.isUnlimited) {
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
      if (this.persistToDisk) this.saveToDisk();
      let rolledBack = false;
      return {
        allowed: true,
        status: this.getQuotaStatus(userId, email, now, role),
        rollback: () => {
          if (rolledBack) return;
          rolledBack = true;
          const cur = this.counts.get(key) ?? 0;
          if (cur > 0) this.counts.set(key, cur - 1);
          if (this.persistToDisk) this.saveToDisk();
        },
      };
    }

    if (statusBefore.used >= this.dailyLimit) {
      return {
        allowed: false,
        status: statusBefore,
        rollback: () => {},
      };
    }

    this.counts.set(key, statusBefore.used + 1);
    if (this.persistToDisk) this.saveToDisk();
    let rolledBack = false;
    return {
      allowed: true,
      status: this.getQuotaStatus(userId, email, now, role),
      rollback: () => {
        if (rolledBack) return;
        rolledBack = true;
        const cur = this.counts.get(key) ?? 0;
        if (cur > 0) this.counts.set(key, cur - 1);
        if (this.persistToDisk) this.saveToDisk();
      },
    };
  }

  /**
   * Read lifetime free starter quota status from Supabase Postgres when configured
   * (durable across deploys), falling back to the local in-process store in tests or offline dev.
   */
  async getQuotaStatusAsync(
    userId: string,
    email?: string,
    now = new Date(),
    role?: string
  ): Promise<DailyExamQuotaStatus> {
    const supabase = this.getSupabase();
    if (!supabase) {
      return this.getQuotaStatus(userId, email, now, role);
    }

    const quotaDate = getUtcDateKey(now);
    const key = this.normalizeIdentityKey(userId, email);
    const isUnlimited = this.isExemptUser({ id: userId, email });

    try {
      const { data, error } = await supabase
        .from('lifetime_free_exam_quotas')
        .select('used_count')
        .eq('identity_key', key)
        .single();

      if (!error || error.code === 'PGRST116') {
        const used = Number(data?.used_count) || 0;
        return {
          limit: isUnlimited ? null : this.dailyLimit,
          used,
          remaining: isUnlimited ? null : Math.max(0, this.dailyLimit - used),
          isUnlimited,
          quotaMode: 'lifetime',
          maxMaterials: isUnlimited ? null : STANDARD_MAX_MATERIALS,
          maxFileSizeMb: isUnlimited ? ADMIN_MAX_FILE_SIZE_MB : STANDARD_MAX_FILE_SIZE_MB,
          date: quotaDate,
          resetsAt: null,
        };
      }

      logger.warn('[DailyExamLimit] Lifetime DB quota lookup fell back to local store', {
        error: error.message,
        code: error.code,
      });
    } catch (err: any) {
      logger.warn('[DailyExamLimit] Lifetime DB quota lookup exception, using local store', {
        error: err?.message,
      });
    }

    return this.getQuotaStatus(userId, email, now, role);
  }

  /**
   * Atomically reserve one lifetime free starter exam slot via Postgres
   * `reserve_lifetime_free_exam_quota` RPC, with automatic rollback if AI generation fails.
   */
  async reserveQuotaSlotAsync(
    userId: string,
    email?: string,
    now = new Date(),
    role?: string
  ): Promise<DailyExamQuotaReservation> {
    const supabase = this.getSupabase();
    if (!supabase) {
      return this.reserveQuotaSlot(userId, email, now, role);
    }

    const quotaDate = getUtcDateKey(now);
    const key = this.normalizeIdentityKey(userId, email);
    const isUnlimited = this.isExemptUser({ id: userId, email });

    try {
      const { data, error } = await supabase.rpc('reserve_lifetime_free_exam_quota', {
        p_identity_key: key,
        p_limit: isUnlimited ? null : this.dailyLimit,
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (!error && row && typeof row.allowed === 'boolean') {
        const used = Number(row.used_count) || 0;
        const status: DailyExamQuotaStatus = {
          limit: isUnlimited ? null : this.dailyLimit,
          used,
          remaining: isUnlimited ? null : Math.max(0, this.dailyLimit - used),
          isUnlimited,
          quotaMode: 'lifetime',
          maxMaterials: isUnlimited ? null : STANDARD_MAX_MATERIALS,
          maxFileSizeMb: isUnlimited ? ADMIN_MAX_FILE_SIZE_MB : STANDARD_MAX_FILE_SIZE_MB,
          date: quotaDate,
          resetsAt: null,
        };

        let rolledBack = false;
        return {
          allowed: row.allowed,
          status,
          rollback: () => {
            if (rolledBack || !row.allowed) return;
            rolledBack = true;
            void Promise.resolve(
              supabase.rpc('release_lifetime_free_exam_quota', {
                p_identity_key: key,
              })
            ).catch((rbErr: any) => {
              logger.warn('[DailyExamLimit] Failed to release reserved lifetime quota slot in DB', {
                error: rbErr?.message,
              });
            });
          },
        };
      }

      if (error) {
        logger.warn('[DailyExamLimit] Lifetime DB reserve RPC fell back to local store', {
          error: error.message,
          code: error.code,
        });
      }
    } catch (err: any) {
      logger.warn('[DailyExamLimit] Lifetime DB reserve RPC exception, using local store', {
        error: err?.message,
      });
    }

    return this.reserveQuotaSlot(userId, email, now, role);
  }

  recordExamGenerated(userId: string, email?: string, now = new Date(), role?: string): DailyExamQuotaStatus {
    this.rollDateIfNeeded(now);
    const key = this.normalizeIdentityKey(userId, email);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    if (this.persistToDisk) {
      this.saveToDisk();
    }
    return this.getQuotaStatus(userId, email, now, role);
  }

  resetForTesting(): void {
    this.currentDate = getUtcDateKey();
    this.counts.clear();
  }
}

export const dailyExamLimitService = new DailyExamLimitService();
export default dailyExamLimitService;
