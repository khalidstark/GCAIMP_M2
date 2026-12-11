import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoticeState } from '../../components/Notice';
import type { AssessmentRow, CourseRow, ProgramRow, VersionRow } from '../../types/component3';
import { ProposalForm } from './ProposalForm';

const COURSES: CourseRow[] = [
  { CourseCode: 'CSEN601', Title: 'Machine Learning', Description: null, CreditHours: 3, Level: 'Undergraduate' },
  { CourseCode: 'CSEN301', Title: 'Data Structures and Algorithms', Description: null, CreditHours: 3, Level: 'Undergraduate' },
];

const PROGRAMS: ProgramRow[] = [
  { ProgramID: 1, Name: 'Computer Science', DegreeLevel: 'Bachelor', TotalCreditHours: 140, StandardDuration: '4 years', Description: null, FacultyID: 1 },
  { ProgramID: 2, Name: 'Business Informatics', DegreeLevel: 'Bachelor', TotalCreditHours: 140, StandardDuration: '4 years', Description: null, FacultyID: 2 },
];

const VERSIONS: VersionRow[] = [
  { ProgramID: 1, ProgramName: 'Computer Science', FacultyID: 1, FacultyName: 'Engineering', VersionLabel: 'v2', AcademicYear: '2025-2026', EffectivePeriod: '2025-09-01 to 2026-08-31', Status: 'Active', ApprovalDate: null },
  { ProgramID: 1, ProgramName: 'Computer Science', FacultyID: 1, FacultyName: 'Engineering', VersionLabel: 'v3', AcademicYear: '2026-2027', EffectivePeriod: '2026-09-01 to 2027-08-31', Status: 'Draft', ApprovalDate: null },
  { ProgramID: 2, ProgramName: 'Business Informatics', FacultyID: 2, FacultyName: 'Business', VersionLabel: 'v1', AcademicYear: '2025-2026', EffectivePeriod: '2025-09-01 to 2026-08-31', Status: 'Active', ApprovalDate: null },
];

const ASSESSMENTS: AssessmentRow[] = [
  { AssessmentID: 1, CourseCode: 'CSEN601', ILOCode: 'ILO1', Instrument: 'Final exam', TargetThreshold: 70, AttainedValue: 74, TargetMet: 1, Semester: 'Fall 2026' },
];

/** Routes each GET to its fixture. Anything else is answered by `onPost`. */
function mockApi(onPost: (body: unknown) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const fixtures: Record<string, unknown> = {
      '/curriculum/courses': COURSES,
      '/curriculum/programs': PROGRAMS,
      '/curriculum/versions': VERSIONS,
      '/curriculum/assessments': ASSESSMENTS,
    };
    if (init?.method === 'POST') return onPost(JSON.parse(String(init.body)));
    const key = Object.keys(fixtures).find((path) => url.endsWith(path));
    return { ok: true, status: 200, json: async () => (key ? fixtures[key] : []) } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function jsonResponse(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

async function renderForm() {
  const onNotice = vi.fn<(notice: NoticeState) => void>();
  const onDone = vi.fn();
  const onCancel = vi.fn();
  render(<ProposalForm onNotice={onNotice} onDone={onDone} onCancel={onCancel} />);
  // Label text includes the option text, so the names are matched by their start.
  await screen.findByRole('combobox', { name: /^Course/ });
  return { onNotice, onDone, onCancel };
}

async function fillValidProposal() {
  await userEvent.selectOptions(screen.getByLabelText(/^Course/), 'CSEN601');
  await userEvent.selectOptions(screen.getByLabelText(/^Program/), '1');
  await userEvent.selectOptions(screen.getByLabelText(/^Curriculum version/), 'v3|2026-2027');
  await userEvent.selectOptions(screen.getByLabelText(/^Modification type/), 'Add Course');
  await userEvent.type(screen.getByLabelText(/^Title/), 'Add Machine Learning as core');
  await userEvent.type(screen.getByLabelText(/^Rationale/), 'Industry needs ML skills');
}

describe('ProposalForm', () => {
  beforeEach(() => {
    mockApi(() => jsonResponse(200, { proposalId: 9, message: 'Proposal submitted.' }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for the fields it needs and explains what is missing', async () => {
    const { onNotice } = await renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));

    expect(onNotice).toHaveBeenCalledWith({
      kind: 'error',
      problem: expect.objectContaining({ message: 'Proposal not submitted.', reason: 'No course is selected.' }),
    });
  });

  it('only offers the curriculum versions of the chosen program', async () => {
    await renderForm();
    const version = screen.getByLabelText(/^Curriculum version/);
    expect(version).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText(/^Program/), '2');
    const options = within(version).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Choose a version…', 'v1 · 2025-2026 (Active)']);

    await userEvent.selectOptions(screen.getByLabelText(/^Program/), '1');
    expect(within(version).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Choose a version…',
      'v2 · 2025-2026 (Active)',
      'v3 · 2026-2027 (Draft)',
    ]);
  });

  it('offers only the assessments of the chosen course', async () => {
    await renderForm();
    const assessment = screen.getByLabelText(/Linked assessment/);
    expect(assessment).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText(/^Course/), 'CSEN601');
    expect(within(assessment).getByRole('option', { name: /#1 · ILO1 · Final exam/ })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText(/^Course/), 'CSEN301');
    expect(within(assessment).queryByRole('option', { name: /#1 · ILO1/ })).toBeNull();
  });

  it('submits the proposal with the chosen values and reports success', async () => {
    const fetchMock = mockApi(() => jsonResponse(200, { proposalId: 9, message: 'Proposal submitted.' }));
    const { onDone } = await renderForm();
    await fillValidProposal();
    await userEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith(9, 'Proposal submitted.'));

    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      title: 'Add Machine Learning as core',
      rationale: 'Industry needs ML skills',
      modificationType: 'Add Course',
      currentStateSummary: null,
      proposedStateSummary: null,
      courseCode: 'CSEN601',
      programID: 1,
      versionLabel: 'v3',
      academicYear: '2026-2027',
      assessmentID: null,
    });
  });

  it('shows the backend reason and fix when the server refuses the proposal', async () => {
    mockApi(() =>
      jsonResponse(400, {
        message: 'Proposal not submitted.',
        reason: 'Course CSEN601 is already in version v3.',
        steps: 'Choose a different course or a different version.',
      }),
    );
    const { onNotice, onDone } = await renderForm();
    await fillValidProposal();
    await userEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));

    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith({
        kind: 'error',
        problem: {
          message: 'Proposal not submitted.',
          reason: 'Course CSEN601 is already in version v3.',
          steps: 'Choose a different course or a different version.',
        },
      }),
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('stops a title that is over 150 characters before it reaches the server', async () => {
    const fetchMock = mockApi(() => jsonResponse(200, {}));
    const { onNotice } = await renderForm();
    await fillValidProposal();
    // The input has maxLength, so typing cannot exceed it. A pasted or programmatic value can,
    // and the form has to refuse it on its own.
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'x'.repeat(151) } });
    await userEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));

    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', problem: expect.objectContaining({ reason: 'Title is 151 characters; the limit is 150.' }) }),
    );
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
});
