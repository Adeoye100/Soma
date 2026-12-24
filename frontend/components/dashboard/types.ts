import { ExamResult, Question, ExamConfig } from '../../types';

export type DashboardView = 'studio' | 'marketplace' | 'wallet' | 'analytics' | 'history' | 'library';

export interface UploadedFileRecord {
  id: string;
  name: string;
  size: number;
  type: string;
  uploadedAt: string;
  contentSnippet: string;
  fullContent?: string;
  mimeType?: string;
  method?: string;
  confidence?: number;
  pages?: number;
  warnings?: string[];
  processingTimeMs?: number;
  replicaId?: string;
  compressedBytes?: number;
  contentSha256?: string;
  hasBrowserBlob?: boolean;
  storedInBrowser?: boolean;
}

export interface Quote {
  text: string;
  author: string;
  context: string;
}

export interface SystemNode {
  id: string;
  label: string;
  category: string;
  mastery: number; // 0 - 100
  x: number;
  y: number;
  connections: string[];
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  category: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
}
