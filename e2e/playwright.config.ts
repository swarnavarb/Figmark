import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * The built app in real phone browsers, over the API and the demo world in
 * test-fixtures/ (in memory: nothing here reaches Azure). Needs
 * `npm run build && npm run build:fixtures` first. See README.md, "Browser tests".
 */
const PORT = Number(process.env.E2E_PORT ?? 5190);

/**
 * A certificate for this run alone. The session cookie is marked Secure, and
 * Safari's engine refuses one over plain http, even from this machine. Playwright
 * reads this file again in every worker, so the first one's is handed down.
 */
const TLS_DIR = (process.env.E2E_TLS_DIR ??= mkdtempSync(join(tmpdir(), 'figmark-e2e-')));
if (!existsSync(join(TLS_DIR, 'cert.pem'))) {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', join(TLS_DIR, 'key.pem'), '-out', join(TLS_DIR, 'cert.pem')], { stdio: 'ignore' });
}

export default defineConfig({
  testDir: './tests',
  timeout: 150_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  // No retries: a test that only passes the second time has something to say.
  retries: 0,
  workers: 2,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    actionTimeout: 15_000,
    baseURL: `https://127.0.0.1:${PORT}`,
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // The service worker would answer some requests itself, out of the tests' sight.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'android-chrome', use: { ...devices['Pixel 7'] } },
    // Safari's engine, where the iPhone-only faults are.
    { name: 'iphone-safari', use: { ...devices['iPhone 15'] } },
  ],
  webServer: {
    command: 'node ../scripts/dev-server.mjs --fixtures',
    env: { PORT: String(PORT), DEV_TLS_DIR: TLS_DIR },
    url: `https://127.0.0.1:${PORT}/api/health`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
