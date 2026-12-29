import { describe, expect, it } from 'vitest';
import { ROLES, type ActivityRow } from '../api/component5';
import { FACES } from '../components/personal/faces';
import { LEVELS, levelOf, measure, NO_FACTS, readActivity, rewardSince, seenOf } from './progress';

const row = (itemType: ActivityRow['itemType'], actionType: string, changeSummary: string): ActivityRow => ({ logId: 1, itemType, actionType, changeSummary, loggedAt: '2026-12-01T10:00:00' });

describe('progress', () => {
  it('starts everyone at level 1 with nothing earned', () => {
    const now = measure(NO_FACTS, [ROLES.instructor]);
    expect(now).toMatchObject({ points: 0, level: 1, left: 50, part: 0 });
    expect(now.badges.some((b) => b.earned)).toBe(false);
  });

  it('gives the badge at the third proposal, not before', () => {
    const earned = (proposals: number) => measure({ ...NO_FACTS, proposals }, [ROLES.instructor]).badges.find((b) => b.id === 'proposal-3')?.earned;
    expect(earned(2)).toBe(false);
    expect(earned(3)).toBe(true);
  });

  it('shows only the badges a role can earn', () => {
    const facts = new Set(measure(NO_FACTS, [ROLES.dean]).badges.map((b) => b.fact));
    expect(facts).toEqual(new Set(['decisions', 'training']));
  });

  it('counts decisions of every kind once and leaves submissions out', () => {
    expect(readActivity([
      row('Proposal', 'Create', 'Proposal submitted: Add DNS'),
      row('Proposal', 'Create', 'Reviewer decision Returned on proposal 4'),
      row('Approval', 'Create', 'University decision Rejected on Proposal 4'),
      row('Assessment', 'Create', 'Assessment recorded: Quiz, CSEN202 ILO1'),
      row('Assessment', 'Update', 'Corrective action added to assessment 4'),
      row('Evidence', 'Create', 'Evidence uploaded: Slides'),
    ])).toEqual({ decisions: 2, results: 1, actions: 1, evidence: 1 });
  });

  it('stops at the last level', () => {
    expect(measure({ ...NO_FACTS, decisions: 500 }, [ROLES.dean])).toMatchObject({ level: LEVELS.length, left: null, part: 1 });
  });

  it('reports only what is new, and nothing when points go down', () => {
    const before = measure({ ...NO_FACTS, proposals: 2 }, [ROLES.instructor]);
    const after = measure({ ...NO_FACTS, proposals: 3, accepted: 1 }, [ROLES.instructor]);
    const reward = rewardSince(seenOf(before), after);
    expect(reward).toMatchObject({ points: 65, level: 2 });
    expect(reward?.badges.map((b) => b.id)).toEqual(['proposal-3', 'accepted-1']);
    expect(rewardSince(seenOf(after), before)).toBeNull();
    expect(rewardSince(seenOf(after), after)).toBeNull();
  });

  it('opens a real character at every level after the first, and keeps the first eight free', () => {
    LEVELS.slice(1).forEach((level, i) => {
      expect(FACES[level.face ?? '']).toBeDefined();
      expect(levelOf(level.face ?? '')).toBe(i + 2);
    });
    expect(Object.keys(FACES).filter((face) => levelOf(face) === 1)).toHaveLength(8);
  });
});
