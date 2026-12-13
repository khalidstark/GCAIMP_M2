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
 * The opened view of one initiative: its facts, a progress bar, the milestone table and the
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

  return (
    <div className="cur-detail-grid">
      <div className="cur-detail-main">
        <h4>Description</h4>
        <p className="cur-rationale">{initiative.Description || 'Not described'}</p>

        <h4>Motivation</h4>
        <p className="cur-rationale">{initiative.Motivation || 'Not given'}</p>

        <dl className="cur-facts">
          <div><dt>Course offering</dt><dd>{initiative.CourseCode} · {initiative.CourseTitle} · Section {initiative.SectionID}</dd></div>
          <div><dt>Offering semester</dt><dd>{initiative.Semester}</dd></div>
          <div><dt>Target start</dt><dd>{initiative.TargetStartSemester}</dd></div>
          <div><dt>Deadline</dt><dd>{initiative.ImplementationDeadline ? formatDate(initiative.ImplementationDeadline) : 'None'}</dd></div>
          <div><dt>Faculty</dt><dd>{initiative.FacultyName}</dd></div>
          <div><dt>Submitted by</dt><dd>{initiative.SubmitterName} · {formatDate(initiative.RegistrationDate)}</dd></div>
          <div><dt>Linked assessment</dt><dd>{initiative.AssessmentID ? `#${initiative.AssessmentID}` : 'None'}</dd></div>
        </dl>
      </div>

      <div className="cur-detail-side">
        <div className="cur-status-line">
          <span className="muted small">Status</span>
          <StatusChip label={initiative.Status} tone={initiativeTone(initiative.Status)} />
        </div>

        <h4>Progress</h4>
        <div
          className="tool-bar"
          role="progressbar"
          aria-label="Milestones completed"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ '--w': `${pct}%`, '--i': 0 } as CSSProperties} />
        </div>
        <p className="muted small">
          {milestones.length === 0
            ? 'No milestones yet.'
            : `${pct}% · ${done} of ${milestones.length} milestones completed`}
        </p>

        <ApprovalPanel
          initiative={initiative}
          latestDecision={latestDecision}
          canEdit={canEdit}
          onNotice={setNotice}
          onRequested={changed}
        />
      </div>

      <div className="cur-detail-actions">
        <Notice notice={notice} onClose={() => setNotice(null)} />

        <h4>Milestones</h4>
        {milestones.length === 0 ? (
          <p className="empty">
            {canEdit ? 'No milestones yet. Add the first one below.' : 'No milestones have been added yet.'}
          </p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Milestone</th>
                  <th>Due</th>
                  <th>Completed</th>
                  <th>Status</th>
                  {canEdit && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {milestones.map((m) => {
                  const chip = milestoneChip(m);
                  return (
                    <tr key={m.SeqNo}>
                      <td>{m.SeqNo}</td>
                      <td>{m.Title}</td>
                      <td>{formatDate(m.DueDate)}</td>
                      <td>{formatDate(m.CompletionDate)}</td>
                      <td><StatusChip label={chip.label} tone={chip.tone} /></td>
                      {canEdit && (
                        <td>
                          {m.Status !== 'Completed' && (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              disabled={completing !== null}
                              onClick={() => complete(m.SeqNo)}
                            >
                              {completing === m.SeqNo ? 'Saving…' : 'Mark complete'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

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

        {actions && <div className="cur-detail-decision">{actions()}</div>}
      </div>
    </div>
  );
}
