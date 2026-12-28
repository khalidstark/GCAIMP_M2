import { formatDate } from '../../lib/format';
import type { Decision } from '../../types/component3';

const PATHS: Record<Decision, string> = {
  Approved: 'M5 12.5l4.5 4.5L19 7.5',
  Returned: 'M9 6l-4.5 4.5L9 15M5 10.5h9a4.5 4.5 0 0 1 0 9h-2',
  Rejected: 'M7 7l10 10M17 7L7 17',
  Escalated: 'M12 19V5M6 11l6-6 6 6',
};

export function DecisionIcon({ decision }: { decision: Decision }) {
  return (
    <span className={`dico d-${decision}`} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path pathLength="1" d={PATHS[decision]} /></svg>
    </span>
  );
}

/** A decision as it stands on the sheet. A preview is outlined until it is recorded. */
export function DecisionMark({ decision, by, date, preview = false }: { decision: Decision; by: string; date?: string; preview?: boolean }) {
  return (
    <div className={`dec d-${decision} ${preview ? 'pre' : ''}`}>
      <DecisionIcon decision={decision} />
      <div>
        <b>{decision}</b>
        <small>{by}</small>
        {date && <small>{formatDate(date)}</small>}
      </div>
    </div>
  );
}
