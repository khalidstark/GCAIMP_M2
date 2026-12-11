import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import type { Decision } from '../../types/component3';
import { DecisionForm } from './DecisionForm';

const REVIEWER_OPTIONS: Decision[] = ['Approved', 'Returned', 'Rejected'];

function setup(overrides: Partial<Parameters<typeof DecisionForm>[0]> = {}) {
  const props = {
    options: REVIEWER_OPTIONS,
    onSubmit: vi.fn<(decision: Decision, comments: string | null) => Promise<string>>().mockResolvedValue('Decision recorded.'),
    onNotice: vi.fn<(notice: NoticeState) => void>(),
    onDone: vi.fn(),
    ...overrides,
  };
  render(<DecisionForm {...props} />);
  return props;
}

describe('DecisionForm', () => {
  it('offers exactly the decisions it is given', () => {
    setup({ options: ['Approved', 'Returned', 'Rejected', 'Escalated'] });
    const pills = Array.from(document.querySelectorAll('[data-decision]'));
    expect(pills.map((p) => p.getAttribute('data-decision'))).toEqual(['Approved', 'Returned', 'Rejected', 'Escalated']);
  });

  it('keeps the submit button disabled until a decision is chosen', async () => {
    setup();
    const submit = screen.getByRole('button', { name: 'Record decision' });
    expect(submit).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: /Returned/ }));
    expect(submit).toBeEnabled();
    expect(screen.getByRole('button', { name: /Returned/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sends the chosen decision with null comments when the box is left empty', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: /Returned/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(props.onSubmit).toHaveBeenCalledWith('Returned', null);
    expect(props.onNotice).toHaveBeenCalledWith({ kind: 'success', text: 'Decision recorded.' });
  });

  it('trims the comments before sending them', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: /Rejected/ }));
    await userEvent.type(screen.getByRole('textbox'), '   Outcomes are not measurable.  ');
    await userEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(props.onSubmit).toHaveBeenCalledWith('Rejected', 'Outcomes are not measurable.');
  });

  it('sends only one request when the button is pressed twice', async () => {
    let finish!: (message: string) => void;
    const props = setup({
      onSubmit: vi.fn(() => new Promise<string>((resolve) => { finish = resolve; })),
    });

    await userEvent.click(screen.getByRole('button', { name: /Approved/ }));
    const submit = screen.getByRole('button', { name: 'Record decision' });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled();

    finish('Decision recorded.');
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
  });

  it('reports a server rejection and keeps the choice so the user can retry', async () => {
    const problem = {
      message: 'Decision not recorded.',
      reason: 'Proposal 4 is not in your faculty.',
      steps: 'Refresh the list and pick an item from your faculty.',
    };
    const props = setup({
      onSubmit: vi.fn().mockRejectedValue(new ApiError(problem)),
    });

    await userEvent.click(screen.getByRole('button', { name: /Approved/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    await waitFor(() => expect(props.onNotice).toHaveBeenCalledWith({ kind: 'error', problem }));
    expect(props.onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Approved/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('refuses comments over the limit before calling the server', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: /Returned/ }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'c'.repeat(1001) } });
    await userEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(props.onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', problem: expect.objectContaining({ reason: expect.stringContaining('1000') }) }),
    );
  });

  it('shows the counter as the instructor types', async () => {
    setup();
    await userEvent.type(screen.getByRole('textbox'), 'abc');
    expect(screen.getByText('3/1000')).toBeInTheDocument();
  });
});
