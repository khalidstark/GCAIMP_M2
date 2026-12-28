import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { component5Api, problemOf, ROLES, type Session } from '../api/component5';
import { Icon } from '../components/Icon';
import { Notice, type NoticeState } from '../components/Notice';
import { flyToTrash } from '../lib/flyToTrash';
import { useTrash } from '../lib/trash';
import type { TabKey } from '../App';
import { formatDate } from '../lib/format';
import type { SqlRow } from '../types/gcaimp';

const TARGET_ROLES = [ROLES.instructor, ROLES.ta, ROLES.dean, ROLES.management, ROLES.reviewer];

/** The page a message is about. General messages stay on their own. */
function relatedPage(category: string, text: string, roles: readonly string[]): { tab: TabKey; view?: string; label: string } | null {
  if (category === 'Training') return { tab: 'innovation', view: 'training', label: 'Open training' };
  if (category === 'Approval') {
    if (/initiative/i.test(text)) return { tab: 'innovation', label: 'Open initiatives' };
    return { tab: 'curriculum', view: roles.includes(ROLES.instructor) ? 'my-proposals' : undefined, label: 'Open proposals' };
  }
  if (/proposals? .*review/i.test(text) && roles.includes(ROLES.reviewer)) return { tab: 'curriculum', view: 'review', label: 'Open the review queue' };
  return null;
}

interface Props {
  session: Session;
  /** Unfolds this message straight away. */
  initialOpen?: number | null;
  onCountChange: () => void;
  onNavigate?: (tab: TabKey, view?: string) => void;
}

type Order = 'newest' | 'urgent' | 'topic';
const ORDERS: [Order, string][] = [['newest', 'Newest'], ['urgent', 'Urgent first'], ['topic', 'By topic']];
const URGENCY: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

