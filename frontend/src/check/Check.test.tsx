import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Link, MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Check from './Check'
import { loadChecked, STORAGE_KEY } from './form'
import demo from '../generated/demo/india-cs.json'

const PROGRAMMES = {
  programmes: [
    { slug: 'tum-m-sc-informatics', university: 'Technical University of Munich', programme: 'M.Sc. Informatics', degree: 'M.Sc.', intakes: ['winter', 'summer'], language_of_instruction: 'English', rules_stale: false, source_doc_ids: ['de/tum/informatics/programme'], tier: 'human' },
    { slug: 'saarland-university-m-sc-data-science-and-artificial-intelligence', university: 'Saarland University', programme: 'M.Sc. Data Science and Artificial Intelligence', degree: 'M.Sc.', intakes: ['winter'], language_of_instruction: 'English', rules_stale: false, source_doc_ids: ['de/saarland/dsai/programme'], tier: 'second_pass' },
  ],
}

let fetchMock: ReturnType<typeof vi.fn>
const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  fetchMock = vi.fn(async () => ok(PROGRAMMES))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

function Search() {
  return <output data-testid="search">{useLocation().search}</output>
}

async function show(path = '/check') {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Check />
      <Search />
    </MemoryRouter>,
  )
  await screen.findByRole('region', { name: /Programmes to check/ })
  return view
}

const search = () => new URLSearchParams(screen.getByTestId('search').textContent ?? '')
const section = (name: string) => screen.getByRole('button', { name: new RegExp(`^\\d?\\s*${name}`) })

describe('Check: programmes', () => {
  it('lists the programmes from /programmes and opens the picker when none is chosen', async () => {
    await show()
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/programmes$/)
    const picker = screen.getByRole('group', { name: 'All programmes' })
    expect(within(picker).getAllByRole('button').map((b) => b.textContent)).toEqual([
      '+Technical University of MunichM.Sc. Informatics',
      '+Saarland UniversityM.Sc. Data Science and Artificial Intelligence',
    ])
    expect(screen.getByText('Choose at least one programme.')).toBeTruthy()
  })

  it('choosing and removing a programme keeps the choice in the URL', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: /M\.Sc\. Informatics/, pressed: false }))
    expect(search().getAll('programme')).toEqual(['tum-m-sc-informatics'])
    expect(screen.getByRole('region', { name: /Programmes to check/ }).textContent).toContain('1 selected')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Technical University of Munich M.Sc. Informatics' }))
    expect(search().getAll('programme')).toEqual([])
  })

  it('reads programmes, intake and year from the URL and drops unknown slugs', async () => {
    const later = String(new Date().getFullYear() + 2)
    await show(`/check?programme=tum-m-sc-informatics&programme=made-up&intake=summer&year=${later}`)
    expect(screen.getByRole('button', { name: 'Remove Technical University of Munich M.Sc. Informatics' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Remove .*made-up/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Summer', pressed: true })).toBeTruthy()
    expect((screen.getByLabelText('Starting year') as HTMLSelectElement).value).toBe(later)
  })

  it('removing a programme keeps the keyboard in the picker, and drops unknown slugs from the URL', async () => {
    await show('/check?programme=made-up&programme=tum-m-sc-informatics')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Technical University of Munich M.Sc. Informatics' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add a programme' }))
    expect(search().getAll('programme')).toEqual([])
  })

  it('the intake and year go into the URL', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Summer' }))
    fireEvent.change(screen.getByLabelText('Starting year'), { target: { value: String(new Date().getFullYear()) } })
    expect(search().get('intake')).toBe('summer')
    expect(search().get('year')).toBe(String(new Date().getFullYear()))
  })

  it('a failed list offers a retry and keeps the form usable', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    render(<MemoryRouter initialEntries={['/check']}><Check /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByLabelText('Country of your degree')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('region', { name: /Programmes to check/ })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('leaving the screen cancels the list request', async () => {
    fetchMock.mockImplementationOnce(() => new Promise(() => {}))
    const { unmount } = render(<MemoryRouter initialEntries={['/check']}><Check /></MemoryRouter>)
    const signal = (fetchMock.mock.calls[0][1] as RequestInit).signal!
    expect(signal.aborted).toBe(false)
    unmount()
    expect(signal.aborted).toBe(true)
  })
})

