import { use, useState, type FormEvent } from 'react';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { DecisionIcon } from '../../components/objects/DecisionMark';
import { DecisionPreview } from '../../lib/decisionPreview';
import { LIMITS, validateComments } from '../../lib/validation';
import type { Decision } from '../../types/component3';

const HINTS: Record<Decision, string> = {
  Approved: 'Move the proposal to the next step.',
  Returned: 'Send it back so the instructor can revise and resubmit.',
  Rejected: 'Close the proposal. It cannot be revised afterwards.',
  Escalated: 'Pass it up to University Management to decide.',
};

interface Props {
  options: Decision[];
  submitLabel?: string;
  /** Resolves with the server's message. Rejections are reported through `onNotice`. */
  onSubmit: (decision: Decision, comments: string | null) => Promise<string>;
  onNotice: (notice: NoticeState) => void;
  onDone: () => void;
}

export function DecisionForm({ options, submitLabel = 'Record decision', onSubmit, onNotice, onDone }: Props) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const preview = use(DecisionPreview);
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);

  function choose(option: Decision | null) {
    setDecision(option);
    preview(option);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (!decision) {
      onNotice({
        kind: 'error',
        problem: {
          message: 'Decision not recorded.',
          reason: 'No decision is selected.',
          steps: `Choose one of: ${options.join(', ')}.`,
        },
      });
      return;
    }

    const problem = validateComments(comments);
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    setBusy(true);
    try {
      const message = await onSubmit(decision, comments.trim() || null);
      onNotice({ kind: 'success', text: message });
      choose(null);
      setComments('');
      onDone();
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-grid decision-form" onSubmit={submit}>
      <div className="span-all">
        <h3 className="side-title">Your decision</h3>
        <div className="decision-pills" role="group" aria-label="Decision">
          {options.map((option) => (
            <button
              key={option}
              type="button"
              className="decision-pill"
              data-decision={option}
              aria-pressed={decision === option}
              onClick={() => choose(option)}
            >
              <DecisionIcon decision={option} />
              <strong>{option}</strong>
              <span>{HINTS[option]}</span>
            </button>
          ))}
        </div>
      </div>

      <label className="span-all">
        Comments (optional)
        <textarea
          rows={3}
          maxLength={LIMITS.comments}
          value={comments}
          placeholder="Shown to the instructor in the approval history"
          onChange={(event) => setComments(event.target.value)}
        />
        <span className="counter">{comments.length}/{LIMITS.comments}</span>
      </label>

      <div className="form-actions span-all">
        <button type="submit" className="btn btn-primary" disabled={!decision || busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
