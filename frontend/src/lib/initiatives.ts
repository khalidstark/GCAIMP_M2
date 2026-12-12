import type { ApiProblem } from '../api/component5';
import type { InitiativeStatus, MilestoneRow } from '../types/component4';
import type { StatusTone } from './proposalStatus';

/** Mirrors the MaxLength attributes on RegisterInitiativeRequest (Component4Requests.cs). */
export const INITIATIVE_LIMITS = {
  title: 150,
  description: 1000,
  motivation: 1000,
  milestoneTitle: 150,
  milestoneDescription: 1000,
} as const;

/** The colour of each status chip: lavender = waiting, amber = needs you, green = good, red = stopped. */
const STATUS_TONE: Record<InitiativeStatus, StatusTone> = {
  Draft: 'grey',
  'Pending Approval': 'lav',
  Escalated: 'lav',
  Returned: 'amber',
  Approved: 'green',
  'In Progress': 'green',
  Completed: 'green',
  Rejected: 'red',
};

export function initiativeTone(status: string): StatusTone {
  return STATUS_TONE[status as InitiativeStatus] ?? 'grey';
}

/** What the instructor typed into the registration form, before it is sent. */
export interface InitiativeDraft {
  semesterId: number | null;
  /** The chosen offering as "CourseCode|SectionID", or '' when none is chosen. */
  offering: string;
  title: string;
  description: string;
  motivation: string;
  targetStartSemesterId: number | null;
  /** yyyy-mm-dd from the date input, or '' for no deadline. */
  deadline: string;
  assessmentId: number | null;
}

/** Today's date as yyyy-mm-dd in the user's own time zone (the format of <input type="date">). */
export function todayIso(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

const failure = (reason: string, steps: string): ApiProblem => ({
  message: 'Initiative not registered.',
  reason,
  steps,
});

function tooLong(label: string, value: string, max: number): ApiProblem | null {
  if (value.length <= max) return null;
  return failure(
    `${label} is ${value.length} characters; the limit is ${max}.`,
    `Shorten the ${label.toLowerCase()} to ${max} characters or fewer.`,
  );
}

/**
 * Checks the form before it is sent, so common mistakes get a clear message straight away.
 * The server checks everything again; this only saves a round trip.
 */
export function validateInitiative(draft: InitiativeDraft, today = todayIso()): ApiProblem | null {
  if (draft.semesterId === null) {
    return failure('No semester is selected.', 'Choose the semester of the course offering.');
  }
  if (!draft.offering) {
    return failure('No course offering is selected.', 'Choose one of the offerings you teach in that semester.');
  }

  const title = draft.title.trim();
  if (!title) {
    return failure('The title is empty.', 'Enter a short title that names the initiative.');
  }

  const lengthProblem =
    tooLong('Title', title, INITIATIVE_LIMITS.title) ??
    tooLong('Description', draft.description.trim(), INITIATIVE_LIMITS.description) ??
    tooLong('Motivation', draft.motivation.trim(), INITIATIVE_LIMITS.motivation);
  if (lengthProblem) return lengthProblem;

  if (draft.targetStartSemesterId === null) {
    return failure('No target start semester is selected.', 'Choose the semester in which the initiative should start.');
  }

  // yyyy-mm-dd strings sort the same way as the dates they name.
  if (draft.deadline && draft.deadline < today) {
    return failure('The implementation deadline is in the past.', 'Pick a deadline from today onwards, or leave it empty.');
  }

  return null;
}

/** What the instructor typed into the "Add milestone" form. */
export interface MilestoneDraft {
  title: string;
  description: string;
  /** yyyy-mm-dd, or '' when not chosen yet. */
  dueDate: string;
}

/** Checks the "Add milestone" form before it is sent; the same rules AddMilestone applies. */
export function validateMilestone(draft: MilestoneDraft): ApiProblem | null {
  const notAdded = (reason: string, steps: string): ApiProblem => ({ message: 'Milestone not added.', reason, steps });

  const title = draft.title.trim();
  if (!title) {
    return notAdded('The milestone title is empty.', 'Enter a short title for the milestone.');
  }
  if (title.length > INITIATIVE_LIMITS.milestoneTitle) {
    return notAdded(
      `The title is ${title.length} characters; the limit is ${INITIATIVE_LIMITS.milestoneTitle}.`,
      'Shorten the title.',
    );
  }
  if (draft.description.trim().length > INITIATIVE_LIMITS.milestoneDescription) {
    return notAdded(
      `The description is longer than ${INITIATIVE_LIMITS.milestoneDescription} characters.`,
      'Shorten the description.',
    );
  }
  if (!draft.dueDate) {
    return notAdded('The milestone has no due date.', 'Pick the date by which the milestone should be done.');
  }
  return null;
}

/** The chip shown next to a milestone. An overdue milestone is flagged red whatever its status. */
export function milestoneChip(row: Pick<MilestoneRow, 'Status' | 'IsOverdue'>): { label: string; tone: StatusTone } {
  if (row.Status === 'Completed') return { label: 'Completed', tone: 'green' };
  if (row.IsOverdue === 'Yes') return { label: `${row.Status} · overdue`, tone: 'red' };
  if (row.Status === 'In Progress') return { label: 'In Progress', tone: 'lav' };
  if (row.Status === 'Delayed') return { label: 'Delayed', tone: 'amber' };
  return { label: row.Status, tone: 'grey' };
}
