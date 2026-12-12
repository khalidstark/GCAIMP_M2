import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoticeState } from '../../components/Notice';
import type { ProposalRecord } from '../../types/component3';
import { ReviseForm } from './ReviseForm';

// The revise form receives the proposal from the history endpoint, so the fixture has that shape.
const PROPOSAL: ProposalRecord = {
  ProposalID: 2,
  Title: 'Revise Database I ILOs',
  Rationale: 'ILO1 target not met in Winter 2025',
  ModificationType: 'Revise ILOs',
  CurrentStateSummary: 'Three ILOs',
  ProposedStateSummary: 'ILO1 split into two measurable ILOs',
  SubmissionDate: '2026-10-05T10:15:00',
  ProposerID: 3,
  ProposerName: 'Ahmed Nabil',
  CourseCode: 'CSEN501',
  CourseTitle: 'Database I',
  ProgramID: 1,
  ProgramName: 'Computer Science',
  FacultyID: 1,
  FacultyName: 'Engineering',
  DeanID: 1,
  VersionLabel: 'v3',
  AcademicYear: '2026-2027',
  AssessmentID: 1,
};

function fetchReturning(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => ({ ok: status < 300, status, json: async () => body }) as Response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderForm() {
  const onNotice = vi.fn<(notice: NoticeState) => void>();
  const onDone = vi.fn();
  render(
    <ReviseForm proposal={PROPOSAL} reviewerNote="ILO3 must be measurable" reviewerName="Nour Adel" onNotice={onNotice} onDone={onDone} />,
  );
  return { onNotice, onDone };
}

describe('ReviseForm', () => {
  beforeEach(() => {
    fetchReturning(200, { message: 'Proposal revised and sent back for review.' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the reviewer who asked for changes and their note', () => {
    renderForm();
    expect(screen.getByText('Nour Adel asked for changes')).toBeInTheDocument();
    expect(screen.getByText('ILO3 must be measurable')).toBeInTheDocument();
  });

  it('starts with the current text so the instructor only edits what changes', () => {
    renderForm();
    expect(screen.getByDisplayValue('ILO1 target not met in Winter 2025')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ILO1 split into two measurable ILOs')).toBeInTheDocument();
  });

  it('refuses a revision where both fields are empty and explains the fix', async () => {
    const { onNotice } = renderForm();
    await userEvent.clear(screen.getByDisplayValue('ILO1 target not met in Winter 2025'));
    await userEvent.clear(screen.getByDisplayValue('ILO1 split into two measurable ILOs'));
    await userEvent.click(screen.getByRole('button', { name: 'Revise and resubmit' }));

    expect(onNotice).toHaveBeenCalledWith({
      kind: 'error',
      problem: {
        message: 'Revision not submitted.',
        reason: 'Both the rationale and the proposed state summary are empty.',
        steps: 'Update at least one of them, then resubmit.',
      },
    });
  });

  it('sends the edited field and null for the one left unchanged', async () => {
    fetchReturning(200, { message: 'Proposal revised and sent back for review.' });
    const { onNotice, onDone } = renderForm();

    const proposed = screen.getByDisplayValue('ILO1 split into two measurable ILOs');
    await userEvent.clear(proposed);
    await userEvent.type(proposed, '  ILO1 split into two, each measurable  ');
    await userEvent.click(screen.getByRole('button', { name: 'Revise and resubmit' }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onNotice).toHaveBeenCalledWith({ kind: 'success', text: 'Proposal revised and sent back for review.' });

    const fetchMock = vi.mocked(globalThis.fetch);
    const [url, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
    expect(url).toMatch(/\/curriculum\/proposals\/2\/revise$/);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      rationale: 'ILO1 target not met in Winter 2025',
      proposedStateSummary: 'ILO1 split into two, each measurable',
    });
  });

  it('reports a server failure and keeps the text so nothing is lost', async () => {
    fetchReturning(409, {
      message: 'Revision not saved.',
      reason: 'Proposal 2 is no longer in the returned state.',
      steps: 'Reload the page to see its current status.',
    });
    const { onNotice, onDone } = renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Revise and resubmit' }));

    await waitFor(() => expect(onNotice).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' })));
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('ILO1 split into two measurable ILOs')).toBeInTheDocument();
  });
});
