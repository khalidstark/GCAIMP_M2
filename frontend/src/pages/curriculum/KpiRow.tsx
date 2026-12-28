export interface KpiItem {
  key: string;
  label: string;
  value: number;
}

/** The groups of a list, each with its count. One is always selected. */
export function KpiRow({ items, total, active, onSelect }: {
  items: KpiItem[];
  total: number;
  active: string;
  onSelect: (key: string) => void;
}) {
  const groups = items.some((item) => item.key === 'all') ? items : [{ key: 'all', label: 'All', value: total }, ...items];
  return (
    <div className="pick-row" role="group" aria-label="Show">
      {groups.map((item) => (
        <button key={item.key} type="button" aria-pressed={active === item.key} onClick={() => onSelect(item.key)}>
          {item.label}<b>{item.value}</b>
        </button>
      ))}
    </div>
  );
}
