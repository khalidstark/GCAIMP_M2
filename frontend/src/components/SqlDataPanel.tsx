import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { SqlRow } from '../types/gcaimp';
import { Icon } from './Icon';

interface SqlDataPanelProps {
  title: string;
  endpointLabel: string;
  loader: () => Promise<SqlRow[]>;
}

interface PanelState {
  loader: () => Promise<SqlRow[]>;
  rows: SqlRow[];
  error: string | null;
  done: boolean;
}

/** "TotalCreditHours" → "Total credit hours", "PLOCode" → "PLO code". */
export function humanizeColumn(key: string) {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ');
  return words
    .map((w, i) => (/^[A-Z]{2,}$/.test(w) ? w : i === 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join(' ');
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/;

function formatValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' && ISO_DATE.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }
  }
  return String(value);
}

/** Internal keys (ProgramID, FacultyID…) mean nothing to a person, so they are hidden when the row has other columns. */
function visibleColumns(rows: SqlRow[]) {
  if (rows.length === 0) return [];
  const all = Object.keys(rows[0]);
  const shown = all.filter((c) => !/ID$/.test(c));
  return shown.length > 0 ? shown : all;
}

export function SqlDataPanel({ title, endpointLabel, loader }: SqlDataPanelProps) {
  const [state, setState] = useState<PanelState>({ loader, rows: [], error: null, done: false });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 } | null>(null);

  useEffect(() => {
    let active = true;
    loader()
      .then((data) => {
        if (active) setState({ loader, rows: data, error: null, done: true });
      })
      .catch((err: unknown) => {
        if (active) {
          setState({ loader, rows: [], error: err instanceof Error ? err.message : 'Failed to load data', done: true });
        }
      });
    return () => {
      active = false;
    };
  }, [loader]);

  const loading = !state.done || state.loader !== loader;
  const rows = useMemo(() => (state.loader === loader ? state.rows : []), [state, loader]);
  const error = state.loader === loader ? state.error : null;
  const columns = visibleColumns(rows);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = q ? rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q))) : rows;
    if (sort) {
      list = [...list].sort((a, b) => {
        const x = a[sort.col];
        const y = b[sort.col];
        if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir;
        return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }) * sort.dir;
      });
    }
    return list;
  }, [rows, query, sort]);

  function toggleSort(col: string) {
    setSort((s) => (s?.col === col ? (s.dir === 1 ? { col, dir: -1 } : null) : { col, dir: 1 }));
  }

  return (
    <section className="panel data-panel">
      <div className="panel-header">
        <div>
          <h3>{title}</h3>
          <span className="source-chip" title={endpointLabel}><i />Live from the database</span>
        </div>
        <div className="data-tools">
          {rows.length > 5 && (
            <label className="data-search">
              <Icon name="search" size={15} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter…" aria-label={`Filter ${title}`} />
            </label>
          )}
          <span className="row-count">{query ? `${shown.length} of ${rows.length}` : `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`}</span>
        </div>
      </div>

      {loading && (
        <div className="skeleton" aria-label="Loading">
          {[0, 1, 2, 3].map((i) => <span key={i} style={{ '--i': i } as CSSProperties} />)}
        </div>
      )}

      {error && (
        <div className="notice notice-error" role="alert">
          <div>
            <span className="notice-label">We could not load {title.toLowerCase()} right now.</span>
            <p><strong>Why:</strong> {error}</p>
            <p><strong>How to fix:</strong> Check that the API is running, then refresh the page.</p>
          </div>
        </div>
      )}

      {!loading && !error && rows.length === 0 && <p className="empty">Nothing here yet.</p>}
      {!loading && !error && rows.length > 0 && shown.length === 0 && <p className="empty">No entry matches “{query}”.</p>}

      {!loading && !error && shown.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col} aria-sort={sort?.col === col ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className={sort?.col === col ? 'sort on' : 'sort'} onClick={() => toggleSort(col)}>
                      {humanizeColumn(col)}
                      <span className={sort?.col === col && sort.dir === -1 ? 'sort-arrow down' : 'sort-arrow'} aria-hidden="true">↑</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, idx) => (
                <tr key={idx} style={{ '--i': Math.min(idx, 12) } as CSSProperties}>
                  {columns.map((col) => {
                    const value = row[col];
                    if (/status$/i.test(col) && typeof value === 'string') {
                      return <td key={col}><span className={`status status-${value.toLowerCase().replace(/\s+/g, '-')}`}>{value}</span></td>;
                    }
                    return <td key={col} className={typeof value === 'number' ? 'num' : undefined}>{formatValue(value)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
