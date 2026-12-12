import { useState } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { formatDateTime } from '../../lib/format';
import { canRequestApproval } from '../../lib/initiatives';
import type { InitiativeHeader, LatestDecision } from '../../types/component4';

interface Props {
  initiative: InitiativeHeader;
  latestDecision: LatestDecision | null;
  canEdit: boolean;
  onNotice: (notice: NoticeState) => void;
  onRequested: (message: string) => void;
}

/**
 * The approval part of an initiative's detail (spec: Initiatives d): the latest decision with the
 * dean's comment, and for the team a button that sends a Draft or Returned initiative to the dean.
 */
export function ApprovalPanel({ initiative, latestDecision, canEdit, onNotice, onRequested }: Props) {
  const [busy, setBusy] = useState(false);
  const returned = initiative.Status === 'Returned';

  async function request() {
    setBusy(true);
    try {
      const result = await component4Api.requestApproval(initiative.InitiativeID);
      onRequested(result.message);
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h4>Approval</h4>

      {latestDecision && (
        <div className="state-box">
          <small>
            {latestDecision.Decision} by {latestDecision.DeciderName} ({latestDecision.DecisionLevel}) ·{' '}
            {formatDateTime(latestDecision.DecisionDate)}
          </small>
          <p>{latestDecision.Comments || 'No comment was given.'}</p>
        </div>
      )}

      {initiative.Status === 'Pending Approval' && (
        <p className="muted small">Waiting for the decision of the dean of {initiative.FacultyName}.</p>
      )}
      {initiative.Status === 'Draft' && !canEdit && (
        <p className="muted small">Not sent to the dean yet.</p>
      )}
      {initiative.Status === 'Escalated' && (
        <p className="muted small">The dean escalated this initiative; University Management will decide.</p>
      )}

      {canEdit && canRequestApproval(initiative.Status) && (
        <>
          <p className="muted small">
            {returned
              ? 'Address the comment above, then send the initiative back to the dean.'
              : `When the initiative is ready, send it to the dean of ${initiative.FacultyName}.`}
          </p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={request}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Sending…' : returned ? 'Resubmit to the dean' : 'Request dean approval'}
          </button>
        </>
      )}

      {!latestDecision && !canRequestApproval(initiative.Status) && initiative.Status !== 'Pending Approval' && (
        <p className="muted small">No decision has been recorded.</p>
      )}
    </>
  );
}
