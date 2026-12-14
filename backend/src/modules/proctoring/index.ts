import {
  ProctoringStore,
  ProctoringViolationRecord,
  ProctoringViolationType,
  ViolationSeverity,
} from '@/seams/proctoring-store';

export const DESCRIPTOR_DIMENSIONS = 128;
export const INTEGRITY_FLAG_THRESHOLD = 75;
export const HIGH_SEVERITY_STRIKE_LIMIT = 3;
export const MAX_SESSION_VIOLATIONS = 200;

const ALLOWED_VIOLATION_TYPES = new Set<ProctoringViolationType>([
  'NO_FACE',
  'MULTIPLE_FACES',
  'FACE_MISMATCH',
  'LOOKING_AWAY',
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
}
