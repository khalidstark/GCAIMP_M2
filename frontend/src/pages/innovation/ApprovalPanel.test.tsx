import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoticeState } from '../../components/Notice';
import type { InitiativeHeader, InitiativeStatus, LatestDecision } from '../../types/component4';
import { ApprovalPanel } from './ApprovalPanel';

function header(Status: InitiativeStatus): InitiativeHeader {
  return {
    InitiativeID: 5,
    Title: 'AI-graded BPMN quizzes',
    Description: null,
    Motivation: null,
    Status,
    RegistrationDate: '2026-10-18T00:00:00',
    ImplementationDeadline: null,
    CourseCode: 'BINF301',
    CourseTitle: 'Business Process Management',
    SectionID: 'T1',
    Semester: 'Winter 2026-2027',
    TargetStartSemester: 'Spring 2026-2027',
    FacultyName: 'Management Technology',
    SubmitterName: 'Omar Fathy',
    AssessmentID: 6,
  };
}

const RETURNED: LatestDecision = {
  Decision: 'Returned',
  DecisionLevel: 'Dean',
  DecisionDate: '2026-10-25T12:00:00',
  Comments: 'Add a plan for checking the AI grades.',
  DeciderName: 'Mona Farouk',
};

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

function renderPanel(status: InitiativeStatus, options: { canEdit?: boolean; decision?: LatestDecision | null } = {}) {
  const onNotice = vi.fn<(notice: NoticeState) => void>();
  const onRequested = vi.fn();
  render(
    <ApprovalPanel
      initiative={header(status)}
      latestDecision={options.decision ?? null}
      canEdit={options.canEdit ?? true}
      onNotice={onNotice}
      onRequested={onRequested}
    />,
  );
  return { onNotice, onRequested };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ApprovalPanel', () => {
  it('lets the team send a Draft initiative to the dean', async () => {
    let postedTo = '';
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      postedTo = url;
      return json(200, { initiativeId: 5, message: 'Initiative 5 is now Pending Approval by Dean Mona Farouk.' });
    }));
    const { onRequested } = renderPanel('Draft');

    await userEvent.click(screen.getByRole('button', { name: 'Request dean approval' }));

    await waitFor(() => expect(onRequested).toHaveBeenCalledWith('Initiative 5 is now Pending Approval by Dean Mona Farouk.'));
    expect(postedTo).toMatch(/\/innovation\/initiatives\/5\/request-approval$/);
  });

  it("shows the dean's comment on a Returned initiative and offers to resubmit", () => {
    renderPanel('Returned', { decision: RETURNED });

    expect(screen.getByText('Add a plan for checking the AI grades.')).toBeInTheDocument();
    expect(screen.getByText(/Returned by Mona Farouk \(Dean\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resubmit to the dean' })).toBeInTheDocument();
  });

  it.each<InitiativeStatus>(['Pending Approval', 'Approved', 'Rejected', 'Escalated', 'In Progress', 'Completed'])(
    'offers no button while the initiative is %s',
    (status) => {
      renderPanel(status);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it('says the initiative is waiting while it is Pending Approval', () => {
    renderPanel('Pending Approval');
    expect(screen.getByText(/Waiting for the decision of the dean of Management Technology/)).toBeInTheDocument();
  });

  it('offers no button to someone who may not edit, such as the dean', () => {
    renderPanel('Draft', { canEdit: false });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Not sent to the dean yet.')).toBeInTheDocument();
  });

  it("shows the server's reason when the request is refused", async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      json(400, {
        message: 'Approval not requested.',
        reason: 'the faculty of this initiative has no dean.',
        steps: 'Only a Draft or Returned initiative can be sent.',
      }),
    ));
    const { onNotice, onRequested } = renderPanel('Draft');

    await userEvent.click(screen.getByRole('button', { name: 'Request dean approval' }));

    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith(
        expect.objectContaining({ problem: expect.objectContaining({ reason: 'the faculty of this initiative has no dean.' }) }),
      ),
    );
    expect(onRequested).not.toHaveBeenCalled();
  });
});
