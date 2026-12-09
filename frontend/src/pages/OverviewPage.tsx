import { useEffect, useState } from 'react';
import { gcaimpApi } from '../api/gcaimp';
import type { HealthStatus } from '../types/gcaimp';

export function OverviewPage() {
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

  return (
    <div className="page-stack">
      <section className="panel">
        <h3>System &amp; Database Connectivity</h3>
        {error && (
          <p className="error-text">
            Backend API is not reachable ({error}). Start <code>backend/Gcaimp.Api</code> to connect.
          </p>
        )}
        {!error && !health && <p className="muted">Checking backend status...</p>}
        {health && (
          <div className="status-grid">
            <div className="stat-card">
              <span className="stat-label">API Service</span>
              <strong>{health.service}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">API Status</span>
              <strong>{health.status}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">SQL Server (GCAIMP)</span>
              <strong>{health.databaseConnected ? `Connected (${health.databaseName})` : 'Disconnected'}</strong>
            </div>
          </div>
        )}
        {health && !health.databaseConnected && health.databaseError && (
          <p className="muted">Database note: {health.databaseError}</p>
        )}
      </section>

      <section className="panel">
        <h3>Project Architecture</h3>
        <ul className="arch-list">
          <li><strong>SQL Layer (Root):</strong> <code>Tables.sql</code>, <code>Insertions.sql</code>, <code>procedures/*.sql</code>, <code>executions/*.sql</code></li>
          <li><strong>.NET Web API (<code>backend/Gcaimp.Api</code>):</strong> ASP.NET Core controllers executing GCAIMP T-SQL stored procedures &amp; functions via <code>ISqlExecutor</code>.</li>
          <li><strong>React Frontend (<code>frontend/</code>):</strong> Vite + React + TypeScript workspace organized by academic domain modules.</li>
        </ul>
      </section>
    </div>
  );
}
