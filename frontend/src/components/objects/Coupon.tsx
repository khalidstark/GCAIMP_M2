import { formatDate } from '../../lib/format';
import { daysFromToday, relativeDay, type WorkItem } from '../../lib/work';

export function couponDay(date: string | null) {
  return date ? formatDate(date).replace(/ \d{4}$/, '') : 'No date';
}

export function CouponHead({ item }: { item: WorkItem }) {
  const late = item.kind === 'due' && item.date !== null && daysFromToday(item.date) < 0;
  return (
    <div className="hdt">
      <b>{couponDay(item.date)}</b>
      {item.date && <div className={late ? 'rel late' : 'rel'}>{relativeDay(item)}</div>}
    </div>
  );
}

/** A small sign of how far the work is: steps done, attained against target, or place on the approval route. */
export function CouponSign({ item }: { item: WorkItem }) {
  if (item.milestone) {
    const { done, total } = item.milestone;
    return (
      <svg className="steps" width={total * 19} height="20" role="img" aria-label={`${done} of ${total} steps done`}>
        {Array.from({ length: total }, (_, k) => (
          <circle key={k} cx={8 + k * 19} cy="10" r={k < done ? 7 : 6} fill={k < done ? '#f5c93b' : 'light-dark(#fff, #26262d)'} stroke={k === done ? 'light-dark(#141417, #f1f1f4)' : 'light-dark(#c6c7d0, #5b5b68)'} strokeWidth={k < done ? 0 : k === done ? 2 : 1.5} />
        ))}
      </svg>
    );
  }
  if (item.measure) {
    const { attained, target } = item.measure;
    const top = Math.max(100, attained, target);
    const x = (value: number) => 2 + (value / top) * 100;
    return (
      <svg className="steps" width="104" height="20" role="img" aria-label={`${attained}, target ${target}`}>
        <rect x="1" y="4" width="102" height="12" rx="6" fill="light-dark(#fff, #26262d)" stroke="light-dark(#a5a6b1, #6d6d7a)" strokeWidth="1.5" />
        <rect x="2.500" y="5.500" width={Math.max(4, x(attained) - 3)} height="9" rx="4.500" fill="#d7261e" />
        <rect x={x(target) - 1.7} y="0" width="3.500" height="20" rx="1.700" fill="light-dark(#141417, #f1f1f4)" />
      </svg>
    );
  }
  if (item.step !== undefined) {
    const at = item.step;
    return (
      <svg className="steps" width="88" height="20" role="img" aria-label={`At step ${at + 1} of 3, ${['Reviewer', 'Dean', 'University'][at]}`}>
        <path d="M8 10H80" stroke="light-dark(#c6c7d0, #5b5b68)" strokeWidth="2" />
        {[0, 1, 2].map((k) => (
          <circle key={k} cx={8 + k * 36} cy="10" r="6" fill={k < at ? 'light-dark(#141417, #f1f1f4)' : k === at ? '#f5c93b' : 'light-dark(#fff, #26262d)'} stroke={k <= at ? 'light-dark(#141417, #f1f1f4)' : 'light-dark(#c6c7d0, #5b5b68)'} strokeWidth="2" />
        ))}
      </svg>
    );
  }
  return null;
}
