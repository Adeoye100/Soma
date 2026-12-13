import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FaceEnrollmentModal } from './FaceEnrollmentModal';
import ResultsScreen from '../ResultsScreen';
import ProfileSettingsModal from '../ProfileSettingsModal';
import Page3History from '../dashboard/Page3History';
import LandingFooter from '../landing/LandingFooter';
import type { FaceVisionEngine } from '../../services/faceVisionEngine';
import { Difficulty, ExamResult, ExamType, TimeIntensity } from '../../types';
import { proctorApi } from '../../services/proctorApi';

function makeDescriptor(value = 0.3): number[] {
  return Array.from({ length: 128 }, () => value);
}

function mockCamera() {
  const stop = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [{ stop }],
      }),
    },
  });
  return stop;
}

describe('Seam 4: Proctoring end-to-end user flows', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('requires explicit consent in FaceEnrollmentModal, enrolls a local 128-d descriptor, and lets user continue without proctoring', async () => {
    mockCamera();
    const descriptor = makeDescriptor(0.4);
    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor,
        headYaw: 0.02,
      }),
    };
    const onEnroll = vi.fn().mockResolvedValue({
      enrolled: true,
      descriptor,
      consentAcceptedAt: '2026-12-13T19:00:00.000Z',
      updatedAt: '2026-12-13T19:00:00.000Z',
    });
    const onSuccess = vi.fn();
    const onContinueWithout = vi.fn();

    render(
      <FaceEnrollmentModal
        visionEngine={fakeVision}
        onEnroll={onEnroll}
        onSuccess={onSuccess}
        onContinueWithoutProctoring={onContinueWithout}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const enrollBtn = screen.getByRole('button', { name: /Capture and enroll face/i });
    expect(enrollBtn).toBeDisabled();

    const consentCheckbox = screen.getByRole('checkbox', { name: /consent/i });
    fireEvent.click(consentCheckbox);
    expect(enrollBtn).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(enrollBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onEnroll).toHaveBeenCalledWith(descriptor, true);
    expect(onSuccess).toHaveBeenCalledWith(descriptor);

    fireEvent.click(screen.getByRole('button', { name: /Continue without proctoring/i }));
    expect(onContinueWithout).toHaveBeenCalled();
  });

  it('displays Exam Integrity Summary on ResultsScreen when a proctored exam finishes', () => {
    const proctoredResult: ExamResult = {
      questions: [
        {
          id: 'q1',
          question: 'What is TCP?',
          options: ['Transmission Control Protocol', 'UDP'],
          correctAnswer: 'Transmission Control Protocol',
          topic: 'Networking',
        },
      ],
      userAnswers: ['Transmission Control Protocol'],
      evaluations: [
        {
          score: 10,
          feedback: 'Correct.',
          isCorrect: true,
          topic: 'Networking',
        },
      ],
      timeTaken: 60,
      score: 100,
      totalQuestions: 1,
      config: {
        title: 'Networking Quiz',
        topics: 'Networking',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 1,
        proctoringEnabled: true,
      },
      proctoringSummary: {
        examSessionId: 'exam-99',
        integrityScore: 72,
        totalViolations: 2,
        highSeverityCount: 1,
        flagged: true,
        proctoringDisabledMidSession: false,
        violations: [
          {
            id: 'v1',
            examSessionId: 'exam-99',
            violationType: 'TAB_SWITCH',
            severity: 'medium',
            reason: 'Switched browser tab during exam',
            faceCount: 1,
            durationSeconds: 4,
            occurredAt: '2026-12-13T19:00:00.000Z',
          },
          {
            id: 'v2',
            examSessionId: 'exam-99',
            violationType: 'MULTIPLE_FACES',
            severity: 'high',
            reason: '2 faces detected in camera frame',
            faceCount: 2,
            durationSeconds: 5,
            occurredAt: '2026-12-13T19:01:00.000Z',
          },
        ],
      },
    };

    render(<ResultsScreen result={proctoredResult} onRestart={vi.fn()} />);

    expect(screen.getByTestId('exam-integrity-summary')).toBeInTheDocument();
    expect(screen.getByText(/72%/)).toBeInTheDocument();
    expect(screen.getByText(/Flagged/i)).toBeInTheDocument();
    expect(screen.getByText(/2 faces detected in camera frame/i)).toBeInTheDocument();
  });

  it('lets the user toggle Proctoring default and delete their stored face profile in ProfileSettingsModal', async () => {
    vi.spyOn(proctorApi, 'getProfile').mockResolvedValue({
      enrolled: true,
      descriptor: makeDescriptor(0.2),
      consentAcceptedAt: '2026-12-13T18:00:00.000Z',
      updatedAt: '2026-12-13T18:00:00.000Z',
    });
    const deleteSpy = vi.spyOn(proctorApi, 'deleteProfile').mockResolvedValue({ deleted: true });

    render(
      <ProfileSettingsModal
        user={{ id: 'user_settings_1', email: 'student@example.com', user_metadata: { full_name: 'Ada' } } as any}
        onClose={vi.fn()}
        onAvatarUpdate={vi.fn()}
        onDisplayNameUpdate={vi.fn().mockResolvedValue(undefined)}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const toggle = screen.getByRole('button', { name: /Proctored mode/i });
    fireEvent.click(toggle);
    expect(localStorage.getItem('soma_proctoring_enabled::user_settings_1')).toBe('true');

    const deleteBtn = screen.getByRole('button', { name: /Delete face profile/i });
    await act(async () => {
      fireEvent.click(deleteBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Face profile deleted/i)).toBeInTheDocument();
  });

  it('requires live head movement in FaceEnrollmentModal when liveness check is enabled', async () => {
    mockCamera();
    const descriptor = makeDescriptor(0.42);
    const analyzeFrame = vi
      .fn()
      // Step 1: straight-ahead capture
      .mockResolvedValueOnce({ faceCount: 1, descriptor, headYaw: 0.01 })
      // Step 2 (static photo attempt): no movement -> rejected
      .mockResolvedValueOnce({ faceCount: 1, descriptor, headYaw: 0.03 })
      // Step 3 (real user turns head slightly): yaw delta >= 0.14 -> accepted!
      .mockResolvedValueOnce({ faceCount: 1, descriptor, headYaw: 0.24 });

    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame,
    };
    const onEnroll = vi.fn().mockResolvedValue({
      enrolled: true,
      descriptor,
      consentAcceptedAt: '2026-12-13T20:00:00.000Z',
      updatedAt: '2026-12-13T20:00:00.000Z',
    });
    const onSuccess = vi.fn();

    render(
      <FaceEnrollmentModal
        requireLiveness={true}
        visionEngine={fakeVision}
        onEnroll={onEnroll}
        onSuccess={onSuccess}
        onContinueWithoutProctoring={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole('checkbox', { name: /consent/i }));

    // First capture captures baseline and asks for slight head turn
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Capture and enroll face/i }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onEnroll).not.toHaveBeenCalled();
    expect(screen.getByText(/turn your head slightly/i)).toBeInTheDocument();

    // Static photo check (insufficient movement) -> stays blocked
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm live movement/i }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onEnroll).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/movement/i);

    // Real head turn -> completes enrollment!
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm live movement/i }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onEnroll).toHaveBeenCalledWith(descriptor, true);
    expect(onSuccess).toHaveBeenCalledWith(descriptor);
  });

  it('displays proctoring integrity badge on proctored exam cards in Page3History', () => {
    const proctoredExam: ExamResult = {
      questions: [],
      userAnswers: [],
      evaluations: [],
      timeTaken: 120,
      score: 88,
      totalQuestions: 10,
      date: '2026-12-13T19:00:00.000Z',
      config: {
        title: 'Operating Systems',
        topics: 'Threads',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 10,
        proctoringEnabled: true,
      },
      proctoringSummary: {
        examSessionId: 'exam-hist-1',
        integrityScore: 72,
        totalViolations: 2,
        highSeverityCount: 1,
        flagged: true,
        proctoringDisabledMidSession: false,
        violations: [],
      },
    };

    render(
      <Page3History
        userId="user_hist_1"
        history={[proctoredExam]}
        onViewResult={vi.fn()}
        onClearHistory={vi.fn()}
        onStartNewExam={vi.fn()}
      />
    );

    expect(screen.getByText(/Integrity 72%/i)).toBeInTheDocument();
    expect(screen.getByText(/\[Flagged\]/i)).toBeInTheDocument();
  });

  it('discloses optional local face proctoring and right-to-delete in LandingFooter privacy policy modal', () => {
    render(
      <MemoryRouter>
        <LandingFooter onScrollToSection={vi.fn()} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Privacy policy/i }));
    expect(screen.getByText(/128-number/i)).toBeInTheDocument();
    expect(screen.getByText(/no webcam photos are uploaded/i)).toBeInTheDocument();
  });
});
