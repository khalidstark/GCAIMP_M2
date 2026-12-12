import { describe, expect, it } from 'vitest';
import {
  canRequestApproval,
  evidenceHref,
  initiativeTone,
  milestoneChip,
  sessionAction,
  sessionPlace,
  todayIso,
  validateInitiative,
  validateEvidence,
  validateMilestone,
  validateSession,
  type EvidenceDraft,
  type InitiativeDraft,
  type SessionDraft,
} from './initiatives';

const VALID: InitiativeDraft = {
  semesterId: 3,
  offering: 'CSEN501|T1',
  title: 'AI tutor for labs',
  description: '',
  motivation: '',
  targetStartSemesterId: 4,
  deadline: '',
  assessmentId: null,
};

const TODAY = '2026-12-12';

describe('validateInitiative', () => {
  it('accepts a complete draft', () => {
    expect(validateInitiative(VALID, TODAY)).toBeNull();
  });

  it.each<[string, Partial<InitiativeDraft>, RegExp]>([
    ['no semester', { semesterId: null }, /No semester/],
    ['no offering', { offering: '' }, /No course offering/],
    ['blank title', { title: '   ' }, /title is empty/],
    ['title too long', { title: 'x'.repeat(151) }, /Title is 151 characters/],
    ['description too long', { description: 'x'.repeat(1001) }, /Description is 1001 characters/],
    ['no target start semester', { targetStartSemesterId: null }, /target start semester/],
    ['deadline in the past', { deadline: '2026-12-11' }, /in the past/],
  ])('refuses a draft with %s', (_name, change, reason) => {
    const problem = validateInitiative({ ...VALID, ...change }, TODAY);
    expect(problem?.message).toBe('Initiative not registered.');
    expect(problem?.reason).toMatch(reason);
    expect(problem?.steps).toBeTruthy();
  });

  it('allows a deadline of today', () => {
    expect(validateInitiative({ ...VALID, deadline: TODAY }, TODAY)).toBeNull();
  });
});

