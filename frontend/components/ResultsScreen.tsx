import React, { useMemo, useRef, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { ExamResult } from '../types';
import { CheckCircle2, XCircle, Download, RotateCw, ExternalLink, BookOpen, ShieldCheck, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ShaderBackground from './ShaderBackground';
import QuestionPinButton from './QuestionPinButton';
import { formatPinnedAnswer } from '../services/pinnedQuestions';

declare global {
  interface Window {
    jspdf: any;
    html2canvas: any;
  }
}

interface ResultsScreenProps {
  result: ExamResult;
  onRestart: (result: ExamResult) => void;
}

const ResultsScreen: React.FC<ResultsScreenProps> = ({ result, onRestart }) => {
    const reportRef = useRef<HTMLDivElement>(null);
    const [isDownloading, setIsDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState<string | null>(null);
    const { questions, evaluations, config } = result;

    const totalScore = useMemo(() => evaluations.reduce((sum, e) => sum + e.score, 0), [evaluations]);
    const maxScore = evaluations.length * 10;
    const accuracy = maxScore > 0 ? (totalScore / maxScore) * 100 : 0;

    const topicPerformance = useMemo(() => {
        const topics: { [key: string]: { score: number, total: number } } = {};
        evaluations.forEach(ev => {
            if (!topics[ev.topic]) {
                topics[ev.topic] = { score: 0, total: 0 };
            }
            topics[ev.topic].score += ev.score;
            topics[ev.topic].total += 10;
        });

        return Object.entries(topics).map(([name, data]) => ({
            name,
            performance: (data.score / data.total) * 100,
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
body{margin:0;background:#09090b;color:#f4f4f5;font:15px/1.6 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:900px;margin:0 auto;padding:40px 24px}h1{margin:0 0 24px;font-size:30px}h2{margin:32px 0 12px;font-size:20px}
.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.stat,.question{border:1px solid #27272a;background:#121215;padding:16px;border-radius:10px}.question-correct{border-color:rgba(16,185,129,.45);border-left:4px solid #10b981}.question-wrong{border-color:rgba(239,68,68,.45);border-left:4px solid #ef4444}.stat strong{display:block;font-size:28px;margin-top:4px}.label{color:#a1a1aa;font-size:12px;text-transform:uppercase;letter-spacing:.08em}.question{margin-top:12px}.answer{margin-top:12px;color:#d4d4d8}.feedback{margin-top:12px;padding:12px;background:#18181b;border:1px solid #27272a;color:#d4d4d8;border-radius:8px}.refs{margin-top:10px;display:flex;flex-wrap:wrap;gap:8px}.refs a{color:#60a5fa;text-decoration:none;font-size:13px;border:1px solid #27272a;padding:4px 8px;border-radius:6px}.feedback strong,.answer strong{color:#f4f4f5}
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

    const handleRestart = () => {
        const resultToSave: ExamResult = { ...result, score: accuracy, totalQuestions: questions.length };
        onRestart(resultToSave);
    }

    return (
        <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 animate-fade-in">
             <div ref={reportRef} className="bg-card text-card-foreground border border-border p-3 sm:p-6 md:p-8 rounded-xl shadow-xs transition-colors duration-200">
                <ShaderBackground><div className="p-4 sm:p-6 md:p-8 text-card-foreground">
                    <h2 className="text-2xl sm:text-3xl font-bold text-center text-primary mb-6 transition-colors duration-200">Exam Results</h2>

                    {/* Summary */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 mb-8">
                        <div className="bg-muted/50 border border-border/50 p-4 sm:p-6 rounded-xl text-center transition-colors duration-200">
                            <h3 className="text-sm sm:text-base font-semibold text-muted-foreground transition-colors duration-200">Accuracy</h3>
                            <p className={`text-3xl sm:text-4xl font-bold ${accuracy >= 70 ? 'text-success' : 'text-destructive'}`}>{accuracy.toFixed(1)}%</p>
                        </div>
                        <div className="bg-muted/50 border border-border/50 p-4 sm:p-6 rounded-xl text-center transition-colors duration-200">
                             <h3 className="text-sm sm:text-base font-semibold text-muted-foreground transition-colors duration-200">Correct</h3>
                            <p className="text-3xl sm:text-4xl font-bold text-foreground transition-colors duration-200">{evaluations.filter(e => e.isCorrect).length}/{evaluations.length}</p>
                        </div>
                         <div className="bg-muted/50 border border-border/50 p-4 sm:p-6 rounded-xl text-center transition-colors duration-200">
                             <h3 className="text-sm sm:text-base font-semibold text-muted-foreground transition-colors duration-200">Type</h3>
                            <p className="text-xl sm:text-2xl font-bold text-foreground capitalize transition-colors duration-200">{config.type}</p>
                        </div>
                    </div>

                    {/* Proctoring Integrity Summary (shown only for proctored exams) */}
                    {result.proctoringSummary && (
                      <div
                        data-testid="exam-integrity-summary"
                        className={`mb-8 p-4 sm:p-5 bg-card/80 border border-border border-l-4 ${
                          result.proctoringSummary.flagged
                            ? 'border-l-red-500'
                            : result.proctoringSummary.integrityScore < 90
                              ? 'border-l-amber-500'
                              : 'border-l-emerald-500'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                          <div className="flex items-center gap-2">
                            {result.proctoringSummary.flagged ? (
                              <ShieldAlert className="size-4 text-red-500" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="size-4 text-emerald-500" aria-hidden="true" />
                            )}
                            <h3 className="text-sm font-semibold text-foreground">
                              Exam Integrity Summary
                            </h3>
                            <span className="text-xs font-mono text-muted-foreground">
                              {result.proctoringSummary.flagged ? '[Flagged]' : '[Verified]'}
                            </span>
                          </div>
                          <span className="text-sm font-mono font-semibold text-foreground">
                            {result.proctoringSummary.integrityScore}% Integrity · {result.proctoringSummary.totalViolations}{' '}
                            {result.proctoringSummary.totalViolations === 1 ? 'event' : 'events'}
                          </span>
                        </div>

                        {result.proctoringSummary.violations.length > 0 ? (
                          <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground border-t border-border pt-3">
                            {result.proctoringSummary.violations.slice(0, 6).map((item) => (
                              <li key={item.id} className="flex items-center justify-between gap-2">
                                <span>{item.reason}</span>
                                <span className="font-mono text-[11px] uppercase shrink-0">
                                  [{item.violationType}]
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            No integrity violations recorded during this sitting.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Topic Performance */}
                    <div className="mb-8">
                        <h3 className="text-xl sm:text-2xl font-bold mb-4 transition-colors duration-200">Topic Performance</h3>
                        <div className="w-full h-64 sm:h-80 bg-muted/30 border border-border/40 p-3 sm:p-4 rounded-xl overflow-x-auto transition-colors duration-200">
                            <ResponsiveContainer width="100%" height="100%" minWidth={300}>
                                <BarChart data={topicPerformance} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
                                    <YAxis unit="%" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
                                    <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', color: 'hsl(var(--card-foreground))', borderRadius: '8px', fontSize: '12px' }} cursor={{fill: 'hsl(var(--muted) / 0.3)'}} />
                                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                                    <Bar dataKey="performance" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Detailed Review */}
                    <div>
                        <h3 className="text-xl sm:text-2xl font-bold mb-4 transition-colors duration-200">Review</h3>
                        <div className="space-y-4 sm:space-y-6">
                            {questions.map((q, i) => {
                                const evaluation = evaluations[i];
                                const isCorrect = Boolean(evaluation?.isCorrect);
                                const references = Array.isArray(evaluation?.references) ? evaluation.references : [];
                                const resolvedAnswer = formatPinnedAnswer(
                                    q.correctAnswer || evaluation?.correctAnswer,
                                    evaluation?.feedback
                                );

                                return (
                                    <div
                                        key={q.id || i}
                                        data-testid={`result-card-${i}`}
                                        data-result-status={isCorrect ? 'correct' : 'incorrect'}
                                        className={`p-3 sm:p-5 rounded-xl bg-card/80 border border-l-4 transition-colors duration-200 ${
                                            isCorrect
                                                ? 'border-emerald-500/45 border-l-emerald-500'
                                                : 'border-red-500/45 border-l-red-500'
                                        }`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <div
                                                data-testid={`result-icon-${i}`}
                                                className={`mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border bg-background ${
                                                    isCorrect
                                                        ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                                                        : 'border-red-500/50 text-red-600 dark:text-red-400'
                                                }`}
                                                aria-label={isCorrect ? 'Correct answer' : 'Incorrect answer'}
                                            >
                                                {isCorrect ? (
                                                    <CheckCircle2 className="h-4 w-4" />
                                                ) : (
                                                    <XCircle className="h-4 w-4" />
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                                    <p className="font-semibold text-sm sm:text-base text-card-foreground break-words transition-colors duration-200">
                                                        {i + 1}. {q.question}
                                                    </p>
                                                    <QuestionPinButton
                                                        key={q.id || i}
                                                        question={q}
                                                        sourceTitle={config.title}
                                                        resolvedAnswer={resolvedAnswer || undefined}
                                                        className="self-start shrink-0"
                                                    />
                                                </div>

                                                <p className="text-xs sm:text-sm mt-2 text-card-foreground">
                                                    <span className="font-semibold text-card-foreground">Your Answer:</span>{' '}
                                                    <span className="text-muted-foreground transition-colors duration-200">
                                                        {result.userAnswers[i] || 'No answer'}
                                                    </span>
                                                </p>

                                                {!isCorrect && resolvedAnswer && (
                                                    <p className="text-xs sm:text-sm mt-1 text-card-foreground">
                                                        <span className="font-semibold text-card-foreground">Correct Answer:</span>{' '}
                                                        <span className="text-muted-foreground transition-colors duration-200">
                                                            {resolvedAnswer}
                                                        </span>
                                                    </p>
                                                )}

                                                <div className="mt-3 p-2.5 sm:p-3 rounded-lg bg-muted/60 border border-border/50 transition-colors duration-200">
                                                    <p className="font-semibold text-xs sm:text-sm text-card-foreground transition-colors duration-200">Feedback:</p>
                                                    <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 transition-colors duration-200">
                                                        {evaluation?.feedback || 'No feedback available.'}
                                                    </p>
                                                </div>

                                                {references.length > 0 && (
                                                    <div className="mt-3 pt-2.5 border-t border-border/50">
                                                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                                                            <BookOpen className="h-3.5 w-3.5" />
                                                            <span>Verified References</span>
                                                        </p>
                                                        <div className="flex flex-wrap gap-2">
                                                            {references.map((ref, refIdx) => (
                                                                <a
                                                                    key={`${ref.url}-${refIdx}`}
                                                                    href={ref.url}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/80 px-2.5 py-1 text-xs text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                                                                >
                                                                    <span className="max-w-[240px] truncate font-medium">{ref.title}</span>
                                                                    <span className="text-[10px] text-muted-foreground">({ref.source})</span>
                                                                    <ExternalLink className="h-3 w-3 flex-shrink-0 text-muted-foreground" />
                                                                </a>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div></ShaderBackground>
            </div>

            {/* Action Buttons */}
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center sm:gap-4">
                <Button variant="outline" onClick={handleRestart} className="w-full sm:w-auto h-11 px-6">
                    <RotateCw className="h-4 w-4 mr-2" />
                    <span>Take Another</span>
                </Button>
                <Button onClick={handleDownloadReport} loading={isDownloading} className="w-full sm:w-auto h-11 px-6" aria-label="Download exam report">
                    <Download className="h-4 w-4 mr-2" />
                    <span aria-live="polite">{isDownloading ? 'Preparing report…' : 'Download report'}</span>
                </Button>
            </div>
            {downloadError && (
                <p className="mt-3 text-center text-sm text-destructive" role="alert">{downloadError}</p>
            )}
        </div>
    );
};

export default ResultsScreen;
