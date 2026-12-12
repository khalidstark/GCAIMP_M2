import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoticeState } from '../../components/Notice';
import type { AssessmentRow } from '../../types/component3';
import type { MyOfferingRow, SemesterRow } from '../../types/component4';
import { InitiativeForm } from './InitiativeForm';

const SEMESTERS: SemesterRow[] = [
  { SemesterID: 4, Label: 'Spring 2026-2027', StartDate: '2027-02-13', EndDate: '2027-06-30', IsCurrent: 0 },
  { SemesterID: 3, Label: 'Winter 2026-2027', StartDate: '2026-09-19', EndDate: '2027-01-30', IsCurrent: 1 },
];

const OFFERINGS: MyOfferingRow[] = [
  { CourseCode: 'CSEN501', CourseTitle: 'Database I', SectionID: 'T1', DeliveryMode: 'In-Person', EnrolledCount: 130, Status: 'Running' },
];

const ASSESSMENTS: AssessmentRow[] = [
  { AssessmentID: 1, CourseCode: 'CSEN501', ILOCode: 'ILO1', Instrument: 'Lab exam', TargetThreshold: 70, AttainedValue: 60, TargetMet: 0, Semester: 'Winter 2026-2027' },
  { AssessmentID: 9, CourseCode: 'BINF301', ILOCode: 'ILO2', Instrument: 'Quiz', TargetThreshold: 70, AttainedValue: 80, TargetMet: 1, Semester: 'Winter 2026-2027' },
];

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

/** Answers each GET with its fixture; a POST is answered by `onPost`. */
function mockApi(onPost: (body: unknown) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return onPost(JSON.parse(String(init.body)));
    if (url.endsWith('/dashboards/semesters')) return json(200, SEMESTERS);
    if (url.endsWith('/curriculum/assessments')) return json(200, ASSESSMENTS);
    if (url.includes('/innovation/offerings/mine?semesterId=3')) return json(200, OFFERINGS);
    return json(200, []);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function renderForm() {
  const onNotice = vi.fn<(notice: NoticeState) => void>();
  const onDone = vi.fn();
  render(<InitiativeForm onNotice={onNotice} onDone={onDone} onCancel={vi.fn()} />);
  // The current semester is preselected, so the instructor's offerings load straight away.
  await screen.findByRole('option', { name: /CSEN501 · Database I · Section T1/ });
  return { onNotice, onDone };
}

async function fillValid() {
  await userEvent.selectOptions(screen.getByLabelText(/^Course offering/), 'CSEN501|T1');
  await userEvent.selectOptions(screen.getByLabelText(/^Target start semester/), '4');
  await userEvent.type(screen.getByLabelText(/^Title/), 'AI tutor for labs');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('InitiativeForm', () => {
  it('only offers assessments of the chosen course', async () => {
    mockApi(() => json(500, null));
    await renderForm();
    await userEvent.selectOptions(screen.getByLabelText(/^Course offering/), 'CSEN501|T1');

    const assessment = screen.getByLabelText(/^Linked assessment/);
    expect(assessment).toHaveTextContent('#1 · ILO1');
    expect(assessment).not.toHaveTextContent('#9');
  });

  it('sends the chosen offering and reports success', async () => {
    let sent: unknown = null;
    mockApi((body) => {
      sent = body;
      return json(201, { initiativeId: 7, message: 'Initiative registered as Draft. New InitiativeID = 7' });
    });
    const { onDone, onNotice } = await renderForm();
    await fillValid();
    await userEvent.click(screen.getByRole('button', { name: 'Register initiative' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith(7, 'Initiative registered as Draft. New InitiativeID = 7'));
    expect(onNotice).not.toHaveBeenCalled();
    expect(sent).toEqual({
      title: 'AI tutor for labs',
      description: null,
      motivation: null,
      courseCode: 'CSEN501',
      semesterID: 3,
      sectionID: 'T1',
      targetStartSemesterID: 4,
      implementationDeadline: null,
      assessmentID: null,
    });
  });

  it('stops before sending when the title is missing', async () => {
    const fetchMock = mockApi(() => json(201, {}));
    const { onNotice } = await renderForm();
    await userEvent.selectOptions(screen.getByLabelText(/^Course offering/), 'CSEN501|T1');
    await userEvent.selectOptions(screen.getByLabelText(/^Target start semester/), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Register initiative' }));

    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', problem: expect.objectContaining({ reason: 'The title is empty.' }) }),
    );
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it("shows the server's reason and fix steps when registration fails", async () => {
    mockApi(() =>
      json(400, {
        message: 'Initiative not registered.',
        reason: 'the implementation deadline cannot be in the past.',
        steps: 'Fix the field named in the reason and submit again.',
      }),
    );
    const { onNotice, onDone } = await renderForm();
    await fillValid();
    await userEvent.click(screen.getByRole('button', { name: 'Register initiative' }));

    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith({
        kind: 'error',
        problem: {
          message: 'Initiative not registered.',
          reason: 'the implementation deadline cannot be in the past.',
          steps: 'Fix the field named in the reason and submit again.',
        },
      }),
    );
    expect(onDone).not.toHaveBeenCalled();
  });
});
