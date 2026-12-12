import type { StatusTone } from '../lib/proposalStatus';

export function StatusChip({ label, tone }: { label: string; tone: StatusTone }) {
  return <span className="status-chip" data-tone={tone}>{label}</span>;
}