describe('Check: sections', () => {
  it('one section is open at a time; Next section opens the next', async () => {
    await show()
    expect(section('Your degree').getAttribute('aria-expanded')).toBe('true')
    expect(section('English').getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByLabelText('Country of your degree')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next section' }))
    expect(document.activeElement).toBe(section('English'))
    expect(section('Your degree').getAttribute('aria-expanded')).toBe('false')
    expect(section('English').getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByLabelText('Country of your degree')).toBeNull()
    fireEvent.click(section('English'))
    expect(['Your degree', 'English', 'Entrance tests', 'Money and visa'].map((n) => section(n).getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false', 'false'])
  })

  it('every section says why it asks', async () => {
    await show()
    expect(screen.getByText('Why we ask').parentElement?.textContent).toMatch(/German scale/)
  })

  it('a choice can be taken back, and its follow-up boxes appear only when it applies', async () => {
    await show()
    fireEvent.click(section('Entrance tests'))
    expect(screen.queryByLabelText('GRE quantitative')).toBeNull()
    const took = within(screen.getByRole('group', { name: 'GRE General Test' })).getByRole('button', { name: 'I took it' })
    fireEvent.click(took)
    expect(took.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByLabelText('GRE quantitative')).toBeTruthy()
    fireEvent.click(took)
    expect(took.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByLabelText('GRE quantitative')).toBeNull()
  })

  it('counts the sections filled and summarises a closed one', async () => {
    await show()
    expect(screen.getByText('0 of 4 sections filled')).toBeTruthy()
    for (const [label, value] of [['Country of your degree', 'India'], ['Degree title', 'B.Tech'], ['Your grade', '8.1'], ['Best possible grade', '10'], ['Lowest passing grade', '5']])
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    expect(screen.getByText('1 of 4 sections filled')).toBeTruthy()
    fireEvent.click(section('English'))
    expect(section('Your degree').textContent).toContain('India · B.Tech · 8.1 · 10 · 5')
    expect(section('Money and visa').textContent).toContain('Not filled yet')
  })

  it('a box that is not a number says so beside it once the student leaves it', async () => {
    await show()
    const box = screen.getByLabelText('Total credits')
    fireEvent.change(box, { target: { value: 'about 240' } })
    expect(box.getAttribute('aria-invalid')).toBeNull()
    fireEvent.blur(box)
    expect(box.getAttribute('aria-invalid')).toBe('true')
    const message = document.getElementById(box.getAttribute('aria-describedby')!)
    expect(message?.textContent).toMatch(/Enter a number/)
    fireEvent.change(box, { target: { value: '240' } })
    expect(box.getAttribute('aria-invalid')).toBeNull()
  })
})

describe('Check: grade boxes', () => {
  it('the "all three" message shows once any grade box is left, even if it is not the first', async () => {
    await show()
    const best = screen.getByLabelText('Best possible grade')
    fireEvent.change(best, { target: { value: '10' } })
    fireEvent.blur(best)
    const obtained = screen.getByLabelText('Your grade')
    expect(document.getElementById(obtained.getAttribute('aria-describedby')!)?.textContent).toMatch(/all three/)
  })
})

describe('Check: countries', () => {
  it('every country box is a dropdown of the list, empty until chosen', async () => {
    await show()
    for (const label of ['Country of your degree', 'Citizenship', 'Second citizenship (optional)', 'Country where you finished school']) {
      const box = screen.getByLabelText(label) as HTMLSelectElement
      expect(box.tagName).toBe('SELECT')
      expect(box.value).toBe('')
      expect(within(box).getByRole('option', { name: 'Sri Lanka' })).toBeTruthy()
    }
    fireEvent.click(section('Money and visa'))
    expect(screen.getByLabelText('Where you apply for the visa').tagName).toBe('SELECT')
  })

  it('a restored value that is not on the list stays visible, says so at once, and stops the check', async () => {
    serve(() => ok(RESULT))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ visa_country: 'Indian' }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    expect(checkCalls()).toHaveLength(0)
    const box = screen.getByLabelText('Where you apply for the visa') as HTMLSelectElement
    expect(box.value).toBe('Indian')
    expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toBe('Choose a country from the list.')
    await act(async () => {})
    expect(document.activeElement).toBe(box) // the keyboard lands on a dropdown too
    fireEvent.change(box, { target: { value: 'India' } })
    expect(box.getAttribute('aria-invalid')).toBeNull()
    expect(within(box).queryByRole('option', { name: 'Indian' })).toBeNull()
  })

  it('shows the message for a restored value before the box is touched', async () => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'Bharat' }))
    await show()
    expect(screen.getByLabelText('Country of your degree').getAttribute('aria-invalid')).toBe('true')
  })
})

describe('Check: tab-lifetime state', () => {
  it('restores what this tab typed, and saves every change', async () => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show()
    const box = screen.getByLabelText('Country of your degree') as HTMLSelectElement
    expect(box.value).toBe('India')
    fireEvent.change(box, { target: { value: 'Nepal' } })
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY)!).degree_country).toBe('Nepal')
  })

  it('says so when the browser refuses tab storage', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await show()
    await act(async () => {})
    expect(screen.getByText(/a reload will clear the form/).getAttribute('role')).toBe('status')
    set.mockRestore()
  })
})

// --- submitting (POST /eligibility/check) ---

