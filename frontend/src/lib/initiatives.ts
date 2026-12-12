import type { ApiProblem } from '../api/component5';
import type { InitiativeStatus } from '../types/component4';
import type { StatusTone } from './proposalStatus';

/** Mirrors the MaxLength attributes on RegisterInitiativeRequest (Component4Requests.cs). */
export const INITIATIVE_LIMITS = {
  title: 150,
  description: 1000,
  motivation: 1000,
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
