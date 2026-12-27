import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { components } from '../api/schema'
import type { FieldKey } from '../check/form'
import { OPEN } from '../example/Example'
import demo from '../generated/demo/india-cs.json'
import names from '../generated/demo/programmes.json'
import Report from './Report'

type CheckResponse = components['schemas']['CheckResponse']
const DEMO = demo as CheckResponse
const nameOf = (slug: string) => (names as Record<string, { university: string; programme: string } | undefined>)[slug]
const [TUM, SAAR] = DEMO.results
const EVIL = '<img src=x onerror=alert(1)>'

afterEach(cleanup)

const show = (response: CheckResponse = DEMO, props: Partial<Parameters<typeof Report>[0]> = {}) =>
  render(<Report response={response} nameOf={nameOf} open={OPEN} {...props} />, { wrapper: MemoryRouter })
const only = (...results: CheckResponse['results']): CheckResponse => ({ ...DEMO, results })
const withReport = (change: Partial<NonNullable<typeof TUM.report>>): CheckResponse => only({ ...TUM, report: { ...TUM.report!, ...change } })
const part = (name: string) => screen.getByRole('region', { name })
const entries = (name: string) => within(part(name)).getAllByRole('listitem').map((li) => li.querySelector('h3, b')!.textContent)
const town = (name: RegExp) => within(screen.getByRole('group', { name: 'Programmes' })).getByRole('button', { name })
const row = (name: string) => [...document.querySelectorAll('.report-row')].find((d) => d.querySelector('summary > b')!.textContent === name)!
const sum = () => screen.getAllByRole('heading')[0].textContent

