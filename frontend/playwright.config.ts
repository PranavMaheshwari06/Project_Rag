import { defineConfig, devices } from '@playwright/test'

// desktop and phone run against the built app (`VITE_API_BASE=http://localhost:8000 npm run build` first), so the CSP headers are the real ones;
// `SCENE_GPU=1 npx playwright test --project=scene` adds the 3D itself, which needs a graphics card (CI has none);
// design runs the dev-only /design board on the dev server
const phone = { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } }
const scene = {
  name: 'scene',
  testMatch: /(scene|stage)\.spec/,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:5174',
    channel: 'chromium', // the headless shell has no graphics card
    launchOptions: { args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'], env: { GALLIUM_DRIVER: 'd3d12', ...process.env } as Record<string, string> },
  },
}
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
    { name: 'desktop', testIgnore: /(design|scene|stage)\.spec/, use: devices['Desktop Chrome'] },
    { name: 'phone', testIgnore: /(design|scene|stage)\.spec/, use: phone },
    { name: 'design', testMatch: /design\.spec/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5174' } },
    { name: 'design-phone', testMatch: /design\.spec/, use: { ...phone, baseURL: 'http://localhost:5174' } },
    ...(process.env.SCENE_GPU ? [scene] : []),
  ],
})
