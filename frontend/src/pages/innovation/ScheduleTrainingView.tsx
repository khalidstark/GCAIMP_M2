import { useState, type FormEvent } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf, type ApiProblem } from '../../api/component5';
import { Notice } from '../../components/Notice';
import { todayIso, validateSession, type SessionDraft } from '../../lib/initiatives';
import { useLoad } from '../../lib/useLoad';
import { PageHead } from '../curriculum/PageHead';

/** Everything on the form. The SessionDraft fields are the ones the form check needs. */
interface Draft extends SessionDraft {
  topic: string;
  description: string;
  trainer: string;
  recordingAvailable: boolean;
  campus: string;
  requiredEquipment: string;
}

const EMPTY: Draft = {
  toolId: null,
  title: '',
  topic: '',
  description: '',
  sessionDate: '',
  durationMinutes: '',
  trainer: '',
  capacity: '',
  mode: 'Online',
  platform: '',
  meetingLink: '',
  recordingAvailable: false,
  venue: '',
  campus: '',
  requiredEquipment: '',
};

type Result = { kind: 'success'; text: string; toolId: number } | { kind: 'error'; problem: ApiProblem } | null;

interface Props {
  /** Opens the Training tab on a tool, so the dean can see the session just scheduled. */
  onOpenTraining: (toolId: number) => void;
}

/** The dean's "Schedule training" tab (spec: Training a). */
export function ScheduleTrainingView({ onOpenTraining }: Props) {
  const tools = useLoad(component4Api.tools, []);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  const text = (value: string) => value.trim() || null;

  async function submit(event: FormEvent) {
    event.preventDefault();

    const problem = validateSession(draft);
    if (problem) {
      setResult({ kind: 'error', problem });
      return;
    }

    const toolId = draft.toolId ?? 0;
    const online = draft.mode === 'Online';
    setBusy(true);
    try {
      const reply = await component4Api.scheduleSession({
        toolID: toolId,
        title: draft.title.trim(),
        topic: text(draft.topic),
        description: text(draft.description),
        sessionDate: draft.sessionDate,
        durationMinutes: draft.durationMinutes.trim() ? Number(draft.durationMinutes) : null,
        trainer: text(draft.trainer),
        capacity: Number(draft.capacity),
        mode: draft.mode,
        // Only the fields of the chosen mode are sent.
        platform: online ? text(draft.platform) : null,
        meetingLink: online ? text(draft.meetingLink) : null,
        recordingAvailable: online && draft.recordingAvailable,
        venue: online ? null : text(draft.venue),
        campus: online ? null : text(draft.campus),
        requiredEquipment: online ? null : text(draft.requiredEquipment),
      });
      setResult({ kind: 'success', text: reply.message, toolId });
      setDraft({ ...EMPTY, toolId });
    } catch (err) {
      setResult({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Innovation · Training"
        title="Schedule training"
        text="Schedule a training session for one of the university's tools. Members can then register for it in the Training tab."
      />

      {result?.kind === 'error' && <Notice notice={result} onClose={() => setResult(null)} />}
      {result?.kind === 'success' && (
        <div className="notice notice-success" role="status">
          <div>
            <strong>Done.</strong> {result.text}
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => onOpenTraining(result.toolId)}>
            See it in Training
          </button>
        </div>
      )}
      {tools.error && <Notice notice={{ kind: 'error', problem: tools.error }} onClose={() => undefined} />}

      <section className="panel">
        <form className="form-grid" onSubmit={submit} aria-label="Schedule training session">
          <label>
            Tool
            <select
              value={draft.toolId ?? ''}
              onChange={(e) => update('toolId', e.target.value ? Number(e.target.value) : null)}
              disabled={!tools.data}
            >
              <option value="">{tools.data ? 'Choose a tool…' : 'Loading tools…'}</option>
              {tools.data?.map((t) => (
                // ScheduleTrainingSession refuses suspended tools, so they cannot be picked.
                <option key={t.ToolID} value={t.ToolID} disabled={t.Status === 'Suspended'}>
                  {t.Name}{t.Status === 'Approved' ? '' : ` (${t.Status})`}
                </option>
              ))}
            </select>
          </label>

          <label>
            Date
            <input type="date" min={todayIso()} value={draft.sessionDate} onChange={(e) => update('sessionDate', e.target.value)} />
          </label>

          <label className="span-all">
            Title
            <input
              maxLength={150}
              value={draft.title}
              placeholder="e.g. Copilot in Programming Labs"
              onChange={(e) => update('title', e.target.value)}
            />
          </label>

          <label>
            Topic (optional)
            <input maxLength={150} value={draft.topic} onChange={(e) => update('topic', e.target.value)} />
          </label>

          <label>
            Trainer (optional)
            <input maxLength={150} value={draft.trainer} onChange={(e) => update('trainer', e.target.value)} />
          </label>

          <label>
            Capacity
            <input type="number" min={1} step={1} value={draft.capacity} onChange={(e) => update('capacity', e.target.value)} />
          </label>

          <label>
            Duration in minutes (optional)
            <input
              type="number"
              min={1}
              step={1}
              value={draft.durationMinutes}
              onChange={(e) => update('durationMinutes', e.target.value)}
            />
          </label>

          <label className="span-all">
            Description (optional)
            <textarea rows={2} maxLength={1000} value={draft.description} onChange={(e) => update('description', e.target.value)} />
          </label>

          <fieldset className="span-all choice-group">
            <legend className="muted small">Mode</legend>
            <div className="choice-options">
              <label>
                <input type="radio" name="session-mode" checked={draft.mode === 'Online'} onChange={() => update('mode', 'Online')} />
                Online
              </label>
              <label>
                <input type="radio" name="session-mode" checked={draft.mode === 'In Person'} onChange={() => update('mode', 'In Person')} />
                In person
              </label>
            </div>
          </fieldset>

          {draft.mode === 'Online' ? (
            <>
              <label>
                Platform
                <input maxLength={50} value={draft.platform} placeholder="e.g. Zoom" onChange={(e) => update('platform', e.target.value)} />
              </label>
              <label>
                Meeting link (optional)
                <input
                  type="url"
                  maxLength={1000}
                  value={draft.meetingLink}
                  placeholder="https://…"
                  onChange={(e) => update('meetingLink', e.target.value)}
                />
              </label>
              <label className="choice-check span-all">
                <input
                  type="checkbox"
                  checked={draft.recordingAvailable}
                  onChange={(e) => update('recordingAvailable', e.target.checked)}
                />
                A recording will be available
              </label>
            </>
          ) : (
            <>
              <label>
                Venue
                <input maxLength={150} value={draft.venue} placeholder="e.g. Lab B2.05" onChange={(e) => update('venue', e.target.value)} />
              </label>
              <label>
                Campus (optional)
                <input maxLength={50} value={draft.campus} onChange={(e) => update('campus', e.target.value)} />
              </label>
              <label className="span-all">
                Required equipment (optional)
                <input
                  maxLength={1000}
                  value={draft.requiredEquipment}
                  placeholder="e.g. Laptops, projector"
                  onChange={(e) => update('requiredEquipment', e.target.value)}
                />
              </label>
            </>
          )}

          <div className="form-actions span-all">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}
              {busy ? 'Scheduling…' : 'Schedule session'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
