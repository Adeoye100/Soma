import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExamScreen from './ExamScreen';
import MainApp from './MainApp';
import { Difficulty, ExamConfig, ExamType, Question, TimeIntensity } from '../types';
import {
  ACTIVE_EXAM_MAX_AGE_MS,
  PersistedActiveExam,
  clearActiveExam,
  getActiveExamStorageKey,
  loadActiveExam,
  saveActiveExam,
} from '../utils/activeExamStore';

const mockEvaluateExam = vi.fn();

vi.mock('../services/geminiService', () => ({
  evaluateExam: (...args: any[]) => mockEvaluateExam(...args),
}));

vi.mock('../services/pinnedQuestions', () => ({
  syncPinnedQuestionAnswers: vi.fn(),
}));

vi.mock('./QuestionPinButton', () => ({
  default: () => <button type="button">Pin</button>,
}));

vi.mock('./ProctorMonitor', () => ({
  default: () => <div data-testid="proctor-monitor" />,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    updateDisplayName: vi.fn(),
  }),
}));

vi.mock('../services/studyReminders', () => ({
  fetchStudyReminder: vi.fn(async () => ({
    enabled: false,
    reminderTime: '19:00',
    timezone: 'UTC',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    emailEnabled: false,
    onboardingCompleted: true,
  })),
  getDefaultTimezone: () => 'UTC',
  isStudyReminderDueNow: () => false,
  markReminderDismissedToday: vi.fn(),
  readCachedStudyReminder: () => ({
    enabled: false,
    reminderTime: '19:00',
    timezone: 'UTC',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    emailEnabled: false,
    onboardingCompleted: true,
  }),
  saveStudyReminder: vi.fn(),
}));

vi.mock('../services/authToken', () => ({
  getAuthToken: vi.fn(async () => 'mock-token'),
}));

vi.mock('./dashboard/DashboardLayout', () => ({
  default: ({ onExamStart }: { onExamStart: (qs: Question[], cfg: ExamConfig) => void }) => (
    <div data-testid="dashboard-layout">
      <button
        type="button"
        onClick={() => onExamStart(SAMPLE_QUESTIONS, SAMPLE_CONFIG)}
      >
        Start Mock Exam
      </button>
    </div>
  ),
}));

vi.mock('./ResultsScreen', () => ({
  default: ({ result }: { result: { score: number } }) => (
    <div data-testid="results-screen">Score: {result.score}</div>
  ),
}));

const SAMPLE_CONFIG: ExamConfig = {
  title: 'CSC 301 Data Structures',
  topics: 'Arrays, Linked Lists',
  type: ExamType.OBJECTIVE,
  difficulty: Difficulty.INTERMEDIATE,
  intensity: TimeIntensity.MODERATE,
  numQuestions: 2,
  proctoringEnabled: false,
};

const SAMPLE_QUESTIONS: Question[] = [
  {
    id: 'q1',
    examId: 'exam-abc-123',
    question: 'What is the lookup time of an array by index?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
    correctAnswer: 'O(1)',
    topic: 'Arrays',
  },
  {
    id: 'q2',
    examId: 'exam-abc-123',
    question: 'Which structure uses LIFO ordering?',
    options: ['Queue', 'Stack', 'Graph', 'Heap'],
    correctAnswer: 'Stack',
    topic: 'Stacks',
  },
];

const MOCK_USER: any = {
  id: 'user_persist_1',
  email: 'student@example.com',
  user_metadata: { full_name: 'Ada Lovelace' },
};

