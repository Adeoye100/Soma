import React, { useMemo, useState } from 'react';
import {
  Bell,
  Clock,
  Check,
  Sun,
  Sunset,
  Moon,
  Coffee,
  X,
  ShieldCheck,
  Globe,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  StudyReminderPreferences,
  getDefaultTimezone,
} from '../../services/studyReminders';
import {
  formatReminderTimeLabel,
  getDailyReminderMessage,
  getOnboardingIntroCopy,
} from '../../utils/studyReminderMessages';
import type { UserTrustStatus } from '../../services/marketplaceApi';

interface DailyReminderOnboardingModalProps {
  firstName?: string;
  initialPreferences?: StudyReminderPreferences | null;
  trustStatus?: UserTrustStatus | null;
  starterRemaining?: number | null;
  starterLimit?: number | null;
  isEditing?: boolean;
  welcomeOnly?: boolean;
  onSave: (prefs: StudyReminderPreferences) => Promise<void> | void;
  onSkip: () => Promise<void> | void;
  onOpenMarketplace?: () => void;
}

const TIME_PRESETS = [
  { label: 'Early morning', time: '07:30', icon: Sun },
  { label: 'Midday', time: '13:00', icon: Coffee },
  { label: 'Evening', time: '19:00', icon: Sunset },
  { label: 'Night', time: '21:30', icon: Moon },
] as const;

const DAY_LABELS = [
  { day: 0, short: 'Sun' },
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
];

