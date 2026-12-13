
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ExamConfig, Question, TimeIntensity, UserAnswer, ExamType, Evaluation } from '../types';
import { evaluateExam } from '../services/geminiService';
import { Button } from '@/components/ui/button';
import Loader from './Loader';
import ShaderBackground from './ShaderBackground';
import QuestionPinButton from './QuestionPinButton';
import ProctorMonitor from './ProctorMonitor';
import { syncPinnedQuestionAnswers } from '../services/pinnedQuestions';
import type { ProctoringSessionSummary } from '../services/proctorApi';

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
  }) => void;
}

const timePerQuestion: Record<TimeIntensity, number> = {
  [TimeIntensity.RELAXED]: 180,
  [TimeIntensity.MODERATE]: 90,
  [TimeIntensity.CHALLENGING]: 45,
};

const ExamScreen: React.FC<ExamScreenProps> = ({ questions, config, onFinish }) => {
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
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
      setCurrentQuestionIndex(prev => prev + 1);
    }
  };

  const handlePrev = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(prev => prev - 1);
    }
  };

  const handleSubmit = useCallback(async () => {
    setIsSubmitting(true);
    const timeTaken = Math.max(0, totalTime - timeLeft);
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
      });
    }
  }, [questions, userAnswers, totalTime, timeLeft, onFinish, config, proctoringActive, proctoringSummary]);

  const currentQuestion = questions[currentQuestionIndex];
  const isFillInGap =
    currentQuestion.questionType === 'FILL_IN_THE_GAP' ||
    (config.type === ExamType.OBJECTIVE && (!currentQuestion.options || currentQuestion.options.length === 0));
  const progress = ((currentQuestionIndex + 1) / questions.length) * 100;
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;

  if (isSubmitting) {
      return (
          <div className="flex flex-col items-center justify-center h-[60vh]">
              <Loader text="Evaluating your answers..." />
          </div>
      );
  }

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 md:px-6 animate-fade-in space-y-4">
        {(config.proctoringEnabled || proctoringActive) && (
          <ProctorMonitor
            examSessionId={examSessionId}
            enrolledDescriptor={config.enrolledDescriptor ?? null}
            initialEnabled={proctoringActive}
            onSummaryChange={setProctoringSummary}
            onEnabledChange={setProctoringActive}
          />
        )}
        <ShaderBackground><div className="p-4 sm:p-6 md:p-8 text-card-foreground">
            {/* Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center mb-6 border-b border-border pb-4 transition-colors duration-200">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg sm:text-xl font-bold text-primary transition-colors duration-200">
                        Q{currentQuestionIndex + 1}/{questions.length}
                    </h2>
                    {isFillInGap && (
                        <span className="px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider border border-border bg-muted text-muted-foreground">
                            [Fill in the Gap]
                        </span>
                    )}
                    {!config.proctoringEnabled && !proctoringActive && (
                        <button
                            type="button"
                            onClick={() => setProctoringActive(true)}
                            className="px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider border border-border bg-muted/60 text-muted-foreground hover:text-foreground transition-colors"
                        >
                            Proctoring Off · Turn on
                        </button>
                    )}
                </div>
                <div className="text-xl sm:text-2xl font-mono font-semibold text-foreground transition-colors duration-200" role="timer">
                    {minutes.toString().padStart(2, '0')}:{seconds.toString().padStart(2, '0')}
                </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-muted rounded-full h-2 sm:h-2.5 mb-6 transition-colors duration-200">
                <div className="bg-primary h-2 sm:h-2.5 rounded-full transition-all duration-300 ease-ui" style={{ width: `${progress}%` }}></div>
            </div>

            {/* Question */}
            <div className="mb-6 sm:mb-8 min-h-[80px] sm:min-h-[100px]">
                <div className="flex flex-col gap-4">
                    <p className="text-base sm:text-lg text-foreground leading-relaxed transition-colors duration-200">{currentQuestion.question}</p>
                    <div className="flex justify-end">
                        <QuestionPinButton key={currentQuestionIndex} question={currentQuestion} sourceTitle={config.title} />
                    </div>
                </div>
            </div>

            {/* Answer Area */}
            <div className="space-y-3 sm:space-y-4">
              {config.type === ExamType.OBJECTIVE && !isFillInGap && currentQuestion.options && (
                  currentQuestion.options.map((option, index) => (
                      <label key={index} className="flex items-start sm:items-center p-3 sm:p-4 rounded-lg border border-border bg-card text-card-foreground cursor-pointer hover:bg-muted/50 has-[:checked]:bg-accent has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary transition-colors duration-200">
                          <input type="radio" name={`q_${currentQuestionIndex}`} value={option} checked={userAnswers[currentQuestionIndex] === option} onChange={(e) => handleAnswerChange(e.target.value)} className="h-4 w-4 flex-shrink-0 accent-primary text-primary border-input focus:ring-ring mt-1 transition-colors duration-200" />
                          <span className="ml-3 text-sm sm:text-base text-card-foreground transition-colors duration-200">{option}</span>
                      </label>
                  ))
              )}
              {isFillInGap && (
                  <div className="flex flex-col gap-2">
                      <label htmlFor={`gap_${currentQuestionIndex}`} className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                          Fill in the blank
                      </label>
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
                          placeholder="Type the missing term or short phrase..."
                          className="block w-full rounded-md border border-input bg-background py-2.5 px-3 text-sm sm:text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring transition-colors duration-200"
                      />
                      <span className="text-[11px] font-mono text-muted-foreground">
                          Enter the missing word or concise phrase ({userAnswers[currentQuestionIndex].length}/200).
                      </span>
                  </div>
              )}
              {config.type === ExamType.SHORT_ANSWER && (
                  <input type="text" value={userAnswers[currentQuestionIndex]} onChange={(e) => handleAnswerChange(e.target.value)} data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" spellCheck={false} placeholder="Your answer..." className="block w-full rounded-md border border-input bg-background py-2 px-3 text-sm sm:text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring transition-colors duration-200"/>
              )}
               {config.type === ExamType.ESSAY && (
                  <textarea rows={6} value={userAnswers[currentQuestionIndex]} onChange={(e) => handleAnswerChange(e.target.value)} data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" spellCheck={false} placeholder="Your essay..." className="block w-full rounded-md border border-input bg-background py-2 px-3 text-sm sm:text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring transition-colors duration-200"/>
              )}
            </div>

            {/* Navigation */}
            <div className="mt-8 flex flex-col-reverse sm:flex-row gap-3 sm:gap-4 sm:justify-between sm:items-center">
                <Button variant="outline" onClick={handlePrev} disabled={currentQuestionIndex === 0} className="w-full sm:w-auto">
                    ← Previous
                </Button>
                {currentQuestionIndex === questions.length - 1 ? (
                    <Button onClick={handleSubmit} className="w-full sm:w-auto bg-success text-success-foreground hover:bg-success/90">
                        Submit Exam
                    </Button>
                ) : (
                    <Button onClick={handleNext} className="w-full sm:w-auto">
                        Next →
                    </Button>
                )}
            </div>
        </div></ShaderBackground>
    </div>
  );
};

export default ExamScreen;
