import { useEffect, useRef, useState } from 'react';
import { flyFrom, flyTo } from '../../lib/motion';
import { IdCard, type CardMember } from './IdCard';

/** The signed-in member's card, lifted off the top bar. */
export function CardDialog({ member, source, onClose }: { member: CardMember; source: DOMRect; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [turned, setTurned] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    if (holder.current) void flyFrom(holder.current, source);
  }, [source]);

  async function close() {
    if (holder.current) await flyTo(holder.current, source);
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      className="gx card-dialog"
      aria-label={`ID card of ${member.fullName}`}
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) void close();
      }}
    >
      <div ref={holder} onClick={() => setTurned((value) => !value)}>
        <IdCard member={member} turned={turned} />
      </div>
      <div className="wctl">
        <button type="button" className="btn btn-ghost" onClick={() => setTurned((value) => !value)}>
          {turned ? 'Show front' : 'Turn over'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void close()}>Put back</button>
      </div>
    </dialog>
  );
}
