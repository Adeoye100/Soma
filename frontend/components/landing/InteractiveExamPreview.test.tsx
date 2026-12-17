import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import InteractiveExamPreview from './InteractiveExamPreview';

global.requestAnimationFrame = (cb) => { cb(0); return 0; };

function getFirstTab(name: RegExp) {
  return screen.getAllByRole('tab', { name })[0];
}

describe('InteractiveExamPreview', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders three distinct tab labels and defaults to Live session', () => {
    render(<InteractiveExamPreview />);
    expect(screen.getAllByRole('tab', { name: /Source material/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('tab', { name: /Live session/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('tab', { name: /Graded review/i }).length).toBeGreaterThan(0);

    expect(getFirstTab(/Live session/i)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/B-Tree index with n leaf nodes/i)).toBeInTheDocument();
    expect(screen.getAllByRole('radio').length).toBe(4);
  });

  it('switches to Source material via click and keyboard ArrowLeft', async () => {
    render(<InteractiveExamPreview />);

    const liveTab = getFirstTab(/Live session/i);
    fireEvent.keyDown(liveTab, { key: 'ArrowLeft' });

    await waitFor(() => {
      expect(getFirstTab(/Source material/i)).toHaveAttribute('aria-selected', 'true');
      expect(screen.getAllByText(/SEN 203/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/B-Tree indexing/i).length).toBeGreaterThan(0);
    });
  });

  it('marks the correct option, reveals rationale on wrong choice, and links to Graded review', async () => {
    render(<InteractiveExamPreview />);

    const wrongOption = screen.getAllByRole('radio').find(
      (o) => o.textContent?.includes('O(1)')
    );
    expect(wrongOption).toBeDefined();
    fireEvent.click(wrongOption!);

    // Both wrong selection and true correct option are revealed in monochrome with rationale
    expect(screen.getByLabelText('Incorrect')).toBeInTheDocument();
    expect(screen.getByLabelText('Correct')).toBeInTheDocument();
    expect(screen.getByText(/Incorrect\. Correct answer: B\./i)).toBeInTheDocument();

    // Locked options advertise aria-disabled="true"
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).toHaveAttribute('aria-disabled', 'true');
    }

    // Direct action transitions straight into Graded review with verified external citations
    fireEvent.click(screen.getByRole('button', { name: /See graded review/i }));
    await waitFor(() => {
      expect(screen.getByText(/0.85 \/ 1.0/)).toBeInTheDocument();
      expect(screen.getByText(/Verified references/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /PostgreSQL 17 Documentation/i })).toBeInTheDocument();
    });
  });

  it('switches sample disciplines beyond CS (Biology and Law)', async () => {
    render(<InteractiveExamPreview />);

    fireEvent.click(screen.getByRole('button', { name: /^Biology$/i }));
    await waitFor(() => {
      expect(screen.getByText(/mitochondrial electron transport chain/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Law$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Adams v Lindsell/i)).toBeInTheDocument();
    });
  });
});
