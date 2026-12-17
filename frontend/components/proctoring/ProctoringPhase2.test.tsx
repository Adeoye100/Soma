import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PreExamCheckModal from './PreExamCheckModal';
import VerifyCredentialPage from './VerifyCredentialPage';
import ProctorMonitor from '../ProctorMonitor';
import ResultsScreen from '../ResultsScreen';
import {
  classifyFrameObservation,
  estimateHeadPitch,
  type FaceVisionEngine,
} from '../../services/faceVisionEngine';
import { proctorApi } from '../../services/proctorApi';
import { Difficulty, ExamResult, ExamType, TimeIntensity } from '../../types';

function makeDescriptor(val = 0.25): number[] {
  return Array.from({ length: 128 }, () => val);
}

function mockCameraAndMic() {
  const stop = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [{ stop }],
        getAudioTracks: () => [{ stop }],
      }),
    },
  });
  return stop;
}

describe('Proctoring Phase 2 Features', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('PreExamCheckModal runs webcam, mic, network, and browser checks, registers ephemeral face, and captures photo', async () => {
    mockCameraAndMic();
    const descriptor = makeDescriptor(0.3);
    const fakeEngine: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor,
        headYaw: 0.01,
        headPitch: 0.02,
      }),
    };
    const onEnroll = vi.fn().mockResolvedValue({ enrolled: true });
    const onReady = vi.fn();

    render(
      <PreExamCheckModal
        visionEngine={fakeEngine}
        onEnroll={onEnroll}
        onNetworkProbe={vi.fn().mockResolvedValue(42)}
        onReady={onReady}
        onStartWithoutProctoring={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('check-network')).toHaveTextContent(/42 ms/i);
      expect(screen.getByTestId('check-webcam')).toHaveTextContent(/Webcam & local vision ready/i);
    });

    const registerBtn = screen.getByRole('button', { name: /Register Face & Capture Photo/i });
    expect(registerBtn).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(registerBtn);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onEnroll).toHaveBeenCalledWith(descriptor, true);

    const beginBtn = screen.getByTestId('begin-proctored-exam-btn');
    fireEvent.click(beginBtn);

    expect(onReady).toHaveBeenCalledWith(
      expect.objectContaining({
        descriptor,
        lockdownEnabled: true,
        ephemeralFaceAutoDelete: true,
        checks: expect.objectContaining({
          webcamVerified: true,
          networkVerified: true,
          faceVerified: true,
          ephemeralAutoDeleted: true,
        }),
      })
    );
  });

  it('AI Gaze Tracking detects downward pitch deviation via estimateHeadPitch and classifyFrameObservation', () => {
    const pitchDown = estimateHeadPitch({
      eyesMidY: 100,
      noseY: 165,
      jawBottomY: 200,
    });
    expect(pitchDown).toBeGreaterThan(0.36);

    const verdict = classifyFrameObservation(
      {
        faceCount: 1,
        descriptor: makeDescriptor(0.2),
        headYaw: 0.02,
        headPitch: pitchDown,
      },
      makeDescriptor(0.2)
    );
    expect(verdict.violationType).toBe('LOOKING_AWAY');
    expect(verdict.reason).toMatch(/downward/i);
  });

  it('Browser Lock-Down Mode blocks F12 DevTools shortcut and logs DEVTOOLS_SHORTCUT', async () => {
    mockCameraAndMic();
    const onLogViolation = vi.fn().mockResolvedValue({ logged: true });
    const fakeEngine: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({ faceCount: 1, descriptor: makeDescriptor(), headYaw: 0 }),
    };

    render(
      <ProctorMonitor
        examSessionId="lockdown-exam-1"
        enrolledDescriptor={makeDescriptor()}
        initialEnabled={true}
        lockdownEnabled={true}
        audioTrackingEnabled={false}
        visionEngine={fakeEngine}
        onLogViolation={onLogViolation}
      />
    );

    await act(async () => {
      fireEvent.keyDown(window, { key: 'F12' });
      await Promise.resolve();
    });

    expect(onLogViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        examSessionId: 'lockdown-exam-1',
        violationType: 'DEVTOOLS_SHORTCUT',
      })
    );
  });

  it('ResultsScreen mints a shareable verified badge + invite link and VerifyCredentialPage renders it publicly', async () => {
    const mockCredential = {
      shareId: 'cred_0123456789abcdef01234567',
      verified: true,
      badgeStatus: 'VERIFIED_PROCTORED' as const,
      examTitle: 'Operating Systems Quiz',
      subject: 'Operating Systems',
      scorePercentage: 95,
      integrityScore: 98,
      totalViolations: 0,
      flagged: false,
      candidateLabel: 'Ada L.',
      proctoringChecks: {
        webcamVerified: true,
        microphoneVerified: true,
        networkVerified: true,
        faceVerified: true,
        lockdownEnabled: true,
        gazeTrackingEnabled: true,
        audioTrackingEnabled: true,
        ephemeralAutoDeleted: true,
      },
      issuedAt: '2026-12-17T14:00:00.000Z',
      verifyPath: '/verify/cred_0123456789abcdef01234567',
      invitePath: '/login?invite=cred_0123456789abcdef01234567&topic=Operating+Systems',
      signatureDigest: 'abcdef1234567890',
    };

    vi.spyOn(proctorApi, 'issueCredential').mockResolvedValue(mockCredential);
    vi.spyOn(proctorApi, 'getPublicCredential').mockResolvedValue(mockCredential);

    const mockResult: ExamResult = {
      questions: [
        { id: 'q1', question: 'What is a semaphore?', options: ['Sync primitive', 'Disk'], correctAnswer: 'Sync primitive', topic: 'OS' },
      ],
      userAnswers: ['Sync primitive'],
      evaluations: [{ score: 10, feedback: 'Correct.', isCorrect: true, topic: 'OS' }],
      timeTaken: 45,
      score: 100,
      totalQuestions: 1,
      config: {
        title: 'Operating Systems Quiz',
        topics: 'Operating Systems',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 1,
        proctoringEnabled: true,
      },
      proctoringSummary: {
        examSessionId: 'exam-os-1',
        integrityScore: 98,
        totalViolations: 0,
        highSeverityCount: 0,
        flagged: false,
        proctoringDisabledMidSession: false,
        violations: [],
      },
      proctoringChecks: mockCredential.proctoringChecks,
    };

    render(<ResultsScreen result={mockResult} onRestart={vi.fn()} />);

    expect(screen.getByText(/\[Face Data Auto-Deleted\]/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('share-credibility-badge-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('shared-credential-panel')).toHaveTextContent(mockCredential.verifyPath);
      expect(screen.getByTestId('shared-credential-panel')).toHaveTextContent(mockCredential.invitePath);
    });

    cleanup();

    render(
      <MemoryRouter initialEntries={[mockCredential.verifyPath]}>
        <Routes>
          <Route path="/verify/:shareId" element={<VerifyCredentialPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('verified-credential-card')).toHaveTextContent('Operating Systems Quiz');
      expect(screen.getByTestId('verified-credential-card')).toHaveTextContent('[VERIFIED PROCTORED ATTEMPT]');
      expect(screen.getByRole('button', { name: /Take Practice Exam/i })).toBeInTheDocument();
    });
  });
});
