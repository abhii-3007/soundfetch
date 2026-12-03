import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: 'pnpm --filter @soundfetch/web preview',
    url: baseURL,
    reuseExistingServer: false,
  },
})
