import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { User } from '@supabase/supabase-js';
import { Bell, ShieldCheck, X } from 'lucide-react';
import type { DailyExamQuota } from '../services/geminiService';
import { getUserTrustStatus, UserTrustStatus } from '../services/marketplaceApi';
import ExamScreen from './ExamScreen';
import InfoModal from './InfoModal';
import ResultsScreen from './ResultsScreen';
import { Question, ExamConfig, ExamResult } from '../types';
import ProfileSettingsModal from './ProfileSettingsModal';
import DashboardLayout from './dashboard/DashboardLayout';
import { DashboardView } from './dashboard/types';
import { useAuth } from '../context/AuthContext';
import { computeActiveStudyStreak, loadUploadedFiles } from '../utils/studyStreak';
import DailyReminderOnboardingModal from './onboarding/DailyReminderOnboardingModal';
import {
  StudyReminderPreferences,
  fetchStudyReminder,
  getDefaultTimezone,
  isStudyReminderDueNow,
  markReminderDismissedToday,
  readCachedStudyReminder,
  saveStudyReminder,
} from '../services/studyReminders';
import { getDailyReminderMessage } from '../utils/studyReminderMessages';
import { getAuthToken } from '../services/authToken';
import {
  PersistedActiveExam,
  clearActiveExam,
  getExamDurationSeconds,
  loadActiveExam,
  saveActiveExam,
} from '../utils/activeExamStore';

type AppState = 'setup' | 'exam' | 'results';

interface MainAppProps {
  user: User;
  onLogout: () => void;
  onAvatarUpdate: (newAvatarUrl: string) => void;
}

const WELCOME_ONBOARDING_V2_PREFIX = 'somma_onboarding_v2_seen::';

