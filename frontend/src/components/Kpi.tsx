import { useEffect, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from './Icon';

export function CountUp({ value, decimals = 0, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(value * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{shown.toFixed(decimals)}{suffix}</>;
}

export interface KpiProps {
  label: string;
  value: number | null;
  suffix?: string;
  icon: IconName;
  tone: 'amber' | 'lav' | 'red' | 'green';
  fill: number;
  hint: string;
  index: number;
  /** When set, the card is a toggle button (used to filter a list). */
  onSelect?: () => void;
  selected?: boolean;
}

export function Kpi({ label, value, suffix, icon, tone, fill, hint, index, onSelect, selected = false }: KpiProps) {
  const style = { '--i': index } as CSSProperties;
  const body = (
    <>
      <span className="kpi-top">
        <span className="kpi-tile"><Icon name={icon} size={24} stroke={1.8} /></span>
        <span>
          <span className="kpi-label">{label}</span>
          <strong className="kpi-num">{value === null ? '—' : <CountUp value={value} suffix={suffix} />}</strong>
        </span>
      </span>
      <span className="meter"><span style={{ '--w': `${Math.max(4, Math.min(100, fill))}%` } as CSSProperties} /></span>
      <span className="kpi-hint">{hint}</span>
    </>
  );

  if (!onSelect) {
    return <div className={`kpi-card tone-${tone}`} style={style}>{body}</div>;
  }

  return (
    <button
      type="button"
      className={`kpi-card kpi-card-action tone-${tone}`}
      style={style}
      onClick={onSelect}
      aria-pressed={selected}
    >
      {body}
    </button>
  );
}
