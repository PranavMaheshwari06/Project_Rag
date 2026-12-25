import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// the dev-only board shows every primitive, so axe (with real colour contrast) covers each one here
test('/design: every primitive is accessible, no overflow, 44 px targets', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  await page.goto('/design')
  await expect(page.getByRole('heading', { level: 1, name: 'The system behind every screen.' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // stop the demo loop, then wait for the one-shot animations to end, so contrast is measured on final frames
  await page.getByRole('button', { name: 'Pause motion' }).click()
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  )

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
    )
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(axe.violations, colorScheme).toEqual([])
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const small = await page.locator('a:not(.skip-link), button, select, input:not([type=radio]), .q-options label').evaluateAll((els) =>
    els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 44).map((el) => el.textContent),
  )
  expect(small).toEqual([])

  await page.getByRole('button', { name: 'Primary action' }).click()
  await expect(page.getByRole('status')).toContainText('This is the toast')
  await expect(page.getByRole('status')).toHaveText('', { timeout: 5000 })
  expect(problems).toEqual([])
})

test('/design: Pause stops the demos; reduced motion shows still frames and keeps the toast visible', async ({ page }) => {
  await page.goto('/design')
  const pause = page.getByRole('button', { name: 'Pause motion' })
  await pause.click()
  await expect(pause).toHaveAttribute('aria-pressed', 'true')
  expect(await page.locator('.m-spin').evaluate((el) => getComputedStyle(el).animationPlayState)).toBe('paused')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  expect(await page.locator('.m-spin').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
  await page.getByRole('button', { name: 'Primary action' }).click()
  await expect(page.locator('.toast')).toHaveCSS('opacity', '1')
})

test('/design: high contrast mode still shows buttons, the chosen answer and the answer sheet', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/design')
  const border = (el: Element) => getComputedStyle(el).borderTopWidth
  expect(await page.getByRole('button', { name: 'Primary action' }).evaluate(border)).toBe('2px')
  expect(await page.locator('.sheet').evaluate(border)).toBe('2px')

  const fill = (el: Element) => getComputedStyle(el.nextElementSibling!).backgroundColor
  const [taken, none] = [page.getByRole('radio', { name: 'I took it' }), page.getByRole('radio', { name: 'I have none' })]
  await taken.check()
  expect(await taken.evaluate(fill)).not.toBe(await none.evaluate(fill))
})

test('/design: without a fast graphics card the scene keeps its still picture, by day and by night', async ({ page }) => {
  await page.goto('/design')
  const scene = page.locator('.scene')
  await scene.scrollIntoViewIfNeeded()
  await expect(scene).toHaveAttribute('data-stage', 'off')
  await expect(scene.locator('canvas')).toHaveCount(0)
  const picture = () => scene.locator('img').evaluate((el: HTMLImageElement) => (el.complete && el.naturalWidth ? new URL(el.currentSrc).pathname : ''))
  const shape = page.viewportSize()!.width <= 700 ? 'tall' : 'wide'
  await expect.poll(picture).toBe(`/scene/day-${shape}.webp`)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(picture).toBe(`/scene/night-${shape}.webp`)
  await page.getByRole('button', { name: 'View: lane' }).click()
  await expect(scene).toContainText('The 3D model cannot run here.')
})
