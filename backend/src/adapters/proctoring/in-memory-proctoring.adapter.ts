import crypto from 'crypto';
import {
  FaceProfileRecord,
  ProctoringCredentialRecord,
  ProctoringStore,
  ProctoringViolationRecord,
} from '@/seams/proctoring-store';

export class InMemoryProctoringStore implements ProctoringStore {
  private readonly profiles = new Map<string, FaceProfileRecord>();
  private readonly violations: ProctoringViolationRecord[] = [];
  private readonly credentials = new Map<string, ProctoringCredentialRecord>();

  async getFaceProfile(userId: string): Promise<FaceProfileRecord | null> {
    const found = this.profiles.get(userId);
    return found ? { ...found, descriptor: [...found.descriptor] } : null;
  }

  async upsertFaceProfile(record: FaceProfileRecord): Promise<FaceProfileRecord> {
    const copy: FaceProfileRecord = {
      ...record,
      descriptor: [...record.descriptor],
    };
    this.profiles.set(record.userId, copy);
    return { ...copy, descriptor: [...copy.descriptor] };
  }

  async deleteFaceProfile(userId: string): Promise<boolean> {
    return this.profiles.delete(userId);
  }

  async insertViolation(
    record: Omit<ProctoringViolationRecord, 'id'>
  ): Promise<ProctoringViolationRecord> {
    const created: ProctoringViolationRecord = {
      ...record,
      id: crypto.randomUUID(),
    };
    this.violations.push(created);
    return { ...created };
  }

  async listSessionViolations(
    examSessionId: string,
    userId: string
  ): Promise<ProctoringViolationRecord[]> {
    return this.violations
      .filter((v) => v.examSessionId === examSessionId && v.userId === userId)
      .slice(0, 200)
      .map((v) => ({ ...v }));
  }

  async createCredential(
    record: ProctoringCredentialRecord
  ): Promise<ProctoringCredentialRecord> {
    const copy: ProctoringCredentialRecord = {
      ...record,
      proctoringChecks: { ...record.proctoringChecks },
    };
    this.credentials.set(record.shareId, copy);
    return { ...copy, proctoringChecks: { ...copy.proctoringChecks } };
  }

  async getCredentialByShareId(
    shareId: string
  ): Promise<ProctoringCredentialRecord | null> {
    const found = this.credentials.get(shareId);
    return found
      ? { ...found, proctoringChecks: { ...found.proctoringChecks } }
      : null;
  }
}
