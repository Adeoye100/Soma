import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import {
  AnimatedNumber,
  SpotlightCard,
  UndoToast,
  UndoToastItem,
} from './motion-primitives';
import { Page4Library } from '../../../components/dashboard/Page4Library';
import { Page3History } from '../../../components/dashboard/Page3History';
import { Difficulty, ExamResult, ExamType, TimeIntensity } from '../../../types';
import { setActivePinAccount, togglePinnedQuestion } from '../../../services/pinnedQuestions';

vi.mock('../../../services/authToken', () => ({
  getAuthToken: vi.fn().mockResolvedValue(null),
}));

describe('Motion & UI Craft Primitives', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinAccount('motion-test-user');
  });

  afterEach(() => {
    cleanup();
  });

  it('AnimatedNumber renders formatted numeric value and updates cleanly', () => {
    const { rerender } = render(<AnimatedNumber value={84.5} decimals={1} suffix="%" />);
    expect(screen.getByText('84.5%')).toBeInTheDocument();

    rerender(<AnimatedNumber value={92.0} decimals={1} suffix="%" />);
    expect(screen.getByText('92.0%')).toBeInTheDocument();
  });

  it('SpotlightCard renders children cleanly across pointer movement', () => {
    render(
      <SpotlightCard data-testid="spotlight-box">
        <span>Spotlight Content</span>
      </SpotlightCard>
    );
    const box = screen.getByTestId('spotlight-box');
    fireEvent.pointerMove(box, { clientX: 40, clientY: 20 });
    fireEvent.pointerLeave(box);
    expect(screen.getByText('Spotlight Content')).toBeInTheDocument();
  });

  it('UndoToast invokes onUndo and dismisses when Undo is clicked', () => {
    const onUndo = vi.fn();
    const onDismiss = vi.fn();
    const item: UndoToastItem = {
      id: 'undo-1',
      message: 'Removed item',
      actionLabel: 'Undo',
      durationMs: 5000,
      onUndo,
    };

    render(<UndoToast item={item} onDismiss={onDismiss} />);
    expect(screen.getByTestId('undo-toast')).toHaveTextContent('Removed item');

    fireEvent.click(screen.getByRole('button', { name: /Undo/i }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('Page4Library supports animated sorting and animated undo when unpinning a card', () => {
    togglePinnedQuestion(
      { id: 'q-z', question: 'What is a Zygote?', topic: 'Zoology' },
      'Bio Notes',
      'A fertilized egg cell.'
    );
    togglePinnedQuestion(
      { id: 'q-a', question: 'What is an AVL Tree?', topic: 'Algorithms' },
      'CS Notes',
      'A self-balancing binary search tree.'
    );

    render(<Page4Library userId="motion-test-user" />);
    expect(screen.getByText('What is an AVL Tree?')).toBeInTheDocument();
    expect(screen.getByText('What is a Zygote?')).toBeInTheDocument();

    // Sort by Topic A-Z
    const sortSelect = screen.getByLabelText('Sort pinned questions') as HTMLSelectElement;
    fireEvent.change(sortSelect, { target: { value: 'topic' } });
    expect(sortSelect.value).toBe('topic');

    expect(screen.getByText('2 saved')).toBeInTheDocument();

    // Unpin the first card and restore via Animated Undo
    const unpinButtons = screen.getAllByRole('button', { name: /Unpin question/i });
    fireEvent.click(unpinButtons[0]);

    expect(screen.getByTestId('undo-toast')).toHaveTextContent(/Removed card from Knowledge Vault/i);
    expect(screen.getByText('1 saved')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Undo/i }));
    expect(screen.getByText('2 saved')).toBeInTheDocument();
    expect(screen.getByText('What is an AVL Tree?')).toBeInTheDocument();
  });

  it('Page3History supports animated sorting and expanding exam cards', () => {
    const mockHistory: ExamResult[] = [
      {
        date: '2026-12-15T10:00:00.000Z',
        score: 65,
        totalQuestions: 5,
        timeTaken: 120,
        questions: [],
        userAnswers: [],
        evaluations: [],
        config: {
          title: 'Low Score Quiz',
          topics: 'Arrays',
          type: ExamType.OBJECTIVE,
          difficulty: Difficulty.BEGINNER,
          numQuestions: 5,
          intensity: TimeIntensity.MODERATE,
        },
      },
      {
        date: '2026-12-14T10:00:00.000Z',
        score: 96,
        totalQuestions: 10,
        timeTaken: 300,
        questions: [],
        userAnswers: [],
        evaluations: [],
        config: {
          title: 'Top Score Exam',
          topics: 'Graphs, Trees',
          type: ExamType.SHORT_ANSWER,
          difficulty: Difficulty.ADVANCED,
          numQuestions: 10,
          intensity: TimeIntensity.CHALLENGING,
        },
      },
    ];

    render(
      <Page3History
        userId="motion-test-user"
        history={mockHistory}
        onViewResult={vi.fn()}
        onClearHistory={vi.fn()}
        onStartNewExam={vi.fn()}
      />
    );

    // Sort by Highest Score
    const sortSelect = screen.getByLabelText('Sort exam sessions');
    fireEvent.change(sortSelect, { target: { value: 'score' } });

    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Top Score Exam');

    // Expand card details
    const expandBtn = screen.getByRole('button', { name: /Expand details for Top Score Exam/i });
    fireEvent.click(expandBtn);
    expect(screen.getByText('Graphs, Trees')).toBeInTheDocument();
  });
});
