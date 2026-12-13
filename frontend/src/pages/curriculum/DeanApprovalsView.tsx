import { useState } from 'react';
import { component3Api } from '../../api/component3';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { useLoad } from '../../lib/useLoad';
import { DecisionForm } from './DecisionForm';
import { ExpandableRow } from './ExpandableRow';
import { nextFilter } from '../../lib/listFilter';
import { KpiRow, type KpiItem } from './KpiRow';
import { PageHead } from './PageHead';
import { ProposalDetail } from './ProposalDetail';

interface Props {
  onOpenInnovationApprovals?: () => void;
}

export function DeanApprovalsView({ onOpenInnovationApprovals }: Props) {
  const pending = useLoad(component3Api.facultyPendingApprovals, []);
  const [filter, setFilter] = useState<string>('all');
  const [notice, setNotice] = useState<NoticeState>(null);
  const [revision, setRevision] = useState(0);
  const [flashId, setFlashId] = useState<number | null>(null);

  const rows = pending.data ?? [];
  const proposalCount = rows.filter((r) => r.ItemType === 'Proposal').length;
  const initiativeCount = rows.length - proposalCount;

  const items: KpiItem[] = [
    { key: 'all', label: 'Waiting for you', value: rows.length, icon: 'clock', tone: 'lav', hint: 'Faculty items awaiting a decision' },
    { key: 'proposals', label: 'Proposals', value: proposalCount, icon: 'file', tone: 'amber', hint: 'Decide here' },
    { key: 'initiatives', label: 'Initiatives', value: initiativeCount, icon: 'bulb', tone: 'green', hint: 'Decided in Innovation' },
  ];

  const visible = rows.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'proposals') return r.ItemType === 'Proposal';
    return r.ItemType === 'Initiative';
  });

  function refresh(proposalId: number) {
    setRevision((value) => value + 1);
    pending.reload();
    setFlashId(proposalId);
  }

  return (
    <div className="page-stack">
      <PageHead
        title="Faculty approvals"
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {pending.error && <Notice notice={{ kind: 'error', problem: pending.error }} />}

      <KpiRow
        items={items}
        total={rows.length}
        active={filter}
        onSelect={(key) => setFilter(nextFilter(filter, key))}
      />

      <section className="panel">
        <div className="panel-header">
          <h3>{filter === 'all' ? 'Waiting for your decision' : items.find((i) => i.key === filter)?.label}</h3>
          <span className="row-count">{visible.length} of {rows.length}</span>
        </div>

        {pending.loading && !pending.data && <p className="muted">Loading faculty approvals…</p>}
        {!pending.loading && rows.length === 0 && <p className="empty">Nothing is waiting for your decision.</p>}

        <div className="faculty-list">
          {visible.map((item, index) => {
            const isProposal = item.ItemType === 'Proposal';
            const meta = `${item.Submitter} · Submitted ${formatDate(item.SubmissionDate)}`;

            if (!isProposal) {
              return (
                <ExpandableRow
                  key={`initiative-${item.ItemID}`}
                  index={index}
                  expandable={false}
                  kicker={`Initiative #${item.ItemID}`}
                  title={item.Title}
                  meta={meta}
                  trailing={
                    onOpenInnovationApprovals ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={onOpenInnovationApprovals}
                      >
                        Review in Innovation
                      </button>
                    ) : (
                      <StatusChip label="Decided in Innovation" tone="grey" />
                    )
                  }
                />
              );
            }

            return (
              <ExpandableRow
                key={`proposal-${item.ItemID}`}
                index={index}
                kicker={`Proposal #${item.ItemID}`}
                title={item.Title}
                meta={meta}
                trailing={<StatusChip label="Waiting for you" tone="lav" />}
                flash={item.ItemID === flashId}
              >
                <ProposalDetail
                  proposalId={item.ItemID}
                  revision={revision}
                  actions={() => (
                    <DecisionForm
                      options={['Approved', 'Returned', 'Rejected', 'Escalated']}
                      onNotice={setNotice}
                      onSubmit={async (decision, comments) => {
                        const result = await component3Api.decideOnProposal(item.ItemID, { decision, comments });
                        return result.message;
                      }}
                      onDone={() => refresh(item.ItemID)}
                    />
                  )}
                />
              </ExpandableRow>
            );
          })}
        </div>
      </section>
    </div>
  );
}
