import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Eye,
  Globe,
  Lock,
  Mic,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import AppIcon from '../AppIcon';
import { PublicCredentialView, proctorApi } from '../../services/proctorApi';
import { AnimatedNumber, SpotlightCard } from '@/components/ui/motion-primitives';
import { Button } from '@/components/ui/button';

export const VerifyCredentialPage: React.FC = () => {
  const { shareId = '' } = useParams<{ shareId: string }>();
  const navigate = useNavigate();

  const [credential, setCredential] = useState<PublicCredentialView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    void proctorApi
      .getPublicCredential(shareId)
      .then((data) => {
        if (active) {
          setCredential(data);
          setLoading(false);
        }
      })
      .catch((err: Error) => {
        if (active) {
          setError(err.message || 'Verification record not found.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [shareId]);

  const checkRows = credential
    ? [
        { label: 'Webcam Verified', active: credential.proctoringChecks.webcamVerified, icon: Camera },
        { label: 'Microphone Checked', active: credential.proctoringChecks.microphoneVerified, icon: Mic },
        { label: 'Network Stability Verified', active: credential.proctoringChecks.networkVerified, icon: Globe },
        { label: 'Face Identity Verified', active: credential.proctoringChecks.faceVerified, icon: ShieldCheck },
        { label: 'Browser Lock-Down Mode', active: credential.proctoringChecks.lockdownEnabled, icon: Lock },
        { label: 'AI Gaze Tracking', active: credential.proctoringChecks.gazeTrackingEnabled, icon: Eye },
        { label: 'AI Audio Tracking', active: credential.proctoringChecks.audioTrackingEnabled, icon: Mic },
        { label: 'Ephemeral Face Data Auto-Deleted', active: credential.proctoringChecks.ephemeralAutoDeleted, icon: Trash2 },
      ]
    : [];

  return (
    <div className="min-h-screen bg-base text-text-1 flex flex-col">
      <header className="border-b border-border bg-surface-1/90 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 text-text-1">
            <AppIcon className="size-7 rounded-full shrink-0" />
            <span
              className="font-['Preospe'] font-bold text-lg tracking-tight"
              style={{ fontFamily: "'Preospe', sans-serif" }}
            >
              Somma
            </span>
          </Link>
          <span className="text-[11px] font-mono uppercase tracking-wider text-text-3">
            Proctored Attempt Verification
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {loading ? (
          <div className="border border-border bg-surface-1 p-10 text-center text-sm text-text-2">
            Verifying proctored attempt signature…
          </div>
        ) : error || !credential ? (
          <div className="border border-border bg-surface-1 p-8 space-y-4 text-center">
            <ShieldAlert className="size-8 text-red-500 mx-auto" aria-hidden="true" />
            <h1 className="text-xl font-serif font-medium text-text-1">
              Verification Badge Not Found
            </h1>
            <p className="text-sm text-text-2 max-w-md mx-auto">
              {error || 'This link may be invalid or expired.'}
            </p>
            <Button onClick={() => navigate('/')} variant="outline">
              Back to Somma
            </Button>
          </div>
        ) : (
          <div className="space-y-6" data-testid="verified-credential-card">
            {/* Verified Header Badge */}
            <section
              className={`border border-border bg-surface-1 p-6 sm:p-8 border-l-4 space-y-5 ${
                credential.badgeStatus === 'VERIFIED_PROCTORED'
                  ? 'border-l-emerald-500'
                  : 'border-l-amber-500'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 px-2.5 py-1 border border-border bg-surface-2 text-[11px] font-mono uppercase tracking-wider text-text-1">
                    {credential.badgeStatus === 'VERIFIED_PROCTORED' ? (
                      <>
                        <ShieldCheck className="size-3.5 text-emerald-500" aria-hidden="true" />
                        <span>[VERIFIED PROCTORED ATTEMPT]</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="size-3.5 text-amber-500" aria-hidden="true" />
                        <span>[FLAGGED FOR REVIEW]</span>
                      </>
                    )}
                  </div>
                  <h1
                    className="text-2xl sm:text-3xl font-serif font-medium text-text-1"
                    style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
                  >
                    {credential.examTitle}
                  </h1>
                  <p className="text-xs font-mono text-text-3">
                    Candidate: {credential.candidateLabel} · Topic: {credential.subject} · Issued{' '}
                    {new Date(credential.issuedAt).toLocaleDateString()}
                  </p>
                </div>

                <div className="text-right font-mono text-[11px] text-text-3">
                  <p>Badge ID</p>
                  <p className="text-text-2">{credential.shareId}</p>
                  <p className="mt-1">HMAC: {credential.signatureDigest}</p>
                </div>
              </div>

              {/* Score & Credibility Metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <SpotlightCard className="border border-border bg-base/60 p-4">
                  <span className="text-[11px] font-mono uppercase text-text-3">Exam Score</span>
                  <p className="text-3xl font-bold font-mono tabular-nums text-text-1 mt-1">
                    <AnimatedNumber value={credential.scorePercentage} suffix="%" />
                  </p>
                </SpotlightCard>
                <SpotlightCard className="border border-border bg-base/60 p-4">
                  <span className="text-[11px] font-mono uppercase text-text-3">Credibility Score</span>
                  <p
                    className={`text-3xl font-bold font-mono tabular-nums mt-1 ${
                      credential.integrityScore >= 75
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-500'
                    }`}
                  >
                    <AnimatedNumber value={credential.integrityScore} suffix="%" />
                  </p>
                </SpotlightCard>
                <SpotlightCard className="border border-border bg-base/60 p-4">
                  <span className="text-[11px] font-mono uppercase text-text-3">Integrity Events</span>
                  <p className="text-3xl font-bold font-mono tabular-nums text-text-1 mt-1">
                    <AnimatedNumber value={credential.totalViolations} />
                  </p>
                </SpotlightCard>
              </div>

              {/* Safeguards Checklist */}
              <div className="space-y-2.5 pt-2">
                <h2 className="text-xs font-mono uppercase tracking-wider text-text-3">
                  Active Proctoring Safeguards
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {checkRows.map(({ label, active, icon: Icon }) => (
                    <div
                      key={label}
                      className="flex items-center justify-between gap-2 border border-border bg-surface-2/50 px-3 py-2 text-xs"
                    >
                      <span className="flex items-center gap-2 text-text-1">
                        <Icon className="size-3.5 text-text-2 shrink-0" aria-hidden="true" />
                        <span>{label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-text-2">
                        {active ? (
                          <span className="inline-flex items-center gap-1 text-emerald-500">
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                            <span>ON</span>
                          </span>
                        ) : (
                          <span>OFF</span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* New User Exam Invitation CTA */}
            <section className="border border-border bg-surface-1 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-mono uppercase tracking-wider text-text-3">
                  Exam Challenge Invitation
                </p>
                <h2 className="text-lg font-serif font-medium text-text-1">
                  Test yourself on {credential.subject}
                </h2>
                <p className="text-xs text-text-2">
                  Create a free Somma account to take a timed, proctored practice exam on this topic and earn your own verified badge.
                </p>
              </div>
              <Button
                magnetic
                size="lg"
                onClick={() => navigate(credential.invitePath)}
                className="shrink-0 w-full sm:w-auto"
              >
                <span>Take Practice Exam</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};

export default VerifyCredentialPage;
