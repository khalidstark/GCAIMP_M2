import { useEffect, useState, type CSSProperties } from 'react';
import { gcaimpApi } from '../api/gcaimp';
import type { TabKey } from '../App';
import { Icon, type IconName } from '../components/Icon';
import type { HealthStatus } from '../types/gcaimp';

export interface Shortcut {
  key: TabKey;
  label: string;
  icon: IconName;
}

interface Props {
  shortcuts?: Shortcut[];
  onNavigate?: (tab: TabKey) => void;
}

export function OverviewPage({ shortcuts = [], onNavigate }: Props) {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    gcaimpApi
      .getHealth()
      .then(setHealth)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'API unreachable');
      });
  }, []);

  const links = shortcuts.filter((s) => s.key !== 'overview');
  const allGood = health?.status === 'ok' && health.databaseConnected;

  return (
    <div className="page-stack">
      {links.length > 0 && (
        <section className="shortcuts" aria-label="Shortcuts">
          {links.map((s, i) => (
            <button key={s.key} type="button" className="shortcut" style={{ '--i': i } as CSSProperties} onClick={() => onNavigate?.(s.key)}>
              <span className="shortcut-tile"><Icon name={s.icon} size={22} /></span>
              <strong className="shortcut-text">{s.label}</strong>
              <span className="shortcut-go"><Icon name="arrow" size={16} /></span>
            </button>
          ))}
        </section>
      )}

      <section className="panel status-panel">
        <div className="panel-header">
          <h3>System status</h3>
          {health && (
            <span className={allGood ? 'pulse-pill ok' : 'pulse-pill bad'}>
              <i />{allGood ? 'Everything is running' : 'Something needs attention'}
            </span>
          )}
        </div>
        {error && (
          <div className="notice notice-error" role="alert">
            <div>
              <span className="notice-label">The server is not answering.</span>
              <p><strong>Why:</strong> {error}</p>
              <p><strong>How to fix:</strong> Start <code>backend/Gcaimp.Api</code>, then refresh this page.</p>
            </div>
          </div>
        )}
        {!error && !health && <div className="skeleton"><span /><span /></div>}
        {health && (
          <div className="status-grid">
            <div className="stat-card">
              <span className="stat-label">Web service</span>
              <strong>{health.status === 'ok' ? 'Online' : health.status}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">Database</span>
              <strong>{health.databaseConnected ? `Connected to ${health.databaseName}` : 'Not connected'}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">Service name</span>
              <strong>{health.service}</strong>
            </div>
          </div>
        )}
        {health && !health.databaseConnected && health.databaseError && (
          <p className="muted">Database note: {health.databaseError}</p>
        )}
      </section>

      <details className="panel build-notes">
        <summary>Under the hood</summary>
        <ul className="arch-list">
          <li><strong>SQL layer:</strong> <code>Tables.sql</code>, <code>Insertions.sql</code>, <code>procedures/*.sql</code>, <code>executions/*.sql</code></li>
          <li><strong>.NET Web API (<code>backend/Gcaimp.Api</code>):</strong> ASP.NET Core controllers calling the GCAIMP stored procedures and functions through <code>ISqlExecutor</code>.</li>
          <li><strong>React frontend (<code>frontend/</code>):</strong> Vite, React and TypeScript, organised by academic area.</li>
        </ul>
      </details>
    </div>
  );
}
