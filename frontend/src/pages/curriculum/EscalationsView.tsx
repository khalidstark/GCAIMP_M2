import { useState } from 'react';
import { component3Api } from '../../api/component3';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { nextFilter } from '../../lib/listFilter';
import { useLoad } from '../../lib/useLoad';
import { DecisionForm } from './DecisionForm';
import { ExpandableRow } from './ExpandableRow';
import { KpiRow, type KpiItem } from './KpiRow';
import { PageHead } from './PageHead';
import { ProposalDetail } from './ProposalDetail';

export function EscalationsView() {
  const escalated = useLoad(component3Api.escalated, []);
  const [filter, setFilter] = useState<string>('all');
  const [notice, setNotice] = useState<NoticeState>(null);
  const [revision, setRevision] = useState(0);
  const [flashId, setFlashId] = useState<number | null>(null);

  const rows = escalated.data ?? [];
  const proposalCount = rows.filter((r) => r.ItemType === 'Proposal').length;
  const initiativeCount = rows.length - proposalCount;

  const items: KpiItem[] = [
    { key: 'all', label: 'Escalated to you', value: rows.length, icon: 'alert', tone: 'red', hint: 'Need a university decision' },
    { key: 'proposals', label: 'Proposals', value: proposalCount, icon: 'file', tone: 'lav', hint: 'With full approval history' },
    { key: 'initiatives', label: 'Initiatives', value: initiativeCount, icon: 'bulb', tone: 'amber', hint: 'Decided here, detailed in Innovation' },
  ];

  const visible = rows.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'proposals') return r.ItemType === 'Proposal';
    return r.ItemType === 'Initiative';
  });

  function refresh(itemId: number) {
    setRevision((value) => value + 1);
    escalated.reload();
    setFlashId(itemId);
  }

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Curriculum · Escalations"
        title="Escalated to University"
        text="Items a dean could not decide. Record the university-level decision here."
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {escalated.error && <Notice notice={{ kind: 'error', problem: escalated.error }} onClose={() => undefined} />}

      <KpiRow items={items} total={rows.length} active={filter} onSelect={(key) => setFilter(nextFilter(filter, key))} />

      <section className="panel">
        <div className="panel-header">
          <h3>{filter === 'all' ? 'Waiting for a university decision' : items.find((i) => i.key === filter)?.label}</h3>
          <span className="row-count">{visible.length} of {rows.length}</span>
        </div>

        {escalated.loading && !escalated.data && <p className="muted">Loading escalations…</p>}
        {!escalated.loading && rows.length === 0 && <p className="empty">Nothing has been escalated to the university.</p>}

        <div className="faculty-list">
          {visible.map((item, index) => {
            const meta = `${item.Faculty} · Escalated ${formatDate(item.EscalationDate)}`;
            const decide = (itemType: 'Proposal' | 'Initiative') => (
              <DecisionForm
                options={['Approved', 'Returned', 'Rejected']}
                onNotice={setNotice}
                onSubmit={async (decision, comments) => {
                  const result = await component3Api.universityDecision({
                    itemType,
                    itemID: item.ItemID,
                    decision,
                    comments,
                  });
                  return result.message;
                }}
                onDone={() => refresh(item.ItemID)}
              />
            );

            if (item.ItemType === 'Initiative') {
              return (
                <ExpandableRow
                  key={`initiative-${item.ItemID}`}
                  index={index}
                  kicker={`Initiative #${item.ItemID}`}
                  title={item.Title}
                  meta={meta}
                  trailing={<StatusChip label="Escalated to University" tone="lav" />}
                  flash={item.ItemID === flashId}
                >
                  <p className="muted small">
                    The decision updates the initiative's status. Its full details are in Innovation.
                  </p>
                  {decide('Initiative')}
                </ExpandableRow>
              );
            }

            return (
              <ExpandableRow
                key={`proposal-${item.ItemID}`}
                index={index}
                kicker={`Proposal #${item.ItemID}`}
                title={item.Title}
                meta={meta}
                trailing={<StatusChip label="Escalated to University" tone="lav" />}
                flash={item.ItemID === flashId}
              >
                <ProposalDetail
                  proposalId={item.ItemID}
                  revision={revision}
                  actions={() => decide('Proposal')}
                />
              </ExpandableRow>
            );
          })}
        </div>
      </section>
    </div>
  );
}