function hasSeenWelcomeOnboardingV2(userId: string): boolean {
  try {
    return localStorage.getItem(`${WELCOME_ONBOARDING_V2_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

function markWelcomeOnboardingV2Seen(userId: string): void {
  try {
    localStorage.setItem(`${WELCOME_ONBOARDING_V2_PREFIX}${userId}`, '1');
  } catch {
    // Ignore storage quota errors
  }
}

const MainApp: React.FC<MainAppProps> = ({ user, onLogout, onAvatarUpdate }) => {
  const { updateDisplayName } = useAuth();
  const [initialActiveExam] = useState<PersistedActiveExam | null>(() =>
    user?.id ? loadActiveExam(user.id) : null
  );
  const [restoredExamSession, setRestoredExamSession] = useState<PersistedActiveExam | null>(
    initialActiveExam
  );
  const [appState, setAppState] = useState<AppState>(() =>
    initialActiveExam ? 'exam' : 'setup'
  );
  const [dashboardView, setDashboardView] = useState<DashboardView>('studio');
  const [resultsOriginView, setResultsOriginView] = useState<DashboardView>('studio');
  const [questions, setQuestions] = useState<Question[]>(() =>
    initialActiveExam ? initialActiveExam.questions : []
  );
  const [examConfig, setExamConfig] = useState<ExamConfig | null>(() =>
    initialActiveExam ? initialActiveExam.config : null
  );
  const [currentResult, setCurrentResult] = useState<ExamResult | null>(null);
  const lastLoadedAccountIdRef = useRef<string | undefined>(user?.id);
  const historyStorageKey = user?.id ? `examHistory::${user.id}` : 'examHistory';
  const [examHistory, setExamHistory] = useState<ExamResult[]>(() => {
    try {
      const savedHistory = localStorage.getItem(historyStorageKey);
      return savedHistory ? JSON.parse(savedHistory) : [];
    } catch {
      return [];
    }
  });
  const [showProfileSettingsModal, setShowProfileSettingsModal] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [reminderPrefs, setReminderPrefs] = useState<StudyReminderPreferences | null>(() =>
    user?.id ? readCachedStudyReminder(user.id) : null
  );
  const [showReminderOnboarding, setShowReminderOnboarding] = useState(false);
  const [isEditingReminder, setIsEditingReminder] = useState(false);
  const [isWelcomeOnlyOnboarding, setIsWelcomeOnlyOnboarding] = useState(false);
  const [showReminderBanner, setShowReminderBanner] = useState(false);
  const [trustStatus, setTrustStatus] = useState<UserTrustStatus | null>(null);
  const [starterQuota, setStarterQuota] = useState<DailyExamQuota | null>(null);
  const [dismissedTrustNotice, setDismissedTrustNotice] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void getUserTrustStatus().then((res) => {
      if (!active || !res) return;
      setTrustStatus(res.trust);
      setStarterQuota(res.quota);
    });
    return () => {
      active = false;
    };
  }, [user?.id, appState]);
  const browserNotifiedDayRef = useRef<string | null>(null);

  const userFirstName = useMemo(() => {
    const meta = (user?.user_metadata || {}) as Record<string, unknown>;
    const raw = (typeof meta.full_name === 'string' && meta.full_name) ||
      (typeof meta.name === 'string' && meta.name) ||
      (typeof meta.first_name === 'string' && meta.first_name) ||
      '';
    return raw.trim().split(/\s+/)[0] || undefined;
  }, [user]);

  // Load persisted daily reminder preferences after login and trigger onboarding if incomplete
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const loadPreferences = async () => {
      const token = await getAuthToken().catch(() => null);
      const loaded = await fetchStudyReminder(user.id, token);
      if (cancelled) return;
      setReminderPrefs(loaded);
      if (!loaded || !loaded.onboardingCompleted) {
        setIsEditingReminder(false);
        setIsWelcomeOnlyOnboarding(false);
        setShowReminderOnboarding(true);
      } else if (!hasSeenWelcomeOnboardingV2(user.id)) {
        setIsEditingReminder(false);
        setIsWelcomeOnlyOnboarding(true);
        setShowReminderOnboarding(true);
      } else {
        setShowReminderOnboarding(false);
      }
    };

    void loadPreferences();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Check once per minute if the user's scheduled daily reminder window is open
  useEffect(() => {
    if (!user?.id || !reminderPrefs) {
      setShowReminderBanner(false);
      return;
    }

    const evaluateReminder = () => {
      const now = new Date();
      const due = isStudyReminderDueNow(reminderPrefs, user.id, now);
      setShowReminderBanner(due);

      if (due && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        const todayKey = now.toISOString().slice(0, 10);
        if (browserNotifiedDayRef.current !== todayKey) {
          browserNotifiedDayRef.current = todayKey;
          const copy = getDailyReminderMessage(reminderPrefs.reminderTime, userFirstName, now);
          try {
            new Notification(copy.heading, { body: copy.body });
          } catch {
            // Ignore restricted browser notification contexts
          }
        }
      }
    };

    evaluateReminder();
    const interval = window.setInterval(evaluateReminder, 60_000);
    return () => window.clearInterval(interval);
  }, [reminderPrefs, user?.id, userFirstName]);

  const handleSaveStudyReminder = useCallback(async (prefs: StudyReminderPreferences) => {
    if (!user?.id) return;
    markWelcomeOnboardingV2Seen(user.id);
    const token = await getAuthToken().catch(() => null);
    const saved = await saveStudyReminder(user.id, prefs, token);
    setReminderPrefs(saved);
    setShowReminderOnboarding(false);
    setIsEditingReminder(false);
    setIsWelcomeOnlyOnboarding(false);
  }, [user?.id]);

  const handleSkipStudyReminder = useCallback(async () => {
    if (!user?.id) {
      setShowReminderOnboarding(false);
      return;
    }
    markWelcomeOnboardingV2Seen(user.id);
    if (!isEditingReminder && !isWelcomeOnlyOnboarding) {
      const token = await getAuthToken().catch(() => null);
      const skipped = await saveStudyReminder(
        user.id,
        {
          enabled: false,
          reminderTime: reminderPrefs?.reminderTime || '19:00',
          timezone: reminderPrefs?.timezone || getDefaultTimezone(),
          daysOfWeek: reminderPrefs?.daysOfWeek || [0, 1, 2, 3, 4, 5, 6],
          emailEnabled: false,
          onboardingCompleted: true,
        },
        token
      );
      setReminderPrefs(skipped);
    }
    setShowReminderOnboarding(false);
    setIsEditingReminder(false);
    setIsWelcomeOnlyOnboarding(false);
  }, [isEditingReminder, isWelcomeOnlyOnboarding, reminderPrefs, user?.id]);

  const handleDismissReminderBanner = useCallback(() => {
    if (user?.id) {
      markReminderDismissedToday(user.id);
    }
    setShowReminderBanner(false);
  }, [user?.id]);

  const activeReminderCopy = useMemo(
    () =>
      reminderPrefs
        ? getDailyReminderMessage(reminderPrefs.reminderTime, userFirstName)
        : null,
    [reminderPrefs, userFirstName]
  );

  // Reload account-scoped exam history and active exam draft whenever the authenticated subject changes
  useEffect(() => {
    try {
      const savedHistory = localStorage.getItem(historyStorageKey);
      setExamHistory(savedHistory ? JSON.parse(savedHistory) : []);
    } catch {
      setExamHistory([]);
    }
  }, [historyStorageKey]);

  useEffect(() => {
    if (lastLoadedAccountIdRef.current === user?.id) return;
    lastLoadedAccountIdRef.current = user?.id;

    const saved = user?.id ? loadActiveExam(user.id) : null;
    if (saved) {
      setRestoredExamSession(saved);
      setQuestions(saved.questions);
      setExamConfig(saved.config);
      setCurrentResult(null);
      setAppState('exam');
    } else {
      setRestoredExamSession(null);
      setQuestions([]);
      setExamConfig(null);
      setCurrentResult(null);
      setAppState('setup');
    }
  }, [user?.id]);

  const handleExamStart = useCallback((qs: Question[], config: ExamConfig) => {
    const now = Date.now();
    const totalTimeSeconds = getExamDurationSeconds(config.intensity, qs.length);
    const examSessionId = qs[0]?.examId || `session-${now}`;

    if (user?.id && qs.length > 0) {
      const initialDraft: PersistedActiveExam = {
        version: 1,
        userId: user.id,
        examSessionId,
        questions: qs,
        config,
        userAnswers: Array(qs.length).fill(''),
        currentQuestionIndex: 0,
        totalTimeSeconds,
        startedAt: now,
        endsAt: now + totalTimeSeconds * 1000,
        timeLeft: totalTimeSeconds,
        proctoringActive: Boolean(config.proctoringEnabled),
        savedAt: now,
      };
      saveActiveExam(initialDraft);
      setRestoredExamSession(null);
    }

    setQuestions(qs);
    setExamConfig(config);
    setAppState('exam');
  }, [user?.id]);

  useEffect(() => {
    try {
      localStorage.setItem(historyStorageKey, JSON.stringify(examHistory));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [examHistory, historyStorageKey]);

  const handleExamFinish = useCallback((result: ExamResult) => {
    const maxScore = result.evaluations.reduce(
      (sum, e) => sum + (typeof e.maxScore === 'number' && e.maxScore > 0 ? e.maxScore : 10),
      0
    );
    const totalScore = result.evaluations.reduce((sum, e) => sum + (e.score || 0), 0);
    const computedScore = typeof result.score === 'number'
      ? result.score
      : (maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0);

    const completedResult: ExamResult = {
      ...result,
      score: computedScore,
      totalQuestions: result.totalQuestions ?? result.questions.length,
      date: result.date || new Date().toISOString(),
    };

    clearActiveExam(user?.id);
    setRestoredExamSession(null);
    setCurrentResult(completedResult);
    setExamHistory(prev => [completedResult, ...prev.slice(0, 49)]);
    setResultsOriginView('studio');
    setAppState('results');
  }, [user?.id]);

  const handleViewHistoryResult = (result: ExamResult) => {
    setCurrentResult(result);
    setResultsOriginView('history');
    setAppState('results');
  };

  const handleResultsNavigate = useCallback((targetView: DashboardView, finalResult: ExamResult) => {
    setExamHistory(prev => {
      const alreadyRecorded = finalResult.date && prev.some(item => item.date === finalResult.date);
      if (alreadyRecorded) return prev;
      const resultWithDate = { ...finalResult, date: finalResult.date || new Date().toISOString() };
      return [resultWithDate, ...prev.slice(0, 49)];
    });

    setQuestions([]);
    setExamConfig(null);
    setCurrentResult(null);
    setDashboardView(targetView);
    setAppState('setup');
  }, []);

  const handleRestart = useCallback((finalResult: ExamResult) => {
    handleResultsNavigate('studio', finalResult);
  }, [handleResultsNavigate]);

  const handleExitExam = useCallback(() => {
    clearActiveExam(user?.id);
    setRestoredExamSession(null);
    setQuestions([]);
    setExamConfig(null);
    setAppState('setup');
  }, [user?.id]);

  const handleClearHistory = useCallback(() => {
    if (window.confirm('Are you sure you want to clear all exam history? This action cannot be undone.')) {
      setExamHistory([]);
    }
  }, []);

  const handleOpenProfileSettings = useCallback(() => {
    setShowProfileSettingsModal(true);
  }, []);

  const activeStreak = useMemo(
    () => computeActiveStudyStreak(examHistory, loadUploadedFiles(user?.id)),
    [examHistory, showProfileSettingsModal, user?.id]
  );

  const handleNavigateToAnalytics = useCallback(() => {
    setShowProfileSettingsModal(false);
    setAppState('setup');
    setDashboardView('analytics');
  }, []);

  if (appState === 'exam' && examConfig) {
    return (
      <div className="min-h-screen bg-base text-text-1">
        <ExamScreen
          userId={user?.id}
          initialSession={restoredExamSession}
          questions={questions}
          config={examConfig}
          onFinish={handleExamFinish}
          onExit={handleExitExam}
        />
      </div>
    );
  }

  if (appState === 'results' && currentResult) {
    return (
      <div className="min-h-screen bg-base text-text-1">
        <ResultsScreen
          result={currentResult}
          onRestart={handleRestart}
          onNavigate={handleResultsNavigate}
          returnView={resultsOriginView}
        />
      </div>
    );
  }

  return (
    <>
      {showReminderOnboarding && (
        <DailyReminderOnboardingModal
          firstName={userFirstName}
          initialPreferences={reminderPrefs}
          trustStatus={trustStatus}
          starterRemaining={starterQuota?.remaining ?? null}
          starterLimit={starterQuota?.limit ?? null}
          isEditing={isEditingReminder}
          welcomeOnly={isWelcomeOnlyOnboarding}
          onSave={handleSaveStudyReminder}
          onSkip={handleSkipStudyReminder}
          onOpenMarketplace={() => setDashboardView('marketplace')}
        />
      )}
      {showInfoModal && <InfoModal onClose={() => setShowInfoModal(false)} />}
      {showProfileSettingsModal && (
        <ProfileSettingsModal
          user={user}
          onClose={() => setShowProfileSettingsModal(false)}
          onAvatarUpdate={onAvatarUpdate}
          onDisplayNameUpdate={updateDisplayName}
          streakDays={activeStreak}
          onNavigateToAnalytics={handleNavigateToAnalytics}
        />
      )}
      <DashboardLayout
        user={user}
        history={examHistory}
        activeView={dashboardView}
        onSelectView={setDashboardView}
        onExamStart={handleExamStart}
        onViewResult={handleViewHistoryResult}
        onClearHistory={handleClearHistory}
        onLogout={onLogout}
        onOpenProfileSettings={handleOpenProfileSettings}
        onOpenInfoModal={() => setShowInfoModal(true)}
      />
      {showReminderBanner && activeReminderCopy && !showReminderOnboarding && (
        <div
          role="status"
          data-testid="daily-reminder-banner"
          className="fixed bottom-4 right-4 z-40 max-w-sm rounded-none border border-border bg-surface-1/95 backdrop-blur-md p-4 shadow-xl text-text-1"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-none border border-border bg-surface-2 text-text-1">
              <Bell className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-text-1">{activeReminderCopy.heading}</p>
                <button
                  type="button"
                  onClick={handleDismissReminderBanner}
                  aria-label="Dismiss daily reminder"
                  className="inline-flex size-7 items-center justify-center rounded-none border border-transparent text-text-3 hover:border-border hover:bg-surface-2 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-1 text-xs text-text-2 leading-relaxed">
                {activeReminderCopy.body}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDashboardView('studio');
                    handleDismissReminderBanner();
                  }}
                  className="inline-flex h-8 items-center rounded-none border border-primary bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {activeReminderCopy.ctaLabel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingReminder(true);
                    setShowReminderOnboarding(true);
                  }}
                  className="inline-flex h-8 items-center rounded-none border border-border bg-surface-2 px-3 text-xs font-medium text-text-2 hover:text-text-1 hover:border-foreground/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Change time
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {!showReminderOnboarding &&
        !showReminderBanner &&
        !dismissedTrustNotice &&
        starterQuota &&
        !starterQuota.isUnlimited &&
        (starterQuota.remaining === 0 ||
          trustStatus?.isDisposableBlocked ||
          (trustStatus?.phoneVerificationRequired && !trustStatus.phoneVerified)) && (
          <div
            role="status"
            data-testid="account-trust-notification-popup"
            className="fixed bottom-4 right-4 z-40 max-w-sm rounded-none border border-border bg-surface-1/95 backdrop-blur-md p-4 shadow-xl text-text-1"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-none border border-border bg-surface-2 text-text-1">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-text-1">
                    {trustStatus?.isDisposableBlocked
                      ? 'Permanent email required'
                      : trustStatus?.phoneVerificationRequired && !trustStatus.phoneVerified
                        ? 'Verify your phone number'
                        : 'Free starter AI exams complete'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDismissedTrustNotice(true)}
                    aria-label="Dismiss notice"
                    className="inline-flex size-7 items-center justify-center rounded-none border border-transparent text-text-3 hover:border-border hover:bg-surface-2 hover:text-text-1 transition-colors"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-text-2 leading-relaxed">
                  {trustStatus?.isDisposableBlocked
                    ? 'Temporary email domains cannot generate new AI exams. You can still practice unlimited community exams.'
                    : trustStatus?.phoneVerificationRequired && !trustStatus.phoneVerified
                      ? 'Verify your phone number in Account Settings to unlock AI generation, or jump into the Exam Marketplace.'
                      : `You have used all ${starterQuota.limit} starter AI exams. Keep practicing for free in the Community Exam Marketplace with zero AI cost.`}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDashboardView('marketplace');
                      setDismissedTrustNotice(true);
                    }}
                    className="inline-flex h-8 items-center rounded-none border border-primary bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                  >
                    Open Exam Marketplace
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
    </>
  );
};

export default MainApp;
