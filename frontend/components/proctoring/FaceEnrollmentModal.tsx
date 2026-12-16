import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ShieldCheck, X } from 'lucide-react';
import {
  FaceVisionEngine,
  createBrowserFaceVisionEngine,
  verifyFaceMatch,
} from '../../services/faceVisionEngine';
import { ProctoringProfile, proctorApi } from '../../services/proctorApi';
import { humanizeError } from '../../utils/errorMessages';

export const LIVENESS_MIN_YAW_DELTA = 0.14;

export interface FaceEnrollmentModalProps {
  requireLiveness?: boolean;
  visionEngine?: FaceVisionEngine;
  onEnroll?: (descriptor: number[], consentAccepted: boolean) => Promise<ProctoringProfile>;
  onSuccess: (descriptor: number[]) => void;
  onContinueWithoutProctoring: () => void;
  onClose: () => void;
}

export const FaceEnrollmentModal: React.FC<FaceEnrollmentModalProps> = ({
  requireLiveness = false,
  visionEngine,
  onEnroll,
  onSuccess,
  onContinueWithoutProctoring,
  onClose,
}) => {
  const engine = useMemo(
    () => visionEngine ?? createBrowserFaceVisionEngine(),
    [visionEngine]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [consentAccepted, setConsentAccepted] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [livenessBaseline, setLivenessBaseline] = useState<{
    descriptor: number[];
    headYaw: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const startCamera = async () => {
      setErrorMessage(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access is not available in this browser.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' },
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
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(humanizeError(err, 'camera'));
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [engine]);

  const handleCaptureAndEnroll = async () => {
    if (!consentAccepted || !videoRef.current || isCapturing) return;
    setIsCapturing(true);
    setErrorMessage(null);

    try {
      const observation = await engine.analyzeFrame(videoRef.current);
      if (observation.faceCount === 0 || !observation.descriptor) {
        setErrorMessage('No face detected. Center your face in good lighting and try again.');
        return;
      }
      if (observation.faceCount > 1) {
        setErrorMessage('More than one face detected. Make sure only you are in frame.');
        return;
      }

      if (requireLiveness && !livenessBaseline) {
        setLivenessBaseline({
          descriptor: observation.descriptor,
          headYaw: observation.headYaw,
        });
        return;
      }

      if (requireLiveness && livenessBaseline) {
        const yawDelta = Math.abs(observation.headYaw - livenessBaseline.headYaw);
        const samePerson = verifyFaceMatch(livenessBaseline.descriptor, observation.descriptor);
        if (!samePerson.matched) {
          setErrorMessage('Face changed between frames. Please keep only yourself in frame and retry.');
          return;
        }
        if (yawDelta < LIVENESS_MIN_YAW_DELTA) {
          setErrorMessage(
            'No head movement detected. Turn your head slightly left or right to confirm live presence.'
          );
          return;
        }
      }

      const finalDescriptor = livenessBaseline?.descriptor ?? observation.descriptor;
      const saveFn = onEnroll ?? ((d, c) => proctorApi.enrollProfile(d, c));
      await saveFn(finalDescriptor, true);
      onSuccess(finalDescriptor);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save your face profile right now.'
      );
    } finally {
      setIsCapturing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="face-enroll-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-border bg-card text-card-foreground p-6 space-y-5 rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-muted-foreground">
              <ShieldCheck className="size-4 text-foreground" aria-hidden="true" />
              <span>Face Verification Setup</span>
            </div>
            <h2 id="face-enroll-title" className="text-lg font-semibold text-foreground mt-1">
              Enroll your face for proctored exams
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close face enrollment"
            className="p-1 text-muted-foreground hover:text-foreground border border-transparent hover:border-border"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="relative aspect-video w-full border border-border bg-[#1e1e1c] overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          {!cameraReady && !errorMessage && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#1e1e1c]/75 text-xs font-mono text-[#d8cbbc]">
              Initializing local face model...
            </div>
          )}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          Face checks run locally inside your browser. Somma stores only a 128-number mathematical
          embedding on your account so no webcam photos are uploaded, and you can delete it anytime
          in Settings.
        </p>

        <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-primary"
          />
          <span>
            I consent to storing my numeric face embedding for optional exam proctoring.
          </span>
        </label>

        {livenessBaseline && (
          <div className="p-2.5 border border-border bg-muted/50 text-xs text-foreground">
            Step 2 of 2: Turn your head slightly left or right, then click Confirm live movement.
          </div>
        )}

        {errorMessage && (
          <p className="text-xs text-destructive" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onContinueWithoutProctoring}
            className="px-3 py-2 text-xs font-medium border border-border bg-muted/50 text-foreground hover:bg-muted transition-colors rounded-none"
          >
            Continue without proctoring
          </button>

          <button
            type="button"
            disabled={!consentAccepted || !cameraReady || isCapturing}
            onClick={() => void handleCaptureAndEnroll()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground border border-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors rounded-none"
          >
            <Camera className="size-3.5" aria-hidden="true" />
            <span>
              {isCapturing
                ? 'Enrolling...'
                : livenessBaseline
                  ? 'Confirm live movement'
                  : 'Capture and enroll face'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default FaceEnrollmentModal;
