import { describe, expect, it } from 'vitest';
import {
  initiativeTone,
  milestoneChip,
  todayIso,
  validateInitiative,
  validateMilestone,
  type InitiativeDraft,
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
