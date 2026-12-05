import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { components } from '../api/schema'
import demo from '../generated/demo/india-cs.json'
import names from '../generated/demo/programmes.json'
import Report from './Report'

type CheckResponse = components['schemas']['CheckResponse']
const DEMO = demo as CheckResponse
const nameOf = (slug: string) => (names as Record<string, { university: string; programme: string } | undefined>)[slug]
const TUM = DEMO.results[0]

afterEach(cleanup)

function show(response: CheckResponse = DEMO, onGoTo?: (key: string) => void) {
  return render(<Report response={response} nameOf={nameOf} onGoTo={onGoTo} />, { wrapper: MemoryRouter })
}
const card = () => screen.getByRole('region', { name: /M\.Sc\./ })
const only = (result: CheckResponse['results'][number]): CheckResponse => ({ ...DEMO, results: [result] })
const withReport = (change: Partial<NonNullable<typeof TUM.report>>): CheckResponse =>
  only({ ...TUM, report: { ...TUM.report!, ...change } })

describe('Report', () => {
  it('switches between programmes; one report is shown at a time', () => {
    show()
    const switcher = screen.getByRole('group', { name: 'Programmes' })
    expect(within(switcher).getAllByRole('button')).toHaveLength(2)
    expect((within(switcher).getByRole('button', { pressed: true })).textContent).toContain('Informatics')
    expect(screen.getByRole('region', { name: 'M.Sc. Informatics' })).toBe(card())
    fireEvent.click(within(switcher).getByRole('button', { name: /Data Science/ }))
    expect(screen.getByRole('region', { name: 'M.Sc. Data Science and Artificial Intelligence' })).toBe(card())
  })

  it('shows the German-grade estimate once, above the switch, with the student\'s own numbers and the caveat', () => {
    const { container } = show()
    const line = screen.getByText(/Your grade on the German scale/)
    const seen = line.cloneNode(true) as HTMLElement
    seen.querySelectorAll('.sr-only').forEach((e) => e.remove())
    expect(seen.textContent).toBe(
      'Your grade on the German scale: about 2.14 (estimate: 1 + 3 × (10 − 8.1) / (10 − 5)). The university’s own conversion counts.',
    )
    const heard = line.cloneNode(true) as HTMLElement
    heard.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove())
    expect(heard.textContent!.replace(/\s+/g, ' ')).toBe(
      'Your grade on the German scale: about 2.14 (estimate: 1 plus 3 times the difference 10 minus 8.1, divided by the difference 10 minus 5). The university’s own conversion counts.',
    )
    // the UI writes the formula out itself; it must be the one the server computes with (eligibility/grade.py FORMULA)
    expect(DEMO.grade_estimate!.formula).toBe('1 + 3 * (best - obtained) / (best - passing)')
    expect(container.querySelectorAll('.report-estimate')).toHaveLength(1)
    expect(line.compareDocumentPosition(screen.getByRole('group', { name: 'Programmes' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the rounded estimate, never the unrounded one', () => {
    show({ ...DEMO, grade_estimate: { ...DEMO.grade_estimate!, german: '2.1333', german_rounded: '2.14' } })
    expect(screen.getByText(/German scale/).textContent).toContain('about 2.14 ')
  })

  it('has no estimate line without a grade', () => {
    show({ ...DEMO, grade_estimate: null })
    expect(screen.queryByText(/German scale/)).toBeNull()
  })

  it('carries the trust line and the Privacy link, also for a programme not covered', () => {
    for (const response of [DEMO, only({ ...TUM, status: 'not_covered', report: null })]) {
      show(response)
      const line = screen.getByText(/AI-assisted information, not official advice/)
      expect(line.textContent).toBe('AI-assisted information, not official advice. Confirm with the university or embassy. Privacy')
      expect(within(line).getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy')
      cleanup()
    }
  })

  it('has no switch for one programme', () => {
    show(only(TUM))
    expect(screen.queryByRole('group', { name: 'Programmes' })).toBeNull()
  })

  it('leads with the headline, the count from the criteria and the tier, never an admission promise', () => {
    show(only(TUM))
    const c = card()
    expect((c).textContent).toContain('Needs information or review')
    expect((c).textContent).toContain('3 of 8 requirements met.') // the summer deadline does not apply and is not counted
    expect((c).textContent).toContain('2 are decided by the university or the embassy')
    expect((c).textContent).toContain('This is not an admission decision.')
    expect((c).textContent).toContain('Second-pass check (not hand-verified)')
    expect((c).textContent).toContain('Checked as of 1 December 2026 for the winter semester 2027')
  })

  it('keeps the three blocks apart, each with its own headline, rows in the order the student can act', () => {
    show(only(TUM))
    const admitted = screen.getByRole('region', { name: 'To be admitted' })
    expect((admitted).textContent).toContain('Needs information or review')
    const labels = within(admitted).getAllByRole('article').map((a) => within(a).getByTestId('chip').textContent!.slice(1)) // without the icon
    expect(labels).toEqual(['Needs your info', 'The university decides', 'The university decides', 'Meets'])
    expect((screen.getByRole('region', { name: 'To apply' })).textContent).toContain('Items still needed')
    expect((screen.getByRole('region', { name: 'Money for the visa' })).textContent).toContain('Needs your info')
  })

  it('filters by group, with the count of each', () => {
    show(only(TUM))
    const filters = screen.getByRole('group', { name: 'Show' })
    fireEvent.click(within(filters).getByRole('button', { name: 'Not met 1' }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect((screen.getByRole('article')).textContent).toContain('APS certificate')
    expect(screen.queryByRole('region', { name: 'To be admitted' })).toBeNull()
    fireEvent.click(within(filters).getByRole('button', { name: 'All 8' }))
    expect(screen.getAllByRole('article')).toHaveLength(8)
  })

  it('collapses what does not apply', () => {
    show(only(TUM))
    const na = screen.getByText('Does not apply (1)').closest('details')!
    expect((na).hasAttribute('open')).toBe(false)
    expect((na).textContent).toContain('summer term')
  })

  it('opens the quoted sentences on request and links the official page from the allow-list', () => {
    show(only(TUM))
    const aps = screen.getAllByRole('article').find((a) => a.textContent!.includes('APS certificate'))!
    const toggle = within(aps).getByRole('button', { name: 'Show the sentence' })
    expect((toggle).getAttribute('aria-expanded')).toEqual('false')
    expect((aps).textContent).not.toContain('German Evaluation Center')
    fireEvent.click(toggle)
    expect((toggle).getAttribute('aria-expanded')).toEqual('true')
    const quote = within(aps).getByText(/German Evaluation Center/)
    expect(quote.tagName).toBe('MARK')
    expect((within(aps).getByText('Quoted from the official page:')).classList.contains('sr-only')).toBe(true)
    const link = within(aps).getByRole('link', { name: /www\.cit\.tum\.de/ })
    expect((link).getAttribute('href')).toEqual(expect.stringMatching(/^https:\/\/www\.cit\.tum\.de\//))
    expect((link).getAttribute('rel')).toEqual('noopener noreferrer')
    expect((link).getAttribute('target')).toEqual('_blank')
  })

  it('shows a margin with its direction, and the next step', () => {
    show(only(DEMO.results[1]))
    const early = screen.getAllByRole('article').find((a) => a.textContent!.includes('Early deadline'))!
    expect((within(early).getByTestId('chip')).textContent).toContain('Window closed')
    expect((early).textContent).toContain('Margin -16 (against you)')
    expect((early).textContent).toContain('preferred')
    const winter = screen.getAllByRole('article').find((a) => a.textContent!.includes('Apply by 15 May'))!
    expect((winter).textContent).toContain('Margin +165 (in your favour)')
  })

  it('offers "Go to field" only where the student can answer and the form has the box', () => {
    const onGoTo = vi.fn()
    show(only(DEMO.results[1]), onGoTo)
    const buttons = screen.getAllByRole('button', { name: 'Go to field' })
    expect(buttons).toHaveLength(3) // credits, English, blocked account; class rank has no box
    fireEvent.click(buttons[0])
    expect(onGoTo).toHaveBeenCalledWith('total_credits')
  })

  it('offers no "Go to field" without a form (the example report)', () => {
    show(only(TUM))
    expect(screen.queryByRole('button', { name: 'Go to field' })).toBeNull()
  })

  it('warns when the record changed after its rules were reviewed, and lists the report notices', () => {
    show(withReport({ rules_stale: true, notices: ['A notice from the engine.'] }))
    expect((card()).textContent).toContain('The source record changed after these rules were reviewed.')
    expect((card()).textContent).toContain('A notice from the engine.')
  })

  it('shows server text as text, never as markup', () => {
    const c = TUM.report!.criteria[0]
    show(withReport({ criteria: [{ ...c, label: '<img src=x onerror=alert(1)>' }] }))
    expect((card()).textContent).toContain('<img src=x onerror=alert(1)>')
    expect(card().querySelector('img')).toBeNull()
  })

  it('a programme not covered yet gets no criteria, and a link to the DAAD database', () => {
    show(only({ slug: 'tum-m-sc-informatics', status: 'not_covered', headline: 'not_covered', report: null }))
    expect((card()).textContent).toContain('Not covered yet')
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect((screen.getByRole('link', { name: /DAAD/ })).getAttribute('href')).toEqual(expect.stringMatching(/^https:\/\/www2\.daad\.de\//))
  })

  it('a programme where nothing applies has no ring and says so plainly', () => {
    const c = TUM.report!.criteria[0]
    show(withReport({ criteria: [{ ...c, verdict: 'not_applicable', reason: null }] }))
    expect(card().textContent).toContain('0 of 0 requirements met.')
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('a report restored without the student acting shows its chips still', () => {
    render(<Report response={only(TUM)} nameOf={nameOf} still />, { wrapper: MemoryRouter })
    expect(document.querySelectorAll('.st').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('.st.m-pop')).toHaveLength(0)
  })
})
