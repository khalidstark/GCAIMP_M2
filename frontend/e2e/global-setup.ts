import { E2E_DATABASE } from './db.mjs';

const API = 'http://localhost:5200';

/**
 * Runs after the servers are up. If the API is connected to anything other than the throwaway
 * database, stop before a single test can write to it.
 */
export default async function globalSetup() {
  const response = await fetch(`${API}/api/health`);
  const health = (await response.json()) as { databaseConnected?: boolean; databaseName?: string };

  if (health.databaseName !== E2E_DATABASE || health.databaseConnected !== true) {
    throw new Error(
      `The API on ${API} is connected to "${health.databaseName}", not "${E2E_DATABASE}". ` +
        'Stop it and let the tests start their own API.',
    );
  }
}
