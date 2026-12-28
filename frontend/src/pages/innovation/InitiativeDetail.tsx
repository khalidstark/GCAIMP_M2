import { useState, type CSSProperties, type ReactNode } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { evidenceHref, initiativeTone, milestoneChip } from '../../lib/initiatives';
import { useLoad } from '../../lib/useLoad';
import { ApprovalPanel } from './ApprovalPanel';
import { EvidenceForm } from './EvidenceForm';
import { MilestoneForm } from './MilestoneForm';

interface Props {
  initiativeId: number;
  /** Bumped by a parent after recording a decision, so the detail reloads cleanly. */
  revision?: number;
  /** Optional decision panel rendered alongside read-only details (e.g. EscalationsView). */
  actions?: () => ReactNode;
  /** Called after anything changes, so the list can refresh its "% done" and status. */
  onChanged?: () => void;
}

/**
 * The opened view of one initiative: a sheet with its facts and one ring per milestone, then the
 * evidence list, and the approval panel (spec: Initiatives b, c, d and e). Team instructors also
 * get "Mark complete", "Add milestone", "Add evidence" and "Request dean approval".
 */
export function InitiativeDetail({ initiativeId, revision = 0, actions, onChanged }: Props) {
  const detail = useLoad(() => component4Api.initiative(initiativeId), [initiativeId, revision]);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [completing, setCompleting] = useState<number | null>(null);

  function changed(message: string) {
    setNotice({ kind: 'success', text: message });
    detail.reload();
    onChanged?.();
  }

  async function complete(seqNo: number) {
    setCompleting(seqNo);
    try {
      const result = await component4Api.completeMilestone(initiativeId, seqNo);
      changed(result.message);
    } catch (err) {
      setNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setCompleting(null);
    }
  }

  if (detail.error) {
    return <Notice notice={{ kind: 'error', problem: detail.error }} />;
  }
  if (!detail.data) {
    return <p className="muted">Loading the initiative…</p>;
  }

  const { initiative, milestones, evidence, latestDecision, completionPct, canEdit } = detail.data;
  const pct = Math.round(Number(completionPct));
  const done = milestones.filter((m) => m.Status === 'Completed').length;

  const next = milestones.findIndex((m) => m.Status !== 'Completed');

  return (
    <div className={actions ? 'sheet-area with-side' : 'sheet-area'}>
      <div className="gx">
        <article className="paper">
          <header className="sheet-head">
            <div>
              <h2>{initiative.CourseCode} {initiative.CourseTitle}, section {initiative.SectionID}</h2>
              <p className="by">
                Sent by {initiative.SubmitterName}, {initiative.FacultyName}. Starts {initiative.TargetStartSemester}
                {initiative.ImplementationDeadline && `, finish by ${formatDate(initiative.ImplementationDeadline)}`}.
                {initiative.AssessmentID && ` Based on assessment #${initiative.AssessmentID}.`}
              </p>
            </div>
            <StatusChip label={initiative.Status} tone={initiativeTone(initiative.Status)} />
          </header>
          <p className="why">{initiative.Description || 'Not described'}</p>
          {initiative.Motivation && initiative.Motivation !== initiative.Description && <p className="why">{initiative.Motivation}</p>}

          <div
            className="sheet-progress"
            role="progressbar"
            aria-label="Milestones completed"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="by">
            {milestones.length === 0 ? 'No milestones yet.' : `${pct}% · ${done} of ${milestones.length} milestones completed`}
          </p>

          {milestones.length > 0 && (
            <div className="holes" role="table" aria-label="Milestones" style={{ '--k': Math.min(4, milestones.length) } as CSSProperties}>
              {milestones.map((m, index) => {
                const finished = m.Status === 'Completed';
                const chip = milestoneChip(m);
                const look = ['ms', finished && 'done', index === next && 'next', !finished && m.IsOverdue === 'Yes' && 'late'].filter(Boolean).join(' ');
                return (
                  <div key={m.SeqNo} className={look} role="row">
                    <span className="ring" role="cell">
                      {m.SeqNo}
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                    </span>
                    <div role="cell">
                      <span>{m.Title}</span>
                      <small>{finished ? `Done ${formatDate(m.CompletionDate)}` : `Due ${formatDate(m.DueDate)}`}</small>
                      <small>{chip.label}</small>
                    </div>
                    {canEdit && !finished && (
                      <span role="cell">
                        <button type="button" className="btn btn-ghost sm" disabled={completing !== null} onClick={() => complete(m.SeqNo)}>
                          {completing === m.SeqNo ? 'Saving…' : 'Mark complete'}
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </div>

      {actions && <div className="sheet-side">{actions()}</div>}

      <div className="sheet-more">
        <Notice notice={notice} onClose={() => setNotice(null)} />

        <ApprovalPanel
          initiative={initiative}
          latestDecision={latestDecision}
          canEdit={canEdit}
          onNotice={setNotice}
          onRequested={changed}
        />

        {canEdit && <MilestoneForm initiativeId={initiativeId} onNotice={setNotice} onAdded={changed} />}

        <h4>Evidence</h4>
        {evidence.length === 0 ? (
          <p className="empty">
            {canEdit ? 'No evidence yet. Upload a file or paste a link below.' : 'No evidence has been uploaded yet.'}
          </p>
        ) : (
          <ul className="audit-list" aria-label="Evidence">
            {evidence.map((e) => {
              const href = evidenceHref(e.FilePathOrURL);
              return (
                <li key={e.EvidenceID}>
                  <span>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">{e.Title}</a>
                    ) : (
                      e.Title
                    )}
                    {e.ArtifactType && ` · ${e.ArtifactType}`}
                  </span>
                  <small>
                    {e.MilestoneSeqNo ? `Milestone #${e.MilestoneSeqNo} · ${e.MilestoneTitle}` : 'Whole initiative'}
                    {' · '}Uploaded {formatDate(e.UploadDate)}
                  </small>
                </li>
              );
            })}
          </ul>
        )}

        {canEdit && (
          <EvidenceForm initiativeId={initiativeId} milestones={milestones} onNotice={setNotice} onUploaded={changed} />
        )}

      </div>
    </div>
  );
}
