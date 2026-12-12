import type { Decision, DecisionLevel } from '../types/component3';
import { toTime } from './format';

export type StatusTone = 'lav' | 'amber' | 'green' | 'red' | 'grey';

export type StatusKey =
  | 'awaiting'
  | 'reviewed'
  | 'resubmitted'
  | 'returned'
  | 'escalated'
  | 'approved'
  | 'rejected';

export interface ProposalStatus {
  key: StatusKey;
  label: string;
  tone: StatusTone;
}

export interface StatusInput {
  decision: Decision | null;
  level: DecisionLevel | null;
  /** Date of the latest decision. Omit it when the source has none (the reviewer queue). */
  decisionDate?: string | null;
  submissionDate?: string | null;
}

const LEVEL_SUFFIX: Record<DecisionLevel, string> = {
  Reviewer: ' by reviewer',
  Dean: ' by Dean',
  University: ' by University',
};

/**
 * Turns the latest approval record into one status for display.
 *
 * Only the latest decision is used. ReviseModificationProposal bumps SubmissionDate without
 * writing an approval record, so a Returned proposal counts as "Resubmitted" once its
 * submission is newer than the decision.
 */
export function deriveStatus(input: StatusInput): ProposalStatus {
  const { decision, level, decisionDate, submissionDate } = input;

  if (decision === null) {
    return { key: 'awaiting', label: 'Awaiting review', tone: 'lav' };
  }

  switch (decision) {
    case 'Returned': {
      const resubmitted = toTime(submissionDate) > toTime(decisionDate);
      return resubmitted
        ? { key: 'resubmitted', label: 'Resubmitted', tone: 'lav' }
        : { key: 'returned', label: 'Returned for revision', tone: 'amber' };
    }
    case 'Escalated':
      return { key: 'escalated', label: 'Escalated to University', tone: 'lav' };
    case 'Approved':
      if (level === 'Reviewer') return { key: 'reviewed', label: 'Reviewed, awaiting Dean', tone: 'lav' };
      if (level === 'University') return { key: 'approved', label: 'Approved by University', tone: 'green' };
      return { key: 'approved', label: 'Approved', tone: 'green' };
    case 'Rejected':
      return {
        key: 'rejected',
        label: `Rejected${level ? LEVEL_SUFFIX[level] : ''}`,
        tone: 'red',
      };
  }
}

/** Which bucket an instructor's proposal falls in, for the summary cards. */
export function bucketOf(status: ProposalStatus): 'open' | 'returned' | 'decided' {
  if (status.key === 'returned') return 'returned';
  if (status.key === 'approved' || status.key === 'rejected') return 'decided';
  return 'open';
}
