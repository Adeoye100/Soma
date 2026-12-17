
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ShieldOff } from 'lucide-react';
import { ExamConfig, Question, TimeIntensity, UserAnswer, ExamType, Evaluation } from '../types';
import { evaluateExam } from '../services/geminiService';
import { Button } from '@/components/ui/button';
import { DirectionalSlide } from '@/components/ui/motion-primitives';
import Loader from './Loader';
import QuestionPinButton from './QuestionPinButton';
import ProctorMonitor from './ProctorMonitor';
import { syncPinnedQuestionAnswers } from '../services/pinnedQuestions';
import {
  proctorApi,
  type ProctoringChecksSummary,
  type ProctoringSessionSummary,
} from '../services/proctorApi';

interface ExamScreenProps {
  questions: Question[];
  config: ExamConfig;
  onFinish: (result: {
    questions: Question[];
    userAnswers: UserAnswer[];
    evaluations: Evaluation[];
    timeTaken: number;
    config: ExamConfig;
    proctoringSummary?: ProctoringSessionSummary;
    candidateSnapshotDataUrl?: string | null;
    proctoringChecks?: ProctoringChecksSummary;
  }) => void;
  onExit?: () => void;
}

const timePerQuestion: Record<TimeIntensity, number> = {
  [TimeIntensity.RELAXED]: 180,
  [TimeIntensity.MODERATE]: 90,
  [TimeIntensity.CHALLENGING]: 45,
};