const TUM = 'tum-m-sc-informatics'
const RESULT = {
  request_id: 'r1',
  notices: ['made-up is not covered yet: no requirements are borrowed from a similar programme. Check the university’s own page.'],
  results: [demo.results[0]], // a real engine report (TUM) for a synthetic applicant
}

/** /programmes answers the list; /eligibility/check answers `check` (called with the request init) */
function serve(check: (init: RequestInit) => Promise<Response> | Response) {
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => (url.endsWith('/programmes') ? ok(PROGRAMMES) : check(init)))
}
const checkCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/eligibility/check'))
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const checkButton = () => screen.getByRole('button', { name: /^(Check \d|Check again|Checking|Choose a programme)/ })

describe('Check: submitting', () => {
  it('needs a programme first, and names how many and which intake', async () => {
    await show()
    expect(checkButton().textContent).toBe('Choose a programme first')
    expect((checkButton() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /M\.Sc\. Informatics/ }))
    expect(checkButton().textContent).toBe('Check 1 programme')
    fireEvent.click(screen.getByRole('button', { name: 'Summer' }))
    expect(checkButton().textContent).toBe('Check 1 programme for summer')
  })

  it('sends the confirmed profile with the URL choices and today, then shows each programme’s headline', async () => {
    serve(() => ok(RESULT))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India', gre: 'none' }))
    await show(`/check?programme=${TUM}&intake=winter&year=${new Date().getFullYear() + 1}`)
    fireEvent.click(checkButton())
    const results = await screen.findByRole('region', { name: 'Your result' })
    expect(JSON.parse(checkCalls()[0][1].body as string)).toEqual({
      profile: { schema_version: 'profile-v5', degree_country: 'India', gre: 'none' },
      profile_confirmed: true,
      country: 'Germany',
      intake: 'winter',
      starting_year: new Date().getFullYear() + 1,
      as_of: today(),
      targets: [TUM],
    })
    expect(within(results).getByRole('region', { name: 'M.Sc. Informatics' })).toBeTruthy()
    expect(within(results).getByText('Needs information or review')).toBeTruthy()
    expect(within(results).getByText('4 of 8 requirements met.', { exact: false })).toBeTruthy()
    expect(within(results).getByText(/made-up is not covered yet/)).toBeTruthy()
    expect(document.activeElement).toBe(within(results).getByRole('heading', { name: 'Your result' }))
  })

  it('a problem in the form stops the request, opens its section and focuses the box', async () => {
    serve(() => ok(RESULT))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ gre: 'taken', gre_quant: 'lots' }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    expect(checkCalls()).toHaveLength(0)
    const box = screen.getByLabelText('GRE quantitative')
    expect(box.getAttribute('aria-invalid')).toBe('true')
    await act(async () => {})
    expect(document.activeElement).toBe(box)
  })

  it('a 422 puts the server’s message beside its box and keeps everything typed', async () => {
    // a grade the form accepts, so the request is sent and the stubbed server answers for that box
    serve(() => new Response(JSON.stringify({ detail: [{ loc: ['body', 'profile', 'grade', 'best'], msg: 'Input should be greater than 0' }] }), { status: 422 }))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India', grade_obtained: '8', grade_best: '10', grade_passing: '5' }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(section('English'))
    fireEvent.click(checkButton())
    const box = await screen.findByLabelText('Best possible grade')
    expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toBe('Input should be greater than 0')
    expect((screen.getByLabelText('Country of your degree') as HTMLSelectElement).value).toBe('India')
    fireEvent.change(box, { target: { value: '9' } })
    expect(box.getAttribute('aria-invalid')).toBeNull()
  })

  it('a new check cancels the one still running, and only the newer answer shows', async () => {
    let first: (r: Response) => void = () => {}
    let n = 0
    serve((init) => (++n === 1 ? new Promise((resolve) => { first = resolve; init.signal?.addEventListener('abort', () => resolve(ok(RESULT))) }) : ok({ ...RESULT, notices: ['second'] })))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    expect(checkButton().textContent).toBe('Checking…')
    fireEvent.click(checkButton())
    expect((checkCalls()[0][1].signal as AbortSignal).aborted).toBe(true)
    await screen.findByText('second')
    first(ok(RESULT))
    await act(async () => {})
    expect(screen.queryByText(/made-up/)).toBeNull()
  })

  it('a 429 shows the wait and holds the button until it is over', async () => {
    serve(() => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many requests/)
    expect(checkButton().textContent).toBe('Check again in 30 s')
    // aria-disabled, not disabled: the focused button keeps the keyboard's place
    expect(checkButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(checkButton())
    expect(checkCalls()).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Country of your degree'), { target: { value: 'India' } })
    expect(checkButton().textContent).toBe('Check again in 30 s')
  })

  it('a result no longer shows once the details it was for change', async () => {
    serve(() => ok(RESULT))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    fireEvent.change(screen.getByLabelText('Country of your degree'), { target: { value: 'Nepal' } })
    expect(screen.queryByRole('region', { name: 'Your result' })).toBeNull()
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    fireEvent.click(screen.getByRole('button', { name: 'Summer' }))
    expect(screen.queryByRole('region', { name: 'Your result' })).toBeNull()
  })

  it('a check still running is cancelled when the details change', async () => {
    serve((init) => new Promise((resolve) => init.signal?.addEventListener('abort', () => resolve(ok(RESULT)))))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    fireEvent.change(screen.getByLabelText('Country of your degree'), { target: { value: 'Nepal' } })
    expect((checkCalls()[0][1].signal as AbortSignal).aborted).toBe(true)
    expect(checkButton().textContent).toBe('Check 1 programme')
  })

  it('a network failure says so and keeps the form', async () => {
    serve(() => Promise.reject(new TypeError('Failed to fetch')))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    expect((await screen.findByRole('alert')).textContent).toBe('Could not reach the server.')
    expect((screen.getByLabelText('Country of your degree') as HTMLSelectElement).value).toBe('India')
  })

  it('Clear the form empties every box and the tab storage', async () => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Clear the form' }))
    expect((screen.getByLabelText('Country of your degree') as HTMLSelectElement).value).toBe('')
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY)!).degree_country).toBe('')
  })

  it('"Go to field" opens the section of the missing fact and focuses its box', async () => {
    serve(() => ok(RESULT))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Go to field' })[0]) // the money for the visa, the only open answer at TUM
    await act(async () => {})
    expect(document.activeElement?.closest('fieldset')?.id).toBe('f-funds')
  })

  it('a reload keeps the result in this tab while the details are the same, without moving focus to it', async () => {
    serve(() => ok(RESULT))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    cleanup()
    await show(`/check?programme=${TUM}`)
    const results = screen.getByRole('region', { name: 'Your result' })
    expect(within(results).getByRole('region', { name: 'M.Sc. Informatics' })).toBeTruthy()
    expect(checkCalls()).toHaveLength(1)
    expect(document.activeElement).not.toBe(within(results).getByRole('heading', { name: 'Your result' }))
  })

  it('a kept result is dropped when the details it was for are not the ones on screen', async () => {
    serve(() => ok(RESULT))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    cleanup()
    await show(`/check?programme=${TUM}&intake=summer`)
    expect(screen.queryByRole('region', { name: 'Your result' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Country of your degree'), { target: { value: 'Nepal' } })
    cleanup()
    await show(`/check?programme=${TUM}`)
    expect(screen.queryByRole('region', { name: 'Your result' })).toBeNull()
  })

  it('the details Ask may use are those of the last check, and an edit takes them away', async () => {
    serve(() => ok(RESULT))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show(`/check?programme=${TUM}&intake=summer`)
    expect(loadChecked()).toBeNull()
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    expect(loadChecked()).toMatchObject({ profile: { degree_country: 'India' }, intake: 'summer' })
    fireEvent.change(screen.getByLabelText('Country of your degree'), { target: { value: 'Nepal' } })
    expect(loadChecked()).toBeNull()
  })

  it('a broken kept result is ignored', async () => {
    sessionStorage.setItem('mastersgapde.check.result', '{"key":"x","response":{"results":"nope"}}')
    await show(`/check?programme=${TUM}`)
    expect(screen.queryByRole('region', { name: 'Your result' })).toBeNull()
  })

  it('a result is never shown for details the URL no longer holds (a link back to plain /check)', async () => {
    serve(() => ok(RESULT))
    render(
      <MemoryRouter initialEntries={[`/check?programme=${TUM}`]}>
        <Check />
        <Link to="/check">plain check</Link>
      </MemoryRouter>,
    )
    await screen.findByRole('region', { name: /Programmes to check/ })
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    fireEvent.click(screen.getByRole('link', { name: 'plain check' }))
    expect(screen.queryByRole('region', { name: 'Your result' })).toBeNull()
  })

  it('pressing the intake already chosen keeps the result', async () => {
    serve(() => ok(RESULT))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    fireEvent.click(screen.getByRole('button', { name: 'Winter' }))
    expect(screen.getByRole('region', { name: 'Your result' })).toBeTruthy()
  })

  it('a kept result appears still on reload; only a fresh check animates', async () => {
    serve(() => ok(RESULT))
    await show(`/check?programme=${TUM}`)
    fireEvent.click(checkButton())
    await screen.findByRole('region', { name: 'Your result' })
    expect(document.querySelectorAll('.st.m-pop').length).toBeGreaterThan(0)
    cleanup()
    await show(`/check?programme=${TUM}`)
    expect(document.querySelectorAll('.st').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('.st.m-pop')).toHaveLength(0)
  })
})
