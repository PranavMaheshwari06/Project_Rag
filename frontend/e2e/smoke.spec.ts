import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const ROUTES = ['/', '/check', '/ask', '/tracker', '/trust', '/technical', '/nope']

for (const route of ROUTES) {
  test(`${route}: accessible, same-origin only, no layout shift`, async ({ page, baseURL }) => {
    const problems: string[] = []
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('request', (r) => !r.url().startsWith(`${baseURL}/`) && problems.push(`off-origin: ${r.url()}`))
    await page.addInitScript(() => {
      const w = window as unknown as { cls: number }
      w.cls = 0
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
          if (!e.hadRecentInput) w.cls += e.value
      }).observe({ type: 'layout-shift', buffered: true })
    })

    const response = await page.goto(route)
    expect(response?.headers()['content-security-policy']).toContain("default-src 'self'")
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.fonts.check('16px Inter'))).toBe(true)

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(axe.violations).toEqual([])

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const small = await page.locator('a:not(.skip-link), button').evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.textContent),
    )
    expect(small).toEqual([])
    expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBeLessThan(0.02)
    expect(problems).toEqual([])
  })
}

test('/design is not in the production build', async ({ page }) => {
  await page.goto('/design')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
})

test('keyboard: skip link reaches the content, navigation moves focus there', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ask' }).press('Enter')
  await expect(page).toHaveURL('/ask')
  await expect(page.getByRole('main')).toBeFocused()
})
