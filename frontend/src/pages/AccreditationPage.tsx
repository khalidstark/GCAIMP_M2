import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { component5Api, problemOf } from '../api/component5';
import { Notice, type NoticeState } from '../components/Notice';
import type { SqlRow } from '../types/gcaimp';

const STATUSES = ['Open', 'In Progress', 'Submitted', 'Closed'];

function day(value: unknown) {
  return value ? String(value).slice(0, 10) : '—';
}

export function AccreditationPage() {
  const [programs, setPrograms] = useState<SqlRow[]>([]);
  const [reviews, setReviews] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [editing, setEditing] = useState<SqlRow | null>(null);
  const [flashId, setFlashId] = useState<number | null>(null);

  const loadReviews = useCallback(() => {
    component5Api.reviews().then(setReviews).catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
  }, []);

  useEffect(() => {
    component5Api.programs().then(setPrograms).catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
    loadReviews();
  }, [loadReviews]);

  function done(text: string) {
    setNotice({ kind: 'success', text });
    setFlashId(editing ? Number(editing.ReviewID) : null);
    setEditing(null);
    loadReviews();
  }

  return (
    <div className="page-stack">
      <h2 className="sr-only">Accreditation reviews</h2>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <OpenReviewForm programs={programs} onDone={done} onError={(problem) => setNotice({ kind: 'error', problem })} />

      {editing && (
        <UpdateReviewForm
          key={String(editing.ReviewID)}
          review={editing}
          onCancel={() => setEditing(null)}
          onDone={done}
          onError={(problem) => setNotice({ kind: 'error', problem })}
        />
      )}

      <section className="panel">
        <div className="panel-header">
          <h3>All reviews</h3>
          <span className="row-count">{reviews.length} reviews</span>
        </div>
        {reviews.length === 0 ? (
          <p className="empty">No accreditation reviews yet. Open the first one above.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Program</th>
                  <th>Body</th>
                  <th>Type / cycle</th>
                  <th>Status</th>
                  <th>Decision</th>
                  <th>Submitted</th>
                  <th>Next due</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((r) => (
                  <tr key={String(r.ReviewID)} className={Number(r.ReviewID) === flashId ? 'flash' : ''}>
                    <td>{r.ReviewID}</td>
                    <td>{r.ProgramName}</td>
                    <td>{r.AccreditingBody}</td>
                    <td>{[r.ReviewType, r.ReviewCycle].filter(Boolean).join(' · ') || '—'}</td>
                    <td><span className={`status status-${String(r.Status).toLowerCase().replace(' ', '-')}`}>{r.Status}</span></td>
                    <td>{r.Decision ?? '—'}</td>
                    <td>{day(r.SubmissionDate)}</td>
                    <td>{day(r.NextReviewDue)}</td>
                    <td><button type="button" className="btn btn-ghost" onClick={() => setEditing(r)}>Update</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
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
