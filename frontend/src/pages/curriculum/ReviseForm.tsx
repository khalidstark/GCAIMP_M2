import { useState, type FormEvent } from 'react';
import { component3Api } from '../../api/component3';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { LIMITS, validateRevision } from '../../lib/validation';
import type { ProposalRecord } from '../../types/component3';

interface Props {
  proposal: ProposalRecord;
  reviewerNote: string | null;
  reviewerName: string | null;
  onNotice: (notice: NoticeState) => void;
  onDone: () => void;
}

/** Shown only when the latest decision is Returned. Only the backend decides whether that holds. */
export function ReviseForm({ proposal, reviewerNote, reviewerName, onNotice, onDone }: Props) {
  const [rationale, setRationale] = useState(proposal.Rationale);
  const [proposed, setProposed] = useState(proposal.ProposedStateSummary ?? '');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();

    const problem = validateRevision({ rationale, proposedStateSummary: proposed });
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    setBusy(true);
    try {
      const result = await component3Api.reviseProposal(proposal.ProposalID, {
        rationale: rationale.trim() || null,
        proposedStateSummary: proposed.trim() || null,
      });
      onNotice({ kind: 'success', text: result.message });
      onDone();
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="revise-panel">
      <p className="eyebrow">Returned for revision</p>
      <blockquote className="reviewer-note">
        <small>{reviewerName ? `${reviewerName} asked for changes` : 'Returned without a note'}</small>
        {reviewerNote && <p>{reviewerNote}</p>}
      </blockquote>

      <form className="form-grid" onSubmit={submit}>
        <label className="span-all">
          Rationale
          <textarea
            rows={3}
            maxLength={LIMITS.rationale}
            value={rationale}
            onChange={(event) => setRationale(event.target.value)}
          />
          <span className="counter">{rationale.length}/{LIMITS.rationale}</span>
        </label>
        <label className="span-all">
          Proposed state summary
          <textarea
            rows={3}
            maxLength={LIMITS.summary}
            value={proposed}
            onChange={(event) => setProposed(event.target.value)}
          />
          <span className="counter">{proposed.length}/{LIMITS.summary}</span>
        </label>
        <p className="muted small span-all">
          Leave a field empty to keep its current text. Resubmitting puts the proposal back in review.
        </p>
        <div className="form-actions span-all">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Resubmitting…' : 'Revise and resubmit'}
          </button>
        </div>
      </form>
    </section>
  );
}
