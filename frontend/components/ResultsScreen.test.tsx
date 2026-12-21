import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ResultsScreen from './ResultsScreen';
import { Difficulty, ExamResult, ExamType, TimeIntensity } from '../types';

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: any) => <div>{children}</div>,
  BarChart: ({ children }: any) => <div>{children}</div>,
  Bar: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
  CartesianGrid: () => <div />,
  Tooltip: () => <div />,
  Legend: () => <div />,
}));

vi.mock('./ShaderBackground', () => ({
  default: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('./QuestionPinButton', () => ({
  default: () => <button type="button">Pin</button>,
}));

describe('ResultsScreen green/red cards and verified reference links', () => {
  afterEach(() => {
    cleanup();
  });

  it('colors correct cards green, incorrect cards red, and renders clickable verified references', () => {
    const result: ExamResult = {
      examId: 'exam-1',
      score: 50,
      totalQuestions: 2,
      timeTaken: 120,
      config: {
        title: 'Data Structures Quiz',
        topics: 'Trees, Sorting',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 2,
      },
      questions: [
        {
          id: 'q1',
          question: 'What is the average lookup time of a balanced BST?',
          options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
          correctAnswer: 'O(log n)',
          topic: 'Trees',
        },
        {
          id: 'q2',
          question: 'Which sorting algorithm is guaranteed O(n log n) in worst case?',
          options: ['Bubble Sort', 'Insertion Sort', 'Merge Sort', 'Selection Sort'],
          correctAnswer: 'Merge Sort',
          topic: 'Sorting',
        },
      ],
      userAnswers: ['O(log n)', 'Bubble Sort'],
      evaluations: [
        {
          score: 10,
          isCorrect: true,
          topic: 'Trees',
          correctAnswer: 'O(log n)',
          feedback: 'Correct! Balanced trees halve the search space each step.',
          references: [
            {
              title: 'Binary search tree',
              url: 'https://en.wikipedia.org/wiki/Binary_search_tree',
              source: 'Wikipedia',
            },
          ],
        },
        {
          score: 0,
          isCorrect: false,
          topic: 'Sorting',
          correctAnswer: 'Merge Sort',
          feedback: 'Incorrect. Merge Sort maintains O(n log n) in the worst case.',
          references: [
            {
              title: 'Merge sort',
              url: 'https://en.wikipedia.org/wiki/Merge_sort',
              source: 'Wikipedia',
            },
          ],
        },
      ],
    };

    render(<ResultsScreen result={result} onRestart={vi.fn()} />);

    const correctCard = screen.getByTestId('result-card-0');
    expect(correctCard).toHaveAttribute('data-result-status', 'correct');
    expect(correctCard.className).toContain('border-l-emerald-500');
    expect(correctCard.className).toContain('bg-card/80');
    expect(correctCard.className).not.toContain('bg-emerald-500');

    const correctIcon = screen.getByTestId('result-icon-0');
    expect(correctIcon.className).toContain('text-emerald-600');

    const wrongCard = screen.getByTestId('result-card-1');
    expect(wrongCard).toHaveAttribute('data-result-status', 'incorrect');
    expect(wrongCard.className).toContain('border-l-red-500');
    expect(wrongCard.className).toContain('bg-card/80');
    expect(wrongCard.className).not.toContain('bg-red-500');

    const wrongIcon = screen.getByTestId('result-icon-1');
    expect(wrongIcon.className).toContain('text-red-600');

    const bstLink = screen.getByRole('link', { name: /Binary search tree/i });
    expect(bstLink).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Binary_search_tree');
    expect(bstLink).toHaveAttribute('target', '_blank');

    const mergeSortLink = screen.getByRole('link', { name: /Merge sort/i });
    expect(mergeSortLink).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Merge_sort');
  });

  it('provides sticky post-exam navigation and filters reviewed questions by Missed/Correct', () => {
    const onNavigate = vi.fn();
    const result: ExamResult = {
      examId: 'exam-nav-1',
      score: 50,
      totalQuestions: 2,
      timeTaken: 90,
      config: {
        title: 'Algorithms Review',
        topics: 'Sorting',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 2,
      },
      questions: [
        { id: 'q1', question: 'Q1 correct question', correctAnswer: 'A', topic: 'Sorting' },
        { id: 'q2', question: 'Q2 missed question', correctAnswer: 'B', topic: 'Sorting' },
      ],
      userAnswers: ['A', 'C'],
      evaluations: [
        { score: 10, isCorrect: true, topic: 'Sorting', correctAnswer: 'A', feedback: 'Good.' },
        { score: 0, isCorrect: false, topic: 'Sorting', correctAnswer: 'B', feedback: 'Review B.' },
      ],
    };

    render(
      <ResultsScreen
        result={result}
        onRestart={vi.fn()}
        onNavigate={onNavigate}
        returnView="history"
      />
    );

    expect(screen.getByTestId('results-back-button')).toHaveTextContent('Back to History');
    fireEvent.click(screen.getByTestId('results-back-button'));
    expect(onNavigate).toHaveBeenCalledWith('history', expect.objectContaining({ examId: 'exam-nav-1' }));

    fireEvent.click(screen.getByTestId('results-home-button'));
    expect(onNavigate).toHaveBeenCalledWith('studio', expect.objectContaining({ examId: 'exam-nav-1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Analytics' }));
    expect(onNavigate).toHaveBeenCalledWith('analytics', expect.objectContaining({ examId: 'exam-nav-1' }));

    fireEvent.click(screen.getByRole('tab', { name: /Missed \(1\)/i }));
    expect(screen.queryByTestId('result-card-0')).not.toBeInTheDocument();
    expect(screen.getByTestId('result-card-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Correct \(1\)/i }));
    expect(screen.getByTestId('result-card-0')).toBeInTheDocument();
    expect(screen.queryByTestId('result-card-1')).not.toBeInTheDocument();
  });

  it('strips verbose boilerplate prefixes from explanation and keeps right answer + short explanation + sources clean', () => {
    const result: ExamResult = {
      examId: 'exam-concise-1',
      score: 0,
      totalQuestions: 1,
      timeTaken: 45,
      config: {
        title: 'Networking Quiz',
        topics: 'TCP',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 1,
      },
      questions: [
        { id: 'q1', question: 'Which protocol guarantees ordered delivery?', correctAnswer: 'TCP', topic: 'TCP' },
      ],
      userAnswers: ['UDP'],
      evaluations: [
        {
          score: 0,
          isCorrect: false,
          topic: 'TCP',
          correctAnswer: 'TCP',
          feedback: 'Incorrect. The correct answer is: TCP - TCP uses sequence numbers and acknowledgments for reliable delivery.',
          references: [{ title: 'TCP', url: 'https://en.wikipedia.org/wiki/Transmission_Control_Protocol', source: 'Wikipedia' }],
        },
      ],
    };

    render(<ResultsScreen result={result} onRestart={vi.fn()} />);

    expect(screen.getByTestId('results-back-button')).toHaveTextContent('Back to Studio');
    expect(screen.getByTestId('result-explanation-0')).toHaveTextContent(
      'TCP uses sequence numbers and acknowledgments for reliable delivery.'
    );
    expect(screen.getByTestId('result-explanation-0').textContent).not.toMatch(/^Incorrect\./i);
    expect(screen.getByRole('link', { name: /TCP/i })).toBeInTheDocument();
  });

  it('computes 80.0% accuracy for 8/10 correct when questions are scored out of 2 points (maxScore=2)', () => {
    const questions = Array.from({ length: 10 }, (_, idx) => ({
      id: `q-${idx + 1}`,
      question: `Question ${idx + 1}`,
      correctAnswer: 'A',
      topic: 'Trees',
    }));
    const evaluations = questions.map((_, idx) => ({
      score: idx < 8 ? 2 : 0,
      maxScore: 2,
      isCorrect: idx < 8,
      topic: 'Trees',
      correctAnswer: 'A',
      feedback: idx < 8 ? 'Matches the correct answer.' : 'Correct answer: A.',
    }));

    const result: ExamResult = {
      examId: 'exam-points-scale',
      score: 80,
      totalQuestions: 10,
      timeTaken: 180,
      config: {
        title: 'Trees Quiz',
        topics: 'Trees',
        type: ExamType.OBJECTIVE,
        difficulty: Difficulty.INTERMEDIATE,
        intensity: TimeIntensity.MODERATE,
        numQuestions: 10,
      },
      questions,
      userAnswers: questions.map((_, idx) => (idx < 8 ? 'A' : 'B')),
      evaluations,
    };

    const { container } = render(<ResultsScreen result={result} onRestart={vi.fn()} />);

    expect(container.textContent).toContain('Correct (8)');
    expect(container.textContent).toContain('Missed (2)');
    expect(container.textContent).not.toContain('16.0%');
    // Accuracy card should use green passing styling (>= 70%) rather than red failing styling (16.0%)
    const accuracyCard = screen.getByText('Accuracy').closest('div');
    const accuracyValue = accuracyCard?.querySelector('p');
    expect(accuracyValue?.className).toContain('text-emerald-600');
    expect(accuracyValue?.className).not.toContain('text-red-600');
  });
});
