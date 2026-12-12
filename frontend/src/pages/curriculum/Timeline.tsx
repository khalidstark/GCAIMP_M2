import type { ApprovalRecordRow, Decision, DecisionLevel, ProposalRecord } from '../../types/component3';
import { formatDateTime } from '../../lib/format';
import type { StatusTone } from '../../lib/proposalStatus';

const LEVEL_NAME: Record<DecisionLevel, string> = {
  Reviewer: 'Curriculum Reviewer',
  Dean: 'Dean',
  University: 'University Management',
};

const DECISION_TONE: Record<Decision, StatusTone> = {
  Approved: 'green',
  Returned: 'amber',
  Rejected: 'red',
  Escalated: 'lav',
};

interface Step {
  id: string;
  title: string;
  detail: string;
  comment: string | null;
  tone: StatusTone;
}

/** Submission followed by every decision, oldest first. */
export function Timeline({ proposal, history }: { proposal: ProposalRecord; history: ApprovalRecordRow[] }) {
  const steps: Step[] = [
    {
      id: 'submitted',
      title: 'Submitted',
      detail: `${proposal.ProposerName} · ${formatDateTime(proposal.SubmissionDate)}`,
      comment: null,
      tone: 'lav',
    },
    ...history.map((record, index) => ({
      id: `decision-${index}`,
      title: `${record.Decision} by ${LEVEL_NAME[record.DecisionLevel]}`,
      detail: `${record.Approver} · ${formatDateTime(record.DecisionDate)}`,
      comment: record.Comments,
      tone: DECISION_TONE[record.Decision],
    })),
  ];

  return (
    <ol className="timeline" aria-label="Approval timeline">
      {steps.map((step) => (
        <li key={step.id} className="timeline-step" data-tone={step.tone}>
          <span className="timeline-dot" aria-hidden="true" />
          <div>
            <strong>{step.title}</strong>
            <span>{step.detail}</span>
            {step.comment && <p className="timeline-note">{step.comment}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
