import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, browserName: 'chromium' },
  projects: [
    { name: 'production', testIgnore: '**/design-system.spec.ts' },
    {
      name: 'design-system',
      testMatch: '**/design-system.spec.ts',
      use: { baseURL: 'http://127.0.0.1:5174', reducedMotion: 'reduce' },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @soundfetch/web preview',
      url: baseURL,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @soundfetch/web dev --port 5174',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: false,
    },
  ],
})
