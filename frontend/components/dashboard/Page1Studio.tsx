import React, { useState, useEffect, useRef } from 'react';
import { User } from '@supabase/supabase-js';
import { useAuth as useClerkAuth } from '@clerk/react';
import { AnimatePresence, motion, Reorder } from 'framer-motion';
import {
  Upload,
  FileText,
  X,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Clock,
  ArrowUp,
  AlertCircle,
  Info,
  LoaderCircle,
  ShieldCheck,
  ShieldOff,
  GripVertical
} from 'lucide-react';
import { ExamConfig, ExamType, Difficulty, TimeIntensity, Material, Question } from '../../types';
import { generateExam, getDailyExamQuota, DailyExamQuota } from '../../services/geminiService';
import {
  proctorApi,
  readProctoringPreference,
  writeProctoringPreference,
} from '../../services/proctorApi';
import FaceEnrollmentModal from '../proctoring/FaceEnrollmentModal';
import PreExamCheckModal from '../proctoring/PreExamCheckModal';
import { extractDocumentWithMeta } from '../../utils/extractText';
import { humanizeError } from '../../utils/errorMessages';
import { hydrateMaterialContent, saveBrowserMaterial } from '../../utils/browserMaterialStore';
import {
  getMarketplaceSuggestions,
  MarketplaceExamCard,
  startMarketplaceExam,
} from '../../services/marketplaceApi';
import { extractCourseCodeFromText } from '../../utils/browserDocumentExtractor';
import { UploadedFileRecord } from './types';
import Loader from '../Loader';
import { useMagneticHover } from '../../utils/animeMotion';
import { LAYOUT_SPRING, UI_EASE_OUT, UndoToast, UndoToastItem } from '@/components/ui/motion-primitives';

interface Page1StudioProps {
  user: User;
  onExamStart: (questions: Question[], config: ExamConfig) => void;
  onFileUploaded?: (file: UploadedFileRecord) => void;
  initialMaterial?: UploadedFileRecord;
  onOpenMarketplace?: () => void;
  onOpenWallet?: () => void;
}

// Time-based welcome message pools fitting the exam / study context strictly from the user's list:
const MORNING_MESSAGES: string[] = [
  "Good morning, {name}. Easy pace or full tilt?",
  "Morning, {name}. What's first up?",
  "Morning, {name}. Let's make it count.",
  "Quiet morning to think clearly, {name}.",
  "Bright and early. What are we tackling, {name}?",
  "Before the day gets loud, what's the plan, {name}?",
  "Fresh morning, blank slate, {name}.",
  "A clean start to the day, {name}.",
  "Good morning, {name}. One thing at a time.",
  "Morning, {name}. What's the main thing today?",
  "Clear head, open canvas, {name}.",
  "Starting fresh. Where's your head at, {name}?",
  "Good morning, {name}. Ready to sketch things out?",
  "Crisp start. What's worth doing first, {name}?",
  "First task of the day. What is it, {name}?",
  "Let's get the morning moving, {name}.",
  "Back at it, {name}.",
  "Welcome back to the desk, {name}.",
  "What's the focus, {name}?",
  "Let's make some headway, {name}."
];

const AFTERNOON_MESSAGES: string[] = [
  "Good afternoon, {name}.",
  "Midday check-in. What's next, {name}?",
  "Keeping the momentum going, {name}.",
  "Afternoon, {name}. Ready for the next stretch?",
  "Afternoon focus. Let's narrow it down, {name}.",
  "Second wind. What's on the table, {name}?",
  "Good afternoon, {name}. Let's finish strong.",
  "One good afternoon sprint. What's the target, {name}?",
  "Good afternoon, {name}. Where are we at?",
  "Steady pace. What's in the queue, {name}?",
  "Mid-afternoon clarity starts here, {name}.",
  "What's the afternoon priority, {name}?",
  "Good afternoon, {name}. Let's clear a few things off.",
  "Back from a breather? Let's go, {name}.",
  "Picking up the pace, {name}?",
  "Floor's yours, {name}.",
  "Let's dig in, {name}.",
  "What are we untangling today, {name}?",
  "What needs a second pair of eyes, {name}?"
];

const EVENING_NIGHT_MESSAGES: string[] = [
  "Good evening, {name}.",
  "Quiet hours. Best time to think, {name}.",
  "Evening, {name}. Winding down or just starting?",
  "Late-night clarity hits different, {name}.",
  "The world's quiet. What are we working on, {name}?",
  "Soft lighting, sharp focus, {name}.",
  "Evening session. What's the focus, {name}?",
  "Good evening, {name}. Slow and steady.",
  "One more pass before calling it a night, {name}?",
  "Late night, clear signal, {name}.",
  "Quiet desk, no distractions, {name}.",
  "Evening calm. Where should we look, {name}?",
  "Still awake? Let's put it to good use, {name}.",
  "Good evening, {name}. Take your time.",
  "Still thinking about it? Let's get it down, {name}.",
  "Midnight notebook is open, {name}.",
  "Ready for round two, {name}?",
  "Think out loud. I'm listening, {name}.",
  "Point me at the hard part, {name}."
];

