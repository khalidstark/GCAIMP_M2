import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VersionChangeRow, VersionCourseRow, VersionRow } from '../../types/component3';
import { VersionsView } from './VersionsView';

const VERSIONS: VersionRow[] = [
  { ProgramID: 1, ProgramName: 'Computer Science', FacultyID: 1, FacultyName: 'Engineering', VersionLabel: 'v2', AcademicYear: '2025-2026', EffectivePeriod: '2025-09-01 to 2026-08-31', Status: 'Active', ApprovalDate: '2025-07-20T09:00:00' },
  { ProgramID: 1, ProgramName: 'Computer Science', FacultyID: 1, FacultyName: 'Engineering', VersionLabel: 'v3', AcademicYear: '2026-2027', EffectivePeriod: '2026-09-01 to 2027-08-31', Status: 'Draft', ApprovalDate: null },
];

const DRAFT_COURSES: VersionCourseRow[] = [
  { StudySemesterNo: 1, CourseCode: 'CSEN202', Title: 'Introduction to Programming', CreditHours: 3, IsMandatory: true },
  { StudySemesterNo: 8, CourseCode: 'CSEN602', Title: 'Computer Networks', CreditHours: 3, IsMandatory: false },
];

const CHANGES: VersionChangeRow[] = [
  { CourseCode: 'CSEN602', ChangeType: 'Added', OldStudySemester: null, NewStudySemester: 8 },
];

/** Answers each curriculum request by its URL. The approve call is recorded separately. */
function routeApi(onApprove: () => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return onApprove();
    let body: unknown = [];
    if (url.includes('/versions/compare')) body = CHANGES;
    else if (url.includes('/versions/v3/')) body = DRAFT_COURSES;
    else if (url.includes('/curriculum/versions')) body = VERSIONS;
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function approveCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
}

async function openDraft() {
  await userEvent.click(await screen.findByRole('button', { name: /v3 · 2026-2027/ }));
}

describe('VersionsView approval', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for confirmation before approving, and sends nothing on the first click', async () => {
    const fetchMock = routeApi(() => ({ ok: true, status: 200, json: async () => ({ message: 'Version approved.' }) }) as Response);
    render(<VersionsView />);
    await openDraft();

    await userEvent.click(await screen.findByRole('button', { name: 'Approve as active version' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Confirm approval' });
    expect(dialog).toHaveTextContent(/archives/);
    expect(approveCalls(fetchMock)).toHaveLength(0);
  });

  it('cancelling the confirmation leaves the draft as it was', async () => {
    const fetchMock = routeApi(() => ({ ok: true, status: 200, json: async () => ({}) }) as Response);
    render(<VersionsView />);
    await openDraft();

    await userEvent.click(await screen.findByRole('button', { name: 'Approve as active version' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve as active version' })).toBeInTheDocument();
    expect(approveCalls(fetchMock)).toHaveLength(0);
  });

  it('approves the draft once confirmed, with the version it names', async () => {
    const fetchMock = routeApi(() => ({ ok: true, status: 200, json: async () => ({ message: 'Version approved.' }) }) as Response);
    render(<VersionsView />);
    await openDraft();

    await userEvent.click(await screen.findByRole('button', { name: 'Approve as active version' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, approve' }));

    await waitFor(() => expect(approveCalls(fetchMock)).toHaveLength(1));
    const [url, init] = approveCalls(fetchMock)[0] as [string, RequestInit];
    expect(url).toMatch(/\/curriculum\/versions\/approve$/);
    expect(JSON.parse(String(init.body))).toEqual({ programID: 1, versionLabel: 'v3', academicYear: '2026-2027' });
  });

  it('shows the comparison with the active version as change chips', async () => {
    routeApi(() => ({ ok: true, status: 200, json: async () => ({}) }) as Response);
    render(<VersionsView />);
    await openDraft();

    // CSEN602 also appears on its semester card, so the assertion is scoped to the diff row.
    const row = (await screen.findByText('Added')).closest('.diff-row');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText('CSEN602')).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText('added in semester 8')).toBeInTheDocument();
  });
});
