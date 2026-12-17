import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Eye,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import {
  LogViolationPayload,
  ProctoringSessionSummary,
  ProctoringViolationItem,
  ProctoringViolationType,
  ViolationSeverity,
  proctorApi,
} from '../services/proctorApi';
import {
  FaceVisionEngine,
  classifyFrameObservation,
  createBrowserFaceVisionEngine,
} from '../services/faceVisionEngine';
import { humanizeError } from '../utils/errorMessages';

export interface ProctorMonitorProps {
  examSessionId: string;
  enrolledDescriptor: number[] | null;
  initialEnabled?: boolean;
  lockdownEnabled?: boolean;
  audioTrackingEnabled?: boolean;
  gazeTrackingEnabled?: boolean;
  candidateSnapshotDataUrl?: string | null;
  initialViolations?: ProctoringViolationItem[];
  captureIntervalMs?: number;
  visionEngine?: FaceVisionEngine;
  onLogViolation?: (payload: LogViolationPayload) => Promise<unknown>;
  onSummaryChange?: (summary: ProctoringSessionSummary) => void;
  onEnabledChange?: (enabled: boolean) => void;
}

const PENALTY_MAP: Record<ProctoringViolationType, number> = {
  NO_FACE: 12,
  MULTIPLE_FACES: 20,
  FACE_MISMATCH: 20,
  LOOKING_AWAY: 6,
  AUDIO_ANOMALY: 8,
  DEVTOOLS_SHORTCUT: 10,
  TAB_SWITCH: 8,
  WINDOW_BLUR: 5,
  FULLSCREEN_EXIT: 10,
  COPY_PASTE: 12,
  PROCTORING_DISABLED: 15,
  CAMERA_UNAVAILABLE: 4,
};

function buildLocalSummary(
  examSessionId: string,
  violations: ProctoringViolationItem[]
): ProctoringSessionSummary {
  const penalty = violations.reduce((sum, v) => sum + (PENALTY_MAP[v.violationType] ?? 5), 0);
  const integrityScore = Math.max(0, Math.min(100, 100 - penalty));
  const highSeverityCount = violations.filter((v) => v.severity === 'high').length;
  const proctoringDisabledMidSession = violations.some(
    (v) => v.violationType === 'PROCTORING_DISABLED'
  );
  const flagged =
    integrityScore < 75 || highSeverityCount >= 3 || proctoringDisabledMidSession;

  return {
    examSessionId,
    integrityScore,
    totalViolations: violations.length,
    highSeverityCount,
    flagged,
    proctoringDisabledMidSession,
    violations,
  };
}