const getRandomWelcomeMessage = (hour: number): string => {
  let pool: string[];
  if (hour >= 5 && hour < 12) {
    pool = MORNING_MESSAGES;
  } else if (hour >= 12 && hour < 18) {
    pool = AFTERNOON_MESSAGES;
  } else {
    pool = EVENING_NIGHT_MESSAGES;
  }
  const index = Math.floor(Math.random() * pool.length);
  return pool[index];
};

const isTopicOutlineText = (text: string): boolean => {
  const cleaned = text.trim();
  if (!cleaned) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 120) return true;

  const lines = cleaned.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length === 0) return false;

  const avgWordsPerLine = words.length / lines.length;
  const proseSentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.split(/\s+/).filter(Boolean).length >= 12 && /[.!?]$/.test(s));

  const outlineLineRegex = /^(?:[-*\u2022\u25e6\u25aa\u2023\u25ba]|->|=>|\d+[.)]|[a-zA-Z][.)]|[IVXivx]+[.)]|#{1,6}\s)/;
  const headingOrBulletLines = lines.filter(
    line => outlineLineRegex.test(line) || line.endsWith(':') || line.split(/\s+/).filter(Boolean).length <= 6
  );

  return proseSentences.length < 2 && (avgWordsPerLine < 9 || headingOrBulletLines.length / lines.length >= 0.6);
};

const STANDARD_MAX_MATERIALS = 3;
const STANDARD_MAX_FILE_MB = 50;
const ADMIN_MAX_FILE_MB = 100;
const ADMIN_EXEMPT_EMAILS = new Set([
  'adeoyeopeyemi951@gmail.com',
  'adeptswe@gmail.com',
]);

