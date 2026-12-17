import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';
import {
  FaceProfileRecord,
  ProctoringChecksSummary,
  ProctoringCredentialRecord,
  ProctoringStore,
  ProctoringViolationRecord,
  ProctoringViolationType,
  ViolationSeverity,
} from '@/seams/proctoring-store';
import { InMemoryProctoringStore } from './in-memory-proctoring.adapter';

/**
 * Supabase-backed ProctoringStore with owner-scoped queries and a graceful
 * in-memory fallback when migration 010 tables are not yet provisioned.
 */
export class SupabaseProctoringStore implements ProctoringStore {
  private readonly fallback = new InMemoryProctoringStore();

  private getClient(): SupabaseClient | null {
    const key = config.supabaseServiceKey || config.supabaseAnonKey;
    if (!config.supabaseUrl || !key) return null;
    return createClient(config.supabaseUrl, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  async getFaceProfile(userId: string): Promise<FaceProfileRecord | null> {
    const db = this.getClient();
    if (!db) return this.fallback.getFaceProfile(userId);

    const { data, error } = await db
      .from('user_face_profiles')
      .select('user_id, descriptor, consent_accepted_at, updated_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      logger.warn('[proctoring] Falling back to memory store on getFaceProfile', {
        error: error.message,
      });
      return this.fallback.getFaceProfile(userId);
    }

    if (!data || !Array.isArray(data.descriptor)) return null;
    return {
      userId: String(data.user_id),
      descriptor: data.descriptor.map(Number),
      consentAcceptedAt: String(data.consent_accepted_at),
      updatedAt: String(data.updated_at),
    };
  }

