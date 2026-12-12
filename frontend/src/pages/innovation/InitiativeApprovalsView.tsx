import { useState } from 'react';
import { component4Api } from '../../api/component4';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { useLoad } from '../../lib/useLoad';
import { ExpandableRow } from '../curriculum/ExpandableRow';
import { PageHead } from '../curriculum/PageHead';
import { InitiativeDecisionForm } from './InitiativeDecisionForm';
import { InitiativeDetail } from './InitiativeDetail';

/**
 * The dean's "Initiative approvals" tab (spec: Initiatives f): the faculty's initiatives that wait
 * for a decision. Opening one shows its details, milestones and evidence, then the decision form.
 */
export function InitiativeApprovalsView() {
  const list = useLoad(component4Api.pendingInitiatives, []);
  const [notice, setNotice] = useState<NoticeState>(null);

  const rows = list.data ?? [];

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Innovation · Approvals"
        title="Initiative approvals"
        text="Initiatives from your faculty waiting for your decision. Approve, reject or return them, or escalate them to University Management."
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {list.error && <Notice notice={{ kind: 'error', problem: list.error }} onClose={() => undefined} />}

      <section className="panel">
        <div className="panel-header">
          <h3>Waiting for you</h3>
          <span className="row-count">{rows.length} {rows.length === 1 ? 'initiative' : 'initiatives'}</span>
        </div>

        {list.loading && !list.data && <p className="muted">Loading pending initiatives…</p>}
        {list.data && rows.length === 0 && <p className="empty">No initiatives are waiting for your decision.</p>}

        <div className="faculty-list">
          {rows.map((row, index) => (
            <ExpandableRow
              key={row.InitiativeID}
              index={index}
              kicker={`Initiative #${row.InitiativeID} · ${row.CourseCode}`}
              title={row.Title}
              meta={[
                `${row.Submitter} · Registered ${formatDate(row.RegistrationDate)}`,
                `${row.CourseTitle}, section ${row.SectionID}, ${row.Semester}`,
                `${Math.round(Number(row.CompletionPct ?? 0))}% of milestones done`,
              ].join(' · ')}
              trailing={<StatusChip label="Waiting for you" tone="lav" />}
            >
              <InitiativeDetail initiativeId={row.InitiativeID} />
              <div className="cur-detail-grid">
                <div className="cur-detail-actions">
                  <InitiativeDecisionForm
                    initiativeId={row.InitiativeID}
                    onNotice={setNotice}
                    onDecided={(message) => {
                      // A decided initiative is no longer pending, so it leaves the list.
                      setNotice({ kind: 'success', text: message });
                      list.reload();
                    }}
                  />
                </div>
              </div>
            </ExpandableRow>
          ))}
        </div>
      </section>
    </div>
  );
}
