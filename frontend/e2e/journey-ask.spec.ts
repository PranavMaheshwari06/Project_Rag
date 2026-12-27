// Journey 2 (D2): ask -> sources -> follow-ups against the real API without a model, nothing stubbed. Skipped unless
// asked for. It asks six questions, which is the API's limit per minute: start the API afresh for each screen size.
//   API:  CORS_ORIGINS=http://localhost:4173 GEMINI_API_KEY= make run
//   here: VITE_API_BASE=http://localhost:8000 npm run build && REAL_API=1 npx playwright test journey-ask --project=desktop
// The agent's live steps need a model: smoke.spec.ts plays them from a recorded stream.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

test.skip(!process.env.REAL_API, 'needs the real API on :8000')

async function accessible(page: Page) {
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })) // nothing half under the fixed header
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

/** Types the question and gives back its turn on screen, with what went over the wire. */
async function ask(page: Page, question: string) {
  const response = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/chat/stream'))
  await page.getByLabel('Your question').fill(question)
  await page.getByLabel('Your question').press('Enter')
  const res = await response
  expect(res.status()).toBe(200)
  const answer = JSON.parse(/event: answer\ndata: (.*)/.exec(await res.text())![1])
  return { turn: page.getByRole('article', { name: question }), answer, sent: res.request().postDataJSON(), id: res.headers()['x-request-id'] }
}

test('journey 2: an answer with its source, a refusal, the pointers, a pasted page, the details tick and a note', async ({ page }) => {
  test.setTimeout(180_000) // a cold API loads the search models on the first question
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  let asked = 0
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/chat/stream') && asked++)

  // checked details come from a check made in this tab
  await page.goto('/check?programme=tum-m-sc-informatics')
  await page.getByLabel('Country of your degree').selectOption('India')
  await page.getByRole('button', { name: 'Check 1 programme' }).click()
  await expect(page.getByRole('region', { name: 'Your result' })).toBeVisible()
  await page.goto('/ask')
  await accessible(page)

  // answered, and a numbered source opens its official page
  const fee = await ask(page, 'What is the semester fee at TUM?')
  expect(fee.answer).toMatchObject({ refused: false, coverage: null })
  const cited = fee.answer.citations[0]
  await fee.turn.getByRole('button', { name: `Source 1: ${cited.title}` }).first().click()
  const picked = fee.turn.getByRole('region', { name: /^Sources?\b/ }).locator('[aria-current="true"]')
  await expect(picked).toContainText(cited.title)
  await expect(picked.getByRole('link')).toHaveAttribute('href', new URL(cited.url).href)
  await accessible(page)

  // a note about that answer, stored in the API's local feedback file
  await fee.turn.getByRole('button', { name: 'Report a problem' }).click()
  await fee.turn.getByLabel('What is wrong with this answer?').fill('Browser journey test note')
  await fee.turn.getByRole('checkbox', { name: /may be stored/ }).check()
  await accessible(page)
  await fee.turn.getByRole('button', { name: 'Send note' }).click()
  await expect(fee.turn).toContainText(`Saved for 90 days. Reference: ${fee.id}`)

  // refused: nothing in the pages says it
  const pizza = await ask(page, 'What is the best pizza topping?')
  expect(pizza.answer).toMatchObject({ refused: true, coverage: null })
  await expect(pizza.turn).toContainText('Without an official answer, we do not guess.')
  await expect(pizza.turn.getByRole('region', { name: /^Sources?\b/ })).toHaveCount(0)

  // outside what is covered: a pointer, never another university's rules
  const hamburg = await ask(page, 'What are the admission requirements for the MSc at the University of Hamburg?')
  expect(hamburg.answer).toMatchObject({ refused: true, citations: [], coverage: { scope: 'uncovered_university' } })
  await expect(hamburg.turn).toContainText("that university isn't covered here yet")
  await expect(hamburg.turn.getByRole('link', { name: /^DAAD international programmes database/ })).toBeVisible()
  const canada = await ask(page, 'How do I apply for a masters in computer science in Canada?')
  expect(canada.answer).toMatchObject({ refused: true, citations: [], coverage: { scope: 'other_country' } })
  await expect(canada.turn).toContainText("I don't have information on studying outside Germany")
  await expect(canada.turn.getByRole('link', { name: /^DAAD: requirements for studying in Germany/ })).toBeVisible()
  await accessible(page)

  // a pasted page is quoted and marked as unchecked
  await page.getByRole('button', { name: 'Add the text of a page' }).click()
  await page.getByLabel('Pasted page').fill('The room deposit is 450 EUR and is paid before you move in.')
  const deposit = await ask(page, 'How much is the room deposit?')
  expect(deposit.sent.user_source).toContain('450 EUR')
  await expect(deposit.turn).toContainText('Not verified: this answer uses text you pasted')
  await expect(deposit.turn).toContainText('450 EUR')

  // the tick sends the checked details, and without a model the answer says they were not used
  const tick = page.getByRole('checkbox', { name: 'Use the details I checked' })
  await tick.check()
  await expect(page.getByLabel('Pasted page')).toHaveCount(0)
  const aps = await ask(page, 'Do I need APS for TUM?')
  expect(aps.sent).toMatchObject({ profile: { degree_country: 'India' }, profile_confirmed: true })
  await expect(aps.turn).toContainText('Your details were not used: only a written answer can use them, and none is available right now.')
  await accessible(page)

  // a reload keeps the conversation without asking again; the tick starts off
  await page.reload()
  await expect(page.getByRole('article')).toHaveCount(6)
  await expect(hamburg.turn).toContainText('covered here yet')
  await expect(deposit.turn).toContainText('Not verified: this answer uses text you pasted')
  await expect(tick).not.toBeChecked()
  expect(asked).toBe(6)
  expect(problems).toEqual([])
})
