import { ROLES } from '../api/component5';

const ALL_ROLES = Object.values(ROLES);
const ROLELESS_MEMBER_TABS = ['overview', 'members', 'innovation', 'notifications'];

const TAB_ROLES: Record<string, readonly string[]> = {
  overview: ALL_ROLES,
  members: ALL_ROLES,
  curriculum: ALL_ROLES,
  'curriculum-rag': [ROLES.admin, ROLES.instructor, ROLES.reviewer, ROLES.dean],
  offerings: [ROLES.admin, ROLES.instructor, ROLES.ta],
  outcomes: [ROLES.instructor, ROLES.reviewer],
  innovation: ALL_ROLES,
  notifications: ALL_ROLES,
  accreditation: [ROLES.reviewer],
  dashboards: [ROLES.dean, ROLES.management],
};

export function visibleTabKeys(roles: readonly string[]) {
  if (roles.length === 0) {
    return ROLELESS_MEMBER_TABS;
  }

  return Object.entries(TAB_ROLES)
    .filter(([, allowedRoles]) => allowedRoles.some((role) => roles.includes(role)))
    .map(([tab]) => tab);
}
