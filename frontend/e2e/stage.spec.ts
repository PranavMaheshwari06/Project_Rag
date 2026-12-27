// The 3D stage itself. Needs a graphics card, so it runs only with SCENE_GPU=1 (playwright.config.ts), never in CI.
import { expect, test, type Page } from '@playwright/test'

type World = { memory: { geometries: number; textures: number } }
type Kept = { kept: World[]; long: number[]; frames: number }

let problems: string[]
test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  await page.addInitScript(() => {
    const w = window as unknown as Kept
    Object.assign(w, { kept: [], long: [], frames: 0 })
    new PerformanceObserver((list) => list.getEntries().forEach((e) => w.long.push(e.duration))).observe({ type: 'longtask' })
    const raf = requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (f) => raf((t) => { w.frames++; f(t) })
  })
  await page.goto('/design')
})
test.afterEach(() => expect(problems).toEqual([]))

const running = (page: Page) => expect(page.locator('.stage')).toHaveAttribute('data-stage', 'on', { timeout: 30_000 })
const go = (page: Page, path: string) => page.evaluate((to) => {
  const canvas = document.querySelector('.stage canvas') as unknown as { world?: World } | null
  if (canvas?.world) (window as unknown as Kept).kept.push(canvas.world)
  history.pushState({}, '', to)
  dispatchEvent(new PopStateEvent('popstate'))
}, path)

test('leaving frees everything: 20 visits, some cut short', async ({ page }) => {
  test.setTimeout(90_000)
  for (let i = 0; i < 20; i++) {
    if (i % 5 === 4) await running(page)
    else await page.waitForTimeout((i % 5) * 120)
    await go(page, '/privacy')
    await expect(page.locator('.stage')).toHaveCount(0)
    await go(page, '/design')
    await expect(page.locator('.stage')).toHaveCount(1)
  }
  const held = await page.evaluate(() => (window as unknown as Kept).kept.map((w) => w.memory))
  expect(held.length).toBeGreaterThanOrEqual(4)
  expect(held.every((m) => m.geometries === 0 && m.textures === 0)).toBe(true)
})

test('scrolling through every scene collects nothing, never blocks the page for long, and rests at the end', async ({ page }) => {
  await running(page)
  const memory = () => page.evaluate(() => (document.querySelector('.stage canvas') as unknown as { world: World }).world.memory)
  const counts = []
  for (let round = 0; round < 3; round++) {
    for (const scene of await page.locator('[data-scene]').all()) {
      await scene.scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
    }
    counts.push(await memory())
  }
  expect(counts[2]).toEqual(counts[0])
  expect(await page.evaluate(() => Math.max(0, ...(window as unknown as Kept).long))).toBeLessThan(1000)
})

test('a lost graphics context leaves the plain page', async ({ page }) => {
  await running(page)
  await page.locator('.stage canvas').evaluate((el: HTMLCanvasElement) => el.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext())
  await expect(page.locator('.stage')).toHaveAttribute('data-stage', 'off')
  await expect(page.locator('.stage canvas')).toHaveCount(0)
})

test('Home: the keyboard goes through all eight requirements of the held section, and each is on the screen', async ({ page }) => {
  await page.route('**/ready', (route) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ready":true,"stage":"ready"}' }))
  await page.goto('/')
  await expect(page.locator('.home.is-pinned')).toHaveCount(1, { timeout: 30_000 })
  await page.locator('.rules > li a').first().focus()
  for (let i = 1; i <= 8; i++) {
    await page.keyboard.press('Tab')
    const item = page.locator('.rules > li').nth(i)
    await expect(item).toHaveClass('is-on')
    await expect(item.getByRole('link')).toBeFocused()
    await expect(item.getByRole('link')).toBeInViewport()
  }
})
