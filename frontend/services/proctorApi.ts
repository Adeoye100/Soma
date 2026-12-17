import { apiUrl } from '../utils/apiBase';
import { getAuthToken } from './authToken';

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

export interface ProctoringProfile {
  enrolled: boolean;
  descriptor: number[] | null;
  consentAcceptedAt: string | null;
  updatedAt: string | null;
}

export interface LogViolationPayload {
  examSessionId: string;
  violationType: ProctoringViolationType;
  severity?: ViolationSeverity;
  reason?: string;
  faceCount?: number;
  durationSeconds?: number;
}

export interface ProctoringViolationItem {
  id: string;
  examSessionId: string;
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

export interface IssueCredentialPayload {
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

export interface ProctoringSessionSummary {
  examSessionId: string;
  integrityScore: number;
  totalViolations: number;
  highSeverityCount: number;
  flagged: boolean;
  proctoringDisabledMidSession: boolean;
  violations: ProctoringViolationItem[];
}

export class ProctorApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number | null,
    message: string
  ) {
    super(message);
    this.name = 'ProctorApiError';
  }
}

const PREF_PREFIX = 'soma_proctoring_enabled';

export function readProctoringPreference(userId?: string): boolean {
  try {
    const key = userId ? `${PREF_PREFIX}::${userId}` : PREF_PREFIX;
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

export function writeProctoringPreference(enabled: boolean, userId?: string): void {
  try {
    const key = userId ? `${PREF_PREFIX}::${userId}` : PREF_PREFIX;
    localStorage.setItem(key, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ProctorApiError(
      'API_ERROR',
      response.status,
      body?.error || body?.message || `Proctoring request failed (${response.status})`
    );
  }
  return response.json() as Promise<T>;
}

export const proctorApi = {
  async getProfile(): Promise<ProctoringProfile> {
    const headers = await buildAuthHeaders();
    const res = await fetch(apiUrl('/api/proctoring/profile'), {
      method: 'GET',
      headers,
    });
    return parseJsonOrThrow<ProctoringProfile>(res);
  },

  async enrollProfile(
    descriptor: number[],
    consentAccepted: boolean
  ): Promise<ProctoringProfile> {
    const headers = await buildAuthHeaders();
    const res = await fetch(apiUrl('/api/proctoring/profile'), {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ descriptor, consentAccepted }),
    });
    return parseJsonOrThrow<ProctoringProfile>(res);
  },

  async deleteProfile(): Promise<{ deleted: boolean }> {
    const headers = await buildAuthHeaders();
    const res = await fetch(apiUrl('/api/proctoring/profile'), {
      method: 'DELETE',
      headers,
    });
    return parseJsonOrThrow<{ deleted: boolean }>(res);
  },

  async logViolation(
    payload: LogViolationPayload
  ): Promise<{ logged: boolean; summary?: ProctoringSessionSummary }> {
    const headers = await buildAuthHeaders();
    const res = await fetch(apiUrl('/api/proctoring/violations'), {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<{ logged: boolean; summary?: ProctoringSessionSummary }>(res);
  },

  async getSessionSummary(examSessionId: string): Promise<ProctoringSessionSummary> {
    const headers = await buildAuthHeaders();
    const res = await fetch(
      apiUrl(`/api/proctoring/sessions/${encodeURIComponent(examSessionId)}/summary`),
      {
        method: 'GET',
        headers,
      }
    );
    return parseJsonOrThrow<ProctoringSessionSummary>(res);
  },

  async issueCredential(payload: IssueCredentialPayload): Promise<PublicCredentialView> {
    const headers = await buildAuthHeaders();
    const res = await fetch(apiUrl('/api/proctoring/credentials'), {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<PublicCredentialView>(res);
  },

  async getPublicCredential(shareId: string): Promise<PublicCredentialView> {
    const res = await fetch(
      apiUrl(`/api/credentials/${encodeURIComponent(shareId)}`),
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      }
    );
    return parseJsonOrThrow<PublicCredentialView>(res);
  },
};
