import {
  AccountAbuseService,
  canonicalizeEmail,
  formatCreatorDisplayName,
  hashDeviceToken,
  isDisposableEmail,
  normalizeCourseCode,
} from './accountAbuseService';
import { DailyExamLimitService } from './dailyExamLimitService';

describe('AccountAbuseService (3-layer zero-SMS protection) & 3 Lifetime Starter Exams', () => {
  it('canonicalizes Gmail dot and plus-alias variations into the same identity', () => {
    expect(canonicalizeEmail('J.O.H.N+exam1@gmail.com')).toBe('john@gmail.com');
    expect(canonicalizeEmail('john@googlemail.com')).toBe('john@gmail.com');
    expect(canonicalizeEmail('ada+test@outlook.com')).toBe('ada@outlook.com');
  });

  it('blocks disposable/burner email domains and allows legitimate emails', () => {
    expect(isDisposableEmail('student@mailinator.com')).toBe(true);
    expect(isDisposableEmail('fake@sub.yopmail.com')).toBe(true);
    expect(isDisposableEmail('quick@10minutemail.com')).toBe(true);
    expect(isDisposableEmail('student@gmail.com')).toBe(false);
    expect(isDisposableEmail('ada@unilag.edu.ng')).toBe(false);
  });

  it('enforces 3 lifetime starter exams across Gmail alias accounts without resetting next day', () => {
    const quotaService = new DailyExamLimitService({
      dailyLimit: 3,
      persistToDisk: false,
      useRemoteDb: false,
    });

    const day1 = new Date('2026-12-24T10:00:00.000Z');
    const day2 = new Date('2026-12-26T10:00:00.000Z');

    expect(quotaService.reserveQuotaSlot('u1', 'j.doe@gmail.com', day1).allowed).toBe(true);
    expect(quotaService.reserveQuotaSlot('u2', 'jdoe+alt1@gmail.com', day1).allowed).toBe(true);
    expect(quotaService.reserveQuotaSlot('u3', 'jdoe+alt2@googlemail.com', day1).allowed).toBe(true);

    // 4th attempt on a later day is STILL blocked (lifetime starter cap, no daily reset)
    const fourth = quotaService.reserveQuotaSlot('u4', 'jdoe+alt3@gmail.com', day2);
    expect(fourth.allowed).toBe(false);
    expect(fourth.status.quotaMode).toBe('lifetime');
    expect(fourth.status.remaining).toBe(0);
    expect(fourth.status.resetsAt).toBeNull();
  });

  it('enforces per-device starter cap across accounts and rolls back cleanly on failure', async () => {
    const abuse = new AccountAbuseService({ deviceLimit: 2, useRemoteDb: false });
    const deviceHash = hashDeviceToken('device-abc-123456789');
    expect(deviceHash).toBeTruthy();

    const r1 = await abuse.reserveDeviceQuotaAsync(deviceHash, 'user_1', false);
    const r2 = await abuse.reserveDeviceQuotaAsync(deviceHash, 'user_2', false);
    const r3 = await abuse.reserveDeviceQuotaAsync(deviceHash, 'user_3', false);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);

    r2.rollback();
    const retry = await abuse.reserveDeviceQuotaAsync(deviceHash, 'user_3', false);
    expect(retry.allowed).toBe(true);
  });

  it('normalizes course codes and formats privacy-safe creator labels', () => {
    expect(normalizeCourseCode('CSC 301 Lecture Note 1a.pdf')).toBe('CSC 301');
    expect(normalizeCourseCode('bio101')).toBe('BIO 101');
    expect(normalizeCourseCode('General study notes')).toBeNull();

    expect(formatCreatorDisplayName('Opeyemi Adeoye', 'opeyemi@gmail.com')).toBe('Opeyemi A.');
    expect(formatCreatorDisplayName(null, 'ada.lovelace@gmail.com')).toBe('Ada');
  });
});
