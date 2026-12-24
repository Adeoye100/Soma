import { getAuthToken } from './authToken';
import { apiUrl } from '../utils/apiBase';
import { getOrCreateDeviceToken } from '../utils/deviceFingerprint';
import { Difficulty, ExamConfig, ExamType, Question, TimeIntensity } from '../types';
import type { DailyExamQuota } from './geminiService';

export interface MarketplaceExamCard {
  id: string;
  title: string;
  courseCode: string | null;
  courseTitle: string;
  description: string | null;
  type: 'OBJECTIVE' | 'SHORT_ANSWER' | 'ESSAY' | 'TRUE_FALSE';
  difficulty: 'easy' | 'medium' | 'hard';
  numQuestions: number;
  timeLimit: number | null;
  topics: string[];
  creatorDisplayName: string;
  creatorAvatarSeed: string;
  attemptCount: number;
  createdAt: string;
}

export interface MarketplaceListResponse {
  exams: MarketplaceExamCard[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface UserTrustStatus {
  emailVerified: boolean;
  canonicalEmail: string;
  isDisposableBlocked: boolean;
  phoneVerified: boolean;
  phoneVerificationRequired: boolean;
  devicePoolUsed: number;
  devicePoolLimit: number;
  devicePoolRemaining: number;
  abuseProtectionMode: '3-layer-zero-sms' | '3-layer-plus-phone';
}

export interface UserTrustAndQuotaResponse {
  trust: UserTrustStatus;
  quota: DailyExamQuota;
}

function mapExamTypeFromBackend(raw: string): ExamType {
  switch (String(raw || '').toUpperCase()) {
    case 'SHORT_ANSWER':
      return ExamType.SHORT_ANSWER;
    case 'ESSAY':
      return ExamType.ESSAY;
    case 'TRUE_FALSE':
      return ExamType.TRUE_FALSE;
    default:
      return ExamType.OBJECTIVE;
  }
}

function mapDifficultyFromBackend(raw: string): Difficulty {
  switch (String(raw || '').toLowerCase()) {
    case 'easy':
      return Difficulty.BEGINNER;
    case 'hard':
      return Difficulty.ADVANCED;
    default:
      return Difficulty.INTERMEDIATE;
  }
}

export async function listMarketplaceExams(params?: {
  q?: string;
  type?: string;
  difficulty?: string;
  sort?: 'recent' | 'popular';
  page?: number;
  limit?: number;
}): Promise<MarketplaceListResponse> {
  const token = await getAuthToken();
  if (!token) {
    return { exams: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } };
  }

  const search = new URLSearchParams();
  if (params?.q?.trim()) search.set('q', params.q.trim());
  if (params?.type && params.type !== 'ALL') search.set('type', params.type);
  if (params?.difficulty && params.difficulty !== 'all') search.set('difficulty', params.difficulty);
  if (params?.sort) search.set('sort', params.sort);
  if (params?.page) search.set('page', String(params.page));
  if (params?.limit) search.set('limit', String(params.limit));

  const queryStr = search.toString();
  const response = await fetch(
    apiUrl(`/api/marketplace/exams${queryStr ? `?${queryStr}` : ''}`),
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!response.ok) {
    throw new Error('Could not load the Community Exam Marketplace right now.');
  }

  const data = await response.json();
  return {
    exams: Array.isArray(data?.exams) ? data.exams : [],
    pagination: data?.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0 },
  };
}

export async function getMarketplaceSuggestions(q: string): Promise<MarketplaceExamCard[]> {
  const trimmed = q.trim();
  if (trimmed.length < 2) return [];
  try {
    const token = await getAuthToken();
    if (!token) return [];
    const response = await fetch(
      apiUrl(`/api/marketplace/suggestions?q=${encodeURIComponent(trimmed)}`),
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.suggestions) ? data.suggestions : [];
  } catch {
    return [];
  }
}

export async function startMarketplaceExam(examId: string): Promise<{
  exam: MarketplaceExamCard;
  questions: Question[];
  config: ExamConfig;
}> {
  const token = await getAuthToken();
  if (!token) {
    throw new Error('Please sign in again to start this exam.');
  }

  const response = await fetch(
    apiUrl(`/api/marketplace/exams/${encodeURIComponent(examId)}/start`),
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody?.message || 'Could not start that community exam.');
  }

  const data = await response.json();
  const exam: MarketplaceExamCard = data.exam;
  const questions: Question[] = (data.questions || []).map((q: any) => ({
    id: q.id,
    examId: q.examId || exam.id,
    question: q.question,
    questionType: q.questionType,
    options: Array.isArray(q.options) ? q.options : undefined,
    correctAnswer: '',
    topic: q.topic || 'General',
  }));

  const config: ExamConfig = {
    title: exam.courseCode ? `${exam.courseCode} — ${exam.courseTitle}` : exam.courseTitle,
    courseCode: exam.courseCode || undefined,
    topics: exam.topics.length > 0 ? exam.topics.join(', ') : exam.courseTitle,
    description: exam.description || undefined,
    type: mapExamTypeFromBackend(exam.type),
    difficulty: mapDifficultyFromBackend(exam.difficulty),
    intensity: TimeIntensity.MODERATE,
    numQuestions: questions.length || exam.numQuestions,
    isMarketplaceExam: true,
    proctoringEnabled: false,
  };

  return { exam, questions, config };
}

export async function getUserTrustStatus(): Promise<UserTrustAndQuotaResponse | null> {
  try {
    const token = await getAuthToken();
    if (!token) return null;
    const deviceToken = await getOrCreateDeviceToken();
    const response = await fetch(apiUrl('/api/user/trust-status'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Somma-Device': deviceToken,
      },
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.trust || !data?.quota) return null;
    return { trust: data.trust, quota: data.quota };
  } catch {
    return null;
  }
}
