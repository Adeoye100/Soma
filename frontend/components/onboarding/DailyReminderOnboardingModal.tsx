import React, { useMemo, useState } from 'react';
import { Bell, Clock, Check, Sun, Sunset, Moon, Coffee, X } from 'lucide-react';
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

interface DailyReminderOnboardingModalProps {
  firstName?: string;
  initialPreferences?: StudyReminderPreferences | null;
  isEditing?: boolean;
  onSave: (prefs: StudyReminderPreferences) => Promise<void> | void;
  onSkip: () => Promise<void> | void;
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
  isEditing = false,
  onSave,
  onSkip,
}) => {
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

  const timezone = useMemo(() => initialPreferences?.timezone || getDefaultTimezone(), [initialPreferences?.timezone]);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e1e1c]/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-reminder-onboarding-title"
      data-testid="daily-reminder-onboarding-modal"
    >
      <div className="relative w-full max-w-lg rounded-2xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4 border-b border-border/70 px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {isEditing ? 'Daily Study Reminder' : 'Quick Setup'}
              </p>
              <h2
                id="daily-reminder-onboarding-title"
                className="mt-0.5 text-lg font-bold tracking-tight text-card-foreground"
              >
                {isEditing ? 'Update your daily exam reminder' : intro.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Close reminder setup"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5 max-h-[75vh] overflow-y-auto">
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
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'border-primary bg-primary/10 text-card-foreground'
                        : 'border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-card-foreground'
                    }`}
                  >
                    <Icon className={`h-4 w-4 flex-shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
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
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
            <label htmlFor="custom-reminder-time" className="flex items-center gap-2 text-xs font-medium text-card-foreground">
              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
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
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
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
                    className={`rounded-lg border py-1.5 text-xs font-medium transition-colors ${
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
            className="rounded-xl border border-border/80 bg-muted/40 p-4"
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

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-border/70 px-6 py-4 bg-muted/20">
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-medium text-muted-foreground hover:text-foreground py-2 px-3 rounded-lg transition-colors"
          >
            {isEditing ? 'Cancel' : 'Skip for now'}
          </button>
          <Button
            type="button"
            onClick={handleSave}
            loading={isSaving}
            className="h-10 px-5"
          >
            <Check className="h-4 w-4 mr-1.5" />
            <span>{isEditing ? 'Save changes' : 'Save daily reminder'}</span>
          </Button>
        </div>
      </div>
    </div>
  );
};

export default DailyReminderOnboardingModal;
