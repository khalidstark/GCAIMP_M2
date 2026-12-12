import type { ApiProblem } from '../api/component5';
import type { InitiativeStatus, MilestoneRow, TrainingSessionRow } from '../types/component4';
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

/** RequestInitiativeApproval only accepts these: a new initiative, or one the dean sent back. */
export function canRequestApproval(status: string): boolean {
  return status === 'Draft' || status === 'Returned';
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

/** Mirrors MaxEvidenceBytes and AllowedEvidenceExtensions in InnovationController.cs. */
export const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;
export const EVIDENCE_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.png', '.jpg', '.jpeg', '.zip',
] as const;

/** What the instructor filled in on the evidence form. */
export interface EvidenceDraft {
  mode: 'file' | 'link';
  title: string;
  description: string;
  file: { name: string; size: number } | null;
  url: string;
}

/** Checks the evidence form before it is sent; the server applies the same rules again. */
export function validateEvidence(draft: EvidenceDraft): ApiProblem | null {
  const notUploaded = (reason: string, steps: string): ApiProblem => ({ message: 'Evidence not uploaded.', reason, steps });

  const title = draft.title.trim();
  if (!title) {
    return notUploaded('The evidence title is empty.', 'Enter a short title, for example "Lab survey results".');
  }
  if (title.length > 150) {
    return notUploaded(`The title is ${title.length} characters; the limit is 150.`, 'Shorten the title.');
  }
  if (draft.description.trim().length > 1000) {
    return notUploaded('The description is longer than 1000 characters.', 'Shorten the description.');
  }

  if (draft.mode === 'file') {
    if (!draft.file) {
      return notUploaded('No file is chosen.', 'Choose the file to upload, or switch to "Paste a link".');
    }
    const dot = draft.file.name.lastIndexOf('.');
    const extension = dot >= 0 ? draft.file.name.slice(dot).toLowerCase() : '';
    if (!(EVIDENCE_EXTENSIONS as readonly string[]).includes(extension)) {
      return notUploaded(
        `Files of type '${extension || 'none'}' are not accepted.`,
        `Upload one of: ${EVIDENCE_EXTENSIONS.join(', ')}.`,
      );
    }
    if (draft.file.size > EVIDENCE_MAX_BYTES) {
      return notUploaded('The file is larger than 10 MB.', 'Compress the file, or upload it elsewhere and paste a link.');
    }
    return null;
  }

  const url = draft.url.trim();
  if (!url) {
    return notUploaded('No link is given.', 'Paste a link to the evidence, or switch to "Upload a file".');
  }
  if (url.length > 1000) {
    return notUploaded('The link is longer than 1000 characters.', 'Use a shorter link.');
  }
  if (!/^https?:\/\/\S+$/i.test(url)) {
    return notUploaded(`'${url}' is not a web link.`, 'Paste a full link that starts with https:// (or http://).');
  }
  return null;
}

/**
 * The href for a piece of evidence, or null when it should not be clickable. Only uploaded files
 * and http(s) links are opened, so an odd value stored in the database (such as "javascript:…")
 * is shown as text instead of becoming a link.
 */
export function evidenceHref(filePathOrUrl: string): string | null {
  if (filePathOrUrl.startsWith('/uploads/')) return filePathOrUrl;
  if (/^https?:\/\//i.test(filePathOrUrl)) return filePathOrUrl;
  return null;
}

/** What a session row offers the member: a Register button, a "Registered" mark, or "Full". */
export function sessionAction(row: Pick<TrainingSessionRow, 'IsRegistered' | 'RemainingSeats'>): 'registered' | 'full' | 'register' {
  if (row.IsRegistered === 1) return 'registered';
  if (row.RemainingSeats <= 0) return 'full';
  return 'register';
}

/** "Zoom", "Lab B2.05 · New Administrative Capital", … — where the session takes place. */
export function sessionPlace(row: Pick<TrainingSessionRow, 'Mode' | 'Platform' | 'Venue' | 'Campus'>): string {
  if (row.Mode === 'Online') return row.Platform ? `Online · ${row.Platform}` : 'Online';
  if (row.Mode === 'In Person') return [row.Venue, row.Campus].filter(Boolean).join(' · ') || 'In person';
  return '—';
}

/** What the dean filled in on the schedule-training form (numbers stay text until they are checked). */
export interface SessionDraft {
  toolId: number | null;
  title: string;
  sessionDate: string;
  durationMinutes: string;
  capacity: string;
  mode: 'Online' | 'In Person';
  platform: string;
  meetingLink: string;
  venue: string;
}

/** Checks the schedule-training form before it is sent; ScheduleTrainingSession applies the same rules. */
export function validateSession(draft: SessionDraft, today = todayIso()): ApiProblem | null {
  const notScheduled = (reason: string, steps: string): ApiProblem => ({ message: 'Session not scheduled.', reason, steps });

  if (draft.toolId === null) {
    return notScheduled('No tool is selected.', 'Choose the tool this session trains people on.');
  }
  if (!draft.title.trim()) {
    return notScheduled('The session title is empty.', 'Enter a title, for example "Copilot in Programming Labs".');
  }
  if (!draft.sessionDate) {
    return notScheduled('The session has no date.', 'Pick the date of the session.');
  }
  if (draft.sessionDate < today) {
    return notScheduled('The session date is in the past.', 'Pick today or a later date.');
  }

  const capacity = Number(draft.capacity);
  if (!Number.isInteger(capacity) || capacity <= 0) {
    return notScheduled('Capacity must be a whole number greater than zero.', 'Enter how many members can attend.');
  }
  if (draft.durationMinutes.trim()) {
    const duration = Number(draft.durationMinutes);
    if (!Number.isInteger(duration) || duration <= 0) {
      return notScheduled('Duration must be a whole number of minutes greater than zero.', 'Fix the duration, or leave it empty.');
    }
  }

  if (draft.mode === 'Online') {
    if (!draft.platform.trim()) {
      return notScheduled('An online session needs a platform.', 'Enter the platform, for example Zoom or Microsoft Teams.');
    }
    const link = draft.meetingLink.trim();
    if (link && !/^https?:\/\/\S+$/i.test(link)) {
      return notScheduled(`'${link}' is not a web link.`, 'Paste the full meeting link, starting with https://, or leave it empty.');
    }
  } else if (!draft.venue.trim()) {
    return notScheduled('An in-person session needs a venue.', 'Enter the room or hall, for example Lab B2.05.');
  }

  return null;
}
