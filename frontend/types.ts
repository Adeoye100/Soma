
import type {
  ProctoringChecksSummary,
  ProctoringSessionSummary,
} from './services/proctorApi';

export enum ExamType {
  OBJECTIVE = 'Objective',
  SHORT_ANSWER = 'Short Answer',
  ESSAY = 'Essay',
  TRUE_FALSE = 'True/False',
}

export enum Difficulty {
  BEGINNER = 'Beginner',
  INTERMEDIATE = 'Intermediate',
  ADVANCED = 'Advanced',
}

export enum TimeIntensity {
  RELAXED = 'Relaxed', // 3 mins per question
  MODERATE = 'Moderate', // 1.5 mins per question
  CHALLENGING = 'Challenging', // 45 secs per question
}

export interface ExamConfig {
  title: string;
  courseCode?: string;
  topics: string;
  description?: string;
  type: ExamType;
  difficulty: Difficulty;
  intensity: TimeIntensity;
  numQuestions: number;
  isMarketplaceExam?: boolean;
  isPrivate?: boolean;
  proctoringEnabled?: boolean;
  enrolledDescriptor?: number[] | null;
  lockdownEnabled?: boolean;
  audioTrackingEnabled?: boolean;
  gazeTrackingEnabled?: boolean;
  ephemeralFaceAutoDelete?: boolean;
  candidateSnapshotDataUrl?: string | null;
  proctoringChecks?: Partial<ProctoringChecksSummary>;
}

export interface Material {
  name: string;
  content: string; // plain text extracted from file
  mimeType: string;
  method?: string;
  confidence?: number;
  pages?: number;
  warnings?: string[];
  processingTimeMs?: number;
}

export interface Question {
  id?: string;
  examId?: string;
  question: string;
  questionType?: string;
  options?: string[];
  correctAnswer: string;
  topic: string;
}

export type UserAnswer = string;

export interface AnswerReference {
  title: string;
  url: string;
  source: string;
  snippet?: string;
}

export interface Evaluation {
  score: number;
  maxScore?: number;
  feedback: string;
  isCorrect: boolean;
  topic: string;
  correctAnswer?: string;
  references?: AnswerReference[];
}

export interface ExamResult {
  id?: string;
  examId?: string;
  questions: Question[];
  userAnswers: UserAnswer[];
  evaluations: Evaluation[];
  timeTaken: number;
  config: ExamConfig;
  score: number;
  totalQuestions: number;
  date?: string;
  proctoringSummary?: ProctoringSessionSummary;
  candidateSnapshotDataUrl?: string | null;
  proctoringChecks?: ProctoringChecksSummary;
}

export interface WeeklyPerformance {
  weekStart: string;
  weekEnd: string;
  examsCompleted: number;
  averageScore: number;
  totalTimeSpent: number;
  topicBreakdown: { [key: string]: number };
  improvementTrend: number;
}

export interface PerformanceInsight {
  type: 'improvement' | 'strength' | 'weakness' | 'recommendation';
  message: string;
  topic?: string;
  metric?: number;
}
