import { describe, expect, it } from 'vitest';
import { ROLES } from '../api/component5';
import { visibleViews, type CurriculumViewKey } from './curriculumViews';

/** Role matrix from the Milestone 3 spec: each member sees only the pages of their own roles. */
describe('visibleViews', () => {
  it.each<[string, string[], CurriculumViewKey[]]>([
    ['Instructor', [ROLES.instructor], ['catalog', 'my-proposals']],
    ['Curriculum Reviewer', [ROLES.reviewer], ['catalog', 'review']],
    ['Dean', [ROLES.dean], ['catalog', 'approvals', 'versions']],
    ['University Management', [ROLES.management], ['catalog', 'escalations']],
    ['Teaching Assistant', [ROLES.ta], ['catalog']],
    ['System Admin', [ROLES.admin], ['catalog']],
    ['no roles at all', [], ['catalog']],
  ])('%s sees the right views', (_name, roles, expected) => {
    expect(visibleViews(roles)).toEqual(expected);
  });

  it('combines the views of several roles, such as an instructor who also reviews', () => {
    expect(visibleViews([ROLES.instructor, ROLES.reviewer])).toEqual(['catalog', 'my-proposals', 'review']);
  });

  it('keeps the sidebar order regardless of role order', () => {
    expect(visibleViews([ROLES.management, ROLES.instructor])).toEqual(['catalog', 'my-proposals', 'escalations']);
  });
});
