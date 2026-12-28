import { use, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { DeskContext } from '../../lib/desk';

interface Props {
  index: number;
  kicker: string;
  title: string;
  meta: string;
  trailing: ReactNode;
  /** Rows without details (initiatives in the Dean's list) do not expand. */
  expandable?: boolean;
  flash?: boolean;
  children?: ReactNode;
}

/**
 * A row in the dashboard's faculty-list style. The details mount the first time the row opens
 * and stay mounted afterwards, so closing and reopening does not refetch. Inside a Desk the desk
 * decides which row is open.
 */
export function ExpandableRow({ index, kicker, title, meta, trailing, expandable = true, flash = false, children }: Props) {
  const desk = use(DeskContext);
  const [openHere, setOpenHere] = useState(false);
  const open = expandable && (desk ? desk.open === kicker : openHere);
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const className = ['faculty-row', 'cur-row', open && 'open', !expandable && 'static', flash && 'flash']
    .filter(Boolean)
    .join(' ');

  const main = (
    <>
      <span className={`thumb thumb-${index % 3}`} aria-hidden="true"><i /><i /></span>
      <span className="faculty-text">
        <small>{kicker}</small>
        <strong>{title}</strong>
        <span>{meta}</span>
      </span>
      <span className="cur-trailing">{trailing}</span>
      {expandable && <span className="round-btn" aria-hidden="true"><Icon name="chevron" size={18} stroke={2.4} /></span>}
    </>
  );

  if (!expandable) {
    return (
      <div className={className} style={{ '--i': index } as CSSProperties}>
        <div className="faculty-main">{main}</div>
      </div>
    );
  }

  return (
    <div className={className} style={{ '--i': index } as CSSProperties}>
      <button
        type="button"
        className="faculty-main"
        aria-expanded={open}
        onClick={() => (desk ? desk.toggle(kicker) : setOpenHere((value) => !value))}
      >
        {main}
      </button>
      <div className="faculty-more">
        <div>{opened && <div className="cur-detail">{children}</div>}</div>
      </div>
    </div>
  );
}