  async upsertFaceProfile(record: FaceProfileRecord): Promise<FaceProfileRecord> {
    const db = this.getClient();
    if (!db) return this.fallback.upsertFaceProfile(record);

    const { error } = await db.from('user_face_profiles').upsert(
      {
        user_id: record.userId,
        descriptor: record.descriptor,
        consent_accepted_at: record.consentAcceptedAt,
        updated_at: record.updatedAt,
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      logger.warn('[proctoring] Falling back to memory store on upsertFaceProfile', {
        error: error.message,
      });
      return this.fallback.upsertFaceProfile(record);
    }

    return { ...record, descriptor: [...record.descriptor] };
  }

  async deleteFaceProfile(userId: string): Promise<boolean> {
    const db = this.getClient();
    if (!db) return this.fallback.deleteFaceProfile(userId);

    const { error } = await db
      .from('user_face_profiles')
      .delete()
      .eq('user_id', userId);

    if (error) {
      logger.error('[proctoring] Failed to delete face profile from database', {
        userId,
        error: error.message,
      });
      if (process.env.NODE_ENV === 'production') {
        throw new Error('Could not delete face profile from database right now.');
      }
      return this.fallback.deleteFaceProfile(userId);
    }

    await this.fallback.deleteFaceProfile(userId);
    return true;
  }

  async insertViolation(
    record: Omit<ProctoringViolationRecord, 'id'>
  ): Promise<ProctoringViolationRecord> {
    const db = this.getClient();
    if (!db) return this.fallback.insertViolation(record);

    const { data, error } = await db
      .from('proctoring_violations')
      .insert({
        exam_session_id: record.examSessionId,
        user_id: record.userId,
        violation_type: record.violationType,
        severity: record.severity,
        reason: record.reason,
        face_count: record.faceCount,
        duration_seconds: record.durationSeconds,
        logged_at: record.occurredAt,
      })
      .select('id')
      .single();

    if (error) {
      logger.warn('[proctoring] Falling back to memory store on insertViolation', {
        error: error.message,
      });
      return this.fallback.insertViolation(record);
    }

    return {
      ...record,
      id: String(data?.id || ''),
    };
  }

  async listSessionViolations(
    examSessionId: string,
    userId: string
  ): Promise<ProctoringViolationRecord[]> {
    const db = this.getClient();
    if (!db) return this.fallback.listSessionViolations(examSessionId, userId);

    const { data, error } = await db
      .from('proctoring_violations')
      .select(
        'id, exam_session_id, user_id, violation_type, severity, reason, face_count, duration_seconds, logged_at'
      )
      .eq('exam_session_id', examSessionId)
      .eq('user_id', userId)
      .order('logged_at', { ascending: true })
      .limit(200);

    if (error) {
      logger.warn('[proctoring] Falling back to memory store on listSessionViolations', {
        error: error.message,
      });
      return this.fallback.listSessionViolations(examSessionId, userId);
    }

    return (data || []).map((row: any) => ({
      id: String(row.id),
      examSessionId: String(row.exam_session_id),
      userId: String(row.user_id),
      violationType: (row.violation_type || 'NO_FACE') as ProctoringViolationType,
      severity: (row.severity || 'medium') as ViolationSeverity,
      reason: String(row.reason || ''),
      faceCount: Number(row.face_count) || 0,
      durationSeconds: Number(row.duration_seconds) || 0,
      occurredAt: String(row.logged_at),
    }));
  }

  async createCredential(
    record: ProctoringCredentialRecord
  ): Promise<ProctoringCredentialRecord> {
    const db = this.getClient();
    if (!db) return this.fallback.createCredential(record);

    const { error } = await db.from('proctoring_credentials').insert({
      share_id: record.shareId,
      user_id: record.userId,
      exam_session_id: record.examSessionId,
      exam_title: record.examTitle,
      subject: record.subject,
      score_percentage: record.scorePercentage,
      integrity_score: record.integrityScore,
      total_violations: record.totalViolations,
      flagged: record.flagged,
      candidate_label: record.candidateLabel,
      proctoring_checks: record.proctoringChecks,
      signature: record.signature,
      issued_at: record.issuedAt,
    });

    if (error) {
      logger.warn('[proctoring] Falling back to memory store on createCredential', {
        error: error.message,
      });
      return this.fallback.createCredential(record);
    }

    return { ...record, proctoringChecks: { ...record.proctoringChecks } };
  }

  async getCredentialByShareId(
    shareId: string
  ): Promise<ProctoringCredentialRecord | null> {
    const db = this.getClient();
    if (!db) return this.fallback.getCredentialByShareId(shareId);

    const { data, error } = await db
      .from('proctoring_credentials')
      .select(
        'share_id, user_id, exam_session_id, exam_title, subject, score_percentage, integrity_score, total_violations, flagged, candidate_label, proctoring_checks, signature, issued_at'
      )
      .eq('share_id', shareId)
      .maybeSingle();

    if (error) {
      logger.warn('[proctoring] Falling back to memory store on getCredentialByShareId', {
        error: error.message,
      });
      return this.fallback.getCredentialByShareId(shareId);
    }

    if (!data) {
      return this.fallback.getCredentialByShareId(shareId);
    }

    const checks = (data.proctoring_checks || {}) as Partial<ProctoringChecksSummary>;
    return {
      shareId: String(data.share_id),
      userId: String(data.user_id),
      examSessionId: String(data.exam_session_id),
      examTitle: String(data.exam_title),
      subject: String(data.subject || 'General'),
      scorePercentage: Number(data.score_percentage) || 0,
      integrityScore: Number(data.integrity_score) || 0,
      totalViolations: Number(data.total_violations) || 0,
      flagged: Boolean(data.flagged),
      candidateLabel: String(data.candidate_label || 'Verified Candidate'),
      proctoringChecks: {
        webcamVerified: Boolean(checks.webcamVerified),
        microphoneVerified: Boolean(checks.microphoneVerified),
        networkVerified: Boolean(checks.networkVerified),
        faceVerified: Boolean(checks.faceVerified),
        lockdownEnabled: Boolean(checks.lockdownEnabled),
        gazeTrackingEnabled: Boolean(checks.gazeTrackingEnabled),
        audioTrackingEnabled: Boolean(checks.audioTrackingEnabled),
        ephemeralAutoDeleted: Boolean(checks.ephemeralAutoDeleted),
      },
      signature: String(data.signature || ''),
      issuedAt: String(data.issued_at),
    };
  }
}