export const ProctorMonitor: React.FC<ProctorMonitorProps> = ({
  examSessionId,
  enrolledDescriptor,
  initialEnabled = true,
  lockdownEnabled = false,
  audioTrackingEnabled = false,
  gazeTrackingEnabled = true,
  candidateSnapshotDataUrl = null,
  initialViolations = [],
  captureIntervalMs = 4500,
  visionEngine,
  onLogViolation,
  onSummaryChange,
  onEnabledChange,
}) => {
  const engine = useMemo(
    () => visionEngine ?? createBrowserFaceVisionEngine(),
    [visionEngine]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioBarRef = useRef<HTMLDivElement | null>(null);
  const isAnalyzingRef = useRef(false);
  const lastLockdownEventRef = useRef<number>(0);
  const lastAudioViolationRef = useRef<number>(0);
  const wasFullscreenRef = useRef<boolean>(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  const [enabled, setEnabled] = useState<boolean>(initialEnabled);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [micActive, setMicActive] = useState<boolean>(false);
  const [lockdownBreached, setLockdownBreached] = useState<boolean>(false);
  const [status, setStatus] = useState<'normal' | 'warning' | 'malpractice' | 'paused'>(
    initialEnabled ? 'normal' : 'paused'
  );
  const [statusMessage, setStatusMessage] = useState<string>(
    initialEnabled ? 'Starting in-browser proctoring...' : 'Proctoring turned off'
  );
  const [violations, setViolations] = useState<ProctoringViolationItem[]>(() =>
    Array.isArray(initialViolations) ? initialViolations : []
  );
  const [cameraError, setCameraError] = useState<string | null>(null);

  const summary = useMemo(
    () => buildLocalSummary(examSessionId, violations),
    [examSessionId, violations]
  );

  useEffect(() => {
    onSummaryChange?.(summary);
  }, [summary, onSummaryChange]);

  const stopCameraTracks = useCallback(() => {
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
    setCameraReady(false);
    setMicActive(false);
  }, []);

  const recordViolation = useCallback(
    async (
      violationType: ProctoringViolationType,
      severity: ViolationSeverity,
      reason: string,
      faceCount = 0
    ) => {
      const item: ProctoringViolationItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        examSessionId,
        violationType,
        severity,
        reason,
        faceCount,
        durationSeconds: Math.round(captureIntervalMs / 1000),
        occurredAt: new Date().toISOString(),
      };

      setViolations((prev) => [...prev, item]);

      const payload: LogViolationPayload = {
        examSessionId,
        violationType,
        severity,
        reason,
        faceCount,
        durationSeconds: item.durationSeconds,
      };

      try {
        if (onLogViolation) {
          await onLogViolation(payload);
        } else {
          await proctorApi.logViolation(payload);
        }
      } catch {
        // Keep exam running even if backend telemetry is temporarily unreachable
      }
    },
    [captureIntervalMs, examSessionId, onLogViolation]
  );

  // Camera + model lifecycle tied strictly to `enabled`
  useEffect(() => {
    if (!enabled) {
      stopCameraTracks();
      setStatus('paused');
      setStatusMessage('Proctoring turned off');
      return;
    }

    let cancelled = false;

    const init = async () => {
      setCameraError(null);
      setStatus('normal');
      setStatusMessage('Loading local face verification...');

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera unavailable in this browser');
        }
        let stream: MediaStream;
        let hasAudio = false;
        if (audioTrackingEnabled) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
              audio: true,
            });
            hasAudio = stream.getAudioTracks ? stream.getAudioTracks().length > 0 : false;
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
              audio: false,
            });
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        await engine.loadModels();

        if (!cancelled) {
          setCameraReady(true);
          setMicActive(hasAudio);
          setStatus('normal');
          setStatusMessage('Face verified and monitoring active');
        }
      } catch (err) {
        if (cancelled) return;
        setCameraReady(false);
        setMicActive(false);
        setStatus('warning');
        setStatusMessage('Camera unavailable (browser integrity checks active)');
        setCameraError(humanizeError(err, 'camera'));
      }
    };

    void init();

    return () => {
      cancelled = true;
      stopCameraTracks();
    };
  }, [enabled, audioTrackingEnabled, engine, stopCameraTracks]);

  // Local AI Audio Tracking (Web Audio voice-band RMS energy detection, zero audio uploaded)
  useEffect(() => {
    if (!enabled || !audioTrackingEnabled || !micActive || !streamRef.current) return;
    const AudioCtxCtor =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtxCtor) return;

    let ctx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let sustainedFrames = 0;

    try {
      ctx = new AudioCtxCtor();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(streamRef.current);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
    } catch {
      return;
    }

    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const interval = window.setInterval(() => {
      if (!analyser || !ctx) return;
      analyser.getByteFrequencyData(freqData);
      // Sample human voice band (~300Hz to ~3400Hz)
      const binHz = ctx.sampleRate / analyser.fftSize;
      const startBin = Math.max(1, Math.floor(300 / binHz));
      const endBin = Math.min(freqData.length - 1, Math.ceil(3400 / binHz));
      let sum = 0;
      let count = 0;
      for (let i = startBin; i <= endBin; i += 1) {
        sum += freqData[i];
        count += 1;
      }
      const avgLevel = count > 0 ? sum / (count * 255) : 0;

      if (audioBarRef.current) {
        audioBarRef.current.style.transform = `scaleX(${Math.max(0.04, Math.min(1, avgLevel * 2.5))})`;
      }

      if (avgLevel > 0.24) {
        sustainedFrames += 1;
      } else {
        sustainedFrames = Math.max(0, sustainedFrames - 1);
      }

      // 6 consecutive 400ms frames (~2.4s sustained voice/speech energy)
      const now = Date.now();
      if (sustainedFrames >= 6 && now - lastAudioViolationRef.current > 12_000) {
        sustainedFrames = 0;
        lastAudioViolationRef.current = now;
        setStatus('warning');
        setStatusMessage('Sustained speech or background audio detected');
        void recordViolation(
          'AUDIO_ANOMALY',
          'medium',
          'Sustained voice-band audio detected during exam',
          1
        );
      }
    }, 400);

    return () => {
      window.clearInterval(interval);
      if (ctx) {
        void ctx.close().catch(() => {});
        if (audioCtxRef.current === ctx) audioCtxRef.current = null;
      }
    };
  }, [enabled, audioTrackingEnabled, micActive, recordViolation]);

  // Periodic local frame inspection (never uploads raw frames)
  useEffect(() => {
    if (!enabled || !cameraReady) return;

    const timer = window.setInterval(async () => {
      const videoEl = videoRef.current;
      if (!videoEl || isAnalyzingRef.current) return;
      isAnalyzingRef.current = true;
      try {
        const observation = await engine.analyzeFrame(videoEl);
        const effectiveObservation = gazeTrackingEnabled
          ? observation
          : { ...observation, headYaw: 0, headPitch: 0 };
        const verdict = classifyFrameObservation(effectiveObservation, enrolledDescriptor);

        setStatus(verdict.status);
        setStatusMessage(verdict.reason);

        if (verdict.violationType) {
          const severity: ViolationSeverity =
            verdict.status === 'malpractice' ? 'high' : 'medium';
          await recordViolation(
            verdict.violationType,
            severity,
            verdict.reason,
            observation.faceCount
          );
        }
      } catch {
        // Recover cleanly on transient frame decode error
      } finally {
        isAnalyzingRef.current = false;
      }
    }, captureIntervalMs);

    return () => window.clearInterval(timer);
  }, [enabled, cameraReady, captureIntervalMs, engine, enrolledDescriptor, gazeTrackingEnabled, recordViolation]);

  // Browser integrity & Browser Lock-Down Mode listeners
  useEffect(() => {
    if (!enabled) return;

    const handleVisibility = () => {
      if (document.hidden) {
        setStatus('warning');
        setStatusMessage('Tab switch detected');
        void recordViolation('TAB_SWITCH', 'medium', 'Switched browser tab during exam', 1);
      }
    };

    const handleWindowBlur = () => {
      if (!document.hidden) {
        setStatus('warning');
        setStatusMessage('Window focus lost');
        void recordViolation('WINDOW_BLUR', 'low', 'Exam window lost focus', 1);
      }
    };

    const handleFullscreenChange = () => {
      const isNowFullscreen = Boolean(document.fullscreenElement);
      if (wasFullscreenRef.current && !isNowFullscreen) {
        setStatus('warning');
        setStatusMessage('Exited fullscreen mode');
        if (lockdownEnabled) {
          setLockdownBreached(true);
        }
        void recordViolation('FULLSCREEN_EXIT', 'medium', 'Exited fullscreen mode during exam', 1);
      } else if (isNowFullscreen) {
        setLockdownBreached(false);
      }
      wasFullscreenRef.current = isNowFullscreen;
    };

    const handleCopy = (e: Event) => {
      if (lockdownEnabled) {
        e.preventDefault();
      }
      setStatus('warning');
      setStatusMessage('Clipboard action detected');
      void recordViolation('COPY_PASTE', 'medium', 'Clipboard copy attempted during exam', 1);
    };

    const handleBlockedClipboard = (e: Event) => {
      if (!lockdownEnabled) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastLockdownEventRef.current > 4000) {
        lastLockdownEventRef.current = now;
        setStatus('warning');
        setStatusMessage('Clipboard / context action blocked by Lock-Down Mode');
        void recordViolation('COPY_PASTE', 'medium', 'Blocked cut/paste/context action in Lock-Down Mode', 1);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!lockdownEnabled) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const isDevtools =
        e.key === 'F12' ||
        (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        (mod && key === 'u');

      if (isDevtools) {
        e.preventDefault();
        const now = Date.now();
        if (now - lastLockdownEventRef.current > 4000) {
          lastLockdownEventRef.current = now;
          setStatus('warning');
          setStatusMessage('Blocked developer shortcut in Lock-Down Mode');
          void recordViolation(
            'DEVTOOLS_SHORTCUT',
            'medium',
            'Blocked DevTools / inspect shortcut during Lock-Down Mode',
            1
          );
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', handleCopy);
    if (lockdownEnabled) {
      document.addEventListener('cut', handleBlockedClipboard);
      document.addEventListener('paste', handleBlockedClipboard);
      document.addEventListener('contextmenu', handleBlockedClipboard);
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', handleCopy);
      if (lockdownEnabled) {
        document.removeEventListener('cut', handleBlockedClipboard);
        document.removeEventListener('paste', handleBlockedClipboard);
        document.removeEventListener('contextmenu', handleBlockedClipboard);
        window.removeEventListener('keydown', handleKeyDown);
      }
    };
  }, [enabled, lockdownEnabled, recordViolation]);

  const handleRequestFullscreen = () => {
    try {
      setLockdownBreached(false);
      void document.documentElement.requestFullscreen?.()?.catch?.(() => {});
    } catch {
      // Ignore browser-blocked fullscreen requests
    }
  };

  const handleToggleEnabled = async () => {
    if (enabled) {
      setEnabled(false);
      stopCameraTracks();
      onEnabledChange?.(false);
      await recordViolation(
        'PROCTORING_DISABLED',
        'medium',
        'Student turned proctoring off during exam',
        0
      );
    } else {
      setEnabled(true);
      onEnabledChange?.(true);
    }
  };

  const accentBorderClass =
    status === 'malpractice'
      ? 'border-l-2 border-l-red-500'
      : status === 'warning'
        ? 'border-l-2 border-l-amber-500'
        : status === 'normal'
          ? 'border-l-2 border-l-emerald-500'
          : 'border-l-2 border-l-border';

  return (
    <div
      className={`border border-border bg-surface-1 text-text-1 p-3 flex flex-col gap-3 rounded-none ${accentBorderClass}`}
      data-testid="proctor-monitor"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono">
          {status === 'paused' ? (
            <ShieldOff className="size-4 text-text-3" aria-hidden="true" />
          ) : status === 'normal' ? (
            <ShieldCheck className="size-4 text-emerald-500" aria-hidden="true" />
          ) : (
            <ShieldAlert
              className={`size-4 ${status === 'malpractice' ? 'text-red-500' : 'text-amber-500'}`}
              aria-hidden="true"
            />
          )}
          <span className="font-semibold text-text-1">
            {enabled ? 'Proctoring Active' : 'Proctoring Off'}
          </span>
          <span className="text-text-3 tabular-nums">Integrity {summary.integrityScore}%</span>
        </div>

        <div className="flex items-center gap-2">
          {enabled && (
            <button
              type="button"
              onClick={handleRequestFullscreen}
              className="inline-flex h-8 items-center gap-1.5 rounded-none border border-border bg-surface-2 px-3 text-xs font-medium text-text-2 transition-colors hover:border-foreground/40 hover:bg-surface-3 hover:text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
              aria-label="Enter fullscreen exam mode"
              title="Enter fullscreen exam mode"
            >
              <Maximize2 className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Fullscreen</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleEnabled()}
            className="inline-flex h-8 items-center gap-1.5 rounded-none border border-border bg-surface-2 px-3 text-xs font-medium text-text-1 transition-colors hover:border-foreground/40 hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
          >
            {enabled ? (
              <>
                <CameraOff className="size-3.5" aria-hidden="true" />
                <span>Turn proctoring off</span>
              </>
            ) : (
              <>
                <Camera className="size-3.5" aria-hidden="true" />
                <span>Turn proctoring on</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {enabled && (
          <div className="relative w-24 h-16 shrink-0 border border-border bg-[#1e1e1c] overflow-hidden">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
          </div>
        )}
        {enabled && candidateSnapshotDataUrl && (
          <div className="hidden sm:block relative w-20 h-16 shrink-0 border border-border bg-[#1e1e1c] overflow-hidden" title="Verified session photo">
            <img
              src={candidateSnapshotDataUrl}
              alt="Verified test-taker"
              data-testid="proctor-verified-snapshot"
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-xs text-text-1 font-medium truncate">{statusMessage}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-3">
            {enabled ? (
              <>
                <span>Local check · Zero uploads</span>
                {lockdownEnabled && (
                  <span className="inline-flex items-center gap-1 border border-border bg-surface-2 px-1.5 py-0.5 text-text-2">
                    <Lock className="size-2.5" aria-hidden="true" />
                    <span>Lock-Down</span>
                  </span>
                )}
                {gazeTrackingEnabled && (
                  <span className="inline-flex items-center gap-1 border border-border bg-surface-2 px-1.5 py-0.5 text-text-2">
                    <Eye className="size-2.5" aria-hidden="true" />
                    <span>Gaze AI</span>
                  </span>
                )}
                {audioTrackingEnabled && (
                  <span className="inline-flex items-center gap-1.5 border border-border bg-surface-2 px-1.5 py-0.5 text-text-2">
                    {micActive ? (
                      <Mic className="size-2.5 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <MicOff className="size-2.5 text-text-3" aria-hidden="true" />
                    )}
                    <span>Audio</span>
                    <span className="w-8 h-1 bg-surface-3 overflow-hidden inline-block">
                      <span
                        ref={audioBarRef}
                        className="block h-full w-full origin-left bg-primary"
                        style={{ transform: 'scaleX(0.08)' }}
                      />
                    </span>
                  </span>
                )}
              </>
            ) : (
              <span>Camera stopped. Turn back on anytime.</span>
            )}
          </div>
          {cameraError && enabled && (
            <p className="text-[11px] text-amber-500 mt-1">{cameraError}</p>
          )}
        </div>
      </div>

      {/* Browser Lock-Down Fullscreen Recovery Overlay */}
      {enabled && lockdownEnabled && lockdownBreached && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e1e1c]/90 backdrop-blur-md p-4"
          role="alertdialog"
          aria-modal="true"
          data-testid="lockdown-breach-overlay"
        >
          <div className="max-w-md w-full border border-border bg-surface-1 p-6 space-y-4 text-text-1">
            <div className="flex items-center gap-2.5">
              <Lock className="size-5 text-amber-500 shrink-0" aria-hidden="true" />
              <h3 className="text-base font-semibold">Browser Lock-Down Interrupted</h3>
            </div>
            <p className="text-xs text-text-2 leading-relaxed">
              Fullscreen mode was exited during a locked-down proctored exam. Return to fullscreen to continue your verified attempt.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setLockdownBreached(false);
                  void handleToggleEnabled();
                }}
                className="h-9 px-3 text-xs border border-border bg-surface-2 text-text-2 hover:text-text-1"
              >
                Continue unproctored
              </button>
              <button
                type="button"
                onClick={handleRequestFullscreen}
                className="h-9 px-4 text-xs font-semibold border border-primary bg-primary text-primary-foreground"
              >
                Return to Fullscreen
              </button>
            </div>
          </div>
        </div>
      )}

      {violations.length > 0 && (
        <div className="border-t border-border pt-2 flex items-center justify-between text-[11px] font-mono text-text-2">
          <span>
            Events logged: {violations.length}
            {summary.flagged ? ' [Flagged]' : ''}
          </span>
          <span className="truncate max-w-[60%] text-text-3">
            Latest: {violations[violations.length - 1].reason}
          </span>
        </div>
      )}
    </div>
  );
};

export default ProctorMonitor;
