import type { ReactNode } from 'react';
import { component3Api } from '../../api/component3';
import { Notice } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDateTime } from '../../lib/format';
import { deriveStatus, type ProposalStatus } from '../../lib/proposalStatus';
import { useLoad } from '../../lib/useLoad';
import type { ApprovalRecordRow, ProposalHistory } from '../../types/component3';
import { Timeline } from './Timeline';

export interface DetailContext {
  history: ProposalHistory;
  status: ProposalStatus;
  latest: ApprovalRecordRow | null;
}

interface Props {
  proposalId: number;
  /** Change this to reload the history after a decision or revision. */
  revision: number;
  actions?: (context: DetailContext) => ReactNode;
}

/**
 * Everything a role needs to judge a proposal: the state change, the rationale, the approval
 * timeline and the audit trail. Role-specific actions are passed in through `actions`.
 */
export function ProposalDetail({ proposalId, revision, actions }: Props) {
  const history = useLoad(() => component3Api.proposalHistory(proposalId), [proposalId, revision]);

  if (history.error) {
    return <Notice notice={{ kind: 'error', problem: history.error }} onClose={() => undefined} />;
  }
  if (!history.data) {
    return <p className="muted">Loading the proposal's history…</p>;
  }

  const { proposal, approvalHistory, auditTrail } = history.data;
  const latest = approvalHistory.at(-1) ?? null;
  const status = deriveStatus({
    decision: latest?.Decision ?? null,
    level: latest?.DecisionLevel ?? null,
    decisionDate: latest?.DecisionDate ?? null,
    submissionDate: proposal.SubmissionDate,
  });

  return (
    <div className="cur-detail-grid">
      <div className="cur-detail-main">
        <div className="state-pair">
          <div className="state-box">
            <small>Current state</small>
            <p>{proposal.CurrentStateSummary || 'Not described'}</p>
          </div>
          <div className="state-box is-proposed">
            <small>Proposed state</small>
            <p>{proposal.ProposedStateSummary || 'Not described'}</p>
          </div>
        </div>

        <h4>Rationale</h4>
        <p className="cur-rationale">{proposal.Rationale}</p>

        <dl className="cur-facts">
          <div><dt>Course</dt><dd>{proposal.CourseCode} · {proposal.CourseTitle}</dd></div>
          <div><dt>Program</dt><dd>{proposal.ProgramName}</dd></div>
          <div><dt>Curriculum</dt><dd>{proposal.VersionLabel} · {proposal.AcademicYear}</dd></div>
          <div><dt>Linked assessment</dt><dd>{proposal.AssessmentID ? `#${proposal.AssessmentID}` : 'None'}</dd></div>
        </dl>

        {auditTrail.length > 0 && (
          <>
            <h4>Audit trail</h4>
            <ul className="audit-list">
              {auditTrail.map((entry) => (
                <li key={entry.LogID}>
                  <span>{entry.ChangeSummary}</span>
                  <small>{entry.ActorName} · {formatDateTime(entry.LoggedAt)}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="cur-detail-side">
        <div className="cur-status-line">
          <span className="muted small">Status</span>
          <StatusChip label={status.label} tone={status.tone} />
        </div>
        <h4>Approval timeline</h4>
        <Timeline proposal={proposal} history={approvalHistory} />
      </div>

      {actions && <div className="cur-detail-actions">{actions({ history: history.data, status, latest })}</div>}
    </div>
  );
}