export function NotificationsPage({ session, initialOpen = null, onCountChange, onNavigate }: Props) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const [order, setOrder] = useState<Order>('newest');
  const trash = useTrash(session.memberId);
  const started = useRef(false);

  const load = useCallback(() => {
    component5Api
      .notifications(unreadOnly)
      .then(setRows)
      .catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }))
      .finally(() => setLoading(false));
  }, [unreadOnly]);

  useEffect(load, [load]);

  /** Unfolding a message marks it as read. It stays in the list until the filter changes. */
  async function unfold(id: number, isRead: boolean) {
    setOpenId((current) => (current === id ? null : id));
    if (isRead) return;
    try {
      await component5Api.markRead(id);
      setRows((current) => current.map((row) => (Number(row.NotificationID) === id ? { ...row, ReadStatus: true } : row)));
      onCountChange();
    } catch (err) {
      setNotice({ kind: 'error', problem: problemOf(err) });
    }
  }

  useEffect(() => {
    if (started.current || initialOpen === null) return;
    const row = rows.find((item) => Number(item.NotificationID) === initialOpen);
    if (!row) return;
    started.current = true;
    void unfold(initialOpen, Boolean(row.ReadStatus));
  });

  const kept = rows.filter((row) => !trash.has('message', Number(row.NotificationID)));
  const topicOf = (row: SqlRow) => String(row.Category ?? 'General');
  const list = [...kept];
  if (order === 'urgent') list.sort((a, b) => (URGENCY[String(a.Urgency)] ?? 1) - (URGENCY[String(b.Urgency)] ?? 1));
  if (order === 'topic') list.sort((a, b) => topicOf(a).localeCompare(topicOf(b)));
  const read = kept.filter((row) => row.ReadStatus);
  const asTrash = (row: SqlRow) => ({ kind: 'message' as const, id: Number(row.NotificationID), title: String(row.MessageContent), detail: topicOf(row) });

  function filter(value: boolean) {
    if (value === unreadOnly) return;
    setLoading(true);
    setOpenId(null);
    setUnreadOnly(value);
  }

  return (
    <div className="page-stack">
      <div className="note-tools">
        <div className="pick-row" role="group" aria-label="Filter">
          <button type="button" aria-pressed={!unreadOnly} onClick={() => filter(false)}>All</button>
          <button type="button" aria-pressed={unreadOnly} onClick={() => filter(true)}>Unread</button>
        </div>
        <div className="pick-row" role="group" aria-label="Organise">
          {ORDERS.map(([key, label]) => <button key={key} type="button" aria-pressed={order === key} onClick={() => setOrder(key)}>{label}</button>)}
        </div>
        {read.length > 0 && !unreadOnly && (
          <button type="button" className="btn btn-ghost" onClick={() => trash.put(...read.map(asTrash))}>Clear {read.length} read</button>
        )}
        {session.roles.includes(ROLES.management) && (
          <button type="button" className="btn btn-primary" aria-expanded={writing} onClick={() => setWriting((value) => !value)}>Write a message</button>
        )}
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {writing && <BroadcastPanel onSent={() => { load(); onCountChange(); }} />}

      <div className="gx">
        <section className="lstage inbox" aria-label="Messages">
          {loading && rows.length === 0 && <p className="none">Loading…</p>}
          {!loading && kept.length === 0 && <p className="none">{unreadOnly ? 'Nothing unread.' : 'No notifications yet.'}</p>}
          {list.map((row, index) => {
            const id = Number(row.NotificationID);
            const isRead = Boolean(row.ReadStatus);
            const text = String(row.MessageContent);
            const category = String(row.Category ?? 'General');
            const isOpen = openId === id;
            const page = relatedPage(category, text, session.roles);
            return (
              <Fragment key={id}>
              {order === 'topic' && category !== (index ? topicOf(list[index - 1]) : null) && <h3 className="group-name">{category}</h3>}
              <article className={`note1 ${isRead ? 'read' : ''} ${isOpen ? 'open' : ''}`}>
                <button type="button" className="nhead" aria-expanded={isOpen} onClick={() => void unfold(id, isRead)}>
                  <i className="dot" />
                  <b>{category}</b>
                  <span className="line">{text}</span>
                  {row.Urgency === 'High' ? <span className="chip red">Urgent</span> : <span />}
                  <time dateTime={String(row.CreatedAt)}>{formatDate(String(row.CreatedAt))}</time>
                  {!isRead && <span className="sr-only">Unread</span>}
                </button>
                <div className="fold">
                  <div>
                    <div className="leaf2">
                      <p>{text}</p>
                      {page && onNavigate && (
                        <button type="button" className="btn btn-ghost sm" onClick={() => onNavigate(page.tab, page.view)}>{page.label}</button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost sm"
                        onClick={(event) => {
                          flyToTrash(event.currentTarget.closest('article'));
                          trash.put(asTrash(row));
                        }}
                      >
                        Move to trash
                      </button>
                    </div>
                  </div>
                </div>
              </article>
              </Fragment>
            );
          })}
        </section>
      </div>
    </div>
  );
}

function BroadcastPanel({ onSent }: { onSent: () => void }) {
  const [form, setForm] = useState({ messageContent: '', urgency: 'Medium', category: 'Announcement', targetRole: ROLES.instructor as string });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await component5Api.broadcast(form);
      setNotice({ kind: 'success', text: result.message });
      setForm({ ...form, messageContent: '' });
      setSent(true);
      onSent();
      window.setTimeout(() => setSent(false), 1800);
    } catch (err) {
      setNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h3>Write a message</h3>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <form className="form-grid" onSubmit={submit}>
        <label>
          Send to
          <select value={form.targetRole} onChange={(e) => setForm({ ...form, targetRole: e.target.value })}>
            {TARGET_ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label>
          Urgency
          <select value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value })}>
            <option>Low</option>
            <option>Medium</option>
            <option>High</option>
          </select>
        </label>
        <label>
          Category
          <input value={form.category} maxLength={50} onChange={(e) => setForm({ ...form, category: e.target.value })} />
        </label>
        <label className="span-all">
          Message
          <textarea
            rows={3}
            maxLength={1000}
            placeholder="e.g. Curriculum review submissions close on 20 December."
            value={form.messageContent}
            onChange={(e) => setForm({ ...form, messageContent: e.target.value })}
          />
        </label>
        <div className="span-all form-actions">
          <button type="submit" className={sent ? 'btn btn-primary is-sent' : 'btn btn-primary'} disabled={busy}>
            {busy && <><span className="spinner" /> Sending…</>}
            {!busy && sent && <><Icon name="check" size={16} stroke={3} /> Sent</>}
            {!busy && !sent && <><Icon name="send" size={16} /> Send announcement</>}
          </button>
        </div>
      </form>
    </section>
  );
}
