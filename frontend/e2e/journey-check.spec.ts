// Journey 1 (D2): form -> check -> report against the real API, nothing stubbed. Skipped unless asked for:
//   API:  CORS_ORIGINS=http://localhost:4173 GEMINI_API_KEY= make run
//   here: VITE_API_BASE=http://localhost:8000 npm run build && REAL_API=1 npx playwright test journey-check --project=desktop --project=phone
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

test.skip(!process.env.REAL_API, 'needs the real API on :8000')

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

async function accessible(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

test('journey 1: the typed profile gives the engine answer, its sources, and survives a reload', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  const checks: unknown[] = []
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/eligibility/check') && checks.push(r.postDataJSON()))
  const answer = () => page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/eligibility/check'))
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00')) // the demo's as_of; starting year defaults to 2027

  await page.goto('/check')
  for (const name of [/M\.Sc\. Informatics/, /Data Science and Artificial Intelligence/, /TU Berlin: /, /TU Dresden: /]) await page.getByRole('checkbox', { name }).check()

  // the synthetic profile of data/eligibility/examples/synthetic_india_cs.json, typed by hand
  await page.getByLabel('Country of your degree').selectOption('India')
  await page.getByLabel('Citizenship', { exact: true }).selectOption('India')
  await page.getByLabel('Degree title').fill('B.Tech Computer Science and Engineering')
  await page.getByRole('radio', { name: 'Finished' }).check()
  await page.getByLabel('Your grade').fill('8.1')
  await page.getByLabel('Best possible grade').fill('10')
  await page.getByLabel('Lowest passing grade').fill('5')
  await page.getByRole('button', { name: /^English/ }).click()
  await page.getByRole('group', { name: 'English test' }).getByRole('radio', { name: 'IELTS Academic' }).check()
  await page.getByLabel('Overall score').fill('7.0')
  await page.getByRole('button', { name: /^Entrance tests/ }).click()
  await page.getByRole('group', { name: 'GRE General Test' }).getByRole('radio', { name: 'I took it' }).check()
  await page.getByLabel('GRE quantitative').fill('166')
  await page.getByLabel('GRE analytical writing').fill('3.5')
  await page.getByRole('group', { name: 'GATE', exact: true }).getByRole('radio', { name: 'I took it' }).check()
  await page.getByLabel('GATE paper').fill('CS')
  await page.getByLabel('GATE year').fill('2026')
  await page.getByRole('radio', { name: 'Qualified', exact: true }).check()
  await page.getByRole('button', { name: /^Money and visa/ }).click()
  await page.getByLabel('I have a uni-assist VPD').check()
  await accessible(page)

  const first = answer()
  await page.getByRole('button', { name: 'Check 4 programmes' }).click()
  const response = await first
  expect(response.status()).toBe(200)
  const profile = { schema_version: 'profile-v5', ...json('../../data/eligibility/examples/synthetic_india_cs.json') }
  expect(checks[0]).toMatchObject({ profile, intake: 'winter', starting_year: 2027, as_of: '2026-12-01' })
  expect({ ...(await response.json()), request_id: 'demo' }).toEqual(json('../src/generated/demo/india-cs.json'))

  const result = page.getByRole('region', { name: 'Your result' })
  const tum = result.getByRole('region', { name: 'TUM', exact: true })
  await expect(result.getByRole('heading', { name: 'Your result' })).toBeFocused()
  await expect(result.getByRole('region', { name: 'German grade' })).toContainText('2.14')
  await expect(tum).toContainText('Needs information or review')
  const row = (text: string) => tum.locator('details').filter({ hasText: text })
  await expect(row('APS certificate').locator('.st')).toHaveText('Not met')
  await expect(row('Proof of English proficiency').locator('.st')).toHaveText('Meets')
  await expect(row('a blocked account').locator('.st')).toHaveText('Not answered yet')
  await expect(row('TUM aptitude assessment').locator('.st')).toHaveText('Decided by the university')
  const gre = row('qualifying GATE CS scorecard')
  await expect(gre.locator('.st')).toHaveText('Meets')
  await gre.locator('summary').click()
  await expect(gre.locator('mark').first()).toBeVisible()
  await expect(gre.getByRole('link').first()).toHaveAttribute('href', /^https:\/\/[^/]*tum\.de\//)
  await accessible(page)

  // a reload keeps the form and the report, without a new request
  await page.reload()
  await expect(tum).toContainText('Needs information or review')
  await expect(page.getByLabel('Country of your degree')).toHaveValue('India')
  expect(checks).toHaveLength(1)

  // "Answer" -> answer it -> the old report goes, the new one answers the new details
  await result.getByRole('button', { name: 'Answer Country where you apply for the visa' }).click()
  await expect(page.getByLabel('Where you apply for the visa')).toBeFocused()
  await page.getByRole('group', { name: 'Proof of funds' }).getByRole('radio', { name: 'Blocked account' }).check()
  await expect(result).toHaveCount(0)
  await page.getByLabel('Blocked account amount (EUR)').fill('11904')
  await page.getByLabel('Where you apply for the visa').selectOption('India')
  const second = answer()
  await page.getByRole('button', { name: 'Check 4 programmes' }).click()
  expect((await second).status()).toBe(200)
  await expect(row('a blocked account').locator('.st')).toHaveText('Meets')
  await accessible(page)

  expect(problems).toEqual([])
})
