import { useState, type FormEvent } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { INITIATIVE_LIMITS, validateMilestone, type MilestoneDraft } from '../../lib/initiatives';

const EMPTY: MilestoneDraft = { title: '', description: '', dueDate: '' };

interface Props {
  initiativeId: number;
  onNotice: (notice: NoticeState) => void;
  onAdded: (message: string) => void;
}

/** The "Add milestone" form inside an initiative's detail (spec: Initiatives b). */
export function MilestoneForm({ initiativeId, onNotice, onAdded }: Props) {
  const [draft, setDraft] = useState<MilestoneDraft>(EMPTY);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();

    const problem = validateMilestone(draft);
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    setBusy(true);
    try {
      const result = await component4Api.addMilestone(initiativeId, {
        title: draft.title.trim(),
        description: draft.description.trim() || null,
        dueDate: draft.dueDate,
      });
      setDraft(EMPTY);
      onAdded(result.message);
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit} aria-label="Add milestone">
      <label>
        Milestone title
        <input
          maxLength={INITIATIVE_LIMITS.milestoneTitle}
          value={draft.title}
          placeholder="e.g. Pilot in one lab group"
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </label>

      <label>
        Due date
        <input type="date" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} />
      </label>

      <label className="span-all">
        Description (optional)
        <textarea
          rows={2}
          maxLength={INITIATIVE_LIMITS.milestoneDescription}
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </label>

      <div className="form-actions span-all">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? 'Adding…' : 'Add milestone'}
        </button>
      </div>
    </form>
  );
}
