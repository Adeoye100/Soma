import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, ShieldOff, X } from 'lucide-react';
import {
  FaceVisionEngine,
  createBrowserFaceVisionEngine,
  verifyFaceMatch,
} from '../../services/faceVisionEngine';
import { humanizeError } from '../../utils/errorMessages';

export interface FaceVerifyGateModalProps {
  enrolledDescriptor: number[];
  visionEngine?: FaceVisionEngine;
  onVerified: () => void;
  onStartWithoutProctoring: () => void;
  onReEnroll: () => void;
  onClose: () => void;
}

export const FaceVerifyGateModal: React.FC<FaceVerifyGateModalProps> = ({
  enrolledDescriptor,
  visionEngine,
  onVerified,
  onStartWithoutProctoring,
  onReEnroll,
  onClose,
}) => {
  const engine = useMemo(
    () => visionEngine ?? createBrowserFaceVisionEngine(),
    [visionEngine]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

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
      stopTracks();
    };
  }, [engine, stopTracks]);

  const handleVerify = async () => {
    if (!videoRef.current || isVerifying) return;
    setIsVerifying(true);
    setErrorMessage(null);

    try {
      const observation = await engine.analyzeFrame(videoRef.current);
      if (observation.faceCount === 0 || !observation.descriptor) {
        setErrorMessage('No face detected. Center your face in good lighting and try again.');
        return;
      }
      if (observation.faceCount > 1) {
        setErrorMessage('Only one person can be in frame during verification.');
        return;
      }

      const match = verifyFaceMatch(enrolledDescriptor, observation.descriptor);
      if (!match.matched) {
        setErrorMessage(
          'Your face did not match your enrolled profile. Adjust lighting, re-enroll, or turn proctoring off.'
        );
        return;
      }

      stopTracks();
      onVerified();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to verify your face right now.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="face-verify-title"
      onClick={() => {
        stopTracks();
        onClose();
      }}
    >
      <div
        className="w-full max-w-md border border-border bg-card text-card-foreground p-6 space-y-5 rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-muted-foreground">
              <ShieldCheck className="size-4 text-foreground" aria-hidden="true" />
              <span>Pre-Exam Identity Check</span>
            </div>
            <h2 id="face-verify-title" className="text-lg font-semibold text-foreground mt-1">
              Confirm your face to start
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopTracks();
              onClose();
            }}
            aria-label="Close identity check"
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
              Preparing local face verification...
            </div>
          )}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          Your exam is ready. Run a quick local match against your enrolled face profile, or turn
          proctoring off to start immediately.
        </p>

        {errorMessage && (
          <p className="text-xs text-destructive" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={!cameraReady || isVerifying}
            onClick={() => void handleVerify()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-primary text-primary-foreground border border-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors rounded-none"
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>{isVerifying ? 'Verifying...' : 'Verify and start exam'}</span>
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                stopTracks();
                onReEnroll();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-border bg-muted/40 text-foreground hover:bg-muted transition-colors rounded-none"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Re-enroll face</span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopTracks();
                onStartWithoutProctoring();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-border bg-muted/40 text-foreground hover:bg-muted transition-colors rounded-none"
            >
              <ShieldOff className="size-3.5" aria-hidden="true" />
              <span>Turn proctoring off and start</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FaceVerifyGateModal;
