import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FaceVerifyGateModal } from './FaceVerifyGateModal';
import type { FaceVisionEngine } from '../../services/faceVisionEngine';

function constantVector(value: number): number[] {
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

describe('FaceVerifyGateModal seam', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('unlocks the exam when the live face matches the enrolled 128-d descriptor', async () => {
    const stopTrack = mockCamera();
    const enrolled = constantVector(0.35);
    const onVerified = vi.fn();

    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor: constantVector(0.36),
        headYaw: 0.02,
      }),
    };

    render(
      <FaceVerifyGateModal
        enrolledDescriptor={enrolled}
        visionEngine={fakeVision}
        onVerified={onVerified}
        onStartWithoutProctoring={vi.fn()}
        onReEnroll={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Verify and start exam/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(stopTrack).toHaveBeenCalled();
  });

  it('blocks exam launch on face mismatch and lets the student re-enroll or turn proctoring off', async () => {
    mockCamera();
    const enrolled = constantVector(0.35);
    const onVerified = vi.fn();
    const onStartWithout = vi.fn();
    const onReEnroll = vi.fn();

    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 1,
        descriptor: constantVector(-0.75),
        headYaw: 0.01,
      }),
    };

    render(
      <FaceVerifyGateModal
        enrolledDescriptor={enrolled}
        visionEngine={fakeVision}
        onVerified={onVerified}
        onStartWithoutProctoring={onStartWithout}
        onReEnroll={onReEnroll}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Verify and start exam/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onVerified).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/did not match/i);

    fireEvent.click(screen.getByRole('button', { name: /Re-enroll face/i }));
    expect(onReEnroll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Turn proctoring off and start/i }));
    expect(onStartWithout).toHaveBeenCalledTimes(1);
  });

  it('rejects frames with multiple faces during pre-exam identity check', async () => {
    mockCamera();
    const onVerified = vi.fn();

    const fakeVision: FaceVisionEngine = {
      loadModels: vi.fn().mockResolvedValue(undefined),
      analyzeFrame: vi.fn().mockResolvedValue({
        faceCount: 2,
        descriptor: constantVector(0.35),
        headYaw: 0,
      }),
    };

    render(
      <FaceVerifyGateModal
        enrolledDescriptor={constantVector(0.35)}
        visionEngine={fakeVision}
        onVerified={onVerified}
        onStartWithoutProctoring={vi.fn()}
        onReEnroll={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Verify and start exam/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onVerified).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/Only one person/i);
  });
});
