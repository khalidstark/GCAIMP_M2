import { useMemo, useState, type FormEvent } from 'react';
import { component3Api } from '../../api/component3';
import { component4Api, type RegisterInitiativeBody } from '../../api/component4';
import { problemOf } from '../../api/component5';
import type { NoticeState } from '../../components/Notice';
import { INITIATIVE_LIMITS, todayIso, validateInitiative, type InitiativeDraft } from '../../lib/initiatives';
import { useLoad } from '../../lib/useLoad';

const EMPTY_DRAFT: InitiativeDraft = {
  semesterId: null,
  offering: '',
  title: '',
  description: '',
  motivation: '',
  targetStartSemesterId: null,
  deadline: '',
  assessmentId: null,
};

interface Props {
  className?: string;
  onNotice: (notice: NoticeState) => void;
  onCancel: () => void;
  onDone: (initiativeId: number | null, message: string) => void;
}

/** The "Register initiative" form (spec: Innovation Initiatives a). */
export function InitiativeForm({ className = '', onNotice, onCancel, onDone }: Props) {
  const semesters = useLoad(component4Api.semesters, []);
  const assessments = useLoad(component3Api.assessments, []);
  const [draft, setDraft] = useState<InitiativeDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);

  // Before the instructor picks a semester, preselect the current one.
  const currentSemester = semesters.data?.find((s) => s.IsCurrent === 1)?.SemesterID ?? null;
  const semesterId = draft.semesterId ?? currentSemester;

  // Reloads whenever the semester changes; waits until one is known.
  const offerings = useLoad(() => component4Api.myOfferings(semesterId ?? 0), [semesterId], semesterId !== null);

  const [courseCode = '', sectionId = ''] = draft.offering.split('|');
  const courseAssessments = useMemo(
    () => (assessments.data ?? []).filter((a) => a.CourseCode === courseCode),
    [assessments.data, courseCode],
  );

  function update<K extends keyof InitiativeDraft>(key: K, value: InitiativeDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const filled = { ...draft, semesterId };

    const problem = validateInitiative(filled);
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    const body: RegisterInitiativeBody = {
      title: filled.title.trim(),
      description: filled.description.trim() || null,
      motivation: filled.motivation.trim() || null,
      courseCode,
      semesterID: filled.semesterId ?? 0,
      sectionID: sectionId,
      targetStartSemesterID: filled.targetStartSemesterId ?? 0,
      implementationDeadline: filled.deadline || null,
      assessmentID: filled.assessmentId,
    };

    setBusy(true);
    try {
      const result = await component4Api.registerInitiative(body);
      onDone(result.initiativeId, result.message);
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  const loadError = semesters.error ?? assessments.error;
  if (loadError) {
    return <p className="error-text">{loadError.message} {loadError.reason} {loadError.steps}</p>;
  }
  if (!semesters.data || !assessments.data) {
    return <p className="muted">Loading semesters and assessments…</p>;
  }

  const noOfferings = offerings.data !== null && offerings.data.length === 0;

  return (
    <section className={`panel ${className}`.trim()}>
      <div className="panel-header">
        <div>
          <p className="eyebrow">New initiative</p>
          <h3>Register an innovation initiative</h3>
        </div>
      </div>

      <form className="form-grid" onSubmit={submit}>
        <label>
          Semester
          <select
            value={semesterId ?? ''}
            onChange={(e) =>
              setDraft((current) => ({
                ...current,
                semesterId: e.target.value ? Number(e.target.value) : null,
                offering: '',
                assessmentId: null,
              }))
            }
          >
            <option value="">Choose a semester…</option>
            {semesters.data.map((s) => (
              <option key={s.SemesterID} value={s.SemesterID}>
                {s.Label}{s.IsCurrent === 1 ? ' (current)' : ''}
              </option>
            ))}
          </select>
        </label>

        <label>
          Course offering
          <select
            value={draft.offering}
            onChange={(e) => setDraft((current) => ({ ...current, offering: e.target.value, assessmentId: null }))}
            disabled={semesterId === null || !offerings.data || noOfferings}
          >
            <option value="">
              {semesterId === null
                ? 'Choose a semester first'
                : offerings.loading
                  ? 'Loading your offerings…'
                  : noOfferings
                    ? 'You teach no offerings in this semester'
                    : 'Choose an offering…'}
            </option>
            {offerings.data?.map((o) => (
              <option key={`${o.CourseCode}|${o.SectionID}`} value={`${o.CourseCode}|${o.SectionID}`}>
                {o.CourseCode} · {o.CourseTitle} · Section {o.SectionID}
              </option>
            ))}
          </select>
        </label>

        <label>
          Target start semester
          <select
            value={draft.targetStartSemesterId ?? ''}
            onChange={(e) => update('targetStartSemesterId', e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Choose a semester…</option>
            {semesters.data.map((s) => (
              <option key={s.SemesterID} value={s.SemesterID}>{s.Label}</option>
            ))}
          </select>
        </label>

        <label>
          Implementation deadline (optional)
          <input type="date" min={todayIso()} value={draft.deadline} onChange={(e) => update('deadline', e.target.value)} />
        </label>

        <label>
          Linked assessment (optional)
          <select
            value={draft.assessmentId ?? ''}
            onChange={(e) => update('assessmentId', e.target.value ? Number(e.target.value) : null)}
            disabled={courseCode === ''}
          >
            <option value="">{courseCode === '' ? 'Choose an offering first' : 'No linked assessment'}</option>
            {courseAssessments.map((a) => (
              <option key={a.AssessmentID} value={a.AssessmentID}>
                #{a.AssessmentID} · {a.ILOCode} · {a.Instrument} ({a.Semester})
              </option>
            ))}
          </select>
        </label>

        <label className="span-all">
          Title
          <input
            maxLength={INITIATIVE_LIMITS.title}
            value={draft.title}
            placeholder="e.g. AI tutor for Database I labs"
            onChange={(e) => update('title', e.target.value)}
          />
          <span className="counter">{draft.title.length}/{INITIATIVE_LIMITS.title}</span>
        </label>

        <label>
          Description (optional)
          <textarea
            rows={3}
            maxLength={INITIATIVE_LIMITS.description}
            value={draft.description}
            placeholder="What will change in the course?"
            onChange={(e) => update('description', e.target.value)}
          />
          <span className="counter">{draft.description.length}/{INITIATIVE_LIMITS.description}</span>
        </label>

        <label>
          Motivation (optional)
          <textarea
            rows={3}
            maxLength={INITIATIVE_LIMITS.motivation}
            value={draft.motivation}
            placeholder="Why is it needed?"
            onChange={(e) => update('motivation', e.target.value)}
          />
          <span className="counter">{draft.motivation.length}/{INITIATIVE_LIMITS.motivation}</span>
        </label>

        <div className="form-actions span-all">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Registering…' : 'Register initiative'}
          </button>
        </div>
      </form>
    </section>
  );
}