describe('todayIso', () => {
  it('pads month and day', () => {
    expect(todayIso(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
});

describe('initiativeTone', () => {
  it.each([
    ['Draft', 'grey'],
    ['Pending Approval', 'lav'],
    ['Returned', 'amber'],
    ['Approved', 'green'],
    ['Rejected', 'red'],
    ['Something new', 'grey'],
  ])('%s is %s', (status, tone) => {
    expect(initiativeTone(status)).toBe(tone);
  });
});

describe('validateMilestone', () => {
  const VALID_MILESTONE = { title: 'Pilot in one lab', description: '', dueDate: '2027-01-15' };

  it('accepts a title and a due date', () => {
    expect(validateMilestone(VALID_MILESTONE)).toBeNull();
  });

  it.each([
    ['blank title', { title: '  ' }, /title is empty/],
    ['title too long', { title: 'x'.repeat(151) }, /151 characters/],
    ['description too long', { description: 'x'.repeat(1001) }, /longer than 1000/],
    ['no due date', { dueDate: '' }, /no due date/],
  ])('refuses a milestone with %s', (_name, change, reason) => {
    const problem = validateMilestone({ ...VALID_MILESTONE, ...change });
    expect(problem?.message).toBe('Milestone not added.');
    expect(problem?.reason).toMatch(reason);
  });
});

describe('milestoneChip', () => {
  it.each<[Parameters<typeof milestoneChip>[0], string, string]>([
    [{ Status: 'Completed', IsOverdue: 'No' }, 'Completed', 'green'],
    [{ Status: 'Pending', IsOverdue: 'Yes' }, 'Pending · overdue', 'red'],
    [{ Status: 'In Progress', IsOverdue: 'No' }, 'In Progress', 'lav'],
    [{ Status: 'Delayed', IsOverdue: 'No' }, 'Delayed', 'amber'],
    [{ Status: 'Pending', IsOverdue: 'No' }, 'Pending', 'grey'],
  ])('%o shows "%s" in %s', (row, label, tone) => {
    expect(milestoneChip(row)).toEqual({ label, tone });
  });
});

describe('validateEvidence', () => {
  const FILE: EvidenceDraft = {
    mode: 'file',
    title: 'Lab survey',
    description: '',
    file: { name: 'survey.PDF', size: 2048 },
    url: '',
  };
  const LINK: EvidenceDraft = { ...FILE, mode: 'link', file: null, url: 'https://drive.example.edu/survey' };

  it('accepts a file of an allowed type, whatever the case of its extension', () => {
    expect(validateEvidence(FILE)).toBeNull();
  });

  it('accepts an https link', () => {
    expect(validateEvidence(LINK)).toBeNull();
  });

  it.each<[string, Partial<EvidenceDraft>, RegExp]>([
    ['no title', { title: ' ' }, /title is empty/],
    ['no file chosen', { file: null }, /No file is chosen/],
    ['a script file', { file: { name: 'page.html', size: 10 } }, /'\.html' are not accepted/],
    ['a file without extension', { file: { name: 'README', size: 10 } }, /'none' are not accepted/],
    ['a file over 10 MB', { file: { name: 'big.zip', size: 10 * 1024 * 1024 + 1 } }, /larger than 10 MB/],
  ])('refuses a file upload with %s', (_name, change, reason) => {
    expect(validateEvidence({ ...FILE, ...change })?.reason).toMatch(reason);
  });

  it.each<[string, string, RegExp]>([
    ['an empty link', '', /No link/],
    ['a link without https', 'drive.example.edu/x', /not a web link/],
    ['a javascript: link', 'javascript:alert(1)', /not a web link/],
  ])('refuses %s', (_name, url, reason) => {
    expect(validateEvidence({ ...LINK, url })?.reason).toMatch(reason);
  });
});

describe('evidenceHref', () => {
  it.each<[string, string | null]>([
    ['/uploads/evidence/initiative-1-abc.pdf', '/uploads/evidence/initiative-1-abc.pdf'],
    ['https://drive.example.edu/x', 'https://drive.example.edu/x'],
    ['javascript:alert(1)', null],
    ['C:\\files\\report.pdf', null],
  ])('%s becomes %s', (value, href) => {
    expect(evidenceHref(value)).toBe(href);
  });
});

describe('canRequestApproval', () => {
  it.each([
    ['Draft', true],
    ['Returned', true],
    ['Pending Approval', false],
    ['Approved', false],
    ['Rejected', false],
    ['Escalated', false],
    ['In Progress', false],
    ['Completed', false],
  ])('%s → %s', (status, expected) => {
    expect(canRequestApproval(status)).toBe(expected);
  });
});

describe('sessionAction', () => {
  it.each<[number, number, string]>([
    [1, 0, 'registered'],
    [1, 5, 'registered'],
    [0, 0, 'full'],
    [0, 3, 'register'],
  ])('registered=%i, seats=%i → %s', (IsRegistered, RemainingSeats, action) => {
    expect(sessionAction({ IsRegistered, RemainingSeats })).toBe(action);
  });
});

describe('sessionPlace', () => {
  it.each<[Parameters<typeof sessionPlace>[0], string]>([
    [{ Mode: 'Online', Platform: 'Zoom', Venue: null, Campus: null }, 'Online · Zoom'],
    [{ Mode: 'In Person', Platform: null, Venue: 'Lab B2.05', Campus: 'New Capital' }, 'Lab B2.05 · New Capital'],
    [{ Mode: 'In Person', Platform: null, Venue: null, Campus: null }, 'In person'],
    [{ Mode: null, Platform: null, Venue: null, Campus: null }, '—'],
  ])('%o → %s', (row, text) => {
    expect(sessionPlace(row)).toBe(text);
  });
});

describe('validateSession', () => {
  const ONLINE: SessionDraft = {
    toolId: 1,
    title: 'ChatGPT Edu Advanced',
    sessionDate: '2027-01-10',
    durationMinutes: '90',
    capacity: '15',
    mode: 'Online',
    platform: 'Zoom',
    meetingLink: '',
    venue: '',
  };
  const IN_PERSON: SessionDraft = { ...ONLINE, mode: 'In Person', platform: '', venue: 'Lab B2.05' };

  it('accepts a complete online session and a complete in-person session', () => {
    expect(validateSession(ONLINE, TODAY)).toBeNull();
    expect(validateSession(IN_PERSON, TODAY)).toBeNull();
  });

  it('allows a session today and an empty duration', () => {
    expect(validateSession({ ...ONLINE, sessionDate: TODAY, durationMinutes: '' }, TODAY)).toBeNull();
  });

  it.each<[string, Partial<SessionDraft>, RegExp]>([
    ['no tool', { toolId: null }, /No tool/],
    ['no title', { title: ' ' }, /title is empty/],
    ['no date', { sessionDate: '' }, /no date/],
    ['a past date', { sessionDate: '2026-12-11' }, /in the past/],
    ['zero capacity', { capacity: '0' }, /Capacity/],
    ['a fractional capacity', { capacity: '2.5' }, /Capacity/],
    ['a negative duration', { durationMinutes: '-5' }, /Duration/],
    ['no platform', { platform: '' }, /needs a platform/],
    ['a meeting link that is not a web link', { meetingLink: 'zoom.us/j/1' }, /not a web link/],
  ])('refuses an online session with %s', (_name, change, reason) => {
    const problem = validateSession({ ...ONLINE, ...change }, TODAY);
    expect(problem?.message).toBe('Session not scheduled.');
    expect(problem?.reason).toMatch(reason);
  });

  it('refuses an in-person session without a venue, whatever the platform says', () => {
    expect(validateSession({ ...IN_PERSON, venue: '', platform: 'Zoom' }, TODAY)?.reason).toMatch(/needs a venue/);
  });
});
