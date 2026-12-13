import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProctorMonitor } from './ProctorMonitor';
import type { FaceVisionEngine } from '../services/faceVisionEngine';

const stopTrackMock = vi.fn();

function mockGetUserMedia(shouldReject = false) {
  stopTrackMock.mockReset();
  const fakeStream = {
    getTracks: () => [{ stop: stopTrackMock }],
  } as unknown as MediaStream;

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: shouldReject
        ? vi.fn().mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'))
        : vi.fn().mockResolvedValue(fakeStream),
    },
  });
}

function makeDescriptor(value: number): number[] {
  return Array.from({ length: 128 }, () => value);
}

describe('ProctorMonitor seam', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('analyzes periodic frames via injected FaceVisionEngine and logs face mismatch violations', async () => {
    vi.useFakeTimers();
    mockGetUserMedia(false);

    const logViolation = vi.fn().mockResolvedValue(undefined);
    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor: makeDescriptor(-0.8),
        headYaw: 0,
      }),
    };

    render(
      <ProctorMonitor
        examSessionId="exam-55"
        enrolledDescriptor={makeDescriptor(0.25)}
        initialEnabled={true}
        captureIntervalMs={1000}
        visionEngine={fakeVision}
        onLogViolation={logViolation}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(1050);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(logViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        examSessionId: 'exam-55',
        violationType: 'FACE_MISMATCH',
        severity: 'high',
      })
    );
    expect(
      screen.getAllByText(/Live face does not match enrolled profile/i).length
    ).toBeGreaterThan(0);
  });

  it('records browser tab switch violations while enabled', async () => {
    mockGetUserMedia(false);
    const logViolation = vi.fn().mockResolvedValue(undefined);
    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor: makeDescriptor(0.25),
        headYaw: 0,
      }),
    };

    render(
      <ProctorMonitor
        examSessionId="exam-56"
        enrolledDescriptor={makeDescriptor(0.25)}
        initialEnabled={true}
        visionEngine={fakeVision}
        onLogViolation={logViolation}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(logViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        examSessionId: 'exam-56',
        violationType: 'TAB_SWITCH',
      })
    );

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('allows the student to turn proctoring OFF and back ON cleanly, stopping camera tracks when OFF', async () => {
    mockGetUserMedia(false);
    const logViolation = vi.fn().mockResolvedValue(undefined);
    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor: makeDescriptor(0.25),
        headYaw: 0,
      }),
    };

    render(
      <ProctorMonitor
        examSessionId="exam-57"
        enrolledDescriptor={makeDescriptor(0.25)}
        initialEnabled={true}
        visionEngine={fakeVision}
        onLogViolation={logViolation}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const toggleBtn = screen.getByRole('button', { name: /Turn proctoring off/i });
    await act(async () => {
      fireEvent.click(toggleBtn);
      await Promise.resolve();
    });

    expect(stopTrackMock).toHaveBeenCalled();
    expect(logViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        examSessionId: 'exam-57',
        violationType: 'PROCTORING_DISABLED',
      })
    );
    expect(screen.getByRole('button', { name: /Turn proctoring on/i })).toBeInTheDocument();

    // Turning back ON re-enables monitoring
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Turn proctoring on/i }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: /Turn proctoring off/i })).toBeInTheDocument();
  });

  it('degrades gracefully when camera permission is denied without blocking the exam', async () => {
    mockGetUserMedia(true);
    const logViolation = vi.fn().mockResolvedValue(undefined);
    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({ faceCount: 0, descriptor: null, headYaw: 0 }),
    };

    render(
      <ProctorMonitor
        examSessionId="exam-58"
        enrolledDescriptor={null}
        initialEnabled={true}
        visionEngine={fakeVision}
        onLogViolation={logViolation}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText(/Camera unavailable/i)).toBeInTheDocument();
  });

  it('records WINDOW_BLUR and FULLSCREEN_EXIT violations while proctoring is enabled', async () => {
    mockGetUserMedia(false);
    const logViolation = vi.fn().mockResolvedValue(undefined);
    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor: makeDescriptor(0.25),
        headYaw: 0,
      }),
    };

    render(
      <ProctorMonitor
        examSessionId="exam-59"
        enrolledDescriptor={makeDescriptor(0.25)}
        initialEnabled={true}
        visionEngine={fakeVision}
        onLogViolation={logViolation}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Window loses focus -> WINDOW_BLUR
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      await Promise.resolve();
    });

    expect(logViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        examSessionId: 'exam-59',
        violationType: 'WINDOW_BLUR',
      })
    );

    // Enter then exit fullscreen -> FULLSCREEN_EXIT
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    });
    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'));
      await Promise.resolve();
    });

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: null,
    });
    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'));
      await Promise.resolve();
    });

    expect(logViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        examSessionId: 'exam-59',
        violationType: 'FULLSCREEN_EXIT',
      })
    );
  });
});
