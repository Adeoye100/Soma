import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Globe,
  Lock,
  Mic,
  Monitor,
  RefreshCw,
  ShieldCheck,
  X,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import {
  FaceVisionEngine,
  createBrowserFaceVisionEngine,
} from '../../services/faceVisionEngine';
import {
  ProctoringChecksSummary,
  proctorApi,
} from '../../services/proctorApi';
import { apiUrl } from '../../utils/apiBase';
import { humanizeError } from '../../utils/errorMessages';

export type CheckState = 'checking' | 'pass' | 'warn' | 'fail';

export interface SystemCheckResult {
  webcam: { state: CheckState; detail: string };
  microphone: { state: CheckState; detail: string };
  network: { state: CheckState; detail: string; avgRttMs: number | null };
  browser: { state: CheckState; detail: string };
}

export interface PreExamReadyPayload {
  descriptor: number[];
  snapshotDataUrl: string | null;
  lockdownEnabled: boolean;
  audioTrackingEnabled: boolean;
  gazeTrackingEnabled: boolean;
  ephemeralFaceAutoDelete: boolean;
  checks: ProctoringChecksSummary;
}

export interface PreExamCheckModalProps {
  visionEngine?: FaceVisionEngine;
  onEnroll?: (descriptor: number[], consentAccepted: boolean) => Promise<unknown>;
  onNetworkProbe?: () => Promise<number>;
  onReady: (payload: PreExamReadyPayload) => void;
  onStartWithoutProctoring: () => void;
  onClose: () => void;
}

export function captureVideoSnapshot(video: HTMLVideoElement | null): string | null {
  if (!video) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    return dataUrl.startsWith('data:image/') ? dataUrl : null;
  } catch {
    return null;
  }
}

