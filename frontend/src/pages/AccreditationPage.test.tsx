import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccreditationPage } from './AccreditationPage';

const mocks = vi.hoisted(() => ({
  programs: vi.fn(),
  reviews: vi.fn(),
  updateReview: vi.fn(),
}));

vi.mock('../api/component5', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/component5')>();
  return {
    ...actual,
    component5Api: {
      ...actual.component5Api,
      programs: mocks.programs,
      reviews: mocks.reviews,
      updateReview: mocks.updateReview,
    },
  };
});

describe('AccreditationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.programs.mockResolvedValue([{ ProgramID: 1, Name: 'Computer Science' }]);
    mocks.reviews.mockResolvedValue([
      { ReviewID: 101, ProgramName: 'Computer Science', Status: 'Open', Decision: '', NextReviewDue: '2026-09-01', SubmissionDate: null },
      { ReviewID: 102, ProgramName: 'Data Science', Status: 'Submitted', Decision: 'Accredited', NextReviewDue: '2026-10-01', SubmissionDate: '2026-08-15' },
    ]);
  });

  it('resets update form fields when switching directly between reviews', async () => {
    const user = userEvent.setup();
    render(<AccreditationPage />);

    const updateButtons = await screen.findAllByRole('button', { name: 'Update' });
    await user.click(updateButtons[0]);

    const firstHeading = await screen.findByRole('heading', { name: /Update review #101/ });
    const firstPanel = firstHeading.closest('section')!;
    expect(within(firstPanel).getByLabelText('Status')).toHaveValue('Open');
    expect(within(firstPanel).getByLabelText('Decision')).toHaveValue('');

    await user.click(updateButtons[1]);

    const secondHeading = await screen.findByRole('heading', { name: /Update review #102/ });
    const secondPanel = secondHeading.closest('section')!;
    expect(within(secondPanel).getByLabelText('Status')).toHaveValue('Submitted');
    expect(within(secondPanel).getByLabelText('Decision')).toHaveValue('Accredited');
    expect(within(secondPanel).getByLabelText('Submission date')).toHaveValue('2026-08-15');
  });
});
