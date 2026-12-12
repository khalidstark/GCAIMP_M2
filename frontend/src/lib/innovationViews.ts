import { ROLES } from '../api/component5';

export type InnovationViewKey = 'my-initiatives' | 'approvals' | 'training' | 'schedule-training';

export const INNOVATION_VIEW_LABELS: Record<InnovationViewKey, string> = {
  'my-initiatives': 'My initiatives',
  approvals: 'Initiative approvals',
  training: 'Training',
  'schedule-training': 'Schedule training',
};

const ORDER: InnovationViewKey[] = ['my-initiatives', 'approvals', 'training', 'schedule-training'];

/** The role that unlocks each view. Training is open to every signed-in member (spec: "Academic members"). */
const REQUIRED_ROLE: Record<InnovationViewKey, string | null> = {
  'my-initiatives': ROLES.instructor,
  approvals: ROLES.dean,
  training: null,
  'schedule-training': ROLES.dean,
};

/** The Innovation views a member may open, in tab order. */
export function visibleInnovationViews(roles: readonly string[]): InnovationViewKey[] {
  return ORDER.filter((view) => {
    const role = REQUIRED_ROLE[view];
    return role === null || roles.includes(role);
  });
}
