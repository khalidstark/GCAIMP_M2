import { useEffect, useState } from 'react';
import { component5Api } from '../../api/component5';
import type { SqlRow } from '../../types/gcaimp';

const SHOWN = 8000;
const URGENT_AFTER = 60_000;
const NORMAL_AFTER = 5 * 60_000;

/** The red tab under the bell. It greets with what is unread, then comes back if it is left alone. */
export function ReminderTab({ unread, quiet, onOpen }: { unread: number; quiet: boolean; onOpen: (id?: number) => void }) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [shown, setShown] = useState(false);
  const [again, setAgain] = useState(false);
  const urgent = rows.find((row) => row.Urgency === 'High');
  const urgentId = urgent ? Number(urgent.NotificationID) : undefined;

  useEffect(() => {
    if (!unread || quiet) return;
    let active = true;
    component5Api.notifications(true).then((next) => active && setRows(next)).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [unread, quiet]);

  useEffect(() => {
    if (!unread || quiet) return;
    const first = window.setTimeout(() => setShown(true), 400);
    const reminder = window.setInterval(() => {
      setAgain(true);
      setShown(true);
    }, urgentId === undefined ? NORMAL_AFTER : URGENT_AFTER);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(reminder);
      setShown(false);
      setAgain(false);
    };
  }, [unread, quiet, urgentId]);

  // An urgent reminder waits for an answer. Everything else folds away by itself.
  const stays = again && urgent !== undefined;
  useEffect(() => {
    if (!shown || stays) return;
    const timer = window.setTimeout(() => setShown(false), SHOWN);
    return () => window.clearTimeout(timer);
  }, [shown, stays]);

  if (!unread || quiet) return null;
  return (
    <div className={shown ? 'remind in' : 'remind'} role="status" inert={!shown}>
      <button type="button" className="remind-open" onClick={() => onOpen(again ? urgentId : undefined)}>
        <b>{again ? (urgent ? 'Still urgent' : 'Still unread') : `${unread} unread`}</b>
        <span>{urgent ? String(urgent.MessageContent) : `${unread === 1 ? 'One message is' : `${unread} messages are`} waiting for you`}</span>
      </button>
      <button type="button" className="remind-x" aria-label="Hide" onClick={() => setShown(false)}>×</button>
    </div>
  );
}
