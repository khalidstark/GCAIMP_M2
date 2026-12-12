import { useState } from 'react';
import { component4Api } from '../../api/component4';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { initiativeTone } from '../../lib/initiatives';
import { useLoad } from '../../lib/useLoad';
import { ExpandableRow } from '../curriculum/ExpandableRow';
import { PageHead } from '../curriculum/PageHead';
import { InitiativeDetail } from './InitiativeDetail';
import { InitiativeForm } from './InitiativeForm';

/**
 * The instructor's "My initiatives" tab: the list, the registration form (spec: Initiatives a), and
 * each row opening into its milestones and progress (spec: Initiatives b, e).
 */
export function MyInitiativesView() {
  const list = useLoad(component4Api.myInitiatives, []);
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [flashId, setFlashId] = useState<number | null>(null);

  const rows = list.data ?? [];

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Innovation · Initiatives"
        title="My initiatives"
        text="Register an innovation initiative for one of your course offerings and follow its progress."
        action={
          <button type="button" className="btn btn-primary" onClick={() => setComposing((value) => !value)}>
            {composing ? 'Close form' : 'Register initiative'}
          </button>
        }
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {composing && (
        <InitiativeForm
          className="panel-accent"
          onNotice={setNotice}
          onCancel={() => setComposing(false)}
          onDone={(initiativeId, message) => {
            setComposing(false);
            setNotice({ kind: 'success', text: message });
            setFlashId(initiativeId);
            list.reload();
          }}
        />
      )}

      {list.error && <Notice notice={{ kind: 'error', problem: list.error }} onClose={() => undefined} />}

      <section className="panel">
        <div className="panel-header">
          <h3>All my initiatives</h3>
          <span className="row-count">{rows.length} {rows.length === 1 ? 'initiative' : 'initiatives'}</span>
        </div>

        {list.loading && !list.data && <p className="muted">Loading your initiatives…</p>}
        {list.data && rows.length === 0 && (
          <p className="empty">You have no initiatives yet. Use “Register initiative” to start one.</p>
        )}

        <div className="faculty-list">
          {rows.map((row, index) => (
            <ExpandableRow
              key={row.InitiativeID}
              index={index}
              kicker={`Initiative #${row.InitiativeID} · ${row.CourseCode} · ${row.MyRoles}`}
              title={row.Title}
              meta={[
                `${row.CourseTitle}, section ${row.SectionID}, ${row.Semester}`,
                `${Math.round(Number(row.CompletionPct ?? 0))}% of milestones done`,
                row.ImplementationDeadline ? `Deadline ${formatDate(row.ImplementationDeadline)}` : 'No deadline',
              ].join(' · ')}
              trailing={<StatusChip label={row.Status} tone={initiativeTone(row.Status)} />}
              flash={row.InitiativeID === flashId}
            >
              <InitiativeDetail initiativeId={row.InitiativeID} onChanged={list.reload} />
            </ExpandableRow>
          ))}
        </div>
      </section>
    </div>
  );
}
