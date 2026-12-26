import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Page5Marketplace from './Page5Marketplace';
import { extractCourseCodeFromText, tryExtractDocumentInBrowser } from '../../utils/browserDocumentExtractor';
import * as marketplaceApi from '../../services/marketplaceApi';
import { Difficulty, ExamType, TimeIntensity } from '../../types';

describe('Page5Marketplace & Browser-First Document Extraction', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders community exams with course code, creator attribution, and launches with 0 battery', async () => {
    vi.spyOn(marketplaceApi, 'listMarketplaceExams').mockResolvedValue({
      exams: [
        {
          id: 'mkt-1',
          title: 'Data Structures & Algorithms',
          courseCode: 'CSC 301',
          courseTitle: 'Data Structures & Algorithms',
          description: 'Trees and heaps',
          type: 'OBJECTIVE',
          difficulty: 'medium',
          numQuestions: 10,
          timeLimit: 15,
          topics: ['Binary Trees', 'Heaps'],
          creatorDisplayName: 'Opeyemi A.',
          creatorAvatarSeed: 'Opeyemi A.',
          attemptCount: 14,
          createdAt: '2026-12-24T10:00:00.000Z',
        },
      ],
      pagination: { page: 1, limit: 24, total: 1, totalPages: 1 },
    });

    const startSpy = vi.spyOn(marketplaceApi, 'startMarketplaceExam').mockResolvedValue({
      exam: {
        id: 'mkt-1',
        title: 'Data Structures & Algorithms',
        courseCode: 'CSC 301',
        courseTitle: 'Data Structures & Algorithms',
        description: null,
        type: 'OBJECTIVE',
        difficulty: 'medium',
        numQuestions: 1,
        timeLimit: 15,
        topics: ['Binary Trees'],
        creatorDisplayName: 'Opeyemi A.',
        creatorAvatarSeed: 'Opeyemi A.',
        attemptCount: 15,
        createdAt: '2026-12-24T10:00:00.000Z',
      },
      questions: [
        {
          id: 'q1',
          examId: 'mkt-1',
          question: 'What is the root node?',
          options: ['Top node', 'Bottom node'],
          correctAnswer: '',
          topic: 'Binary Trees',
        },
      ],
      config: {
        title: 'CSC 301 — Data Structures & Algorithms',
        courseCode: 'CSC 301',
        topics: 'Binary Trees',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 1,
        isMarketplaceExam: true,
      },
    });

    const onExamStart = vi.fn();
    render(<Page5Marketplace onExamStart={onExamStart} />);

    await waitFor(() => {
      expect(screen.getByText('CSC 301')).toBeInTheDocument();
    });

    expect(screen.getByText('Data Structures & Algorithms')).toBeInTheDocument();
    expect(screen.getByText(/Opeyemi A\./)).toBeInTheDocument();
    expect(screen.getByText('OA')).toBeInTheDocument();
    expect(screen.getByText(/14 students/)).toBeInTheDocument();
    expect(document.querySelector('img[src*="dicebear"]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Take Exam/i }));

    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith('mkt-1');
      expect(onExamStart).toHaveBeenCalledTimes(1);
    });
  });

  it('extracts course codes and reads text files locally in the browser', async () => {
    expect(extractCourseCodeFromText('CSC 301 Lecture Note 1a.pdf')).toBe('CSC 301');
    expect(extractCourseCodeFromText('bio101_notes.docx')).toBe('BIO 101');

    const textBody = 'A binary search tree stores smaller keys on the left subtree and larger keys on the right subtree.';
    const file = new File([textBody], 'CSC301.txt', { type: 'text/plain' });
    // Polyfill File.text() in older jsdom if needed
    if (typeof file.text !== 'function') {
      Object.defineProperty(file, 'text', { value: async () => textBody });
    }
    const extracted = await tryExtractDocumentInBrowser(file);
    expect(extracted).not.toBeNull();
    expect(extracted?.method).toBe('browser-text');
    expect(extracted?.text).toContain('binary search tree');
  });
});
