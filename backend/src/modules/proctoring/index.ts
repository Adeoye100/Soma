import crypto from 'crypto';
import { config } from '@/config';
import {
  ProctoringChecksSummary,
  ProctoringCredentialRecord,
  ProctoringStore,
  ProctoringViolationRecord,
  ProctoringViolationType,
  ViolationSeverity,
} from '@/seams/proctoring-store';

export const DESCRIPTOR_DIMENSIONS = 128;
export const INTEGRITY_FLAG_THRESHOLD = 75;
export const HIGH_SEVERITY_STRIKE_LIMIT = 3;
export const MAX_SESSION_VIOLATIONS = 200;
export const SHARE_ID_PATTERN = /^cred_[a-f0-9]{24}$/;

const ALLOWED_VIOLATION_TYPES = new Set<ProctoringViolationType>([
  'NO_FACE',
  'MULTIPLE_FACES',
  'FACE_MISMATCH',
  'LOOKING_AWAY',
  'AUDIO_ANOMALY',
  'DEVTOOLS_SHORTCUT',
  'TAB_SWITCH',
  'WINDOW_BLUR',
  'FULLSCREEN_EXIT',
  'COPY_PASTE',
  'PROCTORING_DISABLED',
  'CAMERA_UNAVAILABLE',
]);

const VIOLATION_PENALTY: Record<ProctoringViolationType, number> = {
  NO_FACE: 12,
  MULTIPLE_FACES: 20,
  FACE_MISMATCH: 20,
  LOOKING_AWAY: 6,
  AUDIO_ANOMALY: 8,
  DEVTOOLS_SHORTCUT: 10,
  TAB_SWITCH: 8,
  WINDOW_BLUR: 5,
  FULLSCREEN_EXIT: 10,
  COPY_PASTE: 12,
  PROCTORING_DISABLED: 15,
  CAMERA_UNAVAILABLE: 4,
};

export interface EnrollProfileInput {
  descriptor: number[];
  consentAccepted: boolean;
}

export interface ProctoringProfileView {
  enrolled: boolean;
  descriptor: number[] | null;
  consentAcceptedAt: string | null;
  updatedAt: string | null;
}

export interface LogViolationInput {
  examSessionId: string;
  violationType: string;
  severity?: ViolationSeverity;
  reason?: string;
  faceCount?: number;
  durationSeconds?: number;
}

export interface ProctoringSessionSummary {
  examSessionId: string;
  integrityScore: number;
  totalViolations: number;
  highSeverityCount: number;
  flagged: boolean;
  proctoringDisabledMidSession: boolean;
  violations: ProctoringViolationRecord[];
}

export class ProctoringValidationError extends Error {
  public readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ProctoringValidationError';
  }
}

export function validateFaceDescriptor(descriptor: unknown): number[] {
  if (!Array.isArray(descriptor) || descriptor.length !== DESCRIPTOR_DIMENSIONS) {
    throw new ProctoringValidationError(
      `Face descriptor must be a ${DESCRIPTOR_DIMENSIONS}-number array.`
    );
  }

  const normalized: number[] = [];
  for (let i = 0; i < descriptor.length; i += 1) {
    const value = Number(descriptor[i]);
    if (!Number.isFinite(value)) {
      throw new ProctoringValidationError(
        'Face descriptor must contain only finite numeric values.'
      );
    }
    if (value < -10 || value > 10) {
      throw new ProctoringValidationError(
        'Face descriptor values must be within [-10, 10].'
      );
    }
    normalized.push(value);
  }

  return normalized;
}

export function normalizeViolationType(rawType: string): ProctoringViolationType {
  const upper = String(rawType || '').trim().toUpperCase() as ProctoringViolationType;
  if (!ALLOWED_VIOLATION_TYPES.has(upper)) {
    throw new ProctoringValidationError(`Unsupported violation type: ${rawType}`);
  }
  return upper;
}

export function inferSeverity(
  violationType: ProctoringViolationType,
  _provided?: ViolationSeverity
): ViolationSeverity {
  // Always derive severity server-side from violationType so clients cannot downgrade high-severity strikes (SEC-007)
  if (violationType === 'MULTIPLE_FACES' || violationType === 'FACE_MISMATCH') {
    return 'high';
  }
  if (
    violationType === 'NO_FACE' ||
    violationType === 'AUDIO_ANOMALY' ||
    violationType === 'DEVTOOLS_SHORTCUT' ||
    violationType === 'TAB_SWITCH' ||
    violationType === 'COPY_PASTE' ||
    violationType === 'FULLSCREEN_EXIT' ||
    violationType === 'PROCTORING_DISABLED'
  ) {
    return 'medium';
  }
  return 'low';
}

