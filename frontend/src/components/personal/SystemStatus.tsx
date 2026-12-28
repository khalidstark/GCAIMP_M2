import { useState } from 'react';
import { gcaimpApi } from '../../api/gcaimp';
import type { HealthStatus } from '../../types/gcaimp';

/** Press it to check again: the network sign draws itself and the label turns green. */
export function SystemStatus({ health, onChecked }: { health: HealthStatus; onChecked: (health: HealthStatus) => void }) {
  const [run, setRun] = useState(0);
  const [failed, setFailed] = useState(false);
  const good = !failed && health.status === 'ok' && health.databaseConnected;

  async function check() {
    setRun((value) => value + 1);
    try {
      onChecked(await gcaimpApi.getHealth());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <button type="button" className={`sys ${good ? 'good' : 'bad'} ${run ? 'lit' : ''}`} onClick={() => void check()} title="Check the system again">
      <svg key={run} viewBox="0 0 24 24" aria-hidden="true">
        <path pathLength="1" d="M12 19.2h.01" />
        <path pathLength="1" d="M8.6 15.6a4.8 4.8 0 0 1 6.8 0" />
        <path pathLength="1" d="M5.4 12.2a9.4 9.4 0 0 1 13.2 0" />
        <path pathLength="1" d="M2.2 8.8a14 14 0 0 1 19.6 0" />
        {!good && <path className="cut" pathLength="1" d="M3.5 3.5l17 17" />}
      </svg>
      <span role="status">{good ? 'Everything is running' : 'Something needs attention'}</span>
    </button>
  );
}
