import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DailyReminderOnboardingModal from './DailyReminderOnboardingModal';
import { getDailyReminderMessage } from '../../utils/studyReminderMessages';
import { isStudyReminderDueNow, markReminderDismissedToday } from '../../services/studyReminders';

describe('DailyReminderOnboardingModal and humanized reminder messages', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('crafts heartfelt humanized reminder messages across all day periods with zero emojis or em/en dashes', () => {
    const forbidden = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u2013\u2014]/u;
    const sampleTimes = ['07:30', '13:00', '19:00', '22:00'];

    for (const time of sampleTimes) {
      for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
        const msg = getDailyReminderMessage(time, 'Tobi', new Date(2026, 11, 10 + dayOffset));
        expect(msg.heading.length).toBeGreaterThan(5);
        expect(msg.body.length).toBeGreaterThan(20);
        expect(forbidden.test(msg.heading)).toBe(false);
        expect(forbidden.test(msg.body)).toBe(false);
        expect(forbidden.test(msg.ctaLabel)).toBe(false);
      }
    }
  });

  it('guides new users through Step 1 (starter exams & marketplace) and Step 2 (daily reminder)', async () => {
    const onSave = vi.fn();
    const onSkip = vi.fn();

    render(
      <DailyReminderOnboardingModal
        firstName="Tobi"
        onSave={onSave}
        onSkip={onSkip}
      />
    );

    // Step 1: Welcome / Account protection / Marketplace intro
    expect(screen.getByTestId('onboarding-step-welcome')).toBeInTheDocument();
    expect(screen.getByText(/Welcome, Tobi/i)).toBeInTheDocument();
    expect(screen.getByText(/3 of 3 free starter AI exams/i)).toBeInTheDocument();

    // Advance to Step 2: Daily study reminder
    fireEvent.click(screen.getByRole('button', { name: /Next: Study Reminder/i }));
    expect(screen.getByText(/Welcome in, Tobi/i)).toBeInTheDocument();

    // Switch to Early morning preset (07:30) and confirm live preview updates
    fireEvent.click(screen.getByRole('button', { name: /Early morning/i }));
    expect(screen.getByTestId('reminder-message-preview').textContent).toContain('7:30 AM');

    // Switch to Weekdays
    fireEvent.click(screen.getByRole('button', { name: /Weekdays/i }));

    // Save preferences
    fireEvent.click(screen.getByRole('button', { name: /Save daily reminder/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          enabled: true,
          reminderTime: '07:30',
          daysOfWeek: [1, 2, 3, 4, 5],
          onboardingCompleted: true,
        })
      );
    });
  });

  it('supports welcomeOnly mode for returning users who already completed legacy reminder setup', () => {
    const onSave = vi.fn();
    const onSkip = vi.fn();

    render(
      <DailyReminderOnboardingModal
        firstName="Tobi"
        welcomeOnly
        onSave={onSave}
        onSkip={onSkip}
      />
    );

    expect(screen.getByTestId('onboarding-step-welcome')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Got it, continue/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('triggers due-now check strictly inside the scheduled day/time window and respects dismissal', () => {
    const prefs = {
      enabled: true,
      reminderTime: '19:00',
      timezone: 'UTC',
      daysOfWeek: [4], // Thursday
      emailEnabled: false,
      onboardingCompleted: true,
    };

    const thursdayBefore = new Date(2026, 11, 10, 18, 30); // Thu Dec 10, 2026 18:30
    const thursdayDuring = new Date(2026, 11, 10, 19, 15); // Thu Dec 10, 2026 19:15
    const fridayDuring = new Date(2026, 11, 11, 19, 15);   // Fri Dec 11, 2026 19:15

    expect(isStudyReminderDueNow(prefs, 'user_1', thursdayBefore)).toBe(false);
    expect(isStudyReminderDueNow(prefs, 'user_1', thursdayDuring)).toBe(true);
    expect(isStudyReminderDueNow(prefs, 'user_1', fridayDuring)).toBe(false);

    markReminderDismissedToday('user_1', thursdayDuring);
    expect(isStudyReminderDueNow(prefs, 'user_1', thursdayDuring)).toBe(false);
  });
});
