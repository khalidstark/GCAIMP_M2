import { ROLES } from '../api/component5';

export type CurriculumViewKey =
  | 'catalog'
  | 'my-proposals'
  | 'review'
  | 'approvals'
  | 'versions'
  | 'escalations';

export const VIEW_LABELS: Record<CurriculumViewKey, string> = {
  catalog: 'Catalog',
  'my-proposals': 'My proposals',
  review: 'Review queue',
  approvals: 'Approvals',
  versions: 'Versions',
  escalations: 'Escalations',
};

const ORDER: CurriculumViewKey[] = ['catalog', 'my-proposals', 'review', 'approvals', 'versions', 'escalations'];

/** The role that unlocks each view. Catalog is open to every signed-in member. */
const REQUIRED_ROLE: Record<CurriculumViewKey, string | null> = {
  catalog: null,
  'my-proposals': ROLES.instructor,
  review: ROLES.reviewer,
  approvals: ROLES.dean,
  versions: ROLES.dean,
  escalations: ROLES.management,
};

/** The views a member may open, in sidebar order. Admins and TAs get Catalog only. */
export function visibleViews(roles: readonly string[]): CurriculumViewKey[] {
  return ORDER.filter((view) => {
    const role = REQUIRED_ROLE[view];
    return role === null || roles.includes(role);
  });
}
