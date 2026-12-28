import { useEffect, useRef, useState } from 'react';
import { problemOf } from '../../api/component5';
import { curriculumRagApi } from '../../api/curriculumRag';
import { formatDate } from '../../lib/format';
import { useTrash, type TrashItem } from '../../lib/trash';
import { Notice, type NoticeState } from '../Notice';

export function TrashDialog({ member, onClose }: { member: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trash = useTrash(member);
  const [sure, setSure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function destroy(items: TrashItem[]) {
    setBusy(true);
    setNotice(null);
    for (const item of items) {
      try {
        if (item.kind === 'material') await curriculumRagApi.deleteMaterial(item.id);
        trash.finish(item);
      } catch (error) {
        setNotice({ kind: 'error', problem: problemOf(error) });
        break;
      }
    }
    setSure(null);
    setBusy(false);
  }

  return (
    <dialog
      ref={dialog}
      className="trash"
      aria-labelledby="trash-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="trash-in">
        <header>
          <h2 id="trash-title">Trash</h2>
          {trash.items.length > 1 && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => (sure === 'all' ? void destroy(trash.items) : setSure('all'))}>
              {sure === 'all' ? `Delete all ${trash.items.length} for good?` : 'Empty the trash'}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        </header>
        <Notice notice={notice} onClose={() => setNotice(null)} />
        {trash.items.length === 0 && <p className="muted">The trash is empty.</p>}
        <ul>
          {trash.items.map((item) => {
            const key = `${item.kind}-${item.id}`;
            return (
              <li key={key}>
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.detail} · {formatDate(item.at)}</small>
                </div>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => trash.restore(item)}>Put back</button>
                <button type="button" className="btn btn-ghost danger" disabled={busy} onClick={() => (sure === key ? void destroy([item]) : setSure(key))}>
                  {sure === key ? 'Delete for good?' : 'Delete'}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