export const Page1Studio: React.FC<Page1StudioProps> = ({
  user,
  onExamStart,
  onFileUploaded,
  initialMaterial,
  onOpenMarketplace,
  onOpenWallet,
}) => {
  const { getToken } = useClerkAuth();
  const rawUserName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Learner';
  const nameParts = rawUserName.trim().split(/\s+/);
  const displayName = nameParts.length > 1 ? `${nameParts[0]} ${nameParts[1][0].toUpperCase()}.` : nameParts[0];

  const initialMaterialContent = initialMaterial?.fullContent?.trim() || '';
  const initialMaterialTopic = initialMaterial?.name.replace(/\.[^/.]+$/, '') || '';
  const initialMaterialEntry: Material | null = initialMaterialContent
    ? {
        name: initialMaterial?.name || 'Study material',
        content: initialMaterialContent,
        mimeType: initialMaterial?.mimeType || initialMaterial?.type || 'text/plain',
        method: initialMaterial?.method,
        confidence: initialMaterial?.confidence,
        pages: initialMaterial?.pages,
        warnings: initialMaterial?.warnings,
        processingTimeMs: initialMaterial?.processingTimeMs,
      }
    : null;

  // Random, time-based welcome message initialized on mount/refresh/view switch
  const [welcomeTemplate, setWelcomeTemplate] = useState<string>(() => {
    return getRandomWelcomeMessage(new Date().getHours());
  });

  useEffect(() => {
    setWelcomeTemplate(getRandomWelcomeMessage(new Date().getHours()));
  }, []);

  // Exam Generation State
  const [promptText, setPromptText] = useState(initialMaterialTopic);
  const [materials, setMaterials] = useState<Material[]>(() => initialMaterialEntry ? [initialMaterialEntry] : []);
  const [showConfig, setShowConfig] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);
  const launchBtnRef = useMagneticHover<HTMLButtonElement>({ strength: 5 });
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractingFileName, setExtractingFileName] = useState<string | null>(null);
  const [dailyQuota, setDailyQuota] = useState<DailyExamQuota | null>(null);
  const [courseCode, setCourseCode] = useState<string>(() =>
    extractCourseCodeFromText(initialMaterial?.name)
  );
  const [isPrivateExam, setIsPrivateExam] = useState<boolean>(false);
  const [marketplaceSuggestions, setMarketplaceSuggestions] = useState<MarketplaceExamCard[]>([]);
  const [startingSuggestionId, setStartingSuggestionId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getDailyExamQuota().then((quota) => {
      if (active && quota) setDailyQuota(quota);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const querySeed = (courseCode || promptText).trim();
    if (querySeed.length < 3) {
      setMarketplaceSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void getMarketplaceSuggestions(querySeed).then((items) => {
        if (active) setMarketplaceSuggestions(items);
      });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [courseCode, promptText]);

  const handleStartSuggestedExam = async (examId: string) => {
    setStartingSuggestionId(examId);
    setErrorMessage(null);
    try {
      const started = await startMarketplaceExam(examId);
      onExamStart(started.questions, started.config);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not launch that community exam.');
      setStartingSuggestionId(null);
    }
  };

  // Hydrate large or replica-backed initial material from browser IndexedDB or compressed DB replica
  useEffect(() => {
    if (!initialMaterial || initialMaterial.fullContent?.trim()) return;
    let active = true;
    void hydrateMaterialContent(initialMaterial, undefined, user.id).then((hydrated) => {
      if (!active || !hydrated.fullContent?.trim()) return;
      setMaterials((prev) => {
        if (prev.some((m) => m.name === hydrated.name && m.content === hydrated.fullContent)) {
          return prev;
        }
        return [
          {
            name: hydrated.name,
            content: hydrated.fullContent!,
            mimeType: hydrated.mimeType || hydrated.type || 'text/plain',
            method: hydrated.method,
            confidence: hydrated.confidence,
            pages: hydrated.pages,
            warnings: hydrated.warnings,
            processingTimeMs: hydrated.processingTimeMs,
          },
          ...prev,
        ];
      });
    });
    return () => {
      active = false;
    };
  }, [initialMaterial, user.id]);

  const userEmailNormalized = (user.email || '').trim().toLowerCase();
  const isUnlimitedUser = Boolean(
    dailyQuota?.isUnlimited ||
    user.app_metadata?.role === 'admin' ||
    user.user_metadata?.role === 'admin' ||
    (userEmailNormalized && ADMIN_EXEMPT_EMAILS.has(userEmailNormalized))
  );
  const maxMaterials: number | null = isUnlimitedUser
    ? null
    : dailyQuota?.maxMaterials === null
      ? null
      : (dailyQuota?.maxMaterials ?? STANDARD_MAX_MATERIALS);
  const maxFileSizeMb = isUnlimitedUser
    ? ADMIN_MAX_FILE_MB
    : (dailyQuota?.maxFileSizeMb ?? STANDARD_MAX_FILE_MB);
  const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
  const isAtMaterialLimit = maxMaterials !== null && materials.length >= maxMaterials;

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Configuration options
  const [proctoringEnabled, setProctoringEnabled] = useState<boolean>(() =>
    readProctoringPreference(user?.id)
  );
  const [enrolledDescriptor, setEnrolledDescriptor] = useState<number[] | null>(null);
  const [showFaceEnrollment, setShowFaceEnrollment] = useState<boolean>(false);
  const [pendingProctoredLaunch, setPendingProctoredLaunch] = useState<{
    questions: Question[];
    config: ExamConfig;
  } | null>(null);

  const [config, setConfig] = useState<ExamConfig>({
    title: initialMaterialTopic ? `${initialMaterialTopic.slice(0, 30)} Exam` : '',
    topics: initialMaterialTopic,
    type: ExamType.OBJECTIVE,
    difficulty: Difficulty.INTERMEDIATE,
    intensity: TimeIntensity.MODERATE,
    numQuestions: 10,
  });

  useEffect(() => {
    if (!proctoringEnabled || enrolledDescriptor) return;
    let cancelled = false;
    void proctorApi
      .getProfile()
      .then((profile) => {
        if (!cancelled && profile.enrolled && profile.descriptor) {
          setEnrolledDescriptor(profile.descriptor);
        }
      })
      .catch(() => {
        // Non-blocking when offline
      });
    return () => {
      cancelled = true;
    };
  }, [proctoringEnabled, enrolledDescriptor]);

  const handleToggleProctoring = () => {
    const next = !proctoringEnabled;
    setProctoringEnabled(next);
    writeProctoringPreference(next, user?.id);
  };

  const TIME_PER_INTENSITY: Record<TimeIntensity, number> = {
    [TimeIntensity.RELAXED]: 180,
    [TimeIntensity.MODERATE]: 90,
    [TimeIntensity.CHALLENGING]: 45,
  };

  const calculatedTotalSeconds = TIME_PER_INTENSITY[config.intensity] * config.numQuestions;
  const formattedDuration = `${Math.floor(calculatedTotalSeconds / 60)} min`;

  // File handling
  const handleProcessFiles = async (files: File[]) => {
    const errors: string[] = [];
    let filesToProcess = files;

    if (maxMaterials !== null) {
      const remainingSlots = Math.max(0, maxMaterials - materials.length);
      if (remainingSlots === 0) {
        setErrorMessage(`You can attach up to ${maxMaterials} study materials at a time. Remove one before adding another.`);
        return;
      }

      if (files.length > remainingSlots) {
        filesToProcess = files.slice(0, remainingSlots);
        errors.push(
          `You can attach up to ${maxMaterials} study materials at a time. Only the first ${remainingSlots} ${remainingSlots === 1 ? 'file was' : 'files were'} added.`
        );
      }
    }

    const newMaterials: Material[] = [];
    setIsExtracting(true);

    try {
      for (const file of filesToProcess) {
        setExtractingFileName(file.name);
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        if (ext === 'pptx' || ext === 'ppt') {
          errors.push(`${file.name}: PowerPoint uploads are temporarily paused. Save your slides as a PDF, or upload a Word doc, text file, or image instead.`);
          continue;
        }

        if (file.size > maxFileSizeBytes) {
          errors.push(`${file.name} is larger than ${maxFileSizeMb} MB. Try a smaller file.`);
          continue;
        }

        try {
          const authToken = await getToken().catch(() => null);
          const extraction = await extractDocumentWithMeta(file, authToken);
          const textContent = extraction.text;
          const extMimeMap: Record<string, string> = {
            pdf: 'application/pdf',
            docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            txt: 'text/plain',
            md: 'text/markdown',
            png: 'image/png',
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            webp: 'image/webp',
          };
          const resolvedMimeType =
            file.type && file.type !== 'application/octet-stream'
              ? file.type
              : extMimeMap[ext] || 'text/plain';

          newMaterials.push({
            name: file.name,
            content: textContent,
            mimeType: resolvedMimeType,
            method: extraction.method,
            confidence: extraction.confidence,
            pages: extraction.pages,
            warnings: extraction.warnings,
            processingTimeMs: extraction.processingTimeMs,
          });

          const fileRecord: UploadedFileRecord = {
            id: `file_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: file.name,
            size: file.size,
            type: file.type || file.name.split('.').pop() || 'unknown',
            uploadedAt: new Date().toISOString(),
            contentSnippet: textContent.slice(0, 180).trim() + (textContent.length > 180 ? '...' : ''),
            fullContent: textContent,
            mimeType: resolvedMimeType,
            method: extraction.method,
            confidence: extraction.confidence,
            pages: extraction.pages,
            warnings: extraction.warnings,
            processingTimeMs: extraction.processingTimeMs,
            replicaId: extraction.replica?.id,
            compressedBytes: extraction.replica?.compressedBytes,
            contentSha256: extraction.replica?.sha256,
            hasBrowserBlob: true,
            storedInBrowser: true,
          };

          if (onFileUploaded) {
            onFileUploaded(fileRecord);
          }

          await saveBrowserMaterial(fileRecord, file, user.id);
        } catch (err) {
          const reason = humanizeError(err, 'file_upload');
          errors.push(`${file.name}: ${reason}`);
        }
      }
    } finally {
      setIsExtracting(false);
      setExtractingFileName(null);
    }

    if (errors.length > 0) {
      setErrorMessage(errors.join(' '));
    } else {
      setErrorMessage(null);
    }

    setMaterials(prev => {
      const combined = [...prev, ...newMaterials];
      return maxMaterials !== null ? combined.slice(0, maxMaterials) : combined;
    });
    if (!courseCode && newMaterials.length > 0) {
      const detected = extractCourseCodeFromText(newMaterials[0].name);
      if (detected) setCourseCode(detected);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleProcessFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleRemoveMaterial = (idx: number) => {
    const removed = materials[idx];
    setMaterials(prev => prev.filter((_, i) => i !== idx));
    if (removed) {
      setUndoToast({
        id: `remove-material-${Date.now()}-${idx}`,
        message: `Removed "${removed.name}"`,
        actionLabel: 'Undo',
        durationMs: 5000,
        onUndo: () => {
          setMaterials(prev => {
            if (prev.some(item => item === removed)) return prev;
            const insertAt = Math.min(idx, prev.length);
            return [...prev.slice(0, insertAt), removed, ...prev.slice(insertAt)];
          });
        },
      });
    }
  };

  const handleLaunchExam = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isExtracting) return;
    setErrorMessage(null);

    const activeTopics = (config.topics || promptText).trim();
    if (!activeTopics && materials.length === 0) {
      setErrorMessage('Add a topic or attach your study notes first so we know what to quiz you on.');
      return;
    }

    if (maxMaterials !== null && materials.length > maxMaterials) {
      setErrorMessage(`You can attach up to ${maxMaterials} study materials at a time. Remove one before starting.`);
      return;
    }

    const effectiveTitle = config.title.trim() || `${activeTopics || 'Material Review'} Assessment`;

    const finalConfig: ExamConfig = {
      ...config,
      title: effectiveTitle,
      courseCode: courseCode.trim() || undefined,
      isPrivate: Boolean(isPrivateExam && (isUnlimitedUser || dailyQuota?.privateExamsEnabled)),
      topics: activeTopics || 'Comprehensive Material Review',
      proctoringEnabled,
      enrolledDescriptor: proctoringEnabled ? enrolledDescriptor : null,
    };

    setIsLoading(true);

    try {
      const generatedQuestions = await generateExam(finalConfig, materials);
      if (!generatedQuestions || generatedQuestions.length === 0) {
        throw new Error('We could not build questions from that input. Try adding more detail or another study file.');
      }

      if (finalConfig.proctoringEnabled) {
        setIsLoading(false);
        setPendingProctoredLaunch({ questions: generatedQuestions, config: finalConfig });
        return;
      }

      onExamStart(generatedQuestions, finalConfig);
    } catch (err: any) {
      setErrorMessage(humanizeError(err, 'exam_generate'));
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[500px] flex items-center justify-center">
        <Loader text="Building your exam…" />
      </div>
    );
  }

  // Render title with styled underline under the user's name
  const renderWelcomeTitle = (template: string, name: string) => {
    if (!template.includes('{name}')) {
      return template;
    }
    const [before, rawAfter] = template.split('{name}');
    const after = name.endsWith('.') && rawAfter.startsWith('.') ? rawAfter.slice(1) : rawAfter;
    return (
      <>
        {before}
        <span className="relative inline-block font-normal">
          {name}
          {/* Organic underline brush curve */}
          <svg
            className="absolute -bottom-1 left-0 w-full h-2 text-text-1/70 overflow-visible"
            viewBox="0 0 100 8"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M1 5.5C25 1.5 75 1.5 99 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </span>
        {after}
      </>
    );
  };

  return (
    <div className="w-full max-w-3xl mx-auto my-auto flex flex-col items-center justify-center py-6 px-4">
      {/* Greeting Title with Organic Underline (Shifted to center with content) */}
      <div className="text-center mb-6">
        <h1
          className="font-serif text-2xl sm:text-3xl md:text-4xl font-medium tracking-tight text-text-1 leading-snug"
          style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
        >
          {renderWelcomeTitle(welcomeTemplate, displayName)}
        </h1>
      </div>

      {/* Conversational AI Prompt / Study Launcher Card */}
      <div
        className={`relative w-full rounded-none bg-surface-1 border transition-[border-color,background-color,transform] duration-200 ease-ui p-4 sm:p-5 ${
          isDragging
            ? 'border-primary bg-surface-2 scale-[1.01]'
            : 'border-border'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
      >
        <AnimatePresence>
          {isDragging && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15, ease: UI_EASE_OUT }}
              className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-primary bg-surface-2/95 backdrop-blur-xs"
            >
              <Upload className="size-6 text-text-1" aria-hidden="true" />
              <p className="text-sm font-semibold text-text-1">Drop study files to attach</p>
              <p className="text-[11px] font-mono text-text-2">PDF, DOCX, TXT, MD, PNG, JPG, WEBP</p>
            </motion.div>
          )}
        </AnimatePresence>
        <form onSubmit={handleLaunchExam} className="flex flex-col gap-3">
          {initialMaterial && (
            <div className="flex items-center gap-2 border-b border-border pb-2 text-[11px] font-mono text-text-3" role="status" aria-live="polite">
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Loaded from History &amp; Study Materials: {initialMaterial.name}</span>
            </div>
          )}

          {/* Main Search / Prompt Input */}
          <div className="relative flex items-start gap-3">
            <textarea
              rows={3}
              value={promptText}
              onChange={(e) => {
                setPromptText(e.target.value);
                setConfig(prev => ({
                  ...prev,
                  topics: e.target.value,
                  title: prev.title || `${e.target.value.slice(0, 30)} Exam`
                }));
              }}
              data-gramm="false"
              data-gramm_editor="false"
              data-enable-grammarly="false"
              placeholder="Enter topics, or attach study notes…"
              aria-label="Exam topics or study prompt"
              className="studio-prompt-textarea w-full bg-transparent resize-none text-sm sm:text-base font-normal leading-relaxed text-foreground placeholder:text-muted-foreground placeholder:opacity-100 focus:outline-none py-1.5 min-h-[68px]"
            />
          </div>

          {/* Attached Files List Chips (Drag-and-drop reorderable) */}
          {materials.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-border">
              <div className="flex items-center justify-between text-[11px] font-mono text-text-3">
                <span>
                  Attached materials{materials.length > 1 ? ' · Drag to reorder' : ''}
                </span>
                <span>
                  {maxMaterials !== null
                    ? `${materials.length}/${maxMaterials} files`
                    : `${materials.length} ${materials.length === 1 ? 'file' : 'files'} attached`}
                </span>
              </div>
              <Reorder.Group
                axis="x"
                values={materials}
                onReorder={setMaterials}
                className="flex flex-wrap gap-2"
                aria-label="Attached study materials"
              >
                <AnimatePresence initial={false}>
                  {materials.map((mat, idx) => {
                    const usesOcr = Boolean(mat.method && (mat.method.includes('ocr') || mat.method.includes('vision') || mat.method.includes('scanned')));
                    const metadataTitle = [
                      mat.method ? `Method: ${mat.method}` : null,
                      typeof mat.confidence === 'number' ? `Confidence: ${Math.round(mat.confidence * 100)}%` : null,
                      mat.pages && mat.pages > 1 ? `Pages: ${mat.pages}` : null,
                      mat.warnings?.length ? mat.warnings.join(' ') : null,
                    ].filter(Boolean).join(' | ');

                    return (
                      <Reorder.Item
                        key={`${mat.name}-${mat.content.length}`}
                        value={mat}
                        layout
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.94 }}
                        whileDrag={{ scale: 1.04, zIndex: 20 }}
                        transition={LAYOUT_SPRING}
                        className="flex items-center gap-1.5 px-2.5 py-1 text-xs bg-surface-2 border border-border text-text-1 cursor-grab active:cursor-grabbing select-none"
                        title={metadataTitle || undefined}
                      >
                        {materials.length > 1 && (
                          <GripVertical className="size-3 text-text-3 shrink-0" aria-hidden="true" />
                        )}
                        <FileText className="size-3 text-text-2 shrink-0" />
                        <span className="truncate max-w-[180px]">{mat.name}</span>
                        {usesOcr && (
                          <span className="font-mono text-[10px] text-text-2">
                            [OCR{mat.pages && mat.pages > 1 ? ` · ${mat.pages}p` : ''}]
                          </span>
                        )}
                        {usesOcr && typeof mat.confidence === 'number' && (
                          <span className="font-mono text-[10px] text-text-3">
                            {Math.round(mat.confidence * 100)}%
                          </span>
                        )}
                        {mat.warnings && mat.warnings.length > 0 && (
                          <span className="font-mono text-[10px] text-text-3">[WARNING]</span>
                        )}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => handleRemoveMaterial(idx)}
                          className="inline-flex size-5 items-center justify-center text-text-3 hover:text-text-1 ml-1 transition-transform duration-150 ease-ui active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title="Remove file"
                          aria-label={`Remove ${mat.name}`}
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </Reorder.Item>
                    );
                  })}
                </AnimatePresence>
              </Reorder.Group>
              {isTopicOutlineText(materials.map(m => m.content).join('\n\n')) && (
                <div className="flex items-start gap-1.5 text-[11px] text-text-3">
                  <Info className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    [INFO] Topic outline detected. Questions will cover these headings. Attach full notes for passage-based questions.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Prompt Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-border text-xs">
            {/* Left Controls: File Upload, Settings & Proctoring */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                disabled={isExtracting || isAtMaterialLimit}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void handleProcessFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isExtracting || isAtMaterialLimit}
                className="inline-flex h-9 items-center gap-1.5 rounded-none border border-border bg-surface-2 px-3 text-xs font-medium text-text-2 transition-colors hover:border-foreground/40 hover:bg-surface-3 hover:text-text-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed touch-manipulation"
                title={
                  isExtracting
                    ? 'Extracting text from the selected file'
                    : isAtMaterialLimit
                      ? `Maximum of ${maxMaterials} study materials attached. Remove one to add another.`
                      : maxMaterials !== null
                        ? `Attach up to ${maxMaterials} files (${maxFileSizeMb} MB max each)`
                        : `Attach study files (${maxFileSizeMb} MB max each)`
                }
              >
                {isExtracting ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Upload className="size-3.5" aria-hidden="true" />}
                <span>
                  {isExtracting
                    ? 'Extracting…'
                    : isAtMaterialLimit
                      ? `Max ${maxMaterials}`
                      : 'Attach'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowConfig(v => !v)}
                aria-expanded={showConfig}
                className={`inline-flex h-9 items-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
                  showConfig
                    ? 'bg-primary text-primary-foreground border-primary font-semibold'
                    : 'bg-surface-2 hover:bg-surface-3 hover:border-foreground/40 text-text-2 hover:text-text-1 border-border'
                }`}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>Settings</span>
                {showConfig ? <ChevronUp className="size-3" aria-hidden="true" /> : <ChevronDown className="size-3" aria-hidden="true" />}
              </button>

              <button
                type="button"
                aria-pressed={proctoringEnabled}
                onClick={() => void handleToggleProctoring()}
                className={`inline-flex h-9 items-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
                  proctoringEnabled
                    ? 'bg-primary text-primary-foreground border-primary font-semibold'
                    : 'bg-surface-2 hover:bg-surface-3 hover:border-foreground/40 text-text-2 hover:text-text-1 border-border'
                }`}
                title="Turn optional in-browser face proctoring on or off"
              >
                {proctoringEnabled ? (
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                ) : (
                  <ShieldOff className="size-3.5" aria-hidden="true" />
                )}
                <span>Proctoring: {proctoringEnabled ? 'On' : 'Off'}</span>
              </button>
            </div>

            {isExtracting && (
              <div className="w-full flex items-center gap-2 text-[11px] font-mono text-text-3" role="status" aria-live="polite">
                <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
                <span>Extracting {extractingFileName || 'file'}…</span>
              </div>
            )}

            {/* Right Controls: Quota, Duration & Launch CTA */}
            <div className="flex items-center gap-2.5 ml-auto">
              {dailyQuota && (
                <div
                  className="hidden md:inline-flex h-9 items-center px-2.5 text-[11px] font-mono tabular-nums border border-border text-text-2"
                  title={
                    dailyQuota.isUnlimited
                      ? 'Unlimited AI exams enabled for this account'
                      : `${dailyQuota.remaining} of ${dailyQuota.limit} free starter AI exams remaining. Community Exam Marketplace is always free.`
                  }
                >
                <span>
                  {dailyQuota.isUnlimited
                    ? 'Unlimited'
                    : (dailyQuota.bonusExamsRemaining ?? 0) > 0
                      ? `${dailyQuota.tierCodename || 'Paid'} · ${dailyQuota.bonusExamsRemaining} battery`
                      : `${dailyQuota.remaining}/${dailyQuota.limit} starter left`}
                </span>
              </div>
              )}

              <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-text-3">
                <Clock className="size-3" aria-hidden="true" />
                <span>{config.numQuestions} Qs · {formattedDuration}</span>
              </div>

              <button
                ref={launchBtnRef}
                type="submit"
                disabled={
                  isExtracting ||
                  Boolean(
                    dailyQuota &&
                      !dailyQuota.isUnlimited &&
                      dailyQuota.remaining === 0 &&
                      (dailyQuota.bonusExamsRemaining ?? 0) <= 0
                  )
                }
                className="inline-flex h-9 items-center gap-2 rounded-none border border-primary bg-primary px-4 text-xs sm:text-sm font-semibold text-primary-foreground transition-[background-color,transform] duration-150 ease-ui hover:bg-primary/90 active:scale-[0.97] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45 disabled:cursor-not-allowed touch-manipulation"
              >
                <span>Launch Exam</span>
                <ArrowUp className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Starter Exhausted Banner -> Direct Community Marketplace or Wallet Top-Up CTA */}
          {dailyQuota &&
            !dailyQuota.isUnlimited &&
            dailyQuota.remaining === 0 &&
            (dailyQuota.bonusExamsRemaining ?? 0) <= 0 && (
              <div
                data-testid="starter-quota-exhausted-banner"
                className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border border-primary/50 bg-surface-2 px-3.5 py-2.5 text-xs"
              >
                <p className="text-text-1">
                  You have used all {dailyQuota.limit} free starter AI exams. Practice unlimited exams for free in the Exam Marketplace, or top up a battery pack in Wallet.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  {onOpenWallet && (
                    <button
                      type="button"
                      onClick={onOpenWallet}
                      className="inline-flex h-8 items-center justify-center rounded-none border border-border bg-base px-3 text-xs font-semibold text-text-1 hover:border-primary transition-colors"
                    >
                      Top up Battery
                    </button>
                  )}
                  {onOpenMarketplace && (
                    <button
                      type="button"
                      onClick={onOpenMarketplace}
                      className="inline-flex h-8 items-center justify-center rounded-none border border-primary bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                    >
                      Open Marketplace
                    </button>
                  )}
                </div>
              </div>
            )}

          {/* Optional Course Code + Private Exam Toggle (Pro/Metro+) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-[11px] text-text-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <label htmlFor="studio-course-code" className="font-mono uppercase tracking-wider text-[10px]">
                  Course Code
                </label>
                <input
                  id="studio-course-code"
                  type="text"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value.toUpperCase().slice(0, 16))}
                  placeholder="e.g. CSC 301"
                  className="h-7 w-28 rounded-none border border-border bg-base px-2 text-[11px] font-mono text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              {isUnlimitedUser || dailyQuota?.privateExamsEnabled ? (
                <button
                  type="button"
                  aria-pressed={isPrivateExam}
                  onClick={() => setIsPrivateExam((v) => !v)}
                  className={`h-7 px-2.5 border text-[10px] font-mono uppercase tracking-wider transition-colors ${
                    isPrivateExam
                      ? 'border-primary bg-primary text-primary-foreground font-semibold'
                      : 'border-border bg-base text-text-2 hover:text-text-1'
                  }`}
                >
                  Private Session: {isPrivateExam ? 'On' : 'Off'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="h-7 px-2.5 border border-border bg-base text-[10px] font-mono uppercase tracking-wider text-text-3 hover:text-text-1"
                  title="Private Exam Sessions unlock starting from Pro (Metro)"
                >
                  Private Session (Pro / Metro+)
                </button>
              )}
            </div>
            <span className="font-mono text-[10px] text-text-3">
              {isPrivateExam
                ? 'Private session: excluded from the Community Exam Marketplace.'
                : 'Public exams are shared to the Exam Marketplace (papers only, never scores).'}
            </span>
          </div>

          {marketplaceSuggestions.length > 0 && (
            <div
              data-testid="marketplace-suggestions-strip"
              className="border border-border bg-base/80 p-3 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-text-2">
                  Ready in Exam Marketplace (0 Battery Cost)
                </span>
                {onOpenMarketplace && (
                  <button
                    type="button"
                    onClick={onOpenMarketplace}
                    className="text-[11px] font-mono text-text-1 underline underline-offset-2"
                  >
                    Browse all
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                {marketplaceSuggestions.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 border border-border bg-surface-1 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      {item.courseCode && (
                        <span className="px-1.5 py-0.5 border border-primary bg-primary text-primary-foreground text-[10px] font-mono font-semibold shrink-0">
                          {item.courseCode}
                        </span>
                      )}
                      <span className="truncate text-text-1 font-medium">{item.courseTitle}</span>
                      <span className="hidden sm:inline text-[10px] font-mono text-text-3 shrink-0">
                        {item.numQuestions} Qs · {item.creatorDisplayName}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={startingSuggestionId !== null}
                      onClick={() => void handleStartSuggestedExam(item.id)}
                      className="h-7 px-2.5 shrink-0 rounded-none border border-border bg-surface-2 hover:bg-primary hover:text-primary-foreground hover:border-primary text-[11px] font-mono font-semibold text-text-1 transition-colors"
                    >
                      {startingSuggestionId === item.id ? 'Starting…' : 'Take (0 Battery)'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        {/* Detailed Configuration Accordion (interruptible expand/collapse) */}
        <AnimatePresence initial={false}>
          {showConfig && (
            <motion.div
              key="studio-config-panel"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: UI_EASE_OUT }}
              className="overflow-hidden"
            >
              <div className="mt-4 pt-4 border-t border-border grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {/* Exam Format */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="studio-exam-format" className="text-text-3 uppercase tracking-wider font-mono text-[10px]">
                Format
              </label>
              <select
                id="studio-exam-format"
                value={config.type}
                onChange={(e) => setConfig(prev => ({ ...prev, type: e.target.value as ExamType }))}
                className="h-9 rounded-none bg-surface-2 border border-border text-text-1 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value={ExamType.OBJECTIVE}>Objective &amp; Fill-in-Gap</option>
                <option value={ExamType.SHORT_ANSWER}>Short Answer</option>
                <option value={ExamType.ESSAY}>Essay</option>
              </select>
            </div>

            {/* Difficulty */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="studio-exam-difficulty" className="text-text-3 uppercase tracking-wider font-mono text-[10px]">
                Difficulty
              </label>
              <select
                id="studio-exam-difficulty"
                value={config.difficulty}
                onChange={(e) => setConfig(prev => ({ ...prev, difficulty: e.target.value as Difficulty }))}
                className="h-9 rounded-none bg-surface-2 border border-border text-text-1 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value={Difficulty.BEGINNER}>Beginner</option>
                <option value={Difficulty.INTERMEDIATE}>Intermediate</option>
                <option value={Difficulty.ADVANCED}>Advanced</option>
              </select>
            </div>

            {/* Question Count */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="studio-exam-count" className="text-text-3 uppercase tracking-wider font-mono text-[10px]">
                Questions
              </label>
              <select
                id="studio-exam-count"
                value={config.numQuestions}
                onChange={(e) => setConfig(prev => ({ ...prev, numQuestions: parseInt(e.target.value, 10) }))}
                className="h-9 rounded-none bg-surface-2 border border-border text-text-1 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value={5}>5 Questions</option>
                <option value={10}>10 Questions</option>
                <option value={15}>15 Questions</option>
                <option value={20}>20 Questions</option>
              </select>
            </div>

            {/* Time Intensity */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="studio-exam-pace" className="text-text-3 uppercase tracking-wider font-mono text-[10px]">
                Pace
              </label>
              <select
                id="studio-exam-pace"
                value={config.intensity}
                onChange={(e) => setConfig(prev => ({ ...prev, intensity: e.target.value as TimeIntensity }))}
                className="h-9 rounded-none bg-surface-2 border border-border text-text-1 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value={TimeIntensity.RELAXED}>Relaxed (3 min/q)</option>
                <option value={TimeIntensity.MODERATE}>Standard (1.5 min/q)</option>
                <option value={TimeIntensity.CHALLENGING}>Sprint (45s/q)</option>
              </select>
            </div>
          </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div className="w-full mt-4 p-3 bg-red-950/40 border border-red-800 text-red-200 text-xs flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0 text-red-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {showFaceEnrollment && (
        <FaceEnrollmentModal
          requireLiveness={true}
          onSuccess={(descriptor) => {
            setEnrolledDescriptor(descriptor);
            setProctoringEnabled(true);
            writeProctoringPreference(true, user?.id);
            setShowFaceEnrollment(false);
            if (pendingProctoredLaunch) {
              const ready = pendingProctoredLaunch;
              setPendingProctoredLaunch(null);
              onExamStart(ready.questions, {
                ...ready.config,
                proctoringEnabled: true,
                enrolledDescriptor: descriptor,
              });
            }
          }}
          onContinueWithoutProctoring={() => {
            setProctoringEnabled(false);
            writeProctoringPreference(false, user?.id);
            setShowFaceEnrollment(false);
            if (pendingProctoredLaunch) {
              const ready = pendingProctoredLaunch;
              setPendingProctoredLaunch(null);
              onExamStart(ready.questions, {
                ...ready.config,
                proctoringEnabled: false,
                enrolledDescriptor: null,
              });
            }
          }}
          onClose={() => {
            setShowFaceEnrollment(false);
            setPendingProctoredLaunch(null);
          }}
        />
      )}

      {pendingProctoredLaunch && !showFaceEnrollment && (
        <PreExamCheckModal
          onReady={(payload) => {
            const ready = pendingProctoredLaunch;
            setEnrolledDescriptor(payload.descriptor);
            setPendingProctoredLaunch(null);
            onExamStart(ready.questions, {
              ...ready.config,
              proctoringEnabled: true,
              enrolledDescriptor: payload.descriptor,
              lockdownEnabled: payload.lockdownEnabled,
              audioTrackingEnabled: payload.audioTrackingEnabled,
              gazeTrackingEnabled: payload.gazeTrackingEnabled,
              ephemeralFaceAutoDelete: payload.ephemeralFaceAutoDelete,
              candidateSnapshotDataUrl: payload.snapshotDataUrl,
              proctoringChecks: payload.checks,
            });
          }}
          onStartWithoutProctoring={() => {
            const ready = pendingProctoredLaunch;
            setPendingProctoredLaunch(null);
            setProctoringEnabled(false);
            writeProctoringPreference(false, user?.id);
            onExamStart(ready.questions, {
              ...ready.config,
              proctoringEnabled: false,
              enrolledDescriptor: null,
            });
          }}
          onClose={() => {
            setPendingProctoredLaunch(null);
          }}
        />
      )}
      <UndoToast item={undoToast} onDismiss={() => setUndoToast(null)} />
    </div>
  );
};

export default Page1Studio;
