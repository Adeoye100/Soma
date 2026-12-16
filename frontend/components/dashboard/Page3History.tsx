import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  FolderArchive,
  FileText,
  Trash2,
  ArrowRight,
  Sparkles,
  Calendar,
  AlertCircle,
  Search,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ArrowUpDown
} from 'lucide-react';
import { ExamResult } from '../../types';
import { UploadedFileRecord } from './types';
import {
  deleteBrowserMaterial,
  getLocalIndexKey,
  hydrateMaterialContent,
  listBrowserMaterials,
  syncRemoteReplicasToBrowser,
} from '../../utils/browserMaterialStore';
import { getAuthToken } from '../../services/authToken';
import {
  DirectionalSlide,
  LAYOUT_SPRING,
  SlidingTabIndicator,
  UI_EASE_OUT,
} from '@/components/ui/motion-primitives';

type ExamSortKey = 'newest' | 'score' | 'questions';
type FileSortKey = 'newest' | 'name' | 'size';

interface Page3HistoryProps {
  userId?: string;
  history: ExamResult[];
  onViewResult: (result: ExamResult) => void;
  onClearHistory: () => void;
  onStartNewExam: (file?: UploadedFileRecord) => void;
}

export const Page3History: React.FC<Page3HistoryProps> = ({
  userId,
  history,
  onViewResult,
  onClearHistory,
  onStartNewExam,
}) => {
  const [activeTab, setActiveTab] = useState<'exams' | 'files'>('exams');
  const [tabDirection, setTabDirection] = useState<1 | -1>(1);
  const [examSort, setExamSort] = useState<ExamSortKey>('newest');
  const [fileSort, setFileSort] = useState<FileSortKey>('newest');
  const [expandedExamKey, setExpandedExamKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileRecord[]>([]);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

  const handleTabSelect = (next: 'exams' | 'files') => {
    if (next === activeTab) return;
    setTabDirection(next === 'files' ? 1 : -1);
    setActiveTab(next);
  };

  // Load uploaded files synchronously from account-scoped localStorage, then hydrate from browser IndexedDB and synced database replicas
  useEffect(() => {
    let active = true;
    const indexKey = getLocalIndexKey(userId);
    try {
      const saved = localStorage.getItem(indexKey);
      if (saved) {
        setUploadedFiles(JSON.parse(saved));
      } else {
        setUploadedFiles([]);
      }
    } catch {
      setUploadedFiles([]);
    }

    void (async () => {
      try {
        const local = await listBrowserMaterials(userId);
        if (active && local.length > 0) {
          setUploadedFiles(local);
        }
        const token = await getAuthToken().catch(() => null);
        if (token) {
          const synced = await syncRemoteReplicasToBrowser(token, userId);
          if (active && synced.length > 0) {
            setUploadedFiles(synced);
          }
        }
      } catch {
        // ignore background hydration errors
      }
    })();

    return () => {
      active = false;
    };
  }, [userId]);

  const handleDeleteFile = (file: UploadedFileRecord) => {
    setDeleteNotice(null);
    const updated = uploadedFiles.filter((f) => f.id !== file.id);
    setUploadedFiles(updated);
    void deleteBrowserMaterial(file.id, file.replicaId, undefined, userId).then((res) => {
      if (file.replicaId && !res.remoteDeleted) {
        setDeleteNotice('Removed locally. The cloud backup could not be deleted right now.');
      }
    });
  };

  const handleLaunchFromFile = (file: UploadedFileRecord) => {
    if (typeof file.fullContent === 'string' && file.fullContent.trim().length > 0) {
      onStartNewExam(file);
      return;
    }
    void hydrateMaterialContent(file, undefined, userId).then((hydrated) => {
      onStartNewExam(hydrated);
    });
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
  };

  const formatDateTime = (isoString?: string): string => {
    if (!isoString) return 'Recent';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return 'Recent';
    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Filtered and sorted lists (animated via Framer Motion layout)
  const filteredExams = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const matched = history
      .map((exam, originalIndex) => ({
        exam,
        key: `${exam.date || 'exam'}-${exam.config?.title || originalIndex}-${originalIndex}`,
        originalIndex,
      }))
      .filter(({ exam }) => {
        const dateStr = exam.date ? formatDateTime(exam.date).toLowerCase() : '';
        const titleStr = (exam.config?.title || '').toLowerCase();
        return (
          dateStr.includes(query) ||
          titleStr.includes(query) ||
          (exam.feedback && exam.feedback.toLowerCase().includes(query))
        );
      });

    return matched.sort((a, b) => {
      if (examSort === 'score') return (b.exam.score || 0) - (a.exam.score || 0);
      if (examSort === 'questions') return (b.exam.totalQuestions || 0) - (a.exam.totalQuestions || 0);
      const timeA = a.exam.date ? new Date(a.exam.date).getTime() : 0;
      const timeB = b.exam.date ? new Date(b.exam.date).getTime() : 0;
      return timeB - timeA || a.originalIndex - b.originalIndex;
    });
  }, [history, searchQuery, examSort]);

  const filteredFiles = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const matched = uploadedFiles.filter((file) => {
      return (
        file.name.toLowerCase().includes(query) ||
        file.contentSnippet.toLowerCase().includes(query)
      );
    });

    return [...matched].sort((a, b) => {
      if (fileSort === 'name') return a.name.localeCompare(b.name);
      if (fileSort === 'size') return (b.size || 0) - (a.size || 0);
      const timeA = a.uploadedAt ? new Date(a.uploadedAt).getTime() : 0;
      const timeB = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
      return timeB - timeA;
    });
  }, [uploadedFiles, searchQuery, fileSort]);

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-6 py-4 px-4 sm:px-6">
      {/* Header and Sub-Navigation Tabs */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 bg-surface-1 border border-border">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs font-mono text-text-3 uppercase tracking-wider">
            <Clock className="size-3.5 text-text-1" />
            <span>Archive</span>
          </div>
          <h2
            className="text-2xl sm:text-3xl font-medium tracking-tight text-text-1 font-serif"
            style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
          >
            History & Study Materials
          </h2>
        </div>

        {/* Tab Toggle Buttons with shared sliding indicator */}
        <div className="relative flex items-center gap-1 p-1 bg-surface-2 border border-border" role="group" aria-label="Archive sections">
          <button
            type="button"
            aria-pressed={activeTab === 'exams'}
            onClick={() => handleTabSelect('exams')}
            className={`relative inline-flex h-8 items-center rounded-none px-3 text-xs font-medium transition-[color,transform] duration-150 ease-ui active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
              activeTab === 'exams'
                ? 'text-primary-foreground font-semibold'
                : 'text-text-2 hover:text-text-1'
            }`}
          >
            {activeTab === 'exams' && <SlidingTabIndicator layoutId="history-archive-tab" />}
            <span className="relative z-10">Exam Sessions ({history.length})</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'files'}
            onClick={() => handleTabSelect('files')}
            className={`relative inline-flex h-8 items-center rounded-none px-3 text-xs font-medium transition-[color,transform] duration-150 ease-ui active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
              activeTab === 'files'
                ? 'text-primary-foreground font-semibold'
                : 'text-text-2 hover:text-text-1'
            }`}
          >
            {activeTab === 'files' && <SlidingTabIndicator layoutId="history-archive-tab" />}
            <span className="relative z-10">Uploaded Materials ({uploadedFiles.length})</span>
          </button>
        </div>
      </div>

      {/* Search, Sort and Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-text-3" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={activeTab === 'exams' ? 'Search exam history' : 'Search uploaded materials'}
            placeholder={
              activeTab === 'exams'
                ? 'Search exams…'
                : 'Search files…'
            }
            className="h-9 w-full rounded-none pl-9 pr-4 bg-surface-1 border border-border text-sm text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex h-9 items-center gap-1.5 border border-border bg-surface-1 px-2.5 text-xs text-text-2">
            <ArrowUpDown className="size-3.5 text-text-3 shrink-0" aria-hidden="true" />
            {activeTab === 'exams' ? (
              <select
                aria-label="Sort exam sessions"
                value={examSort}
                onChange={(e) => setExamSort(e.target.value as ExamSortKey)}
                className="bg-transparent text-xs text-text-1 focus:outline-none"
              >
                <option value="newest">Newest</option>
                <option value="score">Highest Score</option>
                <option value="questions">Most Questions</option>
              </select>
            ) : (
              <select
                aria-label="Sort uploaded materials"
                value={fileSort}
                onChange={(e) => setFileSort(e.target.value as FileSortKey)}
                className="bg-transparent text-xs text-text-1 focus:outline-none"
              >
                <option value="newest">Newest</option>
                <option value="name">Name A–Z</option>
                <option value="size">Largest</option>
              </select>
            )}
          </div>

          {activeTab === 'exams' && history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-none px-3.5 bg-surface-1 hover:bg-surface-2 hover:border-red-500/50 border border-border text-xs font-medium text-text-2 hover:text-red-400 transition-[color,background-color,border-color,transform] duration-150 ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Clear History</span>
            </button>
          )}
        </div>
      </div>

      {/* Direction-aware archive panel switcher */}
      <div className="overflow-hidden">
        <DirectionalSlide slideKey={activeTab} direction={tabDirection} distance={24}>
          {/* TAB 1: Exam History */}
          {activeTab === 'exams' && (
            <div className="flex flex-col gap-3">
              {filteredExams.length === 0 ? (
                <div className="p-10 text-center bg-surface-1 border border-border flex flex-col items-center justify-center gap-3">
                  <FolderArchive className="size-7 text-text-3" aria-hidden="true" />
                  <p className="text-sm text-text-2">
                    No past exams yet. Start one in New Exam.
                  </p>
                  <button
                    type="button"
                    onClick={() => onStartNewExam()}
                    className="mt-1 inline-flex h-9 items-center rounded-none border border-primary bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-[background-color,transform] duration-150 ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
                  >
                    New Exam
                  </button>
                </div>
              ) : (
                filteredExams.map(({ exam, key }, idx) => {
                  const formattedDate = formatDateTime(exam.date);
                  const durationMins = Math.floor(exam.timeTaken / 60);
                  const durationSecs = exam.timeTaken % 60;
                  const isMastered = exam.score >= 80;
                  const examLabel = exam.config?.title?.trim() || `Exam #${filteredExams.length - idx}`;
                  const isExpanded = expandedExamKey === key;
                  const correctAnswers = Array.isArray(exam.evaluations)
                    ? exam.evaluations.filter((ev) => ev.isCorrect).length
                    : null;

                  return (
                    <motion.div
                      key={key}
                      layout
                      transition={LAYOUT_SPRING}
                      className="p-4 sm:p-5 bg-surface-1 border border-border hover:border-foreground/40 transition-colors flex flex-col gap-3"
                    >
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                        <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono text-text-3 flex items-center gap-1">
                              <Calendar className="size-3" aria-hidden="true" />
                              {formattedDate}
                            </span>
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 uppercase ${
                                isMastered
                                  ? 'bg-primary text-primary-foreground font-semibold'
                                  : 'bg-surface-2 text-text-2 border border-border'
                              }`}
                            >
                              {isMastered ? '[Mastered]' : '[Completed]'}
                            </span>
                            {exam.proctoringSummary && (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-mono tabular-nums px-2 py-0.5 border border-border bg-surface-2 ${
                                  exam.proctoringSummary.flagged
                                    ? 'border-l-2 border-l-red-500 text-text-1'
                                    : 'border-l-2 border-l-emerald-500 text-text-2'
                                }`}
                              >
                                {exam.proctoringSummary.flagged ? (
                                  <ShieldAlert className="size-3 text-red-500" aria-hidden="true" />
                                ) : (
                                  <ShieldCheck className="size-3 text-emerald-500" aria-hidden="true" />
                                )}
                                <span>
                                  Integrity {exam.proctoringSummary.integrityScore}%
                                  {exam.proctoringSummary.flagged ? ' [Flagged]' : ''}
                                </span>
                              </span>
                            )}
                          </div>

                          <h4 className="text-base font-semibold text-text-1 truncate">
                            {examLabel}
                          </h4>

                          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-text-2">
                            <span>{exam.totalQuestions} Qs</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {durationMins > 0 ? `${durationMins}m ` : ''}{durationSecs}s
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                          <div className="flex flex-col items-end mr-1">
                            <span className="text-2xl font-bold font-mono tabular-nums text-text-1">
                              {Math.round(exam.score)}%
                            </span>
                            <span className="text-[10px] font-mono text-text-3">Accuracy</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedExamKey(isExpanded ? null : key)}
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? `Collapse details for ${examLabel}` : `Expand details for ${examLabel}`}
                            className="inline-flex size-9 items-center justify-center rounded-none bg-surface-2 hover:bg-surface-3 text-text-2 hover:text-text-1 border border-border transition-[color,background-color,transform] duration-150 ease-ui active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
                          >
                            <ChevronDown
                              className={`size-4 transition-transform duration-200 ease-ui ${isExpanded ? 'rotate-180' : ''}`}
                              aria-hidden="true"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => onViewResult(exam)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-none px-3.5 bg-surface-2 hover:bg-surface-3 text-text-1 border border-border hover:border-foreground/50 text-xs font-medium transition-[color,background-color,border-color,transform] duration-150 ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
                          >
                            <span>Review</span>
                            <ArrowRight className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            key={`${key}-details`}
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.22, ease: UI_EASE_OUT }}
                            className="overflow-hidden"
                          >
                            <div className="pt-3 border-t border-border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                              <div>
                                <p className="text-[10px] font-mono uppercase text-text-3">Format</p>
                                <p className="text-text-1 font-medium capitalize mt-0.5">
                                  {exam.config?.type || 'Objective'}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-mono uppercase text-text-3">Difficulty</p>
                                <p className="text-text-1 font-medium capitalize mt-0.5">
                                  {exam.config?.difficulty || 'Intermediate'}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-mono uppercase text-text-3">Score Breakdown</p>
                                <p className="text-text-1 font-mono tabular-nums mt-0.5">
                                  {correctAnswers !== null ? `${correctAnswers}/${exam.totalQuestions} correct` : `${Math.round(exam.score)}%`}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-mono uppercase text-text-3">Topics</p>
                                <p className="text-text-2 truncate mt-0.5">
                                  {exam.config?.topics || 'General review'}
                                </p>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: Uploaded Materials Archive */}
          {activeTab === 'files' && (
            <div className="flex flex-col gap-3">
              {deleteNotice && (
                <div className="p-3 bg-amber-950/40 border border-amber-700 text-amber-200 text-xs flex items-center gap-2" role="status">
                  <AlertCircle className="size-4 shrink-0 text-amber-400" aria-hidden="true" />
                  <span>{deleteNotice}</span>
                </div>
              )}
              {filteredFiles.length === 0 ? (
                <div className="p-10 text-center bg-surface-1 border border-border flex flex-col items-center justify-center gap-3">
                  <FileText className="size-7 text-text-3" aria-hidden="true" />
                  <p className="text-sm text-text-2">
                    No uploaded files yet. Attach notes in New Exam to save them here.
                  </p>
                </div>
              ) : (
                filteredFiles.map((file) => (
                  <motion.div
                    key={file.id}
                    layout
                    transition={LAYOUT_SPRING}
                    className="p-4 sm:p-5 bg-surface-1 border border-border hover:border-foreground/40 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="size-9 bg-surface-2 border border-border flex items-center justify-center shrink-0 text-text-1">
                        <FileText className="size-4" aria-hidden="true" />
                      </div>

                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-semibold text-text-1 truncate max-w-sm">
                            {file.name}
                          </h4>
                          <span className="text-[10px] font-mono uppercase bg-surface-2 text-text-3 px-1.5 py-0.5 border border-border">
                            {file.type.split('/').pop() || 'DOCUMENT'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono tabular-nums text-text-3">
                          <span>{formatFileSize(file.size)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateTime(file.uploadedAt)}</span>
                          {file.storedInBrowser && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>[Browser]</span>
                            </>
                          )}
                          {typeof file.compressedBytes === 'number' && file.compressedBytes > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>[Synced {formatFileSize(file.compressedBytes)}]</span>
                            </>
                          )}
                        </div>

                        <p className="text-xs text-text-2 line-clamp-1 mt-0.5">
                          {file.contentSnippet}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                      <button
                        type="button"
                        onClick={() => handleLaunchFromFile(file)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-none border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-[background-color,transform] duration-150 ease-ui active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
                        title="Generate personalized exam from this file"
                      >
                        <Sparkles className="size-3.5" aria-hidden="true" />
                        <span>Generate Exam</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteFile(file)}
                        className="inline-flex size-9 items-center justify-center rounded-none text-text-3 hover:text-red-400 hover:bg-surface-2 hover:border-red-500/50 border border-border transition-[color,background-color,border-color,transform] duration-150 ease-ui active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
                        title="Delete file"
                        aria-label="Delete file"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          )}
        </DirectionalSlide>
      </div>
    </div>
  );
};

export default Page3History;
