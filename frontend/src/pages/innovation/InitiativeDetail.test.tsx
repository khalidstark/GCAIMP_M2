import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InitiativeDetail as Detail } from '../../types/component4';
import { InitiativeDetail } from './InitiativeDetail';

function detail(overrides: Partial<Detail> = {}): Detail {
  return {
    initiative: {
      InitiativeID: 1,
      Title: 'AI tutor for Database I labs',
      Description: 'Tutor that explains EER mapping',
      Motivation: 'ILO1 below target',
      Status: 'In Progress',
      RegistrationDate: '2026-02-20T00:00:00',
      ImplementationDeadline: '2026-12-20T00:00:00',
      CourseCode: 'CSEN501',
      CourseTitle: 'Database I',
      SectionID: 'T1',
      Semester: 'Winter 2026-2027',
      TargetStartSemester: 'Winter 2026-2027',
      FacultyName: 'Engineering',
      SubmitterName: 'Ahmed Nabil',
      AssessmentID: 1,
    },
    milestones: [
      { SeqNo: 1, Title: 'Write prompts', DueDate: '2026-03-15T00:00:00', CompletionDate: '2026-03-10T00:00:00', Status: 'Completed', IsOverdue: 'No' },
      { SeqNo: 2, Title: 'Pilot in one lab', DueDate: '2026-10-01T00:00:00', CompletionDate: null, Status: 'In Progress', IsOverdue: 'Yes' },
    ],
    evidence: [
      { EvidenceID: 4, Title: 'Lab survey', ArtifactType: 'Survey', MilestoneSeqNo: 2, MilestoneTitle: 'Pilot in one lab', UploadDate: '2026-11-02T00:00:00', FilePathOrURL: '/uploads/evidence/initiative-1-abc.pdf' },
      { EvidenceID: 3, Title: 'Odd stored value', ArtifactType: null, MilestoneSeqNo: null, MilestoneTitle: null, UploadDate: '2026-10-01T00:00:00', FilePathOrURL: 'javascript:alert(1)' },
    ],
    latestDecision: null,
    completionPct: 50,
    canEdit: true,
    ...overrides,
  };
}

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

/** GETs return the detail (the next one after each POST); POSTs are answered by `onPost`. */
function mockApi(details: Detail[], onPost: (url: string, body: unknown) => Response) {
  let reads = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return onPost(url, JSON.parse(String(init.body)));
    const next = details[Math.min(reads, details.length - 1)];
    reads += 1;
    return json(200, next);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('InitiativeDetail', () => {
  it('shows progress and flags the overdue milestone', async () => {
    mockApi([detail()], () => json(500, null));
    render(<InitiativeDetail initiativeId={1} />);

    expect(await screen.findByText('50% · 1 of 2 milestones completed')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    const overdueRow = screen.getByRole('row', { name: /Pilot in one lab/ });
    expect(within(overdueRow).getByText('In Progress · overdue')).toBeInTheDocument();
  });

  it('marks a milestone complete, then reloads and tells the list', async () => {
    const after = detail({
      completionPct: 100,
      milestones: detail().milestones.map((m) => ({ ...m, Status: 'Completed' as const, IsOverdue: 'No' as const })),
    });
    let postedTo = '';
    mockApi([detail(), after], (url) => {
      postedTo = url;
      return json(200, { message: 'Milestone 2 of initiative 1 completed on 2026-12-12.' });
    });
    const onChanged = vi.fn();
    render(<InitiativeDetail initiativeId={1} onChanged={onChanged} />);

    const row = await screen.findByRole('row', { name: /Pilot in one lab/ });
    // Only the unfinished milestone has a button.
    expect(screen.getAllByRole('button', { name: 'Mark complete' })).toHaveLength(1);
    await userEvent.click(within(row).getByRole('button', { name: 'Mark complete' }));

    expect(await screen.findByText(/Milestone 2 of initiative 1 completed/)).toBeInTheDocument();
    expect(postedTo).toMatch(/\/innovation\/initiatives\/1\/milestones\/2\/complete$/);
    await waitFor(() => expect(screen.getByText('100% · 2 of 2 milestones completed')).toBeInTheDocument());
    expect(onChanged).toHaveBeenCalled();
  });

  it("shows the server's reason when completing fails", async () => {
    mockApi([detail()], () =>
      json(400, {
        message: 'Milestone not completed.',
        reason: 'this milestone is already completed.',
        steps: 'Pick a milestone that is not completed yet.',
      }),
    );
    render(<InitiativeDetail initiativeId={1} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Mark complete' }));
    expect(await screen.findByText('Milestone not completed.')).toBeInTheDocument();
    expect(screen.getByText('this milestone is already completed.')).toBeInTheDocument();
  });

  it('adds a milestone with the typed title and due date', async () => {
    let sent: unknown = null;
    mockApi([detail()], (_url, body) => {
      sent = body;
      return json(201, { initiativeId: 1, seqNo: 3, message: 'Milestone added to initiative 1. New SeqNo = 3' });
    });
    render(<InitiativeDetail initiativeId={1} />);

    await userEvent.type(await screen.findByLabelText('Milestone title'), 'Survey students');
    await userEvent.type(screen.getByLabelText('Due date'), '2027-01-15');
    await userEvent.click(screen.getByRole('button', { name: 'Add milestone' }));

    expect(await screen.findByText(/New SeqNo = 3/)).toBeInTheDocument();
    expect(sent).toEqual({ title: 'Survey students', description: null, dueDate: '2027-01-15' });
  });

  it('is read-only for someone who may not edit, such as the dean', async () => {
    mockApi([detail({ canEdit: false })], () => json(500, null));
    render(<InitiativeDetail initiativeId={1} />);

    await screen.findByText('Pilot in one lab');
    expect(screen.queryByRole('button', { name: 'Mark complete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add milestone' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add evidence' })).not.toBeInTheDocument();
    // The dean still sees the evidence itself.
    expect(screen.getByRole('link', { name: 'Lab survey' })).toBeInTheDocument();
  });

  it('links uploaded evidence but never turns an odd stored value into a link', async () => {
    mockApi([detail()], () => json(500, null));
    render(<InitiativeDetail initiativeId={1} />);

    const link = await screen.findByRole('link', { name: 'Lab survey' });
    expect(link).toHaveAttribute('href', '/uploads/evidence/initiative-1-abc.pdf');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/Milestone #2 · Pilot in one lab/)).toBeInTheDocument();

    expect(screen.getByText('Odd stored value')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Odd stored value' })).not.toBeInTheDocument();
  });
});
