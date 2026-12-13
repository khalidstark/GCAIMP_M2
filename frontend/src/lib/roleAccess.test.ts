import { describe, expect, it } from 'vitest';
import { ROLES } from '../api/component5';
import { visibleTabKeys } from './roleAccess';

describe('visibleTabKeys', () => {
  it('only exposes General Component profile access to signed-in roles and gates restricted modules', () => {
    expect(visibleTabKeys([ROLES.ta])).toEqual([
      'overview',
      'members',
      'curriculum',
      'curriculum-rag',
      'offerings',
      'innovation',
      'notifications',
    ]);
  });

  it('only exposes dashboards and accreditation to their allowed roles', () => {
    const tabs = visibleTabKeys([ROLES.dean, ROLES.reviewer]);
    expect(tabs).toContain('dashboards');
    expect(tabs).toContain('accreditation');
    expect(tabs).not.toContain('offerings');
  });

  it('does not expose app modules to users without an assigned role', () => {
    expect(visibleTabKeys([])).toEqual([]);
    expect(visibleTabKeys(['Unknown role'])).toEqual([]);
  });
});
