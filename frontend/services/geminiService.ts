import { getAuthToken } from './authToken';
import { humanizeError, toUserFriendlyError } from '../utils/errorMessages';
import { apiUrl } from '../utils/apiBase';
import { getOrCreateDeviceToken } from '../utils/deviceFingerprint';
import type { ExamConfig, Material, Question, UserAnswer, Evaluation } from '../types';
import { ExamType, TimeIntensity, Difficulty } from '../types';

const MAX_CONTENT_CHARS = 50_000;

export interface DailyExamQuota {
  limit: number | null;
  used: number;
  remaining: number | null;
  isUnlimited: boolean;
  quotaMode?: 'lifetime' | 'daily';
  maxMaterials?: number | null;
  maxFileSizeMb?: number;
  activeTier?: 'free' | 'solla' | 'metro' | 'astro';
  tierCodename?: string;
  bonusExamsRemaining?: number;
  privateExamsEnabled?: boolean;
  date: string;
  resetsAt: string | null;
}

export interface BackendExamHistoryItem {
  id: string;
  examId: string;
  title: string;
  subject: string;
  type?: string;
  difficulty?: string;
  score: number;
  percentage: number;
  passed: boolean;
  timeTaken: number;
  correctAnswers: number;
  totalQuestions: number;
  dateTaken: string;
  evaluations?: Array<{
    score: number;
    isCorrect: boolean;
    topic: string;
    feedback: string;
  }>;
}

export const getExamHistory = async (limit = 50): Promise<BackendExamHistoryItem[]> => {
  try {
    const token = await getAuthToken();
    if (!token) return [];
    const response = await fetch(apiUrl(`/api/exam/history?limit=${encodeURIComponent(String(limit))}`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.exams) ? data.exams : [];
  } catch {
    return [];
  }
};

export const getDailyExamQuota = async (): Promise<DailyExamQuota | null> => {
  try {
    const token = await getAuthToken();
    if (!token) return null;
    const response = await fetch(apiUrl('/api/exam/quota'), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data?.quota ?? null;
  } catch {
    return null;
  }
};


/**
 * Generate exam questions by calling the backend API
 */
export const generateExam = async (config: ExamConfig, materials: Material[]): Promise<Question[]> => {
  const token = await getAuthToken();
  const deviceToken = await getOrCreateDeviceToken();

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    'X-Somma-Device': deviceToken,
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const difficultyMap: Record<string, string> = {
    [Difficulty.BEGINNER]: 'easy',
    [Difficulty.INTERMEDIATE]: 'medium',
    [Difficulty.ADVANCED]: 'hard',
  };

  const materialsWithSafeContent = materials.map(m => {
    let safeContent = m.content;
    if (typeof safeContent === 'string' && safeContent.length > MAX_CONTENT_CHARS) {
      console.warn(`[ExamGen] Content for "${m.name}" truncated from ${safeContent.length} to ${MAX_CONTENT_CHARS} chars`);
      safeContent = safeContent.slice(0, MAX_CONTENT_CHARS);
    }
    return {
      content: safeContent,
      mimeType: m.mimeType,
      filename: m.name,
    };
  });

  const payload = {
    title: config.title?.trim(),
    ...(config.courseCode?.trim() ? { courseCode: config.courseCode.trim() } : {}),
    ...(config.isPrivate ? { isPrivate: true } : {}),
    topics: config.topics,
    subject: config.topics.split(',')[0]?.trim() || '', // Use first topic as subject
    description: config.description || '',
    type: config.type.toUpperCase().replace(' ', '_'),
    difficulty: difficultyMap[config.difficulty] || 'medium',
    numQuestions: config.numQuestions,
    timeLimit: Math.floor((config.intensity === TimeIntensity.RELAXED ? 180 : config.intensity === TimeIntensity.MODERATE ? 90 : 45) * config.numQuestions / 60),
    materials: materialsWithSafeContent
  };

  let response: Response;
  try {
    response = await fetch(apiUrl('/api/exam/generate'), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
  } catch {
    throw new Error(humanizeError(null, 'network'));
  }

  if (response.status === 429) {
    const resetTs = response.headers.get('x-throttle-reset');
    const resetDate = resetTs ? new Date(Number(resetTs) * 1000).toLocaleTimeString() : 'a moment';
    const throttleBody = await response.json().catch(() => ({}));
    throw new Error(
      toUserFriendlyError(
        throttleBody?.message,
        `You are sending requests too quickly. Try again after ${resetDate}.`
      )
    );
  }

  if (response.status === 400) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      toUserFriendlyError(
        errorBody?.message,
        'Check your exam settings and study notes, then try again.'
      )
    );
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      humanizeError(errorData?.message || errorData?.error, 'exam_generate')
    );
  }

  const data = await response.json();
  const examId = data?.exam?.id;
  return (data.questions || []).map((q: Question) => (examId ? { ...q, examId } : q));
};

