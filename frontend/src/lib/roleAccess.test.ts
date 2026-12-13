import { describe, expect, it } from 'vitest';
import { ROLES } from '../api/component5';
import { visibleTabKeys } from './roleAccess';

describe('visibleTabKeys', () => {
  it('only exposes General Component profile access to signed-in roles and gates restricted modules', () => {
    expect(visibleTabKeys([ROLES.ta])).toEqual([
      'overview',
      'members',
      'curriculum',
      'offerings',
      'innovation',
      'notifications',
    ]);
    expect(visibleTabKeys([ROLES.management])).not.toContain('curriculum-rag');
  });

  it('only exposes dashboards, accreditation, and AI Evaluation to their allowed roles', () => {
    const tabs = visibleTabKeys([ROLES.dean, ROLES.reviewer]);
    expect(tabs).toContain('curriculum-rag');
    expect(tabs).toContain('dashboards');
    expect(tabs).toContain('accreditation');
    expect(tabs).not.toContain('offerings');
  });

  it('allows newly created roleless members to view their profile, training, and notifications while blocking unknown roles', () => {
    expect(visibleTabKeys([])).toEqual([
      'overview',
      'members',
      'innovation',
      'notifications',
    ]);
    expect(visibleTabKeys(['Unknown role'])).toEqual([]);
  });
});
