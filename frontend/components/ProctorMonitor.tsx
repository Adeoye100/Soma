import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraOff, Maximize2, ShieldAlert, ShieldCheck, ShieldOff } from 'lucide-react';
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
  const isAnalyzingRef = useRef(false);
  const wasFullscreenRef = useRef<boolean>(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  const [enabled, setEnabled] = useState<boolean>(initialEnabled);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [status, setStatus] = useState<'normal' | 'warning' | 'malpractice' | 'paused'>(
    initialEnabled ? 'normal' : 'paused'
  );
  const [statusMessage, setStatusMessage] = useState<string>(
    initialEnabled ? 'Starting in-browser proctoring...' : 'Proctoring turned off'
  );
  const [violations, setViolations] = useState<ProctoringViolationItem[]>([]);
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
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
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
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: false,
        });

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
          setStatus('normal');
          setStatusMessage('Face verified and monitoring active');
        }
      } catch (err) {
        if (cancelled) return;
        setCameraReady(false);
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
  }, [enabled, engine, stopCameraTracks]);

  // Periodic local frame inspection (never uploads raw frames)
  useEffect(() => {
    if (!enabled || !cameraReady) return;

    const timer = window.setInterval(async () => {
      const videoEl = videoRef.current;
      if (!videoEl || isAnalyzingRef.current) return;
      isAnalyzingRef.current = true;
      try {
        const observation = await engine.analyzeFrame(videoEl);
        const verdict = classifyFrameObservation(observation, enrolledDescriptor);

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
  }, [enabled, cameraReady, captureIntervalMs, engine, enrolledDescriptor, recordViolation]);

  // Browser integrity listeners (tab switch, window blur, fullscreen exit, copy/paste)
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
        void recordViolation('FULLSCREEN_EXIT', 'medium', 'Exited fullscreen mode during exam', 1);
      }
      wasFullscreenRef.current = isNowFullscreen;
    };

    const handleCopy = () => {
      setStatus('warning');
      setStatusMessage('Clipboard action detected');
      void recordViolation('COPY_PASTE', 'medium', 'Clipboard copy attempted during exam', 1);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', handleCopy);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', handleCopy);
    };
  }, [enabled, recordViolation]);

  const handleRequestFullscreen = () => {
    try {
      void document.documentElement.requestFullscreen?.();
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
        <div className="flex-1 min-w-0">
          <p className="text-xs text-text-1 font-medium truncate">{statusMessage}</p>
          <p className="text-[11px] text-text-3 mt-0.5">
            {enabled
              ? 'Local browser check · No photos uploaded.'
              : 'Camera stopped. Turn back on anytime.'}
          </p>
          {cameraError && enabled && (
            <p className="text-[11px] text-amber-500 mt-1">{cameraError}</p>
          )}
        </div>
      </div>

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
