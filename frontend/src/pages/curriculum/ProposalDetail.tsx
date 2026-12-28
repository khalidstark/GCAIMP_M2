import { Fragment, useState, type ReactNode } from 'react';
import { component3Api } from '../../api/component3';
import { Notice } from '../../components/Notice';
import { DecisionMark } from '../../components/objects/DecisionMark';
import { DecisionPreview } from '../../lib/decisionPreview';
import { formatDate, formatDateTime } from '../../lib/format';
import { deriveStatus, type ProposalStatus } from '../../lib/proposalStatus';
import { useLoad } from '../../lib/useLoad';
import { wordDiff } from '../../lib/wordDiff';
import type { ApprovalRecordRow, Decision, DecisionLevel, ProposalHistory } from '../../types/component3';
import { Timeline } from './Timeline';

const LEVELS: [DecisionLevel, string][] = [['Reviewer', 'Curriculum Reviewer'], ['Dean', 'Dean'], ['University', 'University Management']];

export interface DetailContext {
  history: ProposalHistory;
  status: ProposalStatus;
  latest: ApprovalRecordRow | null;
}

interface Props {
  proposalId: number;
  /** Change this to reload the history after a decision or revision. */
  revision: number;
  /** The level the viewer decides at. Their box on the sheet previews the choice. */
  level?: DecisionLevel;
  actions?: (context: DetailContext) => ReactNode;
}

/**
 * A proposal as one sheet: what changes, why, and a box for each of the three decision levels.
 * Role-specific actions are passed in through `actions`; the complete history folds out below.
 */
export function ProposalDetail({ proposalId, revision, level, actions }: Props) {
  const [preview, setPreview] = useState<Decision | null>(null);
  const history = useLoad(() => component3Api.proposalHistory(proposalId), [proposalId, revision]);

  if (history.error) {
    return <Notice notice={{ kind: 'error', problem: history.error }} />;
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

  const diff = wordDiff(proposal.CurrentStateSummary ?? '', proposal.ProposedStateSummary ?? '');

  return (
    <DecisionPreview value={setPreview}>
      <div className={level && actions ? 'sheet-area with-side' : 'sheet-area'}>
        <div className="gx">
          <article className="paper">
            <h2>{proposal.Title}</h2>
            <p className="by">
              {proposal.ModificationType} to {proposal.CourseCode} {proposal.CourseTitle}, {proposal.ProgramName} {proposal.VersionLabel}.
              {' '}Sent by {proposal.ProposerName} on {formatDate(proposal.SubmissionDate)}.
              {proposal.AssessmentID && ` Based on assessment #${proposal.AssessmentID}.`}
            </p>
            <p className="why">{proposal.Rationale}</p>
            <div className="diff">
              <div>
                <b>Now</b>
                {proposal.CurrentStateSummary
                  ? diff.before.map((part, i) => <Fragment key={i}>{i > 0 && ' '}{part.changed ? <del>{part.text}</del> : part.text}</Fragment>)
                  : 'Not described'}
              </div>
              <div>
                <b>Proposed</b>
                {proposal.ProposedStateSummary
                  ? diff.after.map((part, i) => <Fragment key={i}>{i > 0 && ' '}{part.changed ? <ins>{part.text}</ins> : part.text}</Fragment>)
                  : 'Not described'}
              </div>
            </div>
            <div className="slip">
              {LEVELS.map(([key, name]) => {
                const record = approvalHistory.findLast((entry) => entry.DecisionLevel === key);
                const mine = key === level && Boolean(actions);
                return (
                  <div key={key} className={mine ? 'box mine' : 'box'}>
                    {name}
                    {mine && preview
                      ? <DecisionMark decision={preview} by="Not recorded yet" preview />
                      : record && <DecisionMark decision={record.Decision} by={record.Approver} date={record.DecisionDate} />}
                  </div>
                );
              })}
            </div>
          </article>
        </div>

        {actions && <div className="sheet-side">{actions({ history: history.data, status, latest })}</div>}

        <details>
          <summary>Full history</summary>
          <Timeline proposal={proposal} history={approvalHistory} />
          {auditTrail.length > 0 && (
            <ul className="audit-list" aria-label="Audit trail">
              {auditTrail.map((entry) => (
                <li key={entry.LogID}>
                  <span>{entry.ChangeSummary}</span>
                  <small>{entry.ActorName} · {formatDateTime(entry.LoggedAt)}</small>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>
    </DecisionPreview>
  );
}
