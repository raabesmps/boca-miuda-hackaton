import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', locale: 'en-US' },
  projects: [
    // PW_CHANNEL=chrome runs the same project on an installed Google Chrome.
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 }, channel: process.env.PW_CHANNEL },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 720 } } },
    // The Engine Inspector exists only in the dedicated technical build, served on its own port.
    {
      name: 'inspector',
      testMatch: '**/*.tech.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 }, baseURL: 'http://localhost:4174' },
    },
    // The interface journeys run against the synthetic campaign, built on its own port.
    {
      name: 'campaign',
      testMatch: '**/*.campaign.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 }, baseURL: 'http://localhost:4175', locale: 'pt-BR' },
    },
  ],
  webServer: [
    {
      command: 'npm run build && npm run preview -- --port 4173 --strictPort --bypass-lock',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
    },
    {
      // A separate output folder: the normal build used by every other test is never replaced.
      command: 'npm run build:inspector && npm run preview -- --outDir dist-inspector --port 4174 --strictPort --bypass-lock',
      url: 'http://localhost:4174',
      reuseExistingServer: false,
    },
    {
      command: 'npm run build:campaign-fixture && npm run preview -- --outDir dist-campaign --port 4175 --strictPort --bypass-lock',
      url: 'http://localhost:4175',
      reuseExistingServer: false,
    },
  ],
})
