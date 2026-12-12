import { describe, expect, it } from 'vitest';
import { ROLES } from '../api/component5';
import { visibleInnovationViews, type InnovationViewKey } from './innovationViews';

/** Role matrix for Component 4: each member sees only the Innovation pages of their own roles. */
describe('visibleInnovationViews', () => {
  it.each<[string, string[], InnovationViewKey[]]>([
    ['Instructor', [ROLES.instructor], ['my-initiatives', 'training']],
    ['Dean', [ROLES.dean], ['approvals', 'training', 'schedule-training']],
    ['Teaching Assistant', [ROLES.ta], ['training']],
    ['Curriculum Reviewer', [ROLES.reviewer], ['training']],
    ['University Management', [ROLES.management], ['training']],
    ['System Admin', [ROLES.admin], ['training']],
    ['no roles at all', [], ['training']],
  ])('%s sees the right views', (_name, roles, expected) => {
    expect(visibleInnovationViews(roles)).toEqual(expected);
  });

  it('combines the views of several roles, such as an instructor who is also a dean', () => {
    expect(visibleInnovationViews([ROLES.dean, ROLES.instructor])).toEqual([
      'my-initiatives',
      'approvals',
      'training',
      'schedule-training',
    ]);
  });
});
