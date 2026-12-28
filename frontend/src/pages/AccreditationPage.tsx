import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { component5Api, problemOf } from '../api/component5';
import { Notice, type NoticeState } from '../components/Notice';
import { formatDate } from '../lib/format';
import { reducedMotion } from '../lib/motion';
import { star } from '../lib/star';
import type { SqlRow } from '../types/gcaimp';

const STATUSES = ['Open', 'In Progress', 'Submitted', 'Closed'];

/** How far the edge of the certificate is drawn. It follows the review's status. */
const PROGRESS: Record<string, number> = { Open: 0.12, 'In Progress': 0.45, Submitted: 0.8, Closed: 1 };

const DECISIONS: Record<string, { label: string; tone: string; edge: string }> = {
  Accredited: { label: 'Accredited', tone: 'green', edge: 'var(--green)' },
  'Conditionally Accredited': { label: 'With conditions', tone: 'amber', edge: 'var(--amber)' },
  'Not Accredited': { label: 'Not accredited', tone: 'red', edge: 'var(--red)' },
};

function Seal({ decision }: { decision: string }) {
  if (!decision) return null;
  const good = decision === 'Accredited';
  const mark = good ? 'M11 17.5l4 4 8-8.5' : decision === 'Not Accredited' ? 'M12 12l10 10M22 12L12 22' : 'M17 10v8M17 23v.1';
  return (
    <svg className="sealr" viewBox="0 0 34 34" aria-hidden="true">
      <path d={star(17, 17, 17, 15, 16)} fill={good ? '#f5c93b' : '#d3d4dd'} />
      <path d={mark} fill="none" stroke="#141417" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The column is free text: "6-year", "4 years" and "4" all mean the same kind of thing. */
function cycle(value: string) {
  const years = /^(\d+)(?:[ -]?years?)?$/i.exec(value.trim())?.[1];
  return years ? `every ${years} ${years === '1' ? 'year' : 'years'}` : value;
}

function Certificate({ review, open, onUpdate }: { review: SqlRow; open: boolean; onUpdate: () => void }) {
  const status = String(review.Status);
  const decision = String(review.Decision ?? '');
  const look = DECISIONS[decision];
  const kind = [review.ReviewType && `${review.ReviewType} review`, cycle(String(review.ReviewCycle ?? ''))].filter(Boolean).join(', ');
  return (
    <article className={open ? 'cert picked' : 'cert'} style={{ '--k': PROGRESS[status] ?? 0, '--ec': look?.edge ?? 'var(--amber)' } as CSSProperties}>
      <svg className="edge" aria-hidden="true"><rect className="go0" /><rect className="go1" pathLength="1" /></svg>
      <Seal decision={decision} />
      <b>{review.ProgramName}</b>
      <span className="x">{review.AccreditingBody}</span>
      {kind && <span className="x">{kind}</span>}
      {review.SubmissionDate && <span className="x">Submitted {formatDate(day(review.SubmissionDate))}</span>}
      <span className="ft">
        <span className={`chip ${look?.tone ?? ''}`}>{look?.label ?? status}</span>
        {review.NextReviewDue ? `Next due ${formatDate(day(review.NextReviewDue))}` : 'No next date'}
      </span>
      <button type="button" className="btn btn-ghost sm" onClick={onUpdate}>Update</button>
    </article>
  );
}

function day(value: unknown) {
  return value ? String(value).slice(0, 10) : '—';
}

export function AccreditationPage() {
  const [programs, setPrograms] = useState<SqlRow[]>([]);
  const [reviews, setReviews] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [editing, setEditing] = useState<SqlRow | null>(null);
  const [opening, setOpening] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  const loadReviews = useCallback(() => {
    component5Api.reviews().then(setReviews).catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
  }, []);

  useEffect(() => {
    component5Api.programs().then(setPrograms).catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
    loadReviews();
  }, [loadReviews]);

  function done(text: string) {
    setNotice({ kind: 'success', text });
    setEditing(null);
    setOpening(false);
    loadReviews();
  }

  return (
    <div className="page-stack">
      <h2 className="sr-only">Accreditation reviews</h2>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <div className="note-tools">
        <span className="muted">{reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}</span>
        <button type="button" className="btn btn-primary" aria-expanded={opening} onClick={() => setOpening((value) => !value)}>Open a review</button>
      </div>

      {opening && <OpenReviewForm programs={programs} onDone={done} onError={(problem) => setNotice({ kind: 'error', problem })} />}

      <div ref={formRef}>
        {editing && (
          <UpdateReviewForm
            key={String(editing.ReviewID)}
            review={editing}
            onCancel={() => setEditing(null)}
            onDone={done}
            onError={(problem) => setNotice({ kind: 'error', problem })}
          />
        )}
      </div>

      <div className="gx">
        <section className="lstage" aria-label="All reviews">
          {reviews.length === 0 && <p className="none">No accreditation reviews yet.</p>}
          <div className="certs">
            {reviews.map((review) => (
              <Certificate
                key={String(review.ReviewID)}
                review={review}
                open={editing?.ReviewID === review.ReviewID}
                onUpdate={() => {
                  setEditing(review);
                  formRef.current?.scrollIntoView?.({ block: 'center', behavior: reducedMotion() ? 'instant' : 'smooth' });
                }}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

interface FormProps {
  onDone: (text: string) => void;
  onError: (problem: ReturnType<typeof problemOf>) => void;
}

function OpenReviewForm({ programs, onDone, onError }: FormProps & { programs: SqlRow[] }) {
  const empty = { programID: '', accreditingBody: '', reviewType: 'Full', reviewCycle: '', nextReviewDue: '' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.programID) {
      onError({ message: 'Review not opened.', reason: 'No program is selected.', steps: 'Choose the program to review.' });
      return;
    }
    setBusy(true);
    try {
      const result = await component5Api.openReview({
        ...form,
        programID: Number(form.programID),
        nextReviewDue: form.nextReviewDue || null,
      });
      setForm(empty);
      onDone(result.message);
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h3>Open a review</h3>
      <form className="form-grid" onSubmit={submit}>
        <label>
          Program
          <select value={form.programID} onChange={(e) => setForm({ ...form, programID: e.target.value })}>
            <option value="">Choose a program…</option>
            {programs.map((p) => (
              <option key={String(p.ProgramID)} value={String(p.ProgramID)}>
                {p.Name} ({p.FacultyName})
              </option>
            ))}
          </select>
        </label>
        <label>
          Accrediting body
          <input placeholder="e.g. ABET" value={form.accreditingBody} onChange={(e) => setForm({ ...form, accreditingBody: e.target.value })} />
        </label>
        <label>
          Review type
          <select value={form.reviewType} onChange={(e) => setForm({ ...form, reviewType: e.target.value })}>
            <option>Full</option>
            <option>Interim</option>
            <option>Follow-up</option>
          </select>
        </label>
        <label>
          Review cycle
          <input placeholder="e.g. 6 years" value={form.reviewCycle} onChange={(e) => setForm({ ...form, reviewCycle: e.target.value })} />
        </label>
        <label>
          Next review due
          <input type="date" value={form.nextReviewDue} onChange={(e) => setForm({ ...form, nextReviewDue: e.target.value })} />
        </label>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Opening…' : 'Open review'}</button>
        </div>
      </form>
    </section>
  );
}

function UpdateReviewForm({ review, onCancel, onDone, onError }: FormProps & { review: SqlRow; onCancel: () => void }) {
  const [status, setStatus] = useState(String(review.Status));
  const [decision, setDecision] = useState(String(review.Decision ?? ''));
  const [submissionDate, setSubmissionDate] = useState(review.SubmissionDate ? day(review.SubmissionDate) : '');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await component5Api.updateReview(Number(review.ReviewID), {
        status,
        decision: decision || null,
        submissionDate: submissionDate || null,
      });
      onDone(result.message);
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel panel-accent">
      <h3>Update review #{review.ReviewID} · {review.ProgramName}</h3>
      <form className="form-grid" onSubmit={submit}>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>
          Decision
          <select value={decision} onChange={(e) => setDecision(e.target.value)}>
            <option value="">No decision yet</option>
            <option>Accredited</option>
            <option>Conditionally Accredited</option>
            <option>Not Accredited</option>
          </select>
        </label>
        <label>
          Submission date
          <input type="date" value={submissionDate} onChange={(e) => setSubmissionDate(e.target.value)} />
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </section>
  );
}
