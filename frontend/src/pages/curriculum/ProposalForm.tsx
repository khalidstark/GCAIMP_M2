import { useMemo, useState, type FormEvent } from 'react';
import { component3Api, type SubmitProposalBody } from '../../api/component3';
import { problemOf } from '../../api/component5';
import { Notice, type NoticeState } from '../../components/Notice';
import { LIMITS, validateProposal, type ProposalDraft } from '../../lib/validation';
import { useLoad } from '../../lib/useLoad';

const MODIFICATION_TYPES = ['Add Course', 'Retire Course', 'Change Placement', 'Revise ILOs'];

const EMPTY_DRAFT: ProposalDraft = {
  courseCode: '',
  programId: null,
  versionLabel: '',
  academicYear: '',
  modificationType: '',
  title: '',
  rationale: '',
  currentStateSummary: '',
  proposedStateSummary: '',
  assessmentId: null,
};

interface Props {
  className?: string;
  onNotice: (notice: NoticeState) => void;
  onCancel: () => void;
  onDone: (proposalId: number, message: string) => void;
}

export function ProposalForm({ className = '', onNotice, onCancel, onDone }: Props) {
  const courses = useLoad(component3Api.courses, []);
  const programs = useLoad(component3Api.programs, []);
  const versions = useLoad(() => component3Api.versions(), []);
  const assessments = useLoad(component3Api.assessments, []);

  const [draft, setDraft] = useState<ProposalDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);

  const programVersions = useMemo(
    () => (versions.data ?? []).filter((v) => v.ProgramID === draft.programId),
    [versions.data, draft.programId],
  );

  const courseAssessments = useMemo(
    () => (assessments.data ?? []).filter((a) => a.CourseCode === draft.courseCode),
    [assessments.data, draft.courseCode],
  );

  const ready = courses.data && programs.data && versions.data && assessments.data;
  const loadError = courses.error ?? programs.error ?? versions.error ?? assessments.error;

  function update<K extends keyof ProposalDraft>(key: K, value: ProposalDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function chooseVersion(key: string) {
    const [versionLabel = '', academicYear = ''] = key.split('|');
    setDraft((current) => ({ ...current, versionLabel, academicYear }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();

    const problem = validateProposal(draft);
    if (problem) {
      onNotice({ kind: 'error', problem });
      return;
    }

    const body: SubmitProposalBody = {
      title: draft.title.trim(),
      rationale: draft.rationale.trim(),
      modificationType: draft.modificationType,
      currentStateSummary: draft.currentStateSummary.trim() || null,
      proposedStateSummary: draft.proposedStateSummary.trim() || null,
      courseCode: draft.courseCode,
      programID: draft.programId ?? 0,
      versionLabel: draft.versionLabel,
      academicYear: draft.academicYear,
      assessmentID: draft.assessmentId,
    };

    setBusy(true);
    try {
      const result = await component3Api.submitProposal(body);
      onDone(result.proposalId, result.message);
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return <Notice notice={{ kind: 'error', problem: loadError }} onClose={() => undefined} />;
  }
  if (!ready) {
    return <p className="muted">Loading the course, program and version lists…</p>;
  }

  return (
    <section className={`panel ${className}`.trim()}>
      <div className="panel-header">
        <div>
          <h3>New proposal</h3>
        </div>
      </div>

      <form className="form-grid" onSubmit={submit}>
        <label>
          Course
          <select
            value={draft.courseCode}
            onChange={(e) => {
              setDraft((current) => ({
                ...current,
                courseCode: e.target.value,
                assessmentId: null,
              }));
            }}
          >
            <option value="">Choose a course…</option>
            {courses.data?.map((c) => (
              <option key={c.CourseCode} value={c.CourseCode}>{c.CourseCode} · {c.Title}</option>
            ))}
          </select>
        </label>

        <label>
          Program
          <select
            value={draft.programId ?? ''}
            onChange={(e) => {
              setDraft((current) => ({
                ...current,
                programId: e.target.value ? Number(e.target.value) : null,
                versionLabel: '',
                academicYear: '',
              }));
            }}
          >
            <option value="">Choose a program…</option>
            {programs.data?.map((p) => (
              <option key={p.ProgramID} value={p.ProgramID}>{p.Name}</option>
            ))}
          </select>
        </label>

        <label>
          Curriculum version
          <select
            value={draft.versionLabel ? `${draft.versionLabel}|${draft.academicYear}` : ''}
            onChange={(e) => chooseVersion(e.target.value)}
            disabled={draft.programId === null}
          >
            <option value="">{draft.programId === null ? 'Choose a program first' : 'Choose a version…'}</option>
            {programVersions.map((v) => (
              <option key={`${v.VersionLabel}|${v.AcademicYear}`} value={`${v.VersionLabel}|${v.AcademicYear}`}>
                {v.VersionLabel} · {v.AcademicYear} ({v.Status})
              </option>
            ))}
          </select>
        </label>

        <label>
          Modification type
          <select value={draft.modificationType} onChange={(e) => update('modificationType', e.target.value)}>
            <option value="">Choose a type…</option>
            {MODIFICATION_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>

        <label>
          Linked assessment (optional)
          <select
            value={draft.assessmentId ?? ''}
            onChange={(e) => update('assessmentId', e.target.value ? Number(e.target.value) : null)}
            disabled={draft.courseCode === ''}
          >
            <option value="">{draft.courseCode === '' ? 'Choose a course first' : 'No linked assessment'}</option>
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
            maxLength={LIMITS.title}
            value={draft.title}
            placeholder="e.g. Add Machine Learning as a core course"
            onChange={(e) => update('title', e.target.value)}
          />
          <span className="counter">{draft.title.length}/{LIMITS.title}</span>
        </label>

        <label className="span-all">
          Rationale
          <textarea
            rows={3}
            maxLength={LIMITS.rationale}
            value={draft.rationale}
            placeholder="Why is this change needed?"
            onChange={(e) => update('rationale', e.target.value)}
          />
          <span className="counter">{draft.rationale.length}/{LIMITS.rationale}</span>
        </label>

        <label>
          Current state (optional)
          <textarea
            rows={2}
            maxLength={LIMITS.summary}
            value={draft.currentStateSummary}
            onChange={(e) => update('currentStateSummary', e.target.value)}
          />
          <span className="counter">{draft.currentStateSummary.length}/{LIMITS.summary}</span>
        </label>

        <label>
          Proposed state (optional)
          <textarea
            rows={2}
            maxLength={LIMITS.summary}
            value={draft.proposedStateSummary}
            onChange={(e) => update('proposedStateSummary', e.target.value)}
          />
          <span className="counter">{draft.proposedStateSummary.length}/{LIMITS.summary}</span>
        </label>

        <div className="form-actions span-all">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Submitting…' : 'Submit proposal'}
          </button>
        </div>
      </form>
    </section>
  );
}
