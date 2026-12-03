import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Check from './Check'
import { STORAGE_KEY } from './form'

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

describe('Check: tab-lifetime state', () => {
  it('restores what this tab typed, and saves every change', async () => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ degree_country: 'India' }))
    await show()
    const box = screen.getByLabelText('Country of your degree') as HTMLInputElement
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
