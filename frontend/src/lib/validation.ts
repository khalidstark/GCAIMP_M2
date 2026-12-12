import type { ApiProblem } from '../api/component5';

/** Mirrors the MaxLength attributes on the request records in ApiRequests.cs. */
export const LIMITS = {
  title: 150,
  rationale: 1000,
  summary: 1000,
  comments: 1000,
} as const;

export interface ProposalDraft {
  courseCode: string;
  programId: number | null;
  versionLabel: string;
  academicYear: string;
  modificationType: string;
  title: string;
  rationale: string;
  currentStateSummary: string;
  proposedStateSummary: string;
  assessmentId: number | null;
}

const proposalFailure = (reason: string, steps: string): ApiProblem => ({
  message: 'Proposal not submitted.',
  reason,
  steps,
});

function tooLong(label: string, value: string, max: number): ApiProblem | null {
  if (value.length <= max) return null;
  return proposalFailure(
    `${label} is ${value.length} characters; the limit is ${max}.`,
    `Shorten the ${label.toLowerCase()} to ${max} characters or fewer.`,
  );
}

export function validateProposal(draft: ProposalDraft): ApiProblem | null {
  if (!draft.courseCode) {
    return proposalFailure('No course is selected.', 'Choose the course this change is about.');
  }
  if (draft.programId === null) {
    return proposalFailure('No program is selected.', 'Choose the program whose curriculum this changes.');
  }
  if (!draft.versionLabel || !draft.academicYear) {
    return proposalFailure(
      'No curriculum version is selected.',
      'Choose the curriculum version the change applies to.',
    );
  }
  if (!draft.modificationType) {
    return proposalFailure('No modification type is selected.', 'Choose what kind of change this is.');
  }

  const title = draft.title.trim();
  if (!title) {
    return proposalFailure('The title is empty.', 'Enter a short title that names the change.');
  }
  const titleProblem = tooLong('Title', title, LIMITS.title);
  if (titleProblem) return titleProblem;

  const rationale = draft.rationale.trim();
  if (!rationale) {
    return proposalFailure('The rationale is empty.', 'Explain why the change is needed.');
  }
  const rationaleProblem = tooLong('Rationale', rationale, LIMITS.rationale);
  if (rationaleProblem) return rationaleProblem;

  return (
    tooLong('Current state summary', draft.currentStateSummary.trim(), LIMITS.summary) ??
    tooLong('Proposed state summary', draft.proposedStateSummary.trim(), LIMITS.summary)
  );
}

export function validateRevision(input: { rationale: string; proposedStateSummary: string }): ApiProblem | null {
  const rationale = input.rationale.trim();
  const proposed = input.proposedStateSummary.trim();

  if (!rationale && !proposed) {
    return {
      message: 'Revision not submitted.',
      reason: 'Both the rationale and the proposed state summary are empty.',
      steps: 'Update at least one of them, then resubmit.',
    };
  }

  return (
    tooLong('Rationale', rationale, LIMITS.rationale) ??
    tooLong('Proposed state summary', proposed, LIMITS.summary)
  );
}

export function validateComments(text: string): ApiProblem | null {
  if (text.length <= LIMITS.comments) return null;
  return {
    message: 'Decision not recorded.',
    reason: `The comment is ${text.length} characters; the limit is ${LIMITS.comments}.`,
    steps: 'Shorten the comment and record the decision again.',
  };
}
