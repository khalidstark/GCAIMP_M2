import { defineConfig, devices } from '@playwright/test';

const API_PORT = 5200;
const WEB_PORT = 5173;

// The scenarios change one shared database in a fixed order, so they run one at a time.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Rebuild the throwaway database, then start the API against it. reuseExistingServer is off so
      // a running API (which may point at the real database) is reported, never silently reused.
      command: 'node e2e/db.mjs && dotnet run --project ../backend/Gcaimp.Api --no-launch-profile',
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: {
        ASPNETCORE_ENVIRONMENT: 'Development',
        ASPNETCORE_URLS: `http://localhost:${API_PORT}`,
        ConnectionStrings__DefaultConnection:
          'Server=localhost\\SQLEXPRESS;Database=GCAIMP_E2E;Trusted_Connection=True;TrustServerCertificate=True;',
      },
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
