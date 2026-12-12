import { useState, type FormEvent } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { LIMITS, validateComments } from '../../lib/validation';
import type { InitiativeDecision } from '../../types/component4';

const OPTIONS: InitiativeDecision[] = ['Approved', 'Returned', 'Rejected', 'Escalated'];

const HINTS: Record<InitiativeDecision, string> = {
  Approved: 'The initiative may go ahead.',
  Returned: 'Send it back so the instructor can improve it and resubmit.',
  Rejected: 'Close the initiative. It cannot be resubmitted.',
  Escalated: 'Pass it to University Management to decide.',
};

interface Props {
  initiativeId: number;
  onNotice: (notice: NoticeState) => void;
  onDecided: (message: string) => void;
}

/**
 * The dean's decision on a pending initiative (spec: Initiatives f). It looks like Component 3's
 * proposal decision form (same styles), with wording for initiatives.
 */
export function InitiativeDecisionForm({ initiativeId, onNotice, onDecided }: Props) {
  const [decision, setDecision] = useState<InitiativeDecision | null>(null);
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!decision) return;

    const problem = validateComments(comments);
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    setBusy(true);
    try {
      const result = await component4Api.decide(initiativeId, decision, comments.trim() || null);
      onDecided(result.message);
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-grid decision-form" onSubmit={submit} aria-label="Decide on initiative">
      <div className="span-all">
        <p className="eyebrow">Your decision</p>
        <div className="decision-pills" role="group" aria-label="Decision">
          {OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className="decision-pill"
              data-decision={option}
              aria-pressed={decision === option}
              onClick={() => setDecision(option)}
            >
              <strong>{option}</strong>
              <span>{HINTS[option]}</span>
            </button>
          ))}
        </div>
      </div>

      <label className="span-all">
        Comments (optional, but recommended for Returned and Rejected)
        <textarea
          rows={3}
          maxLength={LIMITS.comments}
          value={comments}
          placeholder="Shown to the instructor with your decision"
          onChange={(event) => setComments(event.target.value)}
        />
        <span className="counter">{comments.length}/{LIMITS.comments}</span>
      </label>

      <div className="form-actions span-all">
        <button type="submit" className="btn btn-primary" disabled={!decision || busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? 'Saving…' : 'Record decision'}
        </button>
      </div>
    </form>
  );
}
