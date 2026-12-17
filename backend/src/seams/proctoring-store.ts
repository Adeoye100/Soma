/**
 * ProctoringStore — persistence seam for biometric face embeddings and
 * exam integrity violation records.
 *
 * Security invariants:
 * - Every read/write method requires an authenticated userId owner predicate.
 * - Only numeric 128-dimension descriptors are stored; raw webcam frames are
 *   never accepted or persisted.
 */

export type ProctoringViolationType =
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'FACE_MISMATCH'
  | 'LOOKING_AWAY'
  | 'AUDIO_ANOMALY'
  | 'DEVTOOLS_SHORTCUT'
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'FULLSCREEN_EXIT'
  | 'COPY_PASTE'
  | 'PROCTORING_DISABLED'
  | 'CAMERA_UNAVAILABLE';

export type ViolationSeverity = 'low' | 'medium' | 'high';

export interface FaceProfileRecord {
  userId: string;
  descriptor: number[];
  consentAcceptedAt: string;
  updatedAt: string;
}

export interface ProctoringViolationRecord {
  id: string;
  examSessionId: string;
  userId: string;
  violationType: ProctoringViolationType;
  severity: ViolationSeverity;
  reason: string;
  faceCount: number;
  durationSeconds: number;
  occurredAt: string;
}

export interface ProctoringChecksSummary {
  webcamVerified: boolean;
  microphoneVerified: boolean;
  networkVerified: boolean;
  faceVerified: boolean;
  lockdownEnabled: boolean;
  gazeTrackingEnabled: boolean;
  audioTrackingEnabled: boolean;
  ephemeralAutoDeleted: boolean;
}

export interface ProctoringCredentialRecord {
  shareId: string;
  userId: string;
  examSessionId: string;
  examTitle: string;
  subject: string;
  scorePercentage: number;
  integrityScore: number;
  totalViolations: number;
  flagged: boolean;
  candidateLabel: string;
  proctoringChecks: ProctoringChecksSummary;
  signature: string;
  issuedAt: string;
}

export interface ProctoringStore {
  getFaceProfile(userId: string): Promise<FaceProfileRecord | null>;
  upsertFaceProfile(record: FaceProfileRecord): Promise<FaceProfileRecord>;
  deleteFaceProfile(userId: string): Promise<boolean>;
  insertViolation(
    record: Omit<ProctoringViolationRecord, 'id'>
  ): Promise<ProctoringViolationRecord>;
  listSessionViolations(
    examSessionId: string,
    userId: string
  ): Promise<ProctoringViolationRecord[]>;
  createCredential(
    record: ProctoringCredentialRecord
  ): Promise<ProctoringCredentialRecord>;
  getCredentialByShareId(
    shareId: string
  ): Promise<ProctoringCredentialRecord | null>;
}
