import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const ROUTES = ['/', '/check', '/ask', '/example', '/tracker', '/trust', '/technical', '/privacy', '/nope']
// the build points at this API (`VITE_API_BASE=http://localhost:8000 npm run build`); every test answers /ready itself
const API = 'http://localhost:8000'

/** /ready answers these in turn (the last repeats); a warm server by default */
async function serveReady(page: Page, ...stages: string[]) {
  const answers = stages.length ? stages : ['ready']
  await page.route(`${API}/ready`, (route) => {
    const stage = answers.length > 1 ? answers.shift()! : answers[0]
    const ready = stage === 'ready'
    return route.fulfill({
      status: ready ? 200 : 503,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ ready, stage }),
    })
  })
}

// the shape of GET /programmes (schema Programme); two programmes are enough for the screens
const PROGRAMMES = {
  programmes: [
    { slug: 'tum-m-sc-informatics', university: 'Technical University of Munich', programme: 'M.Sc. Informatics', degree: 'M.Sc.', intakes: ['winter', 'summer'], language_of_instruction: 'English', rules_stale: false, source_doc_ids: ['de/tum/informatics/programme'], tier: 'human' },
    { slug: 'saarland-university-m-sc-data-science-and-artificial-intelligence', university: 'Saarland University', programme: 'M.Sc. Data Science and Artificial Intelligence', degree: 'M.Sc.', intakes: ['winter'], language_of_instruction: 'English', rules_stale: false, source_doc_ids: ['de/saarland/dsai/programme'], tier: 'second_pass' },
  ],
}

// every page of every test reports what the security policy blocks; nothing may be blocked
let blocked: string[] = []
test.afterEach(() => expect(blocked).toEqual([]))

test.beforeEach(async ({ page }) => {
  blocked = []
  await page.exposeFunction('reportBlocked', (what: string) => blocked.push(what))
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      (window as unknown as { reportBlocked: (what: string) => void }).reportBlocked(`${e.effectiveDirective} ${e.blockedURI}`),
    ),
  )
  await serveReady(page)
  await page.route(`${API}/programmes`, (route) =>
    route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(PROGRAMMES) }),
  )
  await page.route(`${API}/quota`, (route) =>
    route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ state: 'ok', left: 2, limit: 3, retry_after_s: 0 }) }),
  )
})

for (const route of ROUTES) {
  test(`${route}: accessible, same-origin only, no layout shift`, async ({ page, baseURL }) => {
    const problems: string[] = []
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(e.message))
    const own = (url: string) => url.startsWith(`${baseURL}/`) || url.startsWith(`${API}/`)
    page.on('request', (r) => !own(r.url()) && problems.push(`off-origin: ${r.url()}`))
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
    const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/['"]/g, '')))
    expect(loaded).toEqual(expect.arrayContaining(['Playfair Display', 'Lato']))

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(axe.violations, colorScheme).toEqual([])
    }

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    // the numbers in an answer stay small in the line; the area that can be tapped is their ::after
    const small = await page.locator('a:not(.skip-link), button:not(.cite)').evaluateAll((els) =>
      els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 44).map((el) => el.textContent),
    )
    expect(small).toEqual([])
    expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBeLessThan(0.02)
    expect(problems).toEqual([])
  })
}

test('the listener for blocked content works: an inline script and a foreign picture are both reported', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.ran = true'
    document.body.append(script)
    document.body.append(Object.assign(new Image(), { src: 'https://not-our-site.example/x.png' }))
  })
  await expect.poll(() => blocked.map((b) => b.split(' ')[0]).sort()).toEqual(['img-src', 'script-src-elem'])
  expect(await page.evaluate(() => 'ran' in window)).toBe(false)
  blocked = []
})

for (const gone of ['/tracker', '/trust', '/technical'])
  test(`${gone} leads home`, async ({ page }) => {
    await page.goto(gone)
    await expect(page).toHaveURL('/')
  })

