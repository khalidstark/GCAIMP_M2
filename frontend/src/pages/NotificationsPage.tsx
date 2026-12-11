import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { component5Api, problemOf, ROLES, type Session } from '../api/component5';
import { Icon } from '../components/Icon';
import { Notice, type NoticeState } from '../components/Notice';
import type { SqlRow } from '../types/gcaimp';

const TARGET_ROLES = [ROLES.instructor, ROLES.ta, ROLES.dean, ROLES.management, ROLES.reviewer];

function formatDate(value: unknown) {
  return new Date(String(value)).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function NotificationsPage({ session, onCountChange }: { session: Session; onCountChange: () => void }) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [popping, setPopping] = useState<number | null>(null);

  const load = useCallback(() => {
    component5Api
      .notifications(unreadOnly)
      .then(setRows)
      .catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }))
      .finally(() => setLoading(false));
  }, [unreadOnly]);

  useEffect(load, [load]);

  async function markRead(id: number) {
    setPopping(id);
    window.setTimeout(() => setPopping(null), 600);
    try {
      const result = await component5Api.markRead(id);
      setNotice({ kind: 'success', text: result.message });
      load();
      onCountChange();
    } catch (err) {
      setNotice({ kind: 'error', problem: problemOf(err) });
    }
  }

  const unread = rows.filter((r) => !r.ReadStatus).length;

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <p className="eyebrow">Notifications</p>
          <h2>Your inbox</h2>
          <p className="muted">Decisions on your proposals and initiatives, and announcements sent to your role.</p>
        </div>
        <div className={unreadOnly ? 'segmented right' : 'segmented'} role="group" aria-label="Filter">
          <button type="button" className={!unreadOnly ? 'active' : ''} onClick={() => { setLoading(true); setUnreadOnly(false); }}>All</button>
          <button type="button" className={unreadOnly ? 'active' : ''} onClick={() => { setLoading(true); setUnreadOnly(true); }}>Unread</button>
        </div>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <section className="panel">
        <div className="panel-header">
          <h3>{unreadOnly ? 'Unread' : 'All notifications'}</h3>
          <span className="row-count">{unread} unread</span>
        </div>

        {loading && <p className="muted">Loading…</p>}
        {!loading && rows.length === 0 && (
          <p className="empty">{unreadOnly ? 'You have read everything.' : 'No notifications yet.'}</p>
        )}

        <ul className="inbox">
          {rows.map((row) => {
            const id = Number(row.NotificationID);
            const isRead = Boolean(row.ReadStatus);
            return (
              <li key={id} className={isRead ? 'inbox-item' : 'inbox-item unread'}>
                <button
                  type="button"
                  className={`tick ${isRead ? 'done' : ''} ${popping === id ? 'pop' : ''}`}
                  onClick={() => !isRead && markRead(id)}
                  aria-label={isRead ? 'Read' : 'Mark as read'}
                >
                  <Icon name="check" size={14} stroke={3.2} />
                </button>
                <span className={`chip chip-${String(row.Urgency ?? 'Low').toLowerCase()}`}>{row.Urgency ?? '—'}</span>
                <div className="inbox-body">
                  <p className="inbox-text">{row.MessageContent}</p>
                  <p className="inbox-meta">{row.Category ?? 'General'} · {formatDate(row.CreatedAt)}</p>
                </div>
                {isRead ? (
                  <span className="muted small">Read</span>
                ) : (
                  <button type="button" className="btn btn-ghost" onClick={() => markRead(id)}>Mark as read</button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {session.roles.includes(ROLES.management) && <BroadcastPanel onSent={() => { load(); onCountChange(); }} />}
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
      <h3>Broadcast an announcement</h3>
      <p className="muted">Every member who holds the chosen role gets it in their inbox.</p>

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
