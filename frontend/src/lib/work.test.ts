import { describe, expect, it } from 'vitest';
import { ROLES } from '../api/component5';
import { pageLine, relativeDay, sortWork, type WorkItem } from './work';

const NOW = new Date(2026, 11, 28, 15, 30);
const item = (over: Partial<WorkItem>): WorkItem => ({
  id: 'a', title: 'T', sub: 'S', date: null, kind: 'due', action: 'Open', tab: 'members', ...over,
});

describe('relativeDay', () => {
  it.each([
    ['2026-12-28T00:00:00', 'Today'],
    ['2026-12-29T00:00:00', 'Tomorrow'],
    ['2027-01-10T00:00:00', 'In 13 days'],
    ['2026-12-27T23:59:00', '1 day late'],
    ['2026-12-20T00:00:00', '8 days late'],
  ])('counts a due date %s as %s', (date, text) => {
    expect(relativeDay({ date, kind: 'due' }, NOW)).toBe(text);
  });

  it('never calls something late when the schema has no deadline for it', () => {
    expect(relativeDay({ date: '2026-12-15T09:09:28', kind: 'since' }, NOW)).toBe('Waiting 13 days');
    expect(relativeDay({ date: null, kind: 'due' }, NOW)).toBe('No date set');
  });
});

describe('sortWork', () => {
  it('puts the oldest first and undated work last', () => {
    const rows = [item({ id: 'none' }), item({ id: 'late', date: '2027-01-01' }), item({ id: 'early', date: '2026-12-01' })];
    expect(sortWork(rows).map((r) => r.id)).toEqual(['early', 'late', 'none']);
  });
});

describe('pageLine', () => {
  it('leaves booked training out of the waiting count', () => {
    const work = { items: [item({ tab: 'innovation', passing: true })], counts: {}, partial: false };
    expect(pageLine('innovation', [ROLES.ta], work)).toBe('1 training session booked');
  });

  it('shows member totals to admins only', () => {
    const work = { items: [], counts: { members: 18, suspended: 1 }, partial: false };
    expect(pageLine('members', [ROLES.admin], work)).toBe('18 members, 1 not active');
    expect(pageLine('members', [ROLES.dean], work)).toBe('Your card and your work');
  });
});
