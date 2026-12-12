const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const DAY_TIME: Intl.DateTimeFormatOptions = { ...DAY, hour: '2-digit', minute: '2-digit' };

function parse(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | null | undefined): string {
  const date = parse(value);
  return date ? date.toLocaleDateString('en-GB', DAY) : '—';
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parse(value);
  return date ? date.toLocaleString('en-GB', DAY_TIME) : '—';
}

/** Milliseconds since epoch, or NaN when the value is missing or invalid. */
export function toTime(value: string | null | undefined): number {
  const date = parse(value);
  return date ? date.getTime() : Number.NaN;
}