async function defaultNetworkProbe(): Promise<number> {
  const rtts: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    const start = performance.now();
    const res = await fetch(apiUrl('/api/health'), {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Health check returned ${res.status}`);
    }
    rtts.push(performance.now() - start);
  }
  return Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length);
}

const StatusIcon: React.FC<{ state: CheckState }> = ({ state }) => {
  if (state === 'pass') return <CheckCircle2 className="size-4 text-emerald-500 shrink-0" aria-hidden="true" />;
  if (state === 'warn') return <AlertTriangle className="size-4 text-amber-500 shrink-0" aria-hidden="true" />;
  if (state === 'fail') return <XCircle className="size-4 text-red-500 shrink-0" aria-hidden="true" />;
  return <RefreshCw className="size-4 text-text-3 animate-spin shrink-0" aria-hidden="true" />;
};

export const PreExamCheckModal: React.FC<PreExamCheckModalProps> = ({
  visionEngine,
  onEnroll,
  onNetworkProbe,
  onReady,
  onStartWithoutProctoring,
  onClose,
}) => {
  const engine = useMemo(
    () => visionEngine ?? createBrowserFaceVisionEngine(),
    [visionEngine]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [checks, setChecks] = useState<SystemCheckResult>({
    browser: { state: 'checking', detail: 'Checking browser APIs…' },
    network: { state: 'checking', detail: 'Testing connection stability…', avgRttMs: null },
    webcam: { state: 'checking', detail: 'Checking webcam access…' },
    microphone: { state: 'checking', detail: 'Checking microphone access…' },
  });

  const [consentAccepted, setConsentAccepted] = useState(true);
  const [ephemeralAutoDelete, setEphemeralAutoDelete] = useState(true);
  const [lockdownEnabled, setLockdownEnabled] = useState(true);
  const [audioTrackingEnabled, setAudioTrackingEnabled] = useState(true);
  const [gazeTrackingEnabled, setGazeTrackingEnabled] = useState(true);

  const [isRegistering, setIsRegistering] = useState(false);
  const [registeredDescriptor, setRegisteredDescriptor] = useState<number[] | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [faceError, setFaceError] = useState<string | null>(null);

  const stopHardware = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const runAutomatedChecks = useCallback(async () => {
    stopHardware();
    setFaceError(null);
    setChecks({
      browser: { state: 'checking', detail: 'Checking browser APIs…' },
      network: { state: 'checking', detail: 'Testing connection stability…', avgRttMs: null },
      webcam: { state: 'checking', detail: 'Checking webcam access…' },
      microphone: { state: 'checking', detail: 'Checking microphone access…' },
    });

    // 1. Browser Compatibility Check
    const hasMedia = Boolean(typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia);
    const hasFullscreen = Boolean(typeof document !== 'undefined' && document.documentElement?.requestFullscreen);
    const hasAudioCtx = Boolean(
      typeof window !== 'undefined' &&
        (window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)
    );
    if (hasMedia) {
      setChecks((prev) => ({
        ...prev,
        browser: {
          state: hasFullscreen && hasAudioCtx ? 'pass' : 'warn',
          detail:
            hasFullscreen && hasAudioCtx
              ? 'WebRTC, Audio & Fullscreen ready'
              : 'Camera ready (limited fullscreen or audio API)',
        },
      }));
    } else {
      setChecks((prev) => ({
        ...prev,
        browser: { state: 'fail', detail: 'Browser does not support camera capture' },
      }));
    }

    // 2. Network Stability Check
    const probeFn = onNetworkProbe ?? defaultNetworkProbe;
    void probeFn()
      .then((avgRttMs) => {
        if (avgRttMs <= 650) {
          setChecks((prev) => ({
            ...prev,
            network: { state: 'pass', detail: `Stable (${avgRttMs} ms avg)`, avgRttMs },
          }));
        } else {
          setChecks((prev) => ({
            ...prev,
            network: { state: 'warn', detail: `High latency (${avgRttMs} ms avg)`, avgRttMs },
          }));
        }
      })
      .catch(() => {
        setChecks((prev) => ({
          ...prev,
          network: {
            state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'fail' : 'warn',
            detail:
              typeof navigator !== 'undefined' && navigator.onLine === false
                ? 'Offline — reconnect to start'
                : 'Connection probe timed out (online)',
            avgRttMs: null,
          },
        }));
      });

    // 3. Webcam & 4. Microphone Check
    if (!hasMedia) {
      setChecks((prev) => ({
        ...prev,
        webcam: { state: 'fail', detail: 'Camera unavailable' },
        microphone: { state: 'warn', detail: 'Microphone unavailable' },
      }));
      return;
    }

    try {
      let stream: MediaStream;
      let micReady = false;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: true,
        });
        micReady = stream.getAudioTracks ? stream.getAudioTracks().length > 0 : true;
      } catch {
        // Fallback to video-only if microphone permission was declined
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: false,
        });
        micReady = false;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      await engine.loadModels();

      setChecks((prev) => ({
        ...prev,
        webcam: { state: 'pass', detail: 'Webcam & local vision ready' },
        microphone: micReady
          ? { state: 'pass', detail: 'Microphone active for audio tracking' }
          : { state: 'warn', detail: 'Microphone off (audio tracking optional)' },
      }));

      if (!micReady) {
        setAudioTrackingEnabled(false);
      }
    } catch (err) {
      setChecks((prev) => ({
        ...prev,
        webcam: { state: 'fail', detail: humanizeError(err, 'camera') },
        microphone: { state: 'warn', detail: 'Skipped (webcam unavailable)' },
      }));
    }
  }, [engine, onNetworkProbe, stopHardware]);

  useEffect(() => {
    void runAutomatedChecks();
    return () => {
      stopHardware();
    };
  }, [runAutomatedChecks, stopHardware]);

  const canRegisterFace =
    checks.webcam.state === 'pass' &&
    checks.browser.state !== 'fail' &&
    checks.network.state !== 'fail' &&
    consentAccepted &&
    !isRegistering;

  const handleCaptureAndRegister = async () => {
    if (!videoRef.current || !canRegisterFace) return;
    setIsRegistering(true);
    setFaceError(null);

    try {
      const obs = await engine.analyzeFrame(videoRef.current);
      if (obs.faceCount === 0 || !obs.descriptor || obs.descriptor.length !== 128) {
        setFaceError('No clear face detected. Center your face in good lighting and try again.');
        return;
      }
      if (obs.faceCount > 1) {
        setFaceError('Multiple faces detected. Ensure only you are in the frame.');
        return;
      }

      const snapshot = captureVideoSnapshot(videoRef.current);

      if (onEnroll) {
        await onEnroll(obs.descriptor, true);
      } else {
        await proctorApi.enrollProfile(obs.descriptor, true);
      }

      setRegisteredDescriptor(obs.descriptor);
      setCapturedPhoto(snapshot);
    } catch (err) {
      setFaceError(humanizeError(err, 'camera'));
    } finally {
      setIsRegistering(false);
    }
  };

  const handleBeginExam = () => {
    if (!registeredDescriptor) return;
    // Enter fullscreen inside the direct user click gesture when Browser Lock-Down Mode is active
    if (lockdownEnabled && typeof document !== 'undefined') {
      try {
        void document.documentElement.requestFullscreen?.()?.catch?.(() => {});
      } catch {
        // Ignore fullscreen denials in restricted environments
      }
    }
    stopHardware();
    onReady({
      descriptor: registeredDescriptor,
      snapshotDataUrl: capturedPhoto,
      lockdownEnabled,
      audioTrackingEnabled: audioTrackingEnabled && checks.microphone.state === 'pass',
      gazeTrackingEnabled,
      ephemeralFaceAutoDelete: ephemeralAutoDelete,
      checks: {
        webcamVerified: checks.webcam.state === 'pass',
        microphoneVerified: checks.microphone.state === 'pass',
        networkVerified: checks.network.state === 'pass' || checks.network.state === 'warn',
        faceVerified: true,
        lockdownEnabled,
        gazeTrackingEnabled,
        audioTrackingEnabled: audioTrackingEnabled && checks.microphone.state === 'pass',
        ephemeralAutoDeleted: ephemeralAutoDelete,
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e1e1c]/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pre-exam-check-title"
      data-testid="pre-exam-check-modal"
    >
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto border border-border bg-surface-1 p-5 sm:p-6 text-text-1 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="size-5 text-text-1 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="pre-exam-check-title" className="text-lg font-serif font-medium text-text-1">
                Pre-Exam System Check &amp; Ephemeral Verification
              </h2>
              <p className="text-xs text-text-2">
                Verified seconds before your exam timer begins. Face data auto-deletes when you finish.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopHardware();
              onClose();
            }}
            aria-label="Close pre-exam check"
            className="inline-flex size-8 items-center justify-center border border-border text-text-2 hover:bg-surface-2 hover:text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* 1. Automated Readiness Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex items-center gap-2.5 border border-border bg-surface-2/60 p-3" data-testid="check-webcam">
            <Camera className="size-4 text-text-2 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-text-1">Webcam</p>
              <p className="text-[11px] text-text-2 truncate">{checks.webcam.detail}</p>
            </div>
            <StatusIcon state={checks.webcam.state} />
          </div>

          <div className="flex items-center gap-2.5 border border-border bg-surface-2/60 p-3" data-testid="check-microphone">
            <Mic className="size-4 text-text-2 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-text-1">Microphone</p>
              <p className="text-[11px] text-text-2 truncate">{checks.microphone.detail}</p>
            </div>
            <StatusIcon state={checks.microphone.state} />
          </div>

          <div className="flex items-center gap-2.5 border border-border bg-surface-2/60 p-3" data-testid="check-network">
            <Globe className="size-4 text-text-2 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-text-1">Internet Stability</p>
              <p className="text-[11px] text-text-2 truncate">{checks.network.detail}</p>
            </div>
            <StatusIcon state={checks.network.state} />
          </div>

          <div className="flex items-center gap-2.5 border border-border bg-surface-2/60 p-3" data-testid="check-browser">
            <Monitor className="size-4 text-text-2 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-text-1">Browser Compatibility</p>
              <p className="text-[11px] text-text-2 truncate">{checks.browser.detail}</p>
            </div>
            <StatusIcon state={checks.browser.state} />
          </div>
        </div>

        {/* 2. Live Preview + Quick Photo Capture */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
          <div className="sm:col-span-2 relative aspect-video border border-border bg-[#1e1e1c] overflow-hidden">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
            {checks.webcam.state !== 'pass' && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#1e1e1c]/80 text-xs font-mono text-[#d8cbbc] px-4 text-center">
                {checks.webcam.detail}
              </div>
            )}
          </div>

          <div className="border border-border bg-surface-2/60 p-3 flex flex-col justify-between gap-2">
            <p className="text-[10px] font-mono uppercase tracking-wider text-text-3">
              Session Snapshot
            </p>
            {capturedPhoto ? (
              <img
                src={capturedPhoto}
                alt="Verified test-taker snapshot"
                data-testid="captured-candidate-photo"
                className="w-full aspect-video object-cover border border-border"
              />
            ) : (
              <div className="w-full aspect-video border border-dashed border-border bg-base/40 flex items-center justify-center text-[11px] font-mono text-text-3 text-center px-2">
                Captured on face registration
              </div>
            )}
            <p className="text-[10px] text-text-3 leading-snug">
              Kept locally for your session badge only. Never uploaded.
            </p>
          </div>
        </div>

        {/* 3. Proctoring Controls & Privacy Consent */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs border border-border bg-surface-2/40 p-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={lockdownEnabled}
              onChange={(e) => setLockdownEnabled(e.target.checked)}
              className="accent-primary"
            />
            <Lock className="size-3.5 text-text-2 shrink-0" aria-hidden="true" />
            <span>Browser Lock-Down Mode</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={ephemeralAutoDelete}
              onChange={(e) => setEphemeralAutoDelete(e.target.checked)}
              className="accent-primary"
            />
            <span>Auto-delete face data after exam</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={gazeTrackingEnabled}
              onChange={(e) => setGazeTrackingEnabled(e.target.checked)}
              className="accent-primary"
            />
            <span>AI Gaze Tracking (local)</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={audioTrackingEnabled}
              disabled={checks.microphone.state !== 'pass'}
              onChange={(e) => setAudioTrackingEnabled(e.target.checked)}
              className="accent-primary"
            />
            <span>AI Audio Tracking (local)</span>
          </label>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-text-2 cursor-pointer">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            className="mt-0.5 accent-primary"
          />
          <span>
            I consent to temporary in-browser face, gaze, and audio monitoring for this exam session.
            Only a numeric descriptor is registered and automatically deleted once the exam ends.
          </span>
        </label>

        {faceError && (
          <div className="p-2.5 border border-red-500/50 bg-red-950/30 text-xs text-red-300" role="alert">
            {faceError}
          </div>
        )}

        {/* 4. Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runAutomatedChecks()}
              className="inline-flex h-9 items-center gap-1.5 px-3 text-xs border border-border bg-surface-2 text-text-2 hover:text-text-1 hover:bg-surface-3 transition-colors"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Re-run checks</span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopHardware();
                onStartWithoutProctoring();
              }}
              className="inline-flex h-9 items-center px-3 text-xs border border-border bg-surface-2 text-text-2 hover:text-text-1 hover:bg-surface-3 transition-colors"
            >
              Start without proctoring
            </button>
          </div>

          <div className="flex items-center gap-2">
            {!registeredDescriptor ? (
              <button
                type="button"
                disabled={!canRegisterFace}
                onClick={() => void handleCaptureAndRegister()}
                className="inline-flex h-9 items-center gap-2 px-4 text-xs font-semibold border border-primary bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-45 transition-opacity"
              >
                <Camera className="size-3.5" aria-hidden="true" />
                <span>{isRegistering ? 'Registering…' : 'Register Face & Capture Photo'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBeginExam}
                data-testid="begin-proctored-exam-btn"
                className="inline-flex h-9 items-center gap-2 px-4 text-xs font-semibold border border-primary bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
              >
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                <span>Begin Proctored Exam</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default PreExamCheckModal;
