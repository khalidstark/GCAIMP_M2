import { useState } from 'react';
import { component3Api } from '../../api/component3';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { bucketOf, deriveStatus } from '../../lib/proposalStatus';
import { useLoad } from '../../lib/useLoad';
import { ExpandableRow } from './ExpandableRow';
import { nextFilter } from '../../lib/listFilter';
import { KpiRow, type KpiItem } from './KpiRow';
import { PageHead } from './PageHead';
import { ProposalDetail } from './ProposalDetail';
import { ProposalForm } from './ProposalForm';
import { ReviseForm } from './ReviseForm';

export function MyProposalsView() {
  const list = useLoad(component3Api.myProposals, []);
  const [filter, setFilter] = useState<string>('all');
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [revision, setRevision] = useState(0);
  const [flashId, setFlashId] = useState<number | null>(null);

  const rows = (list.data ?? []).map((row) => ({
    row,
    status: deriveStatus({
      decision: row.LatestDecision,
      level: row.LatestDecisionLevel,
      decisionDate: row.LatestDecisionDate,
      submissionDate: row.SubmissionDate,
    }),
  }));

  const counts = { open: 0, returned: 0, decided: 0 };
  for (const { status } of rows) counts[bucketOf(status)] += 1;

  const items: KpiItem[] = [
    { key: 'open', label: 'In review', value: counts.open, icon: 'clock', tone: 'lav', hint: 'Waiting for a reviewer or dean' },
    { key: 'returned', label: 'Returned to you', value: counts.returned, icon: 'alert', tone: 'amber', hint: 'Needs your revision' },
    { key: 'decided', label: 'Decided', value: counts.decided, icon: 'check', tone: 'green', hint: 'Approved or rejected' },
  ];

  const visible = rows.filter(({ status }) => filter === 'all' || bucketOf(status) === filter);

  function refresh(proposalId?: number) {
    setRevision((value) => value + 1);
    list.reload();
    if (proposalId !== undefined) setFlashId(proposalId);
  }

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Curriculum · Modifications"
        title="My proposals"
        text="Propose a change to a curriculum, follow it through review, and revise it when it is returned."
        action={
          <button type="button" className="btn btn-primary" onClick={() => setComposing((value) => !value)}>
            {composing ? 'Close form' : 'New proposal'}
          </button>
        }
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {composing && (
        <ProposalForm
          className="panel-accent"
          onNotice={setNotice}
          onCancel={() => setComposing(false)}
          onDone={(proposalId, message) => {
            setComposing(false);
            setNotice({ kind: 'success', text: message });
            refresh(proposalId);
          }}
        />
      )}

      {list.error && <Notice notice={{ kind: 'error', problem: list.error }} onClose={() => undefined} />}

      <KpiRow
        items={items}
        total={rows.length}
        active={filter}
        onSelect={(key) => setFilter(nextFilter(filter, key))}
      />

      <section className="panel">
        <div className="panel-header">
          <h3>{filter === 'all' ? 'All my proposals' : items.find((i) => i.key === filter)?.label}</h3>
          <span className="row-count">{visible.length} of {rows.length}</span>
        </div>

        {list.loading && !list.data && <p className="muted">Loading your proposals…</p>}
        {!list.loading && rows.length === 0 && (
          <p className="empty">You have not submitted a proposal yet. Use “New proposal” to start one.</p>
        )}
        {rows.length > 0 && visible.length === 0 && (
          <p className="empty">No proposals in this group. Clear the filter to see all of them.</p>
        )}

        <div className="faculty-list">
          {visible.map(({ row, status }, index) => (
            <ExpandableRow
              key={row.ProposalID}
              index={index}
              kicker={`Proposal #${row.ProposalID} · ${row.CourseCode}`}
              title={row.Title}
              meta={`${row.ProgramName} · ${row.VersionLabel} ${row.AcademicYear} · Submitted ${formatDate(row.SubmissionDate)}`}
              trailing={<StatusChip label={status.label} tone={status.tone} />}
              flash={row.ProposalID === flashId}
            >
              <ProposalDetail
                proposalId={row.ProposalID}
                revision={revision}
                actions={({ status: current, latest, history }) =>
                  current.key === 'returned' ? (
                    <ReviseForm
                      proposal={history.proposal}
                      reviewerNote={latest?.Comments ?? null}
                      reviewerName={latest?.Approver ?? null}
                      onNotice={setNotice}
                      onDone={() => refresh(row.ProposalID)}
                    />
                  ) : null
                }
              />
            </ExpandableRow>
          ))}
        </div>
      </section>
    </div>
  );
}