const DailyReminderOnboardingModal: React.FC<DailyReminderOnboardingModalProps> = ({
  firstName,
  initialPreferences,
  trustStatus,
  starterRemaining = 3,
  starterLimit = 3,
  isEditing = false,
  welcomeOnly = false,
  onSave,
  onSkip,
  onOpenMarketplace,
}) => {
  const [step, setStep] = useState<'welcome' | 'reminder'>(isEditing ? 'reminder' : 'welcome');
  const [reminderTime, setReminderTime] = useState<string>(
    initialPreferences?.reminderTime || '19:00'
  );
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    initialPreferences?.daysOfWeek?.length ? initialPreferences.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]
  );
  const [enabled, setEnabled] = useState<boolean>(
    initialPreferences ? initialPreferences.enabled : true
  );
  const [browserAlertsRequested, setBrowserAlertsRequested] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const timezone = useMemo(
    () => initialPreferences?.timezone || getDefaultTimezone(),
    [initialPreferences?.timezone]
  );
  const intro = useMemo(() => getOnboardingIntroCopy(firstName), [firstName]);
  const previewMessage = useMemo(
    () => getDailyReminderMessage(reminderTime, firstName),
    [reminderTime, firstName]
  );

  const toggleDay = (day: number) => {
    setDaysOfWeek((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleRequestBrowserPermission = async () => {
    setBrowserAlertsRequested(true);
    try {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
    } catch {
      // Ignore unsupported notification environments
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave({
        enabled,
        reminderTime,
        timezone,
        daysOfWeek,
        emailEnabled: false,
        onboardingCompleted: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e1e1c]/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-reminder-onboarding-title"
      data-testid="daily-reminder-onboarding-modal"
    >
      <div className="relative w-full max-w-lg rounded-none border border-border bg-card text-card-foreground shadow-2xl overflow-hidden">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-none border border-border bg-surface-2 text-text-1">
              {step === 'welcome' ? (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Bell className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-[10px] font-mono font-semibold uppercase tracking-widest text-muted-foreground">
                {isEditing
                  ? 'Daily Study Reminder'
                  : welcomeOnly && step === 'welcome'
                    ? 'What is New · How Free Exams Work'
                    : step === 'welcome'
                      ? 'Step 1 of 2 · Welcome to Somma'
                      : 'Step 2 of 2 · Daily Study Reminder'}
              </p>
              <h2
                id="daily-reminder-onboarding-title"
                className="mt-0.5 text-lg font-bold tracking-tight text-card-foreground"
              >
                {isEditing
                  ? 'Update your daily exam reminder'
                  : step === 'welcome'
                    ? `Welcome${firstName ? `, ${firstName}` : ''}. Here is how free exams work.`
                    : intro.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Close onboarding setup"
            className="rounded-none border border-transparent p-1.5 text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {step === 'welcome' ? (
          <div className="space-y-4 px-6 py-5 max-h-[75vh] overflow-y-auto" data-testid="onboarding-step-welcome">
            {/* Account trust & 3-starter-exam card */}
            <div className="border border-border bg-background/70 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  Account Protection &amp; Starter Allowance
                </span>
                <span className="inline-flex items-center px-2 py-0.5 border border-primary bg-primary text-primary-foreground text-[10px] font-mono font-semibold uppercase">
                  {trustStatus?.isDisposableBlocked ? 'Action Needed' : 'Verified'}
                </span>
              </div>
              <p className="text-sm font-semibold text-card-foreground">
                {starterLimit !== null
                  ? `${starterRemaining ?? starterLimit} of ${starterLimit} free starter AI exams available`
                  : 'Unlimited AI exam generations active'}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                To keep Somma fair and stop automated abuse, each verified student account and device receives 3 free starter AI exam generations. Disposable emails and multi-account farming are blocked automatically.
              </p>
              {trustStatus?.phoneVerificationRequired && !trustStatus.phoneVerified && (
                <p className="text-xs font-medium text-card-foreground border-t border-border pt-2 mt-2">
                  [ACTION REQUIRED] Verify your phone number in Account Settings before generating a new AI exam.
                </p>
              )}
            </div>

            {/* Community Marketplace card */}
            <div className="border border-border bg-background/70 p-4 space-y-2">
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Community Exam Marketplace · Unlimited Free Practice</span>
              </div>
              <p className="text-sm font-semibold text-card-foreground">
                Keep practicing for free even after your 3 starter exams run out
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Free-tier exam papers are shared to the Exam Marketplace by course code and title (never your scores or private files). Anyone can take community exams anytime with zero AI battery cost.
              </p>
              {onOpenMarketplace && (
                <button
                  type="button"
                  onClick={() => {
                    void onSkip();
                    onOpenMarketplace();
                  }}
                  className="inline-flex items-center gap-1.5 pt-1 text-xs font-mono font-semibold text-card-foreground underline underline-offset-2"
                >
                  <span>Explore Exam Marketplace</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5 px-6 py-5 max-h-[75vh] overflow-y-auto" data-testid="onboarding-step-reminder">
            <p className="text-sm text-muted-foreground leading-relaxed">{intro.subtitle}</p>

            {/* Time presets */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2.5">
                Choose your preferred exam window
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {TIME_PRESETS.map((preset) => {
                  const Icon = preset.icon;
                  const active = reminderTime === preset.time;
                  return (
                    <button
                      key={preset.time}
                      type="button"
                      onClick={() => {
                        setReminderTime(preset.time);
                        setEnabled(true);
                      }}
                      className={`flex items-center gap-3 rounded-none border p-3 text-left transition-all ${
                        active
                          ? 'border-primary bg-primary/10 text-card-foreground'
                          : 'border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-card-foreground'
                      }`}
                    >
                      <Icon className={`h-4 w-4 flex-shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-card-foreground truncate">{preset.label}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatReminderTimeLabel(preset.time)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom time picker */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-none border border-border bg-muted/30 px-3.5 py-2.5">
              <label htmlFor="custom-reminder-time" className="flex items-center gap-2 text-xs font-medium text-card-foreground">
                <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Exact time ({timezone})</span>
              </label>
              <input
                id="custom-reminder-time"
                type="time"
                value={reminderTime}
                onChange={(e) => {
                  setReminderTime(e.target.value || '19:00');
                  setEnabled(true);
                }}
                className="rounded-none border border-border bg-background px-2.5 py-1.5 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            {/* Days of week */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Which days?
                </span>
                <div className="flex gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDaysOfWeek([0, 1, 2, 3, 4, 5, 6])}
                    className="text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                  >
                    Every day
                  </button>
                  <span className="text-border">/</span>
                  <button
                    type="button"
                    onClick={() => setDaysOfWeek([1, 2, 3, 4, 5])}
                    className="text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                  >
                    Weekdays
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {DAY_LABELS.map(({ day, short }) => {
                  const selected = daysOfWeek.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      aria-pressed={selected}
                      className={`rounded-none border py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live humanized reminder message preview */}
            <div
              className="rounded-none border border-border bg-muted/40 p-4"
              data-testid="reminder-message-preview"
            >
              <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground mb-1.5">
                <span>Preview at {formatReminderTimeLabel(reminderTime)}</span>
                {typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'granted' && (
                  <button
                    type="button"
                    onClick={handleRequestBrowserPermission}
                    className="text-primary hover:underline"
                  >
                    {browserAlertsRequested ? 'Browser alert requested' : 'Allow browser alert'}
                  </button>
                )}
              </div>
              <p className="text-sm font-semibold text-card-foreground">{previewMessage.heading}</p>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{previewMessage.body}</p>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-border px-6 py-4 bg-muted/20">
          {step === 'welcome' ? (
            welcomeOnly ? (
              <>
                <button
                  type="button"
                  onClick={() => setStep('reminder')}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground py-2 px-3 rounded-none transition-colors"
                >
                  Edit study reminder
                </button>
                <Button
                  type="button"
                  onClick={onSkip}
                  className="h-10 px-5"
                >
                  <Check className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  <span>Got it, continue</span>
                </Button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onSkip}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground py-2 px-3 rounded-none transition-colors"
                >
                  Skip for now
                </button>
                <Button
                  type="button"
                  onClick={() => setStep('reminder')}
                  className="h-10 px-5"
                >
                  <span>Next: Study Reminder</span>
                  <ArrowRight className="h-4 w-4 ml-1.5" aria-hidden="true" />
                </Button>
              </>
            )
          ) : (
            <>
              <div className="flex items-center gap-2">
                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => setStep('welcome')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground py-2 px-2 transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Back</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSkip}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground py-2 px-3 rounded-none transition-colors"
                >
                  {isEditing ? 'Cancel' : 'Skip for now'}
                </button>
              </div>
              <Button
                type="button"
                onClick={handleSave}
                loading={isSaving}
                className="h-10 px-5"
              >
                <Check className="h-4 w-4 mr-1.5" aria-hidden="true" />
                <span>{isEditing ? 'Save changes' : 'Save daily reminder'}</span>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default DailyReminderOnboardingModal;