const ExamScreen: React.FC<ExamScreenProps> = ({ questions, config, onFinish, onExit }) => {
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1);
  const [userAnswers, setUserAnswers] = useState<UserAnswer[]>(Array(questions.length).fill(''));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [proctoringActive, setProctoringActive] = useState<boolean>(Boolean(config.proctoringEnabled));
  const [proctoringSummary, setProctoringSummary] = useState<ProctoringSessionSummary | undefined>(undefined);
  const examSessionId = useMemo(
    () => questions[0]?.examId || `session-${Date.now()}`,
    [questions]
  );

  const totalTime = useMemo(() => timePerQuestion[config.intensity] * questions.length, [config.intensity, questions.length]);
  const [timeLeft, setTimeLeft] = useState(totalTime);
  const startTime = useMemo(() => Date.now(), []);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          handleSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAnswerChange = (answer: string) => {
    setUserAnswers(prev => {
      const newAnswers = [...prev];
      newAnswers[currentQuestionIndex] = answer;
      return newAnswers;
    });
  };

  const handleNext = () => {
    if (currentQuestionIndex < questions.length - 1) {
      setSlideDirection(1);
      setCurrentQuestionIndex(prev => prev + 1);
    }
  };

  const handlePrev = () => {
    if (currentQuestionIndex > 0) {
      setSlideDirection(-1);
      setCurrentQuestionIndex(prev => prev - 1);
    }
  };

  const cleanupEphemeralProctoring = useCallback(async () => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      try {
        await document.exitFullscreen?.();
      } catch {
        // Ignore fullscreen exit errors
      }
    }
    if (config.proctoringEnabled && config.ephemeralFaceAutoDelete !== false) {
      try {
        await proctorApi.deleteProfile();
      } catch {
        // Non-blocking auto-delete cleanup
      }
    }
  }, [config.proctoringEnabled, config.ephemeralFaceAutoDelete]);

  const handleSubmit = useCallback(async () => {
    setIsSubmitting(true);
    const timeTaken = Math.max(0, totalTime - timeLeft);
    await cleanupEphemeralProctoring();
    const resolvedChecks: ProctoringChecksSummary | undefined = config.proctoringEnabled
      ? {
          webcamVerified: Boolean(config.proctoringChecks?.webcamVerified ?? true),
          microphoneVerified: Boolean(config.proctoringChecks?.microphoneVerified ?? config.audioTrackingEnabled),
          networkVerified: Boolean(config.proctoringChecks?.networkVerified ?? true),
          faceVerified: Boolean(config.proctoringChecks?.faceVerified ?? config.enrolledDescriptor),
          lockdownEnabled: Boolean(config.lockdownEnabled),
          gazeTrackingEnabled: Boolean(config.gazeTrackingEnabled ?? true),
          audioTrackingEnabled: Boolean(config.audioTrackingEnabled),
          ephemeralAutoDeleted: config.ephemeralFaceAutoDelete !== false,
        }
      : undefined;

    try {
      const evaluations = await evaluateExam(questions, userAnswers.map(a => a || 'No answer provided.'), timeTaken);
      const hydratedQuestions = questions.map((q, idx) => ({
        ...q,
        correctAnswer: q.correctAnswer || evaluations[idx]?.correctAnswer || '',
      }));
      syncPinnedQuestionAnswers(hydratedQuestions, evaluations);
      onFinish({
        questions: hydratedQuestions,
        userAnswers,
        evaluations,
        timeTaken,
        config: { ...config, proctoringEnabled: proctoringActive },
        proctoringSummary,
        candidateSnapshotDataUrl: config.candidateSnapshotDataUrl ?? null,
        proctoringChecks: resolvedChecks,
      });
    } catch {
      // Fallback: finish with safe, non-technical feedback so the UI never hangs
      const fallbackEvals = questions.map(q => ({
        score: 0,
        feedback: 'Unable to grade this question right now. Please try again later.',
        isCorrect: false,
        topic: q.topic || 'General',
      }));
      onFinish({
        questions,
        userAnswers,
        evaluations: fallbackEvals,
        timeTaken,
        config: { ...config, proctoringEnabled: proctoringActive },
        proctoringSummary,
        candidateSnapshotDataUrl: config.candidateSnapshotDataUrl ?? null,
        proctoringChecks: resolvedChecks,
      });
    }
  }, [questions, userAnswers, totalTime, timeLeft, onFinish, config, proctoringActive, proctoringSummary, cleanupEphemeralProctoring]);

  const currentQuestion = questions[currentQuestionIndex];
  const isFillInGap =
    currentQuestion.questionType === 'FILL_IN_THE_GAP' ||
    (config.type === ExamType.OBJECTIVE && (!currentQuestion.options || currentQuestion.options.length === 0));
  const progress = ((currentQuestionIndex + 1) / questions.length) * 100;
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;

  const handleExitClick = () => {
    if (!onExit) return;
    if (window.confirm('Leave this exam? Your current answers will not be saved.')) {
      void cleanupEphemeralProctoring();
      onExit();
    }
  };

  if (isSubmitting) {
      return (
          <div className="flex flex-col items-center justify-center h-[60vh]">
              <Loader text="Evaluating your answers…" />
          </div>
      );
  }

  return (
    <div className="min-h-screen bg-base text-text-1">
      {/* Top Exam Utility Bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-base/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onExit && (
              <Button variant="outline" size="sm" onClick={handleExitClick} aria-label="Exit exam">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                <span>Exit</span>
              </Button>
            )}
            <span className="text-xs sm:text-sm font-medium text-text-2 truncate">
              {config.title || 'Practice Exam'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-mono tabular-nums text-text-2">
              {currentQuestionIndex + 1}/{questions.length}
            </span>
            <div
              className="px-2.5 py-1 border border-border bg-surface-1 text-sm sm:text-base font-mono font-semibold tabular-nums text-text-1"
              role="timer"
            >
              {minutes.toString().padStart(2, '0')}:{seconds.toString().padStart(2, '0')}
            </div>
          </div>
        </div>
        <div className="w-full bg-surface-2 h-1 overflow-hidden">
          <div
            className="bg-primary h-1 w-full origin-left transition-transform duration-300 ease-ui"
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})` }}
          />
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 animate-fade-in">
        {(config.proctoringEnabled || proctoringActive) && (
          <ProctorMonitor
            examSessionId={examSessionId}
            enrolledDescriptor={config.enrolledDescriptor ?? null}
            initialEnabled={proctoringActive}
            lockdownEnabled={Boolean(config.lockdownEnabled)}
            audioTrackingEnabled={Boolean(config.audioTrackingEnabled)}
            gazeTrackingEnabled={config.gazeTrackingEnabled !== false}
            candidateSnapshotDataUrl={config.candidateSnapshotDataUrl ?? null}
            onSummaryChange={setProctoringSummary}
            onEnabledChange={setProctoringActive}
          />
        )}

        <div className="border border-border bg-surface-1 p-5 sm:p-8 text-text-1">
            {/* Question Meta Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-border">
                <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-semibold font-mono tabular-nums text-text-1">
                        Question {currentQuestionIndex + 1} of {questions.length}
                    </h2>
                    {isFillInGap && (
                        <span className="px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider border border-border bg-surface-2 text-text-2">
                            Fill in the Gap
                        </span>
                    )}
                    {!config.proctoringEnabled && !proctoringActive && (
                        <button
                            type="button"
                            onClick={() => setProctoringActive(true)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-none border border-border bg-surface-2 px-3 text-xs font-medium text-text-2 hover:border-foreground/40 hover:text-text-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
                        >
                            <ShieldOff className="size-3.5" aria-hidden="true" />
                            <span>Proctoring Off · Turn on</span>
                        </button>
                    )}
                </div>
                <QuestionPinButton key={currentQuestionIndex} question={currentQuestion} sourceTitle={config.title} />
            </div>

            {/* Direction-aware sliding question body */}
            <div className="overflow-hidden">
              <DirectionalSlide slideKey={currentQuestionIndex} direction={slideDirection} distance={28}>
                {/* Question Prompt */}
                <div className="mb-6 sm:mb-8">
                    <p className="text-base sm:text-lg text-text-1 leading-relaxed text-pretty">
                      {currentQuestion.question}
                    </p>
                </div>

                {/* Answer Area */}
                <div className="space-y-3">
                  {config.type === ExamType.OBJECTIVE && !isFillInGap && currentQuestion.options && (
                      currentQuestion.options.map((option, index) => (
                          <label key={index} className="flex items-start sm:items-center p-3.5 sm:p-4 rounded-none border border-border bg-base/60 text-text-1 cursor-pointer hover:bg-surface-2 hover:border-foreground/40 has-[:checked]:bg-surface-2 has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary transition-[color,background-color,border-color,transform] duration-150 ease-ui active:scale-[0.99] motion-reduce:transform-none">
                              <input type="radio" name={`q_${currentQuestionIndex}`} value={option} checked={userAnswers[currentQuestionIndex] === option} onChange={(e) => handleAnswerChange(e.target.value)} className="h-4 w-4 shrink-0 accent-primary border-border focus-visible:ring-2 focus-visible:ring-ring mt-0.5 sm:mt-0" />
                              <span className="ml-3 text-sm sm:text-base text-text-1 leading-relaxed">{option}</span>
                          </label>
                      ))
                  )}
                  {isFillInGap && (
                      <div className="flex flex-col gap-2">
                          <div className="flex items-center justify-between">
                            <label htmlFor={`gap_${currentQuestionIndex}`} className="text-xs font-mono uppercase tracking-wider text-text-3">
                                Fill in the blank
                            </label>
                            <span className="text-[11px] font-mono tabular-nums text-text-3">
                                {userAnswers[currentQuestionIndex].length}/200
                            </span>
                          </div>
                          <input
                              id={`gap_${currentQuestionIndex}`}
                              type="text"
                              maxLength={200}
                              autoComplete="off"
                              value={userAnswers[currentQuestionIndex]}
                              onChange={(e) => handleAnswerChange(e.target.value)}
                              data-gramm="false"
                              data-gramm_editor="false"
                              data-enable-grammarly="false"
                              spellCheck={false}
                              placeholder="Type the missing term…"
                              className="h-10 block w-full rounded-none border border-border bg-base px-3 text-sm sm:text-base text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                          />
                      </div>
                  )}
                  {config.type === ExamType.SHORT_ANSWER && (
                      <input type="text" aria-label="Your answer" value={userAnswers[currentQuestionIndex]} onChange={(e) => handleAnswerChange(e.target.value)} data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" spellCheck={false} placeholder="Your answer…" className="h-10 block w-full rounded-none border border-border bg-base px-3 text-sm sm:text-base text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"/>
                  )}
                   {config.type === ExamType.ESSAY && (
                      <textarea rows={6} aria-label="Your essay response" value={userAnswers[currentQuestionIndex]} onChange={(e) => handleAnswerChange(e.target.value)} data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" spellCheck={false} placeholder="Write your response…" className="block w-full rounded-none border border-border bg-base py-2.5 px-3 text-sm sm:text-base text-text-1 placeholder:text-text-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"/>
                  )}
                </div>
              </DirectionalSlide>
            </div>

            {/* Navigation Footer */}
            <div className="mt-8 pt-5 border-t border-border flex flex-col-reverse sm:flex-row gap-3 sm:justify-between sm:items-center">
                <Button variant="outline" onClick={handlePrev} disabled={currentQuestionIndex === 0} className="w-full sm:w-auto">
                    <ChevronLeft className="size-4" aria-hidden="true" />
                    <span>Previous</span>
                </Button>
                {currentQuestionIndex === questions.length - 1 ? (
                    <Button onClick={handleSubmit} className="w-full sm:w-auto bg-success border-success text-success-foreground hover:bg-success/90">
                        <span>Submit Exam</span>
                    </Button>
                ) : (
                    <Button onClick={handleNext} className="w-full sm:w-auto">
                        <span>Next</span>
                        <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                )}
            </div>
        </div>
      </div>
    </div>
  );
};

export default ExamScreen;
