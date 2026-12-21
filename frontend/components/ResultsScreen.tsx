import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ExamResult } from '../types';
import { DashboardView } from './dashboard/types';
import {
  ArrowLeft,
  ArrowUp,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Home,
  Layers,
  RotateCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AnimatedNumber,
  LAYOUT_SPRING,
  SlidingTabIndicator,
  SpotlightCard,
  UI_EASE_OUT,
} from '@/components/ui/motion-primitives';
import QuestionPinButton from './QuestionPinButton';
import { formatPinnedAnswer } from '../services/pinnedQuestions';
import { PublicCredentialView, proctorApi } from '../services/proctorApi';

declare global {
  interface Window {
    jspdf: any;
    html2canvas: any;
  }
}

interface ResultsScreenProps {
  result: ExamResult;
  onRestart: (result: ExamResult) => void;
  onNavigate?: (view: DashboardView, result: ExamResult) => void;
  returnView?: DashboardView;
}

function formatShortExplanation(rawFeedback?: string, correctAnswer?: string): string {
    let text = String(rawFeedback || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';

    // Strip repetitive boilerplate prefixes when the right answer is already displayed above
    text = text
        .replace(/^(?:(?:great\s+job|good\s+job|well\s+done|excellent(?:\s+work)?|nice\s+work)[!.,:\s-]+)+/i, '')
        .replace(/^(?:correct|incorrect)[!.,:\s-]+/i, '')
        .replace(/^(?:the\s+(?:correct|expected)\s+answer\s+is|correct\s+answer|expected)\s*:\s*/i, '')
        .trim();

    if (correctAnswer) {
        const escapedAnswer = correctAnswer.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (escapedAnswer) {
            text = text
                .replace(new RegExp(`^["']?${escapedAnswer}["']?\\s*(?:[-–—:.]+\\s*|$)`, 'i'), '')
                .trim();
        }
    }

    if (!text) return '';
    if (text.length <= 220) return text;

    const sentences = text.match(/[^.!?]+[.!?]+/g);
    if (sentences && sentences.length > 0) {
        let combined = sentences[0].trim();
        if (sentences.length > 1 && combined.length + 1 + sentences[1].trim().length <= 220) {
            combined = `${combined} ${sentences[1].trim()}`;
        }
        if (combined.length <= 220) return combined;
    }

    const clipped = text.slice(0, 220).replace(/\s+\S*$/, '').trim();
    return clipped.endsWith('.') || clipped.endsWith('!') || clipped.endsWith('?') ? clipped : `${clipped}.`;
}

const ResultsScreen: React.FC<ResultsScreenProps> = ({
  result,
  onRestart,
  onNavigate,
  returnView = 'studio',
}) => {
    const reportRef = useRef<HTMLDivElement>(null);
    const [isDownloading, setIsDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState<string | null>(null);
    const [reviewFilter, setReviewFilter] = useState<'all' | 'incorrect' | 'correct'>('all');
    const [collapsedCards, setCollapsedCards] = useState<Record<number, boolean>>({});
    const [sharedCredential, setSharedCredential] = useState<PublicCredentialView | null>(null);
    const [isSharingBadge, setIsSharingBadge] = useState(false);
    const [shareError, setShareError] = useState<string | null>(null);
    const [copiedField, setCopiedField] = useState<'badge' | 'invite' | null>(null);

    const toggleCardCollapse = (idx: number) => {
        setCollapsedCards((prev) => ({ ...prev, [idx]: !prev[idx] }));
    };

    const handleShareCredential = async () => {
        if (!result.proctoringSummary || isSharingBadge) return;
        setIsSharingBadge(true);
        setShareError(null);
        try {
            const issued = await proctorApi.issueCredential({
                examSessionId: result.proctoringSummary.examSessionId,
                examTitle: config.title || 'Proctored Practice Exam',
                subject: config.topics?.split(',')[0]?.trim() || config.title || 'General',
                scorePercentage: Math.round(accuracy),
                proctoringChecks: result.proctoringChecks || config.proctoringChecks,
            });
            setSharedCredential(issued);
        } catch {
            setShareError('Could not generate a shareable badge right now. Please try again.');
        } finally {
            setIsSharingBadge(false);
        }
    };

    const handleCopyLink = (kind: 'badge' | 'invite', path: string) => {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const fullUrl = `${origin}${path}`;
        void navigator.clipboard?.writeText(fullUrl).catch(() => {});
        setCopiedField(kind);
        window.setTimeout(() => setCopiedField((prev) => (prev === kind ? null : prev)), 2000);
    };
    const { questions, evaluations, config } = result;

    const getEvalMaxScore = (ev: { maxScore?: number }): number =>
        typeof ev.maxScore === 'number' && ev.maxScore > 0 ? ev.maxScore : 10;

    const totalScore = useMemo(() => evaluations.reduce((sum, e) => sum + e.score, 0), [evaluations]);
    const maxScore = useMemo(
        () => evaluations.reduce((sum, e) => sum + getEvalMaxScore(e), 0),
        [evaluations]
    );
    const accuracy = maxScore > 0 ? (totalScore / maxScore) * 100 : 0;

    const topicPerformance = useMemo(() => {
        const topics: { [key: string]: { score: number, total: number } } = {};
        evaluations.forEach(ev => {
            if (!topics[ev.topic]) {
                topics[ev.topic] = { score: 0, total: 0 };
            }
            topics[ev.topic].score += ev.score;
            topics[ev.topic].total += getEvalMaxScore(ev);
        });

        return Object.entries(topics).map(([name, data]) => ({
            name,
            performance: data.total > 0 ? (data.score / data.total) * 100 : 0,
        }));
    }, [evaluations]);

    const escapeHtml = (value: unknown): string => String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');

    const downloadHtmlReport = () => {
        const reportHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Somma exam report</title>
<style>
body{margin:0;background:#1e1e1c;color:#d8cbbc;font:15px/1.6 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:900px;margin:0 auto;padding:40px 24px}h1{margin:0 0 24px;font-size:30px}h2{margin:32px 0 12px;font-size:20px}
.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.stat,.question{border:1px solid #3d3a34;background:#252522;padding:16px}.question-correct{border-color:rgba(16,185,129,.45);border-left:4px solid #10b981}.question-wrong{border-color:rgba(239,68,68,.45);border-left:4px solid #ef4444}.stat strong{display:block;font-size:28px;margin-top:4px}.label{color:#a89d8e;font-size:12px;text-transform:uppercase;letter-spacing:.08em}.question{margin-top:12px}.answer{margin-top:12px;color:#d8cbbc}.feedback{margin-top:12px;padding:12px;background:#2d2c28;border:1px solid #3d3a34;color:#d8cbbc}.refs{margin-top:10px;display:flex;flex-wrap:wrap;gap:8px}.refs a{color:#d8cbbc;text-decoration:underline;font-size:13px;border:1px solid #3d3a34;padding:4px 8px}.feedback strong,.answer strong{color:#d8cbbc}
@media(max-width:640px){.summary{grid-template-columns:1fr}}
</style></head><body><main>
<h1>Exam Results</h1><section class="summary">
<div class="stat"><span class="label">Accuracy</span><strong>${accuracy.toFixed(1)}%</strong></div>
<div class="stat"><span class="label">Correct</span><strong>${evaluations.filter(e => e.isCorrect).length}/${evaluations.length}</strong></div>
<div class="stat"><span class="label">Type</span><strong>${escapeHtml(config.type)}</strong></div></section>
<h2>Review</h2>${questions.map((question, index) => {
            const ev = evaluations[index];
            const cardClass = ev?.isCorrect ? 'question question-correct' : 'question question-wrong';
            const refsHtml = Array.isArray(ev?.references) && ev.references.length > 0
                ? `<div class="refs">${ev.references.map(ref => `<a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ref.title)} (${escapeHtml(ref.source)})</a>`).join('')}</div>`
                : '';
            return `<article class="${cardClass}"><strong>${index + 1}. ${escapeHtml(question.question)}</strong><div class="answer"><strong>Answer:</strong> ${escapeHtml(result.userAnswers[index] || 'No answer')}</div><div class="feedback"><strong>Feedback:</strong><br>${escapeHtml(ev?.feedback || 'No feedback available.')}</div>${refsHtml}</article>`;
        }).join('')}
</main></body></html>`;
        const blob = new Blob([reportHtml], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'somma-exam-report.html';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
    };

    const handleDownloadReport = async () => {
        setIsDownloading(true);
        setDownloadError(null);
        try {
            const jspdf = window.jspdf;
            const html2canvas = window.html2canvas;
            if (reportRef.current && jspdf?.jsPDF && html2canvas) {
                const canvas = await html2canvas(reportRef.current, { scale: 2, backgroundColor: null });
                const imgData = canvas.toDataURL('image/png');
                const pdf = new jspdf.jsPDF('p', 'mm', 'a4');
                const pdfWidth = pdf.internal.pageSize.getWidth();
                const pageHeight = pdf.internal.pageSize.getHeight();
                const imageHeight = (canvas.height * pdfWidth) / canvas.width;
                let remainingHeight = imageHeight;
                let offset = 0;
                pdf.addImage(imgData, 'PNG', 0, offset, pdfWidth, imageHeight);
                remainingHeight -= pageHeight;
                while (remainingHeight > 0) {
                    offset -= pageHeight;
                    pdf.addPage();
                    pdf.addImage(imgData, 'PNG', 0, offset, pdfWidth, imageHeight);
                    remainingHeight -= pageHeight;
                }
                pdf.save('somma-exam-report.pdf');
            } else {
                downloadHtmlReport();
            }
        } catch {
            try {
                downloadHtmlReport();
            } catch {
                setDownloadError('We could not download your report right now. Please try again.');
            }
        } finally {
            setIsDownloading(false);
        }
    };

    const buildResultToSave = (): ExamResult => ({
        ...result,
        score: accuracy,
        totalQuestions: questions.length,
    });

    const navigateTo = (targetView: DashboardView) => {
        const resultToSave = buildResultToSave();
        if (onNavigate) {
            onNavigate(targetView, resultToSave);
        } else {
            onRestart(resultToSave);
        }
    };

    const handleRestart = () => {
        onRestart(buildResultToSave());
    };

    const correctCount = useMemo(
        () => evaluations.filter((e) => e.isCorrect).length,
        [evaluations]
    );
    const incorrectCount = Math.max(0, questions.length - correctCount);

    const reviewEntries = useMemo(
        () =>
            questions
                .map((q, index) => ({
                    q,
                    index,
                    evaluation: evaluations[index],
                    isCorrect: Boolean(evaluations[index]?.isCorrect),
                }))
                .filter((entry) => {
                    if (reviewFilter === 'incorrect') return !entry.isCorrect;
                    if (reviewFilter === 'correct') return entry.isCorrect;
                    return true;
                }),
        [questions, evaluations, reviewFilter]
    );

    const backLabel = returnView === 'history' ? 'Back to History' : 'Back to Studio';

    return (
        <div className="min-h-screen bg-base text-text-1 animate-fade-in">
            {/* Sticky Post-Exam Navigation Bar */}
            <header className="sticky top-0 z-30 border-b border-border bg-base/95 backdrop-blur-md">
                <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                        <Button
                            variant="outline"
                            size="default"
                            onClick={() => navigateTo(returnView)}
                            data-testid="results-back-button"
                            aria-label={backLabel}
                        >
                            <ArrowLeft className="size-4" aria-hidden="true" />
                            <span>{backLabel}</span>
                        </Button>
                        {returnView !== 'studio' && (
                            <Button
                                variant="ghost"
                                size="default"
                                onClick={() => navigateTo('studio')}
                                data-testid="results-home-button"
                                aria-label="Back to Home Studio"
                            >
                                <Home className="size-4" aria-hidden="true" />
                                <span className="hidden sm:inline">Home</span>
                            </Button>
                        )}
                        <span className="hidden md:inline text-xs text-text-3 truncate max-w-[220px]">
                            {config.title || 'Exam Results'}
                        </span>
                    </div>

                    <nav aria-label="Post-exam destinations" className="flex items-center gap-1.5 overflow-x-auto">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigateTo('studio')}
                        >
                            <RotateCw className="size-3.5" aria-hidden="true" />
                            <span>New Exam</span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigateTo('analytics')}
                        >
                            <BarChart3 className="size-3.5" aria-hidden="true" />
                            <span>Analytics</span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigateTo('history')}
                        >
                            <FolderArchive className="size-3.5" aria-hidden="true" />
                            <span>History</span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigateTo('library')}
                        >
                            <Layers className="size-3.5" aria-hidden="true" />
                            <span>Vault</span>
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={handleDownloadReport}
                            loading={isDownloading}
                            aria-label="Export exam report"
                        >
                            <Download className="size-3.5" aria-hidden="true" />
                            <span className="hidden sm:inline">{isDownloading ? 'Exporting…' : 'Export'}</span>
                        </Button>
                    </nav>
                </div>
            </header>

            <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
                <div ref={reportRef} className="space-y-6">
                    {/* Header & Compact KPI Strip */}
                    <section className="border border-border bg-surface-1 p-5 sm:p-6 space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border pb-4">
                            <div className="min-w-0">
                                <p className="text-[11px] font-mono uppercase tracking-wider text-text-3">
                                    Exam Summary
                                </p>
                                <h1
                                    className="text-2xl sm:text-3xl font-medium tracking-tight text-text-1 font-serif truncate"
                                    style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
                                >
                                    {config.title || 'Exam Results'}
                                </h1>
                            </div>
                            <span className="text-xs font-mono text-text-2 capitalize shrink-0">
                                {config.type}
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <SpotlightCard className="border border-border bg-base/60 p-4 transition-[border-color] duration-200 hover:border-primary/40">
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-mono uppercase text-text-3">Accuracy</span>
                                    <p className={`text-3xl font-bold font-mono tabular-nums ${accuracy >= 70 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                                        <AnimatedNumber value={accuracy} decimals={1} suffix="%" />
                                    </p>
                                </div>
                            </SpotlightCard>
                            <SpotlightCard className="border border-border bg-base/60 p-4 transition-[border-color] duration-200 hover:border-primary/40">
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-mono uppercase text-text-3">Correct</span>
                                    <p className="text-3xl font-bold font-mono tabular-nums text-text-1">
                                        <AnimatedNumber value={correctCount} />/{evaluations.length}
                                    </p>
                                </div>
                            </SpotlightCard>
                            <SpotlightCard className="border border-border bg-base/60 p-4 transition-[border-color] duration-200 hover:border-primary/40">
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-mono uppercase text-text-3">Missed</span>
                                    <p className="text-3xl font-bold font-mono tabular-nums text-text-1">
                                        <AnimatedNumber value={incorrectCount} />
                                    </p>
                                </div>
                            </SpotlightCard>
                        </div>

                        {/* Proctoring Integrity Summary (shown only for proctored exams) */}
                        {result.proctoringSummary && (
                          <div
                            data-testid="exam-integrity-summary"
                            className={`p-4 bg-base/60 border border-border border-l-4 ${
                              result.proctoringSummary.flagged
                                ? 'border-l-red-500'
                                : result.proctoringSummary.integrityScore < 90
                                  ? 'border-l-amber-500'
                                  : 'border-l-emerald-500'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                {result.candidateSnapshotDataUrl && (
                                  <img
                                    src={result.candidateSnapshotDataUrl}
                                    alt="Verified candidate session photo"
                                    data-testid="results-candidate-photo"
                                    className="w-12 h-9 object-cover border border-border shrink-0"
                                  />
                                )}
                                <div className="flex flex-wrap items-center gap-2">
                                  {result.proctoringSummary.flagged ? (
                                    <ShieldAlert className="size-4 text-red-500" aria-hidden="true" />
                                  ) : (
                                    <ShieldCheck className="size-4 text-emerald-500" aria-hidden="true" />
                                  )}
                                  <h2 className="text-sm font-semibold text-text-1">
                                    Exam Integrity Summary
                                  </h2>
                                  <span className="text-xs font-mono text-text-3">
                                    {result.proctoringSummary.flagged ? '[Flagged]' : '[Verified]'}
                                  </span>
                                  {result.proctoringChecks?.ephemeralAutoDeleted && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.5 border border-border bg-surface-2 text-text-2">
                                      [Face Data Auto-Deleted]
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <span className="text-xs font-mono font-semibold tabular-nums text-text-1">
                                  {result.proctoringSummary.integrityScore}% Integrity · {result.proctoringSummary.totalViolations}{' '}
                                  {result.proctoringSummary.totalViolations === 1 ? 'event' : 'events'}
                                </span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleShareCredential()}
                                  loading={isSharingBadge}
                                  data-testid="share-credibility-badge-btn"
                                >
                                  <Share2 className="size-3.5" aria-hidden="true" />
                                  <span>{sharedCredential ? 'Badge Ready' : 'Share Verified Badge'}</span>
                                </Button>
                              </div>
                            </div>

                            {shareError && (
                              <p className="mt-2 text-xs text-red-400" role="alert">{shareError}</p>
                            )}

                            {sharedCredential && (
                              <div
                                data-testid="shared-credential-panel"
                                className="mt-3 pt-3 border-t border-border grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2 border border-border bg-surface-1 px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-mono uppercase text-text-3">Verified Badge Link</p>
                                    <p className="font-mono text-text-1 truncate">{sharedCredential.verifyPath}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyLink('badge', sharedCredential.verifyPath)}
                                    className="inline-flex h-7 items-center gap-1 px-2 border border-border bg-surface-2 text-text-1 hover:bg-surface-3 shrink-0"
                                  >
                                    {copiedField === 'badge' ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                                    <span>{copiedField === 'badge' ? 'Copied' : 'Copy'}</span>
                                  </button>
                                </div>

                                <div className="flex items-center justify-between gap-2 border border-border bg-surface-1 px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-mono uppercase text-text-3">New User Exam Invite</p>
                                    <p className="font-mono text-text-1 truncate">{sharedCredential.invitePath}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyLink('invite', sharedCredential.invitePath)}
                                    className="inline-flex h-7 items-center gap-1 px-2 border border-border bg-surface-2 text-text-1 hover:bg-surface-3 shrink-0"
                                  >
                                    {copiedField === 'invite' ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                                    <span>{copiedField === 'invite' ? 'Copied' : 'Copy'}</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {result.proctoringSummary.violations.length > 0 ? (
                              <ul className="mt-3 space-y-1.5 text-xs text-text-2 border-t border-border pt-3">
                                {result.proctoringSummary.violations.slice(0, 6).map((item) => (
                                  <li key={item.id} className="flex items-center justify-between gap-2">
                                    <span>{item.reason}</span>
                                    <span className="font-mono text-[11px] uppercase shrink-0 text-text-3">
                                      [{item.violationType}]
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="mt-1.5 text-xs text-text-3">
                                No integrity violations recorded.
                              </p>
                            )}
                          </div>
                        )}
                    </section>

                    {/* Topic Performance */}
                    {topicPerformance.length > 0 && (
                        <section className="border border-border bg-surface-1 p-5 sm:p-6">
                            <h2 className="text-sm font-mono font-semibold uppercase tracking-wider text-text-1 mb-4">
                                Topic Performance
                            </h2>
                            <div className="w-full h-56 bg-base/60 border border-border p-3 overflow-x-auto">
                                <ResponsiveContainer width="100%" height="100%" minWidth={280}>
                                    <BarChart data={topicPerformance} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                                        <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
                                        <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
                                        <Tooltip
                                            contentStyle={{
                                                backgroundColor: 'hsl(var(--card))',
                                                border: '1px solid hsl(var(--border))',
                                                color: 'hsl(var(--card-foreground))',
                                                borderRadius: '0px',
                                                fontSize: '12px',
                                            }}
                                            cursor={{ fill: 'hsl(var(--muted) / 0.3)' }}
                                        />
                                        <Bar dataKey="performance" fill="hsl(var(--primary))" radius={[0, 0, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </section>
                    )}

                    {/* Detailed Review with Quick Filter */}
                    <section className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className="text-sm font-mono font-semibold uppercase tracking-wider text-text-1">
                                Answer Review
                            </h2>
                            <div className="relative flex items-center gap-1 p-1 bg-surface-1 border border-border" role="tablist" aria-label="Filter reviewed questions">
                                {(
                                    [
                                        { id: 'all', label: `All (${questions.length})` },
                                        { id: 'incorrect', label: `Missed (${incorrectCount})` },
                                        { id: 'correct', label: `Correct (${correctCount})` },
                                    ] as const
                                ).map((tab) => {
                                    const active = reviewFilter === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => setReviewFilter(tab.id)}
                                            className={`relative inline-flex h-8 items-center rounded-none px-3 text-xs font-medium tabular-nums transition-[color,transform] duration-150 ease-ui active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                                active
                                                    ? 'text-primary-foreground font-semibold'
                                                    : 'text-text-2 hover:text-text-1'
                                            }`}
                                        >
                                            {active && <SlidingTabIndicator layoutId="results-filter-tab" />}
                                            <span className="relative z-10">{tab.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {reviewEntries.length === 0 ? (
                            <div className="border border-border bg-surface-1 p-8 text-center text-sm text-text-2">
                                {reviewFilter === 'incorrect'
                                    ? 'No missed questions in this exam.'
                                    : 'No questions match this filter.'}
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {reviewEntries.map(({ q, index: i, evaluation, isCorrect }) => {
                                    const references = Array.isArray(evaluation?.references) ? evaluation.references : [];
                                    const resolvedAnswer = formatPinnedAnswer(
                                        q.correctAnswer || evaluation?.correctAnswer,
                                        evaluation?.feedback
                                    );
                                    const isCollapsed = Boolean(collapsedCards[i]);

                                    return (
                                        <motion.article
                                            key={q.id || i}
                                            layout
                                            transition={LAYOUT_SPRING}
                                            data-testid={`result-card-${i}`}
                                            data-result-status={isCorrect ? 'correct' : 'incorrect'}
                                            className={`p-4 sm:p-5 rounded-none bg-card/80 border border-l-4 transition-colors ${
                                                isCorrect
                                                    ? 'border-emerald-500/45 border-l-emerald-500'
                                                    : 'border-red-500/45 border-l-red-500'
                                            }`}
                                        >
                                            <div className="flex items-start gap-3">
                                                <div
                                                    data-testid={`result-icon-${i}`}
                                                    className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border bg-background ${
                                                        isCorrect
                                                            ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                                                            : 'border-red-500/50 text-red-600 dark:text-red-400'
                                                    }`}
                                                    aria-label={isCorrect ? 'Correct answer' : 'Incorrect answer'}
                                                >
                                                    {isCorrect ? (
                                                        <CheckCircle2 className="size-4" aria-hidden="true" />
                                                    ) : (
                                                        <XCircle className="size-4" aria-hidden="true" />
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1 space-y-2.5">
                                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                                        <p className="font-semibold text-sm sm:text-base text-card-foreground break-words leading-snug">
                                                            {i + 1}. {q.question}
                                                        </p>
                                                        <div className="flex items-center gap-1.5 self-start shrink-0">
                                                            <QuestionPinButton
                                                                key={q.id || i}
                                                                question={q}
                                                                sourceTitle={config.title}
                                                                resolvedAnswer={resolvedAnswer || undefined}
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleCardCollapse(i)}
                                                                aria-expanded={!isCollapsed}
                                                                aria-label={isCollapsed ? `Expand question ${i + 1}` : `Collapse question ${i + 1}`}
                                                                className="inline-flex size-8 items-center justify-center rounded-none border border-border bg-surface-2 text-text-2 hover:text-text-1 hover:bg-surface-3 transition-[color,background-color,transform] duration-150 ease-ui active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                            >
                                                                <ChevronDown
                                                                    className={`size-3.5 transition-transform duration-200 ease-ui ${isCollapsed ? '-rotate-90' : ''}`}
                                                                    aria-hidden="true"
                                                                />
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <AnimatePresence initial={false}>
                                                        {!isCollapsed && (
                                                            <motion.div
                                                                key={`result-body-${i}`}
                                                                initial={{ opacity: 0, height: 0 }}
                                                                animate={{ opacity: 1, height: 'auto' }}
                                                                exit={{ opacity: 0, height: 0 }}
                                                                transition={{ duration: 0.2, ease: UI_EASE_OUT }}
                                                                className="overflow-hidden space-y-2.5"
                                                            >
                                                                <div className="space-y-1 text-xs sm:text-sm">
                                                                    {isCorrect ? (
                                                                        <p className="text-card-foreground">
                                                                            <span className="font-semibold">Answer:</span>{' '}
                                                                            <span className="text-muted-foreground">
                                                                                {resolvedAnswer || result.userAnswers[i] || 'No answer'}
                                                                            </span>
                                                                        </p>
                                                                    ) : (
                                                                        <>
                                                                            <p className="text-card-foreground">
                                                                                <span className="font-semibold">Your answer:</span>{' '}
                                                                                <span className="text-muted-foreground">
                                                                                    {result.userAnswers[i] || 'No answer'}
                                                                                </span>
                                                                            </p>
                                                                            {resolvedAnswer && (
                                                                                <p className="text-card-foreground">
                                                                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">Right answer:</span>{' '}
                                                                                    <span className="text-card-foreground font-medium">
                                                                                        {resolvedAnswer}
                                                                                    </span>
                                                                                </p>
                                                                            )}
                                                                        </>
                                                                    )}
                                                                </div>

                                                                {(() => {
                                                                    const shortExplanation = formatShortExplanation(evaluation?.feedback, resolvedAnswer);
                                                                    if (!shortExplanation) return null;
                                                                    return (
                                                                        <p
                                                                            data-testid={`result-explanation-${i}`}
                                                                            className="p-2.5 rounded-none bg-muted/40 border border-border text-xs sm:text-sm text-muted-foreground leading-relaxed"
                                                                        >
                                                                            {shortExplanation}
                                                                        </p>
                                                                    );
                                                                })()}

                                                                {references.length > 0 && (
                                                                    <div className="pt-2 border-t border-border">
                                                                        <p className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground mb-2">
                                                                            <BookOpen className="size-3.5" aria-hidden="true" />
                                                                            <span>Sources</span>
                                                                        </p>
                                                                        <div className="flex flex-wrap gap-2">
                                                                            {references.map((ref, refIdx) => (
                                                                                <a
                                                                                    key={`${ref.url}-${refIdx}`}
                                                                                    href={ref.url}
                                                                                    target="_blank"
                                                                                    rel="noopener noreferrer"
                                                                                    className="inline-flex h-8 items-center gap-1.5 rounded-none border border-border bg-background/80 px-2.5 text-xs text-foreground hover:border-foreground/50 hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                                >
                                                                                    <span className="max-w-[220px] truncate font-medium">{ref.title}</span>
                                                                                    <span className="text-[10px] text-muted-foreground">({ref.source})</span>
                                                                                    <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                                                                                </a>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            </div>
                                        </motion.article>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </div>

                {/* Bottom Action Footer */}
                <footer className="border-t border-border pt-6 pb-8 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-3">
                    <div className="flex flex-col sm:flex-row gap-2.5">
                        <Button onClick={handleRestart} size="lg" magnetic>
                            <RotateCw className="size-4" aria-hidden="true" />
                            <span>Take Another Exam</span>
                        </Button>
                        <Button variant="outline" size="lg" onClick={() => navigateTo('analytics')}>
                            <BarChart3 className="size-4" aria-hidden="true" />
                            <span>View Analytics</span>
                        </Button>
                        <Button variant="outline" size="lg" onClick={() => navigateTo('history')}>
                            <FolderArchive className="size-4" aria-hidden="true" />
                            <span>History</span>
                        </Button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                        <Button
                            variant="secondary"
                            size="lg"
                            onClick={handleDownloadReport}
                            loading={isDownloading}
                            aria-label="Download exam report"
                        >
                            <Download className="size-4" aria-hidden="true" />
                            <span aria-live="polite">{isDownloading ? 'Preparing report…' : 'Download Report'}</span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="lg"
                            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                            aria-label="Back to top"
                        >
                            <ArrowUp className="size-4" aria-hidden="true" />
                            <span>Top</span>
                        </Button>
                    </div>
                </footer>
                {downloadError && (
                    <p className="text-center text-sm text-destructive" role="alert">{downloadError}</p>
                )}
            </main>
        </div>
    );
};

export default ResultsScreen;
