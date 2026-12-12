import { Kpi } from '../../components/Kpi';
import type { IconName } from '../../components/Icon';

export interface KpiItem {
  key: string;
  label: string;
  value: number;
  icon: IconName;
  tone: 'amber' | 'lav' | 'red' | 'green';
  hint: string;
}

export function KpiRow({ items, total, active, onSelect, columns = 3 }: {
  items: KpiItem[];
  total: number;
  active: string;
  onSelect: (key: string) => void;
  columns?: 2 | 3;
}) {
  return (
    <div className={columns === 2 ? 'kpi-row four' : 'kpi-row'}>
      {items.map((item, index) => (
        <Kpi
          key={item.key}
          index={index}
          label={item.label}
          value={item.value}
          icon={item.icon}
          tone={item.tone}
          fill={total === 0 ? 0 : (item.value / total) * 100}
          hint={item.hint}
          onSelect={() => onSelect(item.key)}
          selected={active === item.key}
        />
      ))}
    </div>
  );
}
