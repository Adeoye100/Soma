import React, { useState, useEffect } from 'react';
import {
  Clock,
  FolderArchive,
  FileText,
  FileCheck,
  Trash2,
  ArrowRight,
  Sparkles,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Search,
  ExternalLink,
  ShieldCheck,
  ShieldAlert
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
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileRecord[]>([]);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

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

  // Filtered lists
  const filteredExams = history.filter((exam) => {
    const query = searchQuery.toLowerCase();
    const dateStr = exam.date ? formatDateTime(exam.date).toLowerCase() : '';
    return dateStr.includes(query) || (exam.feedback && exam.feedback.toLowerCase().includes(query));
  });

  const filteredFiles = uploadedFiles.filter((file) => {
    const query = searchQuery.toLowerCase();
    return (
      file.name.toLowerCase().includes(query) ||
      file.contentSnippet.toLowerCase().includes(query)
    );
  });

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

        {/* Tab Toggle Buttons */}
        <div className="flex items-center gap-1 p-1 bg-surface-2 border border-border">
          <button
            type="button"
            onClick={() => setActiveTab('exams')}
            className={`px-3 py-1.5 text-xs font-medium transition-all ${
              activeTab === 'exams'
                ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                : 'text-text-2 hover:text-text-1'
            }`}
          >
            Exam Sessions ({history.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('files')}
            className={`px-3 py-1.5 text-xs font-medium transition-all ${
              activeTab === 'files'
                ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                : 'text-text-2 hover:text-text-1'
            }`}
          >
            Uploaded Materials ({uploadedFiles.length})
          </button>
        </div>
      </div>

      {/* Search and Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-text-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'exams'
                ? 'Search exam history by date or feedback...'
                : 'Search uploaded materials by filename or keyword...'
            }
            className="w-full pl-9 pr-4 py-2 bg-surface-1 border border-border text-sm text-text-1 placeholder:text-text-3 focus:outline-none focus:border-white"
          />
        </div>

        {activeTab === 'exams' && history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="flex items-center justify-center gap-1.5 px-3 py-2 bg-surface-1 hover:bg-surface-2 border border-border text-xs text-text-2 hover:text-red-400 transition-colors"
          >
            <Trash2 className="size-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* TAB 1: Exam History */}
      {activeTab === 'exams' && (
        <div className="flex flex-col gap-3">
          {filteredExams.length === 0 ? (
            <div className="p-12 text-center bg-surface-1 border border-border flex flex-col items-center justify-center gap-3">
              <FolderArchive className="size-8 text-text-3" />
              <p className="text-sm text-text-2">
                No past exam sessions found. Complete your first assessment in the Studio.
              </p>
              <button
                type="button"
                onClick={() => onStartNewExam()}
                className="mt-2 px-4 py-2 bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all"
              >
                Go to Studio
              </button>
            </div>
          ) : (
            filteredExams.map((exam, idx) => {
              const formattedDate = formatDateTime(exam.date);
              const durationMins = Math.floor(exam.timeTaken / 60);
              const durationSecs = exam.timeTaken % 60;
              const isMastered = exam.score >= 80;

              return (
                <div
                  key={idx}
                  className="p-4 sm:p-5 bg-surface-1 border border-border hover:border-white/40 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                >
                  <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-text-3 flex items-center gap-1">
                        <Calendar className="size-3" />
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
                          className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 border border-border bg-surface-2 ${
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

                    <h4 className="text-base font-semibold text-text-1">
                      Session Assessment #{filteredExams.length - idx}
                    </h4>

                    <div className="flex items-center gap-4 text-xs font-mono text-text-2">
                      <span>Questions: {exam.totalQuestions}</span>
                      <span>·</span>
                      <span>
                        Time: {durationMins > 0 ? `${durationMins}m ` : ''}{durationSecs}s
                      </span>
                    </div>

                    {exam.feedback && (
                      <p className="text-xs text-text-2 line-clamp-1 italic mt-1">
                        "{exam.feedback}"
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-4 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                    <div className="flex flex-col items-end">
                      <span className="text-2xl font-bold font-mono text-text-1">
                        {exam.score}%
                      </span>
                      <span className="text-[10px] font-mono text-text-3">Accuracy</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onViewResult(exam)}
                      className="flex items-center gap-1.5 px-3 py-2 bg-surface-2 hover:bg-surface-3 text-text-1 border border-border hover:border-white text-xs font-medium transition-all"
                    >
                      <span>Review</span>
                      <ArrowRight className="size-3.5" />
                    </button>
                  </div>
                </div>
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
              <AlertCircle className="size-4 shrink-0 text-amber-400" />
              <span>{deleteNotice}</span>
            </div>
          )}
          {filteredFiles.length === 0 ? (
            <div className="p-12 text-center bg-surface-1 border border-border flex flex-col items-center justify-center gap-3">
              <FileText className="size-8 text-text-3" />
              <p className="text-sm text-text-2">
                No uploaded study materials found. Attach files in the Studio to archive them here.
              </p>
            </div>
          ) : (
            filteredFiles.map((file) => (
              <div
                key={file.id}
                className="p-4 sm:p-5 bg-surface-1 border border-border hover:border-white/40 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="size-10 bg-surface-2 border border-border flex items-center justify-center shrink-0 text-text-1">
                    <FileText className="size-5" />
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

                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-text-3">
                      <span>{formatFileSize(file.size)}</span>
                      <span>·</span>
                      <span>Uploaded {formatDateTime(file.uploadedAt)}</span>
                      {file.storedInBrowser && (
                        <>
                          <span>·</span>
                          <span>[Browser]</span>
                        </>
                      )}
                      {typeof file.compressedBytes === 'number' && file.compressedBytes > 0 && (
                        <>
                          <span>·</span>
                          <span>[Synced {formatFileSize(file.compressedBytes)}]</span>
                        </>
                      )}
                    </div>

                    <p className="text-xs text-text-2 line-clamp-2 mt-1">
                      {file.contentSnippet}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => handleLaunchFromFile(file)}
                    className="flex items-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all"
                    title="Generate personalized exam from this file"
                  >
                    <Sparkles className="size-3.5" />
                    <span>Generate Exam</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteFile(file)}
                    className="p-2 text-text-3 hover:text-red-400 hover:bg-surface-2 border border-border transition-colors"
                    title="Delete file"
                    aria-label="Delete file"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default Page3History;
