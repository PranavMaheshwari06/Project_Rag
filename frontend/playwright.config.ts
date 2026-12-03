import { defineConfig, devices } from '@playwright/test'

// desktop and phone run against the built app (`VITE_API_BASE=http://localhost:8000 npm run build` first), so the CSP headers are the real ones;
// design runs the dev-only /design board on the dev server
const phone = { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } }
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: [
    { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
    { command: 'npm run dev -- --port 5174 --strictPort', url: 'http://localhost:5174', reuseExistingServer: !process.env.CI },
  ],
  projects: [
    { name: 'desktop', testIgnore: /design\.spec/, use: devices['Desktop Chrome'] },
    { name: 'phone', testIgnore: /design\.spec/, use: phone },
    { name: 'design', testMatch: /design\.spec/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5174' } },
    { name: 'design-phone', testMatch: /design\.spec/, use: { ...phone, baseURL: 'http://localhost:5174' } },
  ],
})