/**
 * Evaluate a single answer by calling the backend API
 */
export const evaluateAnswer = async (question: Question, userAnswer: string): Promise<Evaluation> => {
  const token = await getAuthToken();

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(apiUrl('/api/exam/evaluate'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        question: question.question,
        answer: userAnswer,
        options: question.options,
        correctAnswer: question.correctAnswer,
        topic: question.topic
      })
    });
  } catch {
    throw new Error(humanizeError(null, 'network'));
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      humanizeError(errorData?.message || errorData?.error, 'exam_evaluate')
    );
  }

  const data = await response.json();
  return data.evaluation;
};

/**
 * Evaluate an entire exam at once by calling the backend API
 */
export const evaluateExam = async (
  questions: Question[],
  userAnswers: string[],
  timeTaken?: number
): Promise<Evaluation[]> => {
  const token = await getAuthToken();

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Build the answers map: { questionId: userAnswer }.
  // Server-stored questions and answer keys are authoritative; never send answer keys from the client.
  const answersMap: Record<string, string> = {};
  questions.forEach((q, i) => {
    const qId = q.id || `q_${i}`;
    answersMap[qId] = userAnswers[i] || 'No answer provided.';
  });

  let response: Response;
  try {
    response = await fetch(apiUrl('/api/exam/evaluate'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        examId: questions[0]?.examId || 'local-eval',
        answers: answersMap,
        ...(typeof timeTaken === 'number' && Number.isFinite(timeTaken) ? { timeTaken: Math.max(0, Math.round(timeTaken)) } : {})
      })
    });
  } catch {
    throw new Error(humanizeError(null, 'network'));
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      humanizeError(errorData?.message || errorData?.error, 'exam_evaluate')
    );
  }

  const data = await response.json();

  // Map backend results to frontend Evaluation type
  return data.results.map((r: any) => ({
    score: r.score,
    ...(typeof r.maxScore === 'number' && r.maxScore > 0 ? { maxScore: r.maxScore } : {}),
    feedback: r.feedback,
    isCorrect: r.isCorrect,
    topic: r.topic || 'General',
    ...(typeof r.correctAnswer === 'string' && r.correctAnswer.trim()
      ? { correctAnswer: r.correctAnswer.trim() }
      : {}),
    ...(Array.isArray(r.references) && r.references.length > 0
      ? {
          references: r.references
            .filter((ref: any) => ref && typeof ref.url === 'string' && typeof ref.title === 'string')
            .map((ref: any) => ({
              title: ref.title,
              url: ref.url,
              source: ref.source || 'Reference',
              ...(typeof ref.snippet === 'string' ? { snippet: ref.snippet } : {}),
            })),
        }
      : {}),
  }));
};

export const evaluateAnswerEnhanced = evaluateAnswer;

export default {
  generateExam,
  evaluateAnswer,
  evaluateExam,
  evaluateAnswerEnhanced
};