export function computeIntegritySummary(
  examSessionId: string,
  violations: ProctoringViolationRecord[]
): ProctoringSessionSummary {
  const totalPenalty = violations.reduce(
    (sum, v) => sum + (VIOLATION_PENALTY[v.violationType] ?? 5),
    0
  );
  const integrityScore = Math.max(0, Math.min(100, 100 - totalPenalty));
  const highSeverityCount = violations.filter((v) => v.severity === 'high').length;
  const proctoringDisabledMidSession = violations.some(
    (v) => v.violationType === 'PROCTORING_DISABLED'
  );
  const flagged =
    integrityScore < INTEGRITY_FLAG_THRESHOLD ||
    highSeverityCount >= HIGH_SEVERITY_STRIKE_LIMIT ||
    proctoringDisabledMidSession;

  return {
    examSessionId,
    integrityScore,
    totalViolations: violations.length,
    highSeverityCount,
    flagged,
    proctoringDisabledMidSession,
    violations,
  };
}

export interface IssueCredentialInput {
  examSessionId: string;
  examTitle: string;
  subject?: string;
  scorePercentage: number;
  candidateLabel?: string;
  proctoringChecks?: Partial<ProctoringChecksSummary>;
}

export interface PublicCredentialView {
  shareId: string;
  verified: boolean;
  badgeStatus: 'VERIFIED_PROCTORED' | 'FLAGGED_REVIEW';
  examTitle: string;
  subject: string;
  scorePercentage: number;
  integrityScore: number;
  totalViolations: number;
  flagged: boolean;
  candidateLabel: string;
  proctoringChecks: ProctoringChecksSummary;
  issuedAt: string;
  verifyPath: string;
  invitePath: string;
  signatureDigest: string;
}

function getCredentialSigningKey(): string {
  return (
    process.env.PROCTORING_CREDENTIAL_SECRET ||
    config.jwtSecret ||
    'somma-dev-proctoring-credential-signing-key'
  );
}

export function signCredentialPayload(
  payload: Omit<ProctoringCredentialRecord, 'signature' | 'userId'>
): string {
  const canonical = JSON.stringify({
    shareId: payload.shareId,
    examSessionId: payload.examSessionId,
    examTitle: payload.examTitle,
    subject: payload.subject,
    scorePercentage: payload.scorePercentage,
    integrityScore: payload.integrityScore,
    totalViolations: payload.totalViolations,
    flagged: payload.flagged,
    candidateLabel: payload.candidateLabel,
    proctoringChecks: payload.proctoringChecks,
    issuedAt: payload.issuedAt,
  });
  return crypto
    .createHmac('sha256', getCredentialSigningKey())
    .update(canonical)
    .digest('hex');
}

function toPublicCredentialView(
  record: ProctoringCredentialRecord,
  verified: boolean
): PublicCredentialView {
  const inviteQuery = new URLSearchParams({
    invite: record.shareId,
    topic: record.subject || record.examTitle,
  }).toString();

  return {
    shareId: record.shareId,
    verified,
    badgeStatus: !record.flagged && verified ? 'VERIFIED_PROCTORED' : 'FLAGGED_REVIEW',
    examTitle: record.examTitle,
    subject: record.subject,
    scorePercentage: record.scorePercentage,
    integrityScore: record.integrityScore,
    totalViolations: record.totalViolations,
    flagged: record.flagged,
    candidateLabel: record.candidateLabel,
    proctoringChecks: { ...record.proctoringChecks },
    issuedAt: record.issuedAt,
    verifyPath: `/verify/${record.shareId}`,
    invitePath: `/login?${inviteQuery}`,
    signatureDigest: record.signature.slice(0, 16),
  };
}

export class ProctoringService {
  constructor(private readonly store: ProctoringStore) {}

  async getProfile(userId: string): Promise<ProctoringProfileView> {
    const record = await this.store.getFaceProfile(userId);
    if (!record) {
      return {
        enrolled: false,
        descriptor: null,
        consentAcceptedAt: null,
        updatedAt: null,
      };
    }
    return {
      enrolled: true,
      descriptor: record.descriptor,
      consentAcceptedAt: record.consentAcceptedAt,
      updatedAt: record.updatedAt,
    };
  }

  async enrollProfile(
    userId: string,
    input: EnrollProfileInput
  ): Promise<ProctoringProfileView> {
    if (input.consentAccepted !== true) {
      throw new ProctoringValidationError(
        'Explicit user consent is required to enroll a face profile.'
      );
    }

    const descriptor = validateFaceDescriptor(input.descriptor);
    const now = new Date().toISOString();
    const saved = await this.store.upsertFaceProfile({
      userId,
      descriptor,
      consentAcceptedAt: now,
      updatedAt: now,
    });

    return {
      enrolled: true,
      descriptor: saved.descriptor,
      consentAcceptedAt: saved.consentAcceptedAt,
      updatedAt: saved.updatedAt,
    };
  }

  async deleteProfile(userId: string): Promise<boolean> {
    return this.store.deleteFaceProfile(userId);
  }

