// The 3D itself. Needs a graphics card, so it runs only with SCENE_GPU=1 (playwright.config.ts), never in CI.
import { expect, test, type Page } from '@playwright/test'

type Handle = { world: { memory: { geometries: number; textures: number } } }
type Kept = { kept: Handle['world'][]; long: number[] }

let problems: string[]
test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  await page.addInitScript(() => {
    const w = window as unknown as Kept
    w.kept = []
    w.long = []
    new PerformanceObserver((list) => list.getEntries().forEach((e) => w.long.push(e.duration))).observe({ type: 'longtask' })
  })
  await page.goto('/design')
})
test.afterEach(() => expect(problems).toEqual([]))

const running = (page: Page) => expect(page.locator('.scene')).toHaveAttribute('data-stage', 'on', { timeout: 30_000 })
const keep = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector('.scene canvas') as unknown as Handle | null
  if (canvas?.world) (window as unknown as Kept).kept.push(canvas.world)
})
const memory = (page: Page) => page.evaluate(() => (window as unknown as Kept).kept.map((w) => w.memory))
const scroll = (page: Page) => page.locator('.scene').scrollIntoViewIfNeeded()

test('leaving frees everything: 20 visits, some cut short, two complete', async ({ page }) => {
  test.setTimeout(90_000)
  for (let i = 0; i < 20; i++) {
    await scroll(page)
    if (i % 10 === 9) await running(page)
    else await page.waitForTimeout((i % 10) * 90) // leaves while it loads, builds or prepares its shaders
    await keep(page)
    await page.evaluate(() => {
      history.pushState({}, '', '/privacy')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page.locator('.scene')).toHaveCount(0)
    await page.evaluate(() => {
      history.pushState({}, '', '/design')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page.locator('.scene')).toHaveCount(1)
  }
  await scroll(page)
  await running(page)
  const held = await memory(page)
  expect(held.length).toBeGreaterThanOrEqual(2)
  expect(held.every((m) => m.geometries === 0 && m.textures === 0)).toBe(true)
})

test('changing bridges does not collect shapes or textures', async ({ page }) => {
  await scroll(page)
  await running(page)
  await keep(page)
  const counts: { geometries: number; textures: number }[] = []
  for (let i = 0; i < 6; i++) {
    for (const name of ['One finished bridge', 'Two, one not checked yet', 'No bridge', 'Five bridges']) {
      await page.getByRole('button', { name }).click()
      await page.waitForTimeout(name === 'Five bridges' ? 1500 : 150)
    }
    counts.push((await memory(page))[0])
  }
  expect(counts[5]).toEqual(counts[1])
  await running(page)
})

test('it stays smooth, and starting never blocks the page for long', async ({ page }) => {
  await scroll(page)
  await running(page)
  await page.waitForTimeout(500)
  const { median, longest } = await page.evaluate(() => new Promise<{ median: number; longest: number }>((done) => {
    const times: number[] = []
    let last = performance.now()
    const tick = (t: number) => {
      times.push(t - last)
      last = t
      if (times.length < 180) requestAnimationFrame(tick)
      else done({ median: times.sort((a, b) => a - b)[90], longest: Math.max(...(window as unknown as Kept).long) })
    }
    requestAnimationFrame(tick)
  }))
  expect(median).toBeLessThan(20)
  expect(longest).toBeLessThan(1000)
})

test('a click on a bridge chooses it, a drag does not, a lost graphics context brings the picture back', async ({ page }) => {
  await scroll(page)
  await running(page)
  const all = page.getByRole('button', { name: 'Visit all' })
  const canvas = page.locator('.scene canvas'), box = (await canvas.boundingBox())!
  let spot: { x: number; y: number } | undefined
  for (let i = 1; i < 10 && !spot; i++) {
    const at = { x: box.x + (box.width * (i + 2)) / 13, y: box.y + box.height * 0.6 }
    await page.mouse.move(at.x, at.y)
    if (await canvas.evaluate((el) => el.style.cursor === 'pointer')) spot = at
  }
  expect(spot).toBeDefined()
  await page.mouse.down()
  await page.mouse.move(spot!.x + 60, spot!.y)
  await page.mouse.up()
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(spot!.x, spot!.y)
  await page.waitForTimeout(500)
  for (let i = 1; i < 10; i++) { // the model has turned: look for a bridge again
    await page.mouse.move(box.x + (box.width * (i + 2)) / 13, spot!.y)
    if (await canvas.evaluate((el) => el.style.cursor === 'pointer')) break
  }
  await page.mouse.down()
  await page.mouse.up()
  await expect(all).toHaveAttribute('aria-pressed', 'false')

  await canvas.evaluate((el: HTMLCanvasElement) => el.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext())
  await expect(page.locator('.scene')).toHaveAttribute('data-stage', 'off')
  await expect(page.locator('.scene img')).toHaveCSS('opacity', '1')
})

test('Home: one scene moves between the first picture and the four steps, without collecting anything', async ({ page }) => {
  await page.goto('/')
  await running(page)
  await keep(page)
  const steps = page.locator('.home-path-scene'), hero = page.locator('.home-hero-scene')
  const counts: { geometries: number; textures: number }[] = []
  for (let i = 0; i < 4; i++) {
    await steps.scrollIntoViewIfNeeded()
    await expect(steps.locator('canvas')).toHaveCount(1)
    await expect(hero.locator('picture')).toHaveCount(1)
    await page.waitForTimeout(1200)
    await page.evaluate(() => scrollTo(0, 0))
    await expect(hero.locator('canvas')).toHaveCount(1)
    await page.waitForTimeout(1500)
    counts.push((await memory(page))[0])
  }
  expect(counts[3]).toEqual(counts[1])
  await expect(page.locator('.scene')).toHaveAttribute('data-stage', 'on')
  expect(await page.evaluate(() => Math.max(...(window as unknown as Kept).long))).toBeLessThan(1000)
})
