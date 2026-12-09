import { useEffect, useState } from 'react';
import type { SqlRow } from '../types/gcaimp';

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

export function SqlDataPanel({ title, endpointLabel, loader }: SqlDataPanelProps) {
  const [state, setState] = useState<PanelState>({
    loader,
    rows: [],
    error: null,
    done: false,
  });

  useEffect(() => {
    let active = true;

    loader()
      .then((data) => {
        if (active) {
          setState({ loader, rows: data, error: null, done: true });
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setState({
            loader,
            rows: [],
            error: err instanceof Error ? err.message : 'Failed to load data',
            done: true,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [loader]);

  const loading = !state.done || state.loader !== loader;
  const rows = state.loader === loader ? state.rows : [];
  const error = state.loader === loader ? state.error : null;
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3>{title}</h3>
          <code className="endpoint-badge">{endpointLabel}</code>
        </div>
        <span className="row-count">{rows.length} rows</span>
      </div>

      {loading && <p className="muted">Loading from API...</p>}
      {error && <p className="error-text">{error}</p>}

      {!loading && !error && rows.length === 0 && (
        <p className="muted">No records returned.</p>
      )}

      {!loading && !error && rows.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={idx}>
                  {columns.map((col) => (
                    <td key={col}>{row[col] === null ? '—' : String(row[col])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