describe('Active exam persistence across refreshes and mobile browser exits', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockEvaluateExam.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('scopes drafts per user, strips large snapshots on quota errors, and drops stale >24h drafts', () => {
    const now = Date.now();
    const draft: PersistedActiveExam = {
      version: 1,
      userId: 'user_a',
      examSessionId: 'exam-1',
      questions: SAMPLE_QUESTIONS,
      config: { ...SAMPLE_CONFIG, candidateSnapshotDataUrl: 'data:image/jpeg;base64,HUGE_PAYLOAD' },
      userAnswers: ['O(1)', ''],
      currentQuestionIndex: 1,
      totalTimeSeconds: 180,
      startedAt: now - 30_000,
      endsAt: now + 150_000,
      timeLeft: 150,
      proctoringActive: false,
      savedAt: now,
    };

    // Simulate first localStorage.setItem failing with QuotaExceededError, second succeeding
    let attempts = 0;
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      k: string,
      v: string
    ) {
      attempts += 1;
      if (attempts <= 2 && v.includes('HUGE_PAYLOAD')) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return realSetItem.call(this, k, v);
    });

    expect(saveActiveExam(draft)).toBe(true);
    expect(loadActiveExam('user_b', now)).toBeNull();

    const loaded = loadActiveExam('user_a', now);
    expect(loaded).not.toBeNull();
    expect(loaded?.userAnswers).toEqual(['O(1)', '']);
    expect(loaded?.currentQuestionIndex).toBe(1);
    expect(loaded?.config.candidateSnapshotDataUrl).toBeNull();

    // Stale > 24h draft is discarded automatically
    const staleLoaded = loadActiveExam('user_a', now + ACTIVE_EXAM_MAX_AGE_MS + 1000);
    expect(staleLoaded).toBeNull();
    expect(localStorage.getItem(getActiveExamStorageKey('user_a'))).toBeNull();
  });

  it('restores an active exam with exact question position and answers after MainApp remount (page refresh)', () => {
    const { unmount } = render(
      <MainApp user={MOCK_USER} onLogout={vi.fn()} onAvatarUpdate={vi.fn()} />
    );

    // Start exam from dashboard
    fireEvent.click(screen.getByText('Start Mock Exam'));
    expect(screen.getByText('Question 1 of 2')).toBeTruthy();

    // Select an answer on Question 1 and move to Question 2
    fireEvent.click(screen.getByLabelText('O(1)'));
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByText('Question 2 of 2')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Stack'));

    // Simulate mobile browser backgrounding / pagehide / full refresh
    fireEvent(window, new Event('pagehide'));
    unmount();

    // Remount MainApp (fresh page load after refresh or returning to mobile browser)
    render(<MainApp user={MOCK_USER} onLogout={vi.fn()} onAvatarUpdate={vi.fn()} />);

    // Should NOT return to dashboard — should restore straight into Question 2 of 2
    expect(screen.queryByTestId('dashboard-layout')).toBeNull();
    expect(screen.getByText('Question 2 of 2')).toBeTruthy();
    expect(screen.getByTestId('exam-restored-banner')).toBeTruthy();
    expect((screen.getByLabelText('Stack') as HTMLInputElement).checked).toBe(true);

    // Navigate back to Question 1 and confirm first answer was preserved too
    fireEvent.click(screen.getByRole('button', { name: /Previous/i }));
    expect((screen.getByLabelText('O(1)') as HTMLInputElement).checked).toBe(true);
  });

  it('clears the saved draft when the user finishes or explicitly exits the exam', async () => {
    mockEvaluateExam.mockResolvedValue([
      { score: 10, isCorrect: true, feedback: 'Correct', topic: 'Arrays', correctAnswer: 'O(1)' },
      { score: 10, isCorrect: true, feedback: 'Correct', topic: 'Stacks', correctAnswer: 'Stack' },
    ]);

    const { unmount } = render(
      <MainApp user={MOCK_USER} onLogout={vi.fn()} onAvatarUpdate={vi.fn()} />
    );

    fireEvent.click(screen.getByText('Start Mock Exam'));
    fireEvent.click(screen.getByLabelText('O(1)'));
    expect(loadActiveExam(MOCK_USER.id)).not.toBeNull();

    // Move to last question and submit
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    fireEvent.click(screen.getByLabelText('Stack'));
    fireEvent.click(screen.getByRole('button', { name: /Submit Exam/i }));

    await waitFor(() => {
      expect(screen.getByTestId('results-screen')).toBeTruthy();
    });
    expect(loadActiveExam(MOCK_USER.id)).toBeNull();

    // Refresh after finishing should land on dashboard, not back in the completed exam
    unmount();
    render(<MainApp user={MOCK_USER} onLogout={vi.fn()} onAvatarUpdate={vi.fn()} />);
    expect(screen.getByTestId('dashboard-layout')).toBeTruthy();

    // Also test explicit Exit confirmation clears storage
    fireEvent.click(screen.getByText('Start Mock Exam'));
    expect(loadActiveExam(MOCK_USER.id)).not.toBeNull();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: /Exit exam/i }));
    expect(loadActiveExam(MOCK_USER.id)).toBeNull();
  });

  it('preserves answers and shows a submit warning banner when timer expired while away on mobile', async () => {
    const now = Date.now();
    const expiredSession: PersistedActiveExam = {
      version: 1,
      userId: MOCK_USER.id,
      examSessionId: 'exam-abc-123',
      questions: SAMPLE_QUESTIONS,
      config: SAMPLE_CONFIG,
      userAnswers: ['O(1)', 'Stack'],
      currentQuestionIndex: 0,
      totalTimeSeconds: 180,
      startedAt: now - 600_000,
      endsAt: now - 420_000,
      timeLeft: 0,
      proctoringActive: false,
      savedAt: now - 500_000,
    };

    const onFinish = vi.fn();
    mockEvaluateExam.mockResolvedValue([
      { score: 10, isCorrect: true, feedback: 'Correct', topic: 'Arrays', correctAnswer: 'O(1)' },
      { score: 10, isCorrect: true, feedback: 'Correct', topic: 'Stacks', correctAnswer: 'Stack' },
    ]);

    render(
      <ExamScreen
        userId={MOCK_USER.id}
        initialSession={expiredSession}
        questions={SAMPLE_QUESTIONS}
        config={SAMPLE_CONFIG}
        onFinish={onFinish}
      />
    );

    // Timer shows 00:00, warning banner appears, answers remain intact, no premature auto-submit
    expect(screen.getByRole('timer').textContent).toBe('00:00');
    expect(screen.getByTestId('exam-expired-restore-banner')).toBeTruthy();
    expect((screen.getByLabelText('O(1)') as HTMLInputElement).checked).toBe(true);
    expect(mockEvaluateExam).not.toHaveBeenCalled();

    // User clicks Submit Exam from the warning banner and all preserved answers are evaluated
    fireEvent.click(screen.getByRole('button', { name: /Submit Exam/i }));
    await waitFor(() => {
      expect(mockEvaluateExam).toHaveBeenCalledWith(SAMPLE_QUESTIONS, ['O(1)', 'Stack'], 180);
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    clearActiveExam(MOCK_USER.id);
  });
});
