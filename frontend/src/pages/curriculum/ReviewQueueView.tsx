import { useState } from 'react';
import { component3Api } from '../../api/component3';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { deriveStatus } from '../../lib/proposalStatus';
import { useLoad } from '../../lib/useLoad';
import { DecisionForm } from './DecisionForm';
import { ExpandableRow } from './ExpandableRow';
import { nextFilter } from '../../lib/listFilter';
import { KpiRow, type KpiItem } from './KpiRow';
import { PageHead } from './PageHead';
import { ProposalDetail } from './ProposalDetail';

export function ReviewQueueView() {
  const programs = useLoad(component3Api.programs, []);
  const [chosen, setChosen] = useState<number | null>(null);
  const programId = chosen ?? programs.data?.[0]?.ProgramID ?? null;

  const queue = useLoad(
    () => component3Api.pendingProposals(programId ?? 0),
    [programId],
    programId !== null,
  );

  const [filter, setFilter] = useState<string>('all');
  const [notice, setNotice] = useState<NoticeState>(null);
  const [revision, setRevision] = useState(0);
  const [flashId, setFlashId] = useState<number | null>(null);

  const rows = (queue.data ?? []).map((row) => ({
    row,
    status: deriveStatus({ decision: row.LatestDecision, level: row.LatestDecisionLevel }),
  }));

  const counts = {
    awaiting: rows.filter(({ row }) => row.LatestDecision === null).length,
    reviewed: rows.filter(({ row }) => row.LatestDecision === 'Approved').length,
    returned: rows.filter(({ row }) => row.LatestDecision === 'Returned').length,
  };

  const items: KpiItem[] = [
    { key: 'awaiting', label: 'Awaiting your review', value: counts.awaiting, icon: 'clock', tone: 'lav', hint: 'No reviewer decision yet' },
    { key: 'reviewed', label: 'Reviewed, awaiting Dean', value: counts.reviewed, icon: 'check', tone: 'green', hint: 'Approved at reviewer level' },
    { key: 'returned', label: 'Returned', value: counts.returned, icon: 'undo', tone: 'amber', hint: 'Sent back to the instructor' },
  ];

  const visible = rows.filter(({ row }) => {
    if (filter === 'all') return true;
    if (filter === 'awaiting') return row.LatestDecision === null;
    if (filter === 'reviewed') return row.LatestDecision === 'Approved';
    return row.LatestDecision === 'Returned';
  });

  const programName = programs.data?.find((p) => p.ProgramID === programId)?.Name ?? 'this program';
  const loadError = programs.error ?? queue.error;

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Curriculum · Review"
        title="Review queue"
        text={`Proposals for ${programName} that have not been decided at the Dean level yet.`}
        action={
          programs.data && programs.data.length > 0 ? (
            <label className="pill-select">
              <span className="muted small">Program</span>
              <select
                value={programId ?? ''}
                onChange={(e) => setChosen(Number(e.target.value))}
                aria-label="Program"
              >
                {programs.data.map((p) => (
                  <option key={p.ProgramID} value={p.ProgramID}>{p.Name}</option>
                ))}
              </select>
            </label>
          ) : null
        }
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {loadError && <Notice notice={{ kind: 'error', problem: loadError }} onClose={() => undefined} />}

      <KpiRow items={items} total={rows.length} active={filter} onSelect={(key) => setFilter(nextFilter(filter, key))} />

      <section className="panel">
        <div className="panel-header">
          <h3>{filter === 'all' ? 'Pending proposals' : items.find((i) => i.key === filter)?.label}</h3>
          <span className="row-count">{visible.length} of {rows.length}</span>
        </div>

        {programs.data?.length === 0 && <p className="empty">No programs exist yet.</p>}
        {queue.loading && !queue.data && <p className="muted">Loading the queue…</p>}
        {programId !== null && !queue.loading && rows.length === 0 && (
          <p className="empty">Nothing is waiting for review in this program.</p>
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
              meta={`${row.Proposer} · ${row.ModificationType} · ${row.VersionLabel} ${row.AcademicYear} · Submitted ${formatDate(row.SubmissionDate)}`}
              trailing={<StatusChip label={status.label} tone={status.tone} />}
              flash={row.ProposalID === flashId}
            >
              <ProposalDetail
                proposalId={row.ProposalID}
                revision={revision}
                actions={() => (
                  <DecisionForm
                    options={['Approved', 'Returned', 'Rejected']}
                    onNotice={setNotice}
                    onSubmit={async (decision, comments) => {
                      const result = await component3Api.reviewProposal(row.ProposalID, { decision, comments });
                      return result.message;
                    }}
                    onDone={() => {
                      setRevision((value) => value + 1);
                      queue.reload();
                      setFlashId(row.ProposalID);
                    }}
                  />
                )}
              />
            </ExpandableRow>
          ))}
        </div>
      </section>
    </div>
  );
}
