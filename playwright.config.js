import { defineConfig, devices } from '@playwright/test';

// Real-browser gameplay tests against the production build (Vite build + preview).
// Chromium runs on SwiftShader in CI, so tests poll game state instead of
// trusting wall-clock time and use a small viewport to keep frames short.
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 90_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }], ['junit', { outputFile: 'test-results/junit.xml' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173/Skyrend-Awakening-/',
    ...devices['Desktop Chrome'],
    viewport: { width: 960, height: 540 },
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure'
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1',
    url: 'http://127.0.0.1:4173/Skyrend-Awakening-/',
    reuseExistingServer: !process.env.CI,
    timeout: 600_000
  }
});