describe('the summary', () => {
  it('counts what is left, and says who decides and that the page is not official', () => {
    const { container } = show()
    expect(sum()).toBe('2 things to do, 2 questions to answer and 2 points to check yourself')
    expect(container.textContent).toContain('The university decides who is admitted.')
    expect(container.textContent).toContain('This is not an admission decision.')
    const trust = screen.getByText(/AI-assisted information, not official advice/)
    expect(within(trust).getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy')
  })

  it('shows the German grade as an estimate, with its numbers and the caveat', () => {
    const { container } = show({ ...DEMO, grade_estimate: { ...DEMO.grade_estimate!, german: '2.1333' } })
    expect(container.textContent).not.toContain('2.1333') // the rounded one only
    const heard = part('German grade').querySelector('details p')!.cloneNode(true) as HTMLElement
    const seen = heard.cloneNode(true) as HTMLElement
    seen.querySelectorAll('.sr-only').forEach((e) => e.remove())
    heard.querySelectorAll('[aria-hidden]').forEach((e) => e.remove())
    expect(seen.textContent).toBe('1 + 3 × (10 − 8.1) ÷ (10 − 5) = 2.14. Here 10 is the best grade and 5 the lowest pass. The university’s own conversion counts.')
    expect(heard.textContent).toContain('1 plus 3 times the difference 10 minus 8.1, divided by the difference 10 minus 5, is 2.14')
    // the page writes the formula out itself; it must be the one the server computes with (eligibility/grade.py FORMULA)
    expect(DEMO.grade_estimate!.formula).toBe('1 + 3 * (best - obtained) / (best - passing)')
    cleanup()
    show({ ...DEMO, grade_estimate: null })
    expect(screen.queryByText(/German scale/)).toBeNull()
  })

  it('never says "nothing is left" when a deadline has passed or a programme was not checked', () => {
    const c = TUM.report!.criteria.find((x) => x.rule_id === 'deadline_winter')!
    show(withReport({ criteria: [c] }))
    expect(sum()).toBe('Nothing is left to do on your side')
    cleanup()
    show(withReport({ criteria: [{ ...c, verdict: 'does_not_meet', reason: 'window_closed' }] }))
    expect(sum()).toBe('Read this first')
    expect(document.querySelector('.report-top')!.textContent).toContain('The deadline for this start has passed: TUM, Informatics.')
    cleanup()
    show(only({ ...TUM, status: 'not_covered', report: null }))
    expect(sum()).toBe('Read this first')
    expect(document.querySelector('.report-top')!.textContent).toContain('We have no current check for TUM, Informatics.')
  })
})

describe('what is left', () => {
  it('is listed in order, with who asks', () => {
    show()
    expect(entries('Do this first')).toEqual(['Get your APS certificate', 'Fill in the suitability assessment form'])
    expect(part('Do this first').textContent).toContain('Asked by TUM, Saarland and TU Dresden.')
    expect(entries('Not answered yet')).toEqual(['Credits of your degree', 'Country where you apply for the visa'])
    expect(part('Not answered yet').textContent).toContain('Asked by all 4 programmes')
    expect(entries('Check this yourself')).toEqual(['Your rank in your class', 'Credits in single subjects'])
  })

  it('names the programme when only one of a university asks', () => {
    show(only(TUM, { ...TUM, slug: 'tum-m-sc-data-engineering-and-analytics', report: { ...TUM.report!, criteria: [] } }, SAAR))
    expect(part('Do this first').textContent).toContain('Asked by TUM (Informatics) and Saarland.')
  })

  it('has no buttons without a form, and with one leads to an open question', () => {
    show()
    expect(screen.queryByRole('button', { name: /^Answer|I have it now/ })).toBeNull()
    cleanup()
    const onGoTo = vi.fn()
    show(DEMO, { onGoTo })
    for (const b of screen.getAllByRole('button', { name: /^Answer (?!this)/ })) fireEvent.click(b)
    expect(onGoTo.mock.calls.map(([k]) => k)).toEqual(['total_credits', 'visa_country'] satisfies FieldKey[])
    fireEvent.click(screen.getByRole('button', { name: 'I have it now APS certificate' }))
    expect(onGoTo).toHaveBeenLastCalledWith('doc_aps')
  })
})

describe('one programme at a time', () => {
  it('shows the engine’s verdict and count for every programme, and every requirement that applies', () => {
    const { container } = show()
    for (const { slug, report } of DEMO.results) {
      const n = nameOf(slug)!
      fireEvent.click(town(new RegExp(`${n.programme.replace('M.Sc. ', '').replace('Artificial Intelligence', 'AI')} \\d`.replace(/^Computer/, slug.includes('berlin') ? 'TU Berlin Computer' : 'TU Dresden Computer'))))
      const one = part(n.university)
      expect(one.textContent).toContain(n.programme)
      const apply = report!.criteria.filter((c) => c.verdict !== 'not_applicable'), met = apply.filter((c) => c.verdict === 'meets')
      expect(one.querySelector('.report-count')!.textContent).toContain(`${met.length} met`)
      expect(one.querySelectorAll('.report-row .st')).toHaveLength(apply.length)
      expect(one.querySelectorAll('.report-row .st-meets')).toHaveLength(met.length)
      const off = report!.criteria.length - apply.length
      expect(one.textContent!.includes('Does not apply here')).toBe(off > 0)
      expect(one.textContent).toContain(report!.tier === 'human' ? 'We checked these requirements by hand.' : 'had a second check, but not by hand')
      expect(container.textContent).not.toMatch(/days? left|still open|chance|probab|likely/i)
    }
  })

  it('says which one is chosen, its next date and when it was checked', () => {
    show()
    expect(town(/^TUM/).getAttribute('aria-pressed')).toBe('true')
    expect(town(/^TUM/).textContent).toBe('TUM Informatics 1 to do, 1 to answer')
    expect(part('TUM').textContent).toContain('Apply by 31 May 2027')
    expect(part('TUM').textContent).toContain('Checked as of 1 December 2026 for the winter semester 2027.')
    fireEvent.click(town(/^Saarland/))
    expect([town(/^TUM/), town(/^Saarland/)].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
    cleanup()
    show(only(TUM))
    expect(screen.queryByRole('group', { name: 'Programmes' })).toBeNull()
  })

  it('a requirement holds what is asked, the result, the sentence and its official page', () => {
    show(only(TUM))
    const aps = row('APS certificate')
    expect(aps.hasAttribute('open')).toBe(false)
    expect(aps.querySelector('.st')!.textContent).toBe('Not met')
    expect(aps.textContent).toContain('They ask forAPS certificate, for degrees from China, India or Vietnam')
    expect(aps.querySelector('mark')!.textContent).toContain('German Evaluation Center')
    const link = aps.querySelector('a')!
    expect(link.href).toMatch(/^https:\/\/www\.cit\.tum\.de\//)
    expect([link.rel, link.target]).toEqual(['noopener noreferrer', '_blank'])
    expect(row('English test').textContent).toContain('You have 7.0, 0.5 above the minimum.')
    // the rule files' own reference stays out of the sentence
    expect(row('Subject of your degree').textContent).toContain('TUM decides whether the degree is equivalent to its B.Sc. Informatics.')
  })

  it('a requirement with an open question leads to it; one without does not', () => {
    const onGoTo = vi.fn()
    show(only(SAAR), { onGoTo })
    expect(row('Your rank in your class').querySelector('button')).toBeNull()
    expect(row('Your rank in your class').querySelector('.st')!.textContent).toBe('Check this yourself')
    fireEvent.click(row('Credits of your degree').querySelector('button')!)
    expect(onGoTo).toHaveBeenCalledWith('total_credits')
  })

  it('warns when the source record changed, and lists each notice once', () => {
    const notices = ['A notice from the engine.']
    const stale = { ...TUM, status: 'rules_stale' as const, report: { ...TUM.report!, rules_stale: true, notices } }
    show({ ...only(stale, { ...SAAR, report: { ...SAAR.report!, notices } }), notices: ['A notice about the check.'] })
    for (const n of [...notices, 'A notice about the check.']) expect(screen.getAllByText(n)).toHaveLength(1)
    expect(town(/^TUM/).textContent).toContain('Needs information or review')
    expect(part('TUM').textContent).toContain('The source record changed after these rules were reviewed.')
  })

  it('a programme not covered yet has no requirements, but a link to the DAAD database', () => {
    show(only({ slug: TUM.slug, status: 'not_covered', headline: 'not_covered', report: null }))
    expect(part('TUM').textContent).toContain('Not covered yet')
    expect(document.querySelectorAll('.report-row')).toHaveLength(0)
    expect(screen.getByRole('link', { name: /DAAD/ }).getAttribute('href')).toMatch(/^https:\/\/www2\.daad\.de\//)
  })

  it('shows server text as text, never as markup', () => {
    const c = TUM.report!.criteria[0]
    show(withReport({ notices: [EVIL], criteria: [{ ...c, rule_id: 'made_up', label: EVIL, required: EVIL, citations: [{ ...c.citations[0], quote: EVIL }] }] }))
    expect(document.body.textContent!.split(EVIL).length).toBeGreaterThanOrEqual(5)
    expect(document.querySelector('img')).toBeNull()
  })
})
