import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InitiativeDetail, PendingInitiativeRow } from '../../types/component4';
import { InitiativeApprovalsView } from './InitiativeApprovalsView';

const PENDING: PendingInitiativeRow = {
  InitiativeID: 6,
  Title: 'Step 6 pilot',
  Submitter: 'Ahmed Nabil',
  RegistrationDate: '2026-12-12T00:00:00',
  CourseCode: 'CSEN501',
  CourseTitle: 'Database I',
  SectionID: 'T1',
  Semester: 'Winter 2026-2027',
  CompletionPct: 0,
};

const DETAIL: InitiativeDetail = {
  initiative: {
    InitiativeID: 6,
    Title: 'Step 6 pilot',
    Description: 'Pilot description',
    Motivation: null,
    Status: 'Pending Approval',
    RegistrationDate: '2026-12-12T00:00:00',
    ImplementationDeadline: null,
    CourseCode: 'CSEN501',
    CourseTitle: 'Database I',
    SectionID: 'T1',
    Semester: 'Winter 2026-2027',
    TargetStartSemester: 'Spring 2026-2027',
    FacultyName: 'Informatics and Computer Science',
    SubmitterName: 'Ahmed Nabil',
    AssessmentID: null,
  },
  milestones: [],
  evidence: [],
  latestDecision: null,
  completionPct: 0,
  canEdit: false,
};

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

/** The pending list holds PENDING until a decision succeeds; `onDecide` answers the POST. */
function mockApi(onDecide: (body: unknown) => Response) {
  let decided = false;
  const posts: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        posts.push({ url, body });
        const reply = onDecide(body);
        decided = reply.ok;
        return reply;
      }
      if (url.endsWith('/innovation/approvals/pending')) return json(200, decided ? [] : [PENDING]);
      if (url.endsWith('/innovation/initiatives/6')) return json(200, DETAIL);
      return json(404, null);
    }),
  );
  return posts;
}

async function openRow() {
  render(<InitiativeApprovalsView />);
  await userEvent.click(await screen.findByText('Step 6 pilot'));
  await screen.findByText('Pilot description');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('InitiativeApprovalsView', () => {
  it('lists pending initiatives with their submitter', async () => {
    mockApi(() => json(500, null));
    render(<InitiativeApprovalsView />);

    expect(await screen.findByText('Step 6 pilot')).toBeInTheDocument();
    expect(screen.getByText(/Ahmed Nabil · Registered/)).toBeInTheDocument();
    expect(screen.getByText('1 initiative')).toBeInTheDocument();
  });

  it('records a decision, reports it, and drops the initiative from the list', async () => {
    const posts = mockApi(() =>
      json(200, {
        initiativeId: 6,
        decision: 'Returned',
        notified: true,
        message: 'Initiative 6 was Returned by the dean. The submitter was notified.',
      }),
    );
    await openRow();

    const record = screen.getByRole('button', { name: 'Record decision' });
    expect(record).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /^Returned/ }));
    await userEvent.type(screen.getByLabelText(/^Comments/), 'Add a data privacy plan.');
    await userEvent.click(record);

    expect(await screen.findByText(/The submitter was notified/)).toBeInTheDocument();
    expect(posts).toEqual([
      { url: expect.stringMatching(/\/innovation\/initiatives\/6\/decide$/), body: { decision: 'Returned', comments: 'Add a data privacy plan.' } },
    ]);
    await waitFor(() => expect(screen.queryByText('Step 6 pilot')).not.toBeInTheDocument());
    expect(screen.getByText('No initiatives are waiting for your decision.')).toBeInTheDocument();
  });

  it('sends Escalated like any other decision', async () => {
    const posts = mockApi(() => json(200, { initiativeId: 6, decision: 'Escalated', notified: true, message: 'Escalated.' }));
    await openRow();

    await userEvent.click(screen.getByRole('button', { name: /^Escalated/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    await waitFor(() => expect(posts[0]?.body).toEqual({ decision: 'Escalated', comments: null }));
  });

  it("keeps the initiative and shows the server's reason when the decision is refused", async () => {
    mockApi(() =>
      json(400, {
        message: 'Decision not recorded.',
        reason: 'initiative 6 is not pending approval.',
        steps: 'Refresh the list.',
      }),
    );
    await openRow();

    await userEvent.click(screen.getByRole('button', { name: /^Approved/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    expect(await screen.findByText('initiative 6 is not pending approval.')).toBeInTheDocument();
    expect(screen.getByText('Step 6 pilot')).toBeInTheDocument();
  });
});