  async logViolation(
    userId: string,
    input: LogViolationInput
  ): Promise<{
    violation: ProctoringViolationRecord;
    summary: ProctoringSessionSummary;
  }> {
    const examSessionId = String(input.examSessionId || '').trim().slice(0, 128);
    if (!examSessionId) {
      throw new ProctoringValidationError('examSessionId is required.');
    }

    const violationType = normalizeViolationType(input.violationType);
    const severity = inferSeverity(violationType);
    const reason = String(input.reason || violationType).trim().slice(0, 300);
    const faceCount = Math.max(0, Math.min(20, Math.round(Number(input.faceCount) || 0)));
    const durationSeconds = Math.max(
      0,
      Math.min(7200, Math.round(Number(input.durationSeconds) || 0))
    );

    const existingViolations = await this.store.listSessionViolations(examSessionId, userId);
    if (existingViolations.length >= MAX_SESSION_VIOLATIONS) {
      const cappedSummary = computeIntegritySummary(examSessionId, existingViolations);
      return {
        violation: existingViolations[existingViolations.length - 1],
        summary: cappedSummary,
      };
    }

    const violation = await this.store.insertViolation({
      examSessionId,
      userId,
      violationType,
      severity,
      reason,
      faceCount,
      durationSeconds,
      occurredAt: new Date().toISOString(),
    });

    const allViolations = [...existingViolations, violation].slice(0, MAX_SESSION_VIOLATIONS);
    const summary = computeIntegritySummary(examSessionId, allViolations);
    return { violation, summary };
  }

  async getSessionSummary(
    examSessionId: string,
    userId: string
  ): Promise<ProctoringSessionSummary> {
    const safeExamId = String(examSessionId || '').trim().slice(0, 128);
    if (!safeExamId) {
      throw new ProctoringValidationError('examSessionId is required.');
    }
    const violations = await this.store.listSessionViolations(safeExamId, userId);
    return computeIntegritySummary(safeExamId, violations);
  }

  async issueCredential(
    userId: string,
    input: IssueCredentialInput
  ): Promise<PublicCredentialView> {
    const examSessionId = String(input.examSessionId || '').trim().slice(0, 128);
    if (!examSessionId) {
      throw new ProctoringValidationError('examSessionId is required.');
    }

    const examTitle = String(input.examTitle || '').trim().slice(0, 140) || 'Proctored Practice Exam';
    const subject = String(input.subject || examTitle).trim().slice(0, 80) || 'General';
    const rawScore = Number(input.scorePercentage);
    if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) {
      throw new ProctoringValidationError('scorePercentage must be between 0 and 100.');
    }
    const scorePercentage = Math.round(rawScore);

    const candidateLabel =
      String(input.candidateLabel || '').trim().slice(0, 60) || 'Verified Candidate';

    // Pull server-authoritative integrity summary so clients cannot forge integrityScore
    const violations = await this.store.listSessionViolations(examSessionId, userId);
    const summary = computeIntegritySummary(examSessionId, violations);

    const checksInput = input.proctoringChecks || {};
    const proctoringChecks: ProctoringChecksSummary = {
      webcamVerified: Boolean(checksInput.webcamVerified),
      microphoneVerified: Boolean(checksInput.microphoneVerified),
      networkVerified: Boolean(checksInput.networkVerified),
      faceVerified: Boolean(checksInput.faceVerified),
      lockdownEnabled: Boolean(checksInput.lockdownEnabled),
      gazeTrackingEnabled: Boolean(checksInput.gazeTrackingEnabled),
      audioTrackingEnabled: Boolean(checksInput.audioTrackingEnabled),
      ephemeralAutoDeleted: Boolean(checksInput.ephemeralAutoDeleted),
    };

    const shareId = `cred_${crypto.randomBytes(12).toString('hex')}`;
    const issuedAt = new Date().toISOString();

    const unsignedPayload = {
      shareId,
      examSessionId,
      examTitle,
      subject,
      scorePercentage,
      integrityScore: summary.integrityScore,
      totalViolations: summary.totalViolations,
      flagged: summary.flagged,
      candidateLabel,
      proctoringChecks,
      issuedAt,
    };

    const signature = signCredentialPayload(unsignedPayload);
    const saved = await this.store.createCredential({
      ...unsignedPayload,
      userId,
      signature,
    });

    return toPublicCredentialView(saved, true);
  }

  async getPublicCredential(shareId: string): Promise<PublicCredentialView | null> {
    const cleanId = String(shareId || '').trim();
    if (!SHARE_ID_PATTERN.test(cleanId)) {
      throw new ProctoringValidationError('Invalid credential share ID format.');
    }

    const record = await this.store.getCredentialByShareId(cleanId);
    if (!record) return null;

    const expectedSig = signCredentialPayload({
      shareId: record.shareId,
      examSessionId: record.examSessionId,
      examTitle: record.examTitle,
      subject: record.subject,
      scorePercentage: record.scorePercentage,
      integrityScore: record.integrityScore,
      totalViolations: record.totalViolations,
      flagged: record.flagged,
      candidateLabel: record.candidateLabel,
      proctoringChecks: record.proctoringChecks,
      issuedAt: record.issuedAt,
    });

    const sigBuf = Buffer.from(record.signature || '');
    const expBuf = Buffer.from(expectedSig);
    const verified = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

    return toPublicCredentialView(record, verified);
  }
}