test('Home works while the server sleeps, and a question typed there reaches Ask without being sent', async ({ page }) => {
  await page.unrouteAll()
  const calls: string[] = []
  let ready = false
  await page.route(`${API}/**`, (route) => {
    calls.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`)
    return ready && route.request().url().endsWith('/ready')
      ? route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ready: true, stage: 'ready' }) })
      : route.abort()
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Do you meet the requirements for a German master’s?')
  await page.getByRole('button', { name: 'Does RWTH Data Science take the General Training IELTS?' }).click()
  await expect(page.locator('.reply')).toContainText('academic IELTS')
  const cite = page.locator('.reply').getByRole('button', { name: /^Source 1:/ })
  expect(await cite.evaluate((el) => parseFloat(getComputedStyle(el, '::after').height))).toBeGreaterThanOrEqual(44)
  await cite.click()
  await expect(page.locator('.source mark')).toBeInViewport()
  await expect(page.locator('.source')).toContainText('RWTH Aachen University')
  const out = await page.locator('a[href^="http"]').evaluateAll((els) => els.map((el) => [el.getAttribute('rel'), el.getAttribute('target')].join()))
  expect(out.length).toBeGreaterThan(0)
  expect(new Set(out)).toEqual(new Set(['noopener noreferrer,_blank']))
  const box = page.getByLabel('Your own question')
  await box.fill('Is my zebra diploma enough?')
  await page.getByRole('heading', { name: 'How we test the checks and answers' }).scrollIntoViewIfNeeded()
  expect(new Set(calls)).toEqual(new Set(['GET /ready'])) // only whether the server is awake, which also wakes it

  ready = true
  await box.press('Enter')
  await expect(page).toHaveURL('/ask')
  await expect(page.getByLabel('Your question')).toHaveValue('Is my zebra diploma enough?')
  await expect(page.getByLabel('Your question')).toBeFocused()
  expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
  const kept = await page.evaluate(() => JSON.stringify([history.state, { ...localStorage }, { ...sessionStorage }, document.title]))
  expect(kept).not.toContain('zebra')
})

test('Home leads to Check with the programmes of a university chosen', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Munich ?TUM/ }).click()
  await page.getByRole('link', { name: 'Check these 2 programmes' }).click()
  await expect(page).toHaveURL(/\/check\?programme=tum-.*&programme=tum-/)
  await expect(page.getByRole('checkbox', { name: 'Technical University of Munich: M.Sc. Informatics' })).toBeChecked()
})

test('Home without 3D is whole: flat pictures, every requirement in a list, nothing pinned', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.stage')).toHaveAttribute('data-stage', 'off')
  await expect(page.locator('.home.is-flat')).toHaveCount(1)
  await expect(page.locator('.stage canvas, [data-track]')).toHaveCount(0)
  await expect(page.locator('.strip')).toBeVisible()
  for (const step of [1, 8]) await expect(page.getByText(`Requirement ${step} of 8`)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'The result: two things left to do' })).toBeVisible()
})

test('Home: the footer leads to a part of the page, below the header', async ({ page }) => {
  await page.goto('/privacy')
  await page.getByRole('contentinfo').getByRole('link', { name: 'How a check works' }).click()
  await expect(page).toHaveURL('/#how')
  const heading = page.getByRole('heading', { name: 'Where does a result come from?' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport({ ratio: 1 })
  const [top, header] = await Promise.all([heading.evaluate((el) => el.getBoundingClientRect().top), page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().bottom)])
  expect(top).toBeGreaterThanOrEqual(header)
})

test('the first scripts do not contain the 3D library', async ({ page, request }) => {
  await page.goto('/')
  const first = await page.locator('script[src], link[rel=modulepreload]').evaluateAll((els) => els.map((el) => el.getAttribute('src') ?? el.getAttribute('href')!))
  expect(first.length).toBeGreaterThan(0)
  for (const file of first) expect(await (await request.get(file)).text()).not.toContain('WebGLRenderer')
})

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

test('high contrast mode still marks the current screen in the header', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/ask')
  const line = (name: string) =>
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).evaluate((el) => getComputedStyle(el).textDecorationLine)
  expect([await line('Ask'), await line('Check')]).toEqual(['underline', 'none'])
})

test('a footer link opens the next page at its top', async ({ page }) => {
  await page.goto('/example')
  await expect(page.getByRole('region', { name: 'Every requirement' })).toBeVisible()
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy notice')
  await expect(page.getByRole('main')).toBeFocused()
  expect(await page.evaluate(() => scrollY)).toBe(0) // the header too: focus must not scroll past it
})

test('a warm server never shows the Waking screen', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { sawWaking: boolean }
    w.sawWaking = false
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Start-up progress"]')) w.sawWaking = true
    }).observe(document, { subtree: true, childList: true })
  })
  await page.goto('/check')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your profile')
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => (window as unknown as { sawWaking: boolean }).sawWaking)).toBe(false)
})

test('Check: a reload keeps the programmes (URL) and what was typed (tab storage), with no empty-then-filled frame', async ({ page }) => {
  await page.goto('/check')
  await page.getByRole('checkbox', { name: /M\.Sc\. Informatics/ }).check()
  await page.getByRole('radio', { name: 'Summer' }).check() // fails if the tick lags behind the click
  await page.getByLabel('Country of your degree').selectOption('India')
  await page.getByLabel('Total credits').fill('about 240')
  await page.getByLabel('Your grade').focus()
  await expect(page.getByText('Enter a number, like 8.1, or leave it empty.')).toBeVisible()
  await expect(page).toHaveURL(/programme=tum-m-sc-informatics/)

  await page.addInitScript(() => {
    // record the first value the box ever shows after the reload
    const w = window as unknown as { firstValue?: string }
    new MutationObserver(() => {
      const box = document.getElementById('f-degree_country') as HTMLSelectElement | null
      if (box && w.firstValue === undefined) w.firstValue = box.value
    }).observe(document, { subtree: true, childList: true })
  })
  await page.reload()
  await expect(page.getByLabel('Country of your degree')).toHaveValue('India')
  expect(await page.evaluate(() => (window as unknown as { firstValue?: string }).firstValue)).toBe('India')
  await expect(page.getByRole('checkbox')).toHaveCount(1) // only what is chosen, until one asks for all
  await expect(page.getByRole('checkbox', { name: 'Technical University of Munich: M.Sc. Informatics' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Summer' })).toBeChecked()
})

test('Check: submitting shows the report, accessible, kept on reload, and sends no empty box', async ({ page }) => {
  // a real engine response for a synthetic profile, written by the backend (scripts/export_ui_demo.py)
  const demo = readFileSync(new URL('../src/generated/demo/india-cs.json', import.meta.url), 'utf8')
  let sent: Record<string, unknown> = {}
  let checks = 0
  await page.route(`${API}/eligibility/check`, (route) => {
    checks++
    sent = route.request().postDataJSON()
    return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: demo })
  })
  const said: string[] = []
  page.on('console', (m) => said.push(m.text()))
  await page.goto('/check?programme=tum-m-sc-informatics')
  await page.getByLabel('Degree title').fill('Zebra studies')
  await page.getByLabel('Country of your degree').selectOption('India')
  expect(checks).toBe(0) // nothing is sent before the button is pressed
  await page.getByRole('button', { name: 'Check 1 programme' }).click()
  const result = page.getByRole('region', { name: 'Your result' })
  await expect(result).toContainText('M.Sc. Informatics')
  await expect(result.getByRole('heading', { name: 'Your result' })).toBeFocused()
  expect(sent.profile).toEqual({ schema_version: 'profile-v5', degree_country: 'India', degree_title: 'Zebra studies' })
  await expect(result.getByRole('region', { name: 'German grade' })).toContainText('2.14')
  // the answers stay in this tab: not in the address, the title, the console or the storage that outlives it
  expect(await page.evaluate(() => JSON.stringify([location.href, document.title, history.state, { ...localStorage }]))).not.toMatch(/zebra/i)
  expect(said.join()).not.toMatch(/zebra/i)

  // the report: a quoted sentence opens on request, its official page links out from the allow-list
  const aps = result.locator('details').filter({ hasText: 'APS certificate' })
  await expect(aps.locator('mark')).toBeHidden()
  await aps.locator('summary').click()
  await expect(aps.locator('mark')).toContainText('German Evaluation Center')
  await expect(aps.getByRole('link', { name: /www\.cit\.tum\.de/ })).toHaveAttribute('href', /^https:\/\/www\.cit\.tum\.de\//)
  await page.getByRole('button', { name: /Data Science/, pressed: false }).click()
  await expect(result.getByRole('region', { name: 'Saarland University' })).toContainText('Deadline passed')
  // axe reads colours mid-animation; the chips and the sentence settle first
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // the report lives as long as the tab: a reload shows it again without a new request
  await page.reload()
  await expect(page.getByRole('region', { name: 'Your result' })).toContainText('M.Sc. Informatics')
  expect(checks).toBe(1)
})

test('the example report: every requirement open is accessible, easy to touch, and works by keyboard', async ({ page }) => {
  await page.goto('/example')
  await page.getByRole('button', { name: /^Saarland/ }).focus()
  await page.keyboard.press('Enter')
  const rows = page.getByRole('region', { name: 'Saarland University' }).locator('details')
  await rows.first().locator('summary').focus()
  await page.keyboard.press('Enter')
  await expect(rows.first().locator('blockquote').first()).toBeVisible()
  await page.keyboard.press('Tab') // its official page
  expect(await page.evaluate(() => (document.activeElement as HTMLAnchorElement).href)).toMatch(/^https:\/\/[^/]*uni-saarland\.de\//)
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)))
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const small = await page.locator('main :is(button, summary, .btn, .link-row a)').evaluateAll((all) =>
    all.filter((e) => e.getBoundingClientRect().height < 44).map((e) => `${e.textContent} ${e.getBoundingClientRect().height}`))
  expect(small).toEqual([])
})

test('Ask: a streamed answer with its source, accessible, kept on reload without asking again', async ({ page }) => {
  // a transcript the real route wrote (make transcripts)
  const transcript = readFileSync(new URL('../fixtures/chat/auto-escalated.sse', import.meta.url), 'utf8')
  let asked = 0
  await page.route(`${API}/chat/stream`, (route) => {
    asked++
    return route.fulfill({ contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: transcript })
  })
  await page.goto('/ask')
  await page.getByLabel('Your question').fill('What is the semester fee at TUM?')
  await page.getByLabel('Your question').press('Enter')
  const turn = page.getByRole('article', { name: 'What is the semester fee at TUM?' })
  await expect(turn).toContainText('The semester fee is 85 EUR')
  await turn.getByRole('button', { name: /^Source 1/ }).click()
  const sources = turn.getByRole('region', { name: 'Source' })
  await expect(sources.locator('[aria-current="true"]')).toContainText('Fees and charges (1)')
  await expect(sources.getByRole('link')).toHaveAttribute('href', 'https://www.tum.de/en/fees-1')
  await turn.getByText(/How this was answered/).click()
  await expect(turn).toContainText('Looking further')

  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  // citation numbers stay small in the line (canvas); their tap area is the ::after, checked on its own
  const small = await page.locator('a:not(.skip-link), button:not(.cite), summary').evaluateAll((els) =>
    els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 44).map((el) => el.textContent),
  )
  expect(small).toEqual([])
  const marker = turn.getByRole('button', { name: /^Source 1/ })
  expect(await marker.evaluate((el) => parseFloat(getComputedStyle(el, '::after').height))).toBeGreaterThanOrEqual(42)

  await page.reload()
  await expect(turn).toContainText('The semester fee is 85 EUR')
  expect(asked).toBe(1)
})

test('Ask extras: the checked details, a pasted page and a note work, accessibly, on desktop and phone', async ({ page }) => {
  const cors = { 'access-control-allow-origin': '*' }
  const demo = readFileSync(new URL('../src/generated/demo/india-cs.json', import.meta.url), 'utf8')
  const transcript = readFileSync(new URL('../fixtures/chat/oneshot-pasted.sse', import.meta.url), 'utf8')
  const asked: Record<string, unknown>[] = []
  let note: Record<string, unknown> = {}
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  await page.route(`${API}/eligibility/check`, (route) => route.fulfill({ contentType: 'application/json', headers: cors, body: demo }))
  await page.route(`${API}/chat/stream`, (route) => {
    asked.push(route.request().postDataJSON())
    return route.fulfill({ contentType: 'text/event-stream', headers: { ...cors, 'access-control-expose-headers': 'x-request-id', 'x-request-id': 'req_e2e' }, body: transcript })
  })
  await page.route(`${API}/feedback`, (route) => {
    note = route.request().postDataJSON()
    return route.fulfill({ status: 201, contentType: 'application/json', headers: cors, body: JSON.stringify({ stored: true, kept_days: 90 }) })
  })

  // the details come from a check made in this tab
  await page.goto('/check?programme=tum-m-sc-informatics')
  await page.getByLabel('Country of your degree').selectOption('India')
  await page.getByRole('button', { name: 'Check 1 programme' }).click()
  await expect(page.getByRole('region', { name: 'Your result' })).toBeVisible()
  await page.goto('/ask')
  const tick = page.getByRole('checkbox', { name: 'Use the details I checked' })
  await expect(tick).not.toBeChecked()
  await tick.check()
  await page.getByLabel('Your question').fill('Do I need APS?')
  await page.getByLabel('Your question').press('Enter')
  await expect(page.getByRole('article', { name: 'Do I need APS?' })).toBeVisible()
  expect(asked[0]).toMatchObject({ profile: { degree_country: 'India' }, profile_confirmed: true, intake: 'winter' })
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Use the details I checked' })).not.toBeChecked()

  // a pasted page replaces the details; the answer that used it is headed unverified
  await page.getByRole('button', { name: 'Add the text of a page' }).click()
  await page.getByLabel('Pasted page').fill('Tuition is 0 EUR.')
  await page.getByLabel('Your question').fill('Is there a fee?')
  await page.getByLabel('Your question').press('Enter')
  const turn = page.getByRole('article', { name: 'Is there a fee?' })
  await expect(turn).toContainText('Not verified: this answer uses text you pasted')
  expect(asked[1]).toMatchObject({ user_source: 'Tuition is 0 EUR.' })
  expect(asked[1]).not.toHaveProperty('profile')

  // report a problem
  await turn.getByRole('button', { name: 'Report a problem' }).click()
  await turn.getByLabel('What is wrong with this answer?').fill('The fee is not 85 EUR')
  await turn.getByRole('checkbox', { name: /may be stored/ }).check()
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })) // nothing half under the fixed header
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const small = await page.locator('a:not(.skip-link), button:not(.cite), summary, .ask-tick').evaluateAll((els) =>
    els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 44).map((el) => el.textContent),
  )
  expect(small).toEqual([])
  await turn.getByRole('button', { name: 'Send note' }).click()
  await expect(turn).toContainText('Saved for 90 days. Reference: req_e2e')
  expect(note).toEqual({ request_id: 'req_e2e', note: 'The fee is not 85 EUR', consent: true })
  expect(problems).toEqual([])
})

test('Ask: a reload during an answer shows it as interrupted', async ({ page }) => {
  await page.route(`${API}/chat/stream`, () => {}) // never answered
  await page.goto('/ask')
  await page.getByRole('button', { name: 'Do I need APS for TUM?' }).click()
  await expect(page.getByRole('button', { name: 'Answering…' })).toBeVisible()
  await page.reload()
  const turn = page.getByRole('article', { name: 'Do I need APS for TUM?' })
  await expect(turn).toContainText('This answer was interrupted.')
  await expect(turn.getByRole('button', { name: 'Ask again' })).toBeVisible()
})

test('a cold server: the start-up screen follows the real stages, is accessible, then the screen opens by itself', async ({ page }) => {
  await page.unrouteAll()
  await serveReady(page, 'starting', 'loading_models', 'loading_models', 'ready')
  await page.goto('/check')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One moment. We are waking up.')
  const current = page.locator('[aria-current="step"] b')
  await expect(current).toHaveText('Loading the search models')
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Good morning. Check opens now.', { timeout: 15_000 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your profile')
  await expect(page.getByRole('main')).toBeFocused()
})

test('a question typed on Home waits on the start-up screen and is in the box of Ask afterwards, unsent', async ({ page }) => {
  await page.unrouteAll()
  let ready = false
  const calls: string[] = []
  await page.route(`${API}/**`, (route) => {
    calls.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`)
    return route.fulfill({ status: ready ? 200 : 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ready, stage: ready ? 'ready' : 'starting' }) })
  })
  await page.goto('/')
  await page.getByLabel('Your own question').fill('Is my zebra diploma enough?')
  await page.getByLabel('Your own question').press('Enter')
  const held = page.getByLabel('Your question waits here')
  await expect(held).toHaveValue('Is my zebra diploma enough?')
  await held.fill('Is my zebra diploma enough for TUM?')
  ready = true
  const box = page.getByLabel('Your question', { exact: true })
  await expect(box).toHaveValue('Is my zebra diploma enough for TUM?', { timeout: 15_000 })
  await expect(box).toBeFocused()
  expect(await page.evaluate(() => scrollY)).toBe(0)
  expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([])
})

test('a failed start offers a retry, and the example report works without the server', async ({ page }) => {
  await page.unrouteAll()
  await serveReady(page, 'failed')
  await page.goto('/ask')
  await expect(page.getByRole('alert')).toContainText('did not start')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.getByRole('link', { name: 'See an example report' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Example report')
  await expect(page.getByRole('region', { name: 'TUM' })).toBeVisible()
})
