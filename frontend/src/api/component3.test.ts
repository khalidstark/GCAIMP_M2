import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, problemOf } from './component5';
import { component3Api } from './component3';

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/** The request the client sent: its path, method and decoded JSON body. */
function lastRequest(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return {
    url,
    method: init.method ?? 'GET',
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    credentials: init.credentials,
  };
}

describe('component3Api', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, []));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the session cookie with every request', async () => {
    await component3Api.courses();
    expect(lastRequest(fetchMock).credentials).toBe('include');
  });

  describe('reads', () => {
    it.each<[string, () => Promise<unknown>, RegExp]>([
      ['courses', () => component3Api.courses(), /\/curriculum\/courses$/],
      ['programs', () => component3Api.programs(), /\/curriculum\/programs$/],
      ['assessments', () => component3Api.assessments(), /\/curriculum\/assessments$/],
      ['my proposals', () => component3Api.myProposals(), /\/curriculum\/proposals\/mine$/],
      ['proposal history', () => component3Api.proposalHistory(4), /\/curriculum\/proposals\/4\/history$/],
      ['pending proposals', () => component3Api.pendingProposals(1), /\/curriculum\/programs\/1\/pending-proposals$/],
      ['faculty approvals', () => component3Api.facultyPendingApprovals(), /\/curriculum\/approvals\/pending$/],
      ['escalated', () => component3Api.escalated(), /\/curriculum\/approvals\/escalated$/],
    ])('%s is a GET to the right path', async (_name, call, path) => {
      await call();
      const request = lastRequest(fetchMock);
      expect(request.method).toBe('GET');
      expect(request.url).toMatch(path);
    });

    it('only adds mineOnly when asked', async () => {
      await component3Api.versions();
      expect(lastRequest(fetchMock).url).toMatch(/\/curriculum\/versions$/);

      await component3Api.versions({ mineOnly: true });
      expect(lastRequest(fetchMock).url).toMatch(/\/curriculum\/versions\?mineOnly=true$/);
    });

    it('encodes version labels that contain spaces or slashes', async () => {
      await component3Api.versionCourses(1, { label: 'v3 draft', year: '2026-2027' });
      expect(lastRequest(fetchMock).url).toMatch(/\/programs\/1\/versions\/v3%20draft\/2026-2027$/);
    });

    it('builds the compare query for baseline and target versions', async () => {
      await component3Api.compareVersions(1, { label: 'v2', year: '2025-2026' }, { label: 'v3', year: '2026-2027' });
      const url = new URL(lastRequest(fetchMock).url, 'http://localhost');
      expect(url.pathname).toMatch(/\/programs\/1\/versions\/compare$/);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        oldVersionLabel: 'v2',
        oldAcademicYear: '2025-2026',
        newVersionLabel: 'v3',
        newAcademicYear: '2026-2027',
      });
    });
  });

  describe('writes', () => {
    const submitBody = {
      title: 'Add ML',
      rationale: 'Needed',
      modificationType: 'Add Course',
      currentStateSummary: null,
      proposedStateSummary: 'Core in semester 7',
      courseCode: 'CSEN601',
      programID: 1,
      versionLabel: 'v3',
      academicYear: '2026-2027',
      assessmentID: null,
    };

    it('submits a proposal as a POST with the body unchanged', async () => {
      await component3Api.submitProposal(submitBody);
      const request = lastRequest(fetchMock);
      expect(request.method).toBe('POST');
      expect(request.url).toMatch(/\/curriculum\/proposals$/);
      expect(request.body).toEqual(submitBody);
    });

    it('revises a proposal as a PUT', async () => {
      await component3Api.reviseProposal(2, { rationale: null, proposedStateSummary: 'ILO1 split' });
      const request = lastRequest(fetchMock);
      expect(request.method).toBe('PUT');
      expect(request.url).toMatch(/\/curriculum\/proposals\/2\/revise$/);
      expect(request.body).toEqual({ rationale: null, proposedStateSummary: 'ILO1 split' });
    });

    it('records a reviewer decision on the proposal', async () => {
      await component3Api.reviewProposal(3, { decision: 'Returned', comments: 'Add measurable outcomes' });
      const request = lastRequest(fetchMock);
      expect(request.url).toMatch(/\/curriculum\/proposals\/3\/review$/);
      expect(request.body).toEqual({ decision: 'Returned', comments: 'Add measurable outcomes' });
    });

    it('records a dean decision on the proposal', async () => {
      await component3Api.decideOnProposal(4, { decision: 'Escalated', comments: null });
      const request = lastRequest(fetchMock);
      expect(request.url).toMatch(/\/curriculum\/proposals\/4\/decide$/);
      expect(request.body).toEqual({ decision: 'Escalated', comments: null });
    });

    it('sends the university decision with its item type', async () => {
      await component3Api.universityDecision({ itemType: 'Initiative', itemID: 3, decision: 'Approved', comments: null });
      const request = lastRequest(fetchMock);
      expect(request.url).toMatch(/\/curriculum\/approvals\/university-decision$/);
      expect(request.body).toEqual({ itemType: 'Initiative', itemID: 3, decision: 'Approved', comments: null });
    });

    it('approves a version with the program and version identity', async () => {
      await component3Api.approveVersion({ programID: 1, versionLabel: 'v3', academicYear: '2026-2027' });
      const request = lastRequest(fetchMock);
      expect(request.url).toMatch(/\/curriculum\/versions\/approve$/);
      expect(request.body).toEqual({ programID: 1, versionLabel: 'v3', academicYear: '2026-2027' });
    });
  });

  describe('errors', () => {
    it('turns a backend error into the message, reason and steps the UI shows', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(400, {
          message: 'Decision not recorded.',
          reason: 'Proposal 4 has not been escalated to the university.',
          steps: 'Refresh the list. Only escalated items can be decided here.',
        }),
      );

      const error = await component3Api.universityDecision({ itemType: 'Proposal', itemID: 4, decision: 'Approved', comments: null })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect(problemOf(error)).toEqual({
        message: 'Decision not recorded.',
        reason: 'Proposal 4 has not been escalated to the university.',
        steps: 'Refresh the list. Only escalated items can be decided here.',
      });
    });

    it('explains a validation error from the framework without a reason field', async () => {
      fetchMock.mockResolvedValue(jsonResponse(400, { errors: { Title: ['Title is required.'] } }));

      const error = await component3Api.submitProposal({
        title: '',
        rationale: 'x',
        modificationType: 'Add Course',
        currentStateSummary: null,
        proposedStateSummary: null,
        courseCode: 'CSEN601',
        programID: 1,
        versionLabel: 'v3',
        academicYear: '2026-2027',
        assessmentID: null,
      }).catch((e: unknown) => e);

      expect(problemOf(error)).toEqual({
        message: 'Some fields are not valid.',
        reason: 'Title is required.',
        steps: 'Fix the field and try again.',
      });
    });

    it('reports an unreachable server with a way to fix it', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

      const error = await component3Api.courses().catch((e: unknown) => e);

      expect(problemOf(error).message).toBe('The server is not reachable.');
      expect(problemOf(error).steps).toBe('Start the backend API and try again.');
    });
  });
});
