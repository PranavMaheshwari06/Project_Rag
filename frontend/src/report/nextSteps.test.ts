import { describe, expect, it } from 'vitest'
import openapi from '../../openapi.json'
import engine from '../../../eligibility/engine.py?raw'
import type { FieldKey } from '../check/form'
import facts from '../generated/rule-facts.json'
import { nextDate, nextSteps, readProgramme, statusOf, tally, type Criterion, type List, type Result } from './nextSteps'

const TUM = 'tum-m-sc-informatics', SAAR = 'saarland-university-m-sc-computer-science', RWTH = 'rwth-aachen-m-sc-data-science'
const c = (rule_id: string, verdict: string, over: Partial<Criterion> = {}): Criterion =>
  ({ rule_id, label: rule_id, category: 'admission', severity: 'hard', verdict, reason: null, entered: null, required: null, margin: null, action: null, citations: [], ...over }) as Criterion
const missing = (rule_id: string, over: Partial<Criterion> = {}) => c(rule_id, 'unknown', { reason: 'missing_fact', ...over })
const result = (slug: string, criteria: Criterion[], over: object = {}): Result =>
  ({ slug, status: 'checked', headline: 'needs_information_or_review', report: { criteria, rules_stale: false } , ...over }) as unknown as Result
const read = (slug: string, criteria: Criterion[], open: FieldKey[] = []) => readProgramme(result(slug, criteria), new Set(open))
const money = c('blocked_account_first_year', 'does_not_meet', { category: 'finance', entered: 'not reported' })
const passed = (severity: 'hard' | 'soft') => c('deadline_winter', 'does_not_meet', { reason: 'window_closed', severity, required: 'apply by 2026-11-15' })

describe('every requirement is in exactly one list', () => {
  // the engine's own words: a new verdict or reason there is tested here without an edit
  const verdicts: string[] = openapi.components.schemas.Criterion.properties.verdict.enum
  const reasons = [...new Set([...engine.matchAll(/(?:reason\s*(?:=|or)|else)\s*"(\w+)"/g)].map((m) => m[1]))]
  const ids = [...new Set(Object.values(facts).flatMap((rules) => Object.keys(rules)))]

  it('for every verdict, reason and rule id, with all questions open and with none; unknown words need review', () => {
    expect(verdicts).toContain('not_published')
    expect(reasons.length).toBeGreaterThanOrEqual(8)
    const criteria = [...ids, 'made_up_rule', '__proto__', 'constructor'].flatMap((id) =>
      [...verdicts, 'made_up'].flatMap((v) => [null, 'made_up', ...reasons].map((reason) => c(id, v, { reason }))))
    for (const open of [[], ['english_test', 'gre', 'funds', 'degree_country'] as FieldKey[]])
      for (const slug of [...Object.keys(facts), 'made-up', '__proto__']) {
        const p = read(slug, criteria, open)
        const items = Object.values(nextSteps([p])).flat().flatMap((e) => e.items)
        expect(items).toHaveLength(p.rows.length)
        expect(new Set(items.map((i) => i.row)).size).toBe(p.rows.length)
        expect(p.rows.length + p.notApplicable.length).toBe(criteria.length)
        expect(p.notApplicable.every((x) => x.verdict === 'not_applicable')).toBe(true)
        for (const r of p.rows) {
          if (r.list === 'have' || r.kind === 'meets') expect(r.c.verdict).toBe('meets')
          if (r.c.verdict === 'does_not_meet') expect(['todo', 'passed']).toContain(r.list)
          if ((r.c.verdict as string) === 'made_up') expect([r.list, r.at.label]).toEqual(['self', 'Needs review'])
        }
      }
  })

  it.each<[List, Criterion]>([
    ['todo', c('aps', 'does_not_meet')], ['passed', passed('hard')], ['answer', missing('english')], ['self', missing('class_rank')],
    ['self', c('english', 'unknown', { reason: 'missing_request_date' })], ['uni', c('degree', 'unknown', { reason: 'university_review' })],
    ['uni', c('gre_gate', 'not_published')], ['have', c('vpd', 'meets')],
  ])('%s', (list, criterion) => {
    expect(read(SAAR, [criterion], ['english_test']).rows[0].list).toBe(list)
  })
})

describe('the question behind a missing result', () => {
  const field = (slug: string, id: string, open: FieldKey[]) => read(slug, [missing(id)], open).rows[0].field

  it('is the first one the rule reads that is still open, and never one already answered', () => {
    expect(field(TUM, 'aps', ['degree_country', 'doc_aps'])).toBe('degree_country')
    expect(field(TUM, 'aps', ['doc_aps'])).toBe('doc_aps')
    // the same rule name asks for other things at another university
    expect(field(RWTH, 'gre', ['degree_country', 'school_country', 'gre'])).toBe('school_country')
    expect(field(RWTH, 'gre', ['gre_quant_percentile', 'gre_verbal_percentile'])).toBe('gre_quant_percentile')
    expect(field(TUM, 'blocked_account_first_year', ['visa_country', 'funds'])).toBe('visa_country')
    expect(field(TUM, 'blocked_account_first_year', ['funds_amount'])).toBe('funds_amount')
  })

  it('an English score that is too low does not lead back to the score', () => {
    const low = (slug: string, open: FieldKey[]) => read(slug, [missing('english')], open).rows[0]
    // TUM also reads the share taught in English, so that question is left
    expect(low(TUM, ['english_share', 'doc_saf']).field).toBe('english_share')
    const r = low(TUM, ['doc_saf'])
    expect([r.list, r.note]).toEqual(['self', expect.stringContaining('another proof may count')])
    expect(low(SAAR, ['english_share']).list).toBe('self') // Saarland does not read the share
  })
})

describe('order and words', () => {
  it('one entry per topic: what most programmes ask for first, visa money last', () => {
    const { todo } = nextSteps([read(TUM, [money, c('vpd', 'does_not_meet'), c('aps', 'does_not_meet')]), read(SAAR, [money, c('aps', 'does_not_meet')])])
    expect(todo.map((e) => [e.key, e.items.length])).toEqual([['aps', 2], ['vpd', 1], ['funds', 2]])
  })

  it('GRE and GATE rules are one topic, whatever a university calls them', () => {
    expect(nextSteps([read(TUM, ['gre', 'gre_or_gate', 'entrance_test', 'entrance_exam', 'selection_entry'].map((id) => c(id, 'does_not_meet')))]).todo).toHaveLength(1)
  })

  it('a country comes first, because other answers depend on it; the visa country stays last', () => {
    const open: FieldKey[] = ['degree_country', 'english_test', 'visa_country']
    const { answer } = nextSteps([read(TUM, [missing('blocked_account_first_year', { category: 'finance' }), missing('english'), missing('aps')], open)])
    expect(answer.map((e) => e.name)).toEqual(['Country of your degree', 'English test', 'Country where you apply for the visa'])
  })

  it('says what is behind a result only when the engine said it', () => {
    const note = (x: Criterion) => read(TUM, [x]).rows[0].note
    expect(note(c('english', 'does_not_meet', { entered: '5.5', required: '>= 6.5', margin: '-1.0' }))).toBe('you have 5.5, 1 below the minimum')
    expect(note(c('english', 'meets', { entered: '6.5', required: '>= 6.5', margin: '0.0' }))).toBe('you have 6.5, exactly the minimum')
    // met by the country of the degree, not by a paper: only the three document rules may say "document"
    expect(note(c('english', 'meets', { category: 'readiness', entered: 'Canada', required: 'one of Australia, Canada' }))).toBe('')
    expect(note(c('vpd', 'meets', { category: 'readiness', entered: 'vpd', required: 'one of vpd' }))).toBe('you have this document')
    expect(note(c('gre', 'does_not_meet', { entered: 'not reported' }))).toBe('you said you do not have it')
    expect(note(c('selection_entry', 'does_not_meet'))).toBe('')
    expect(note(money)).toBe('still needed for the visa')
    expect(note({ ...money, entered: '9000 EUR', margin: '-2904' })).toBe('2,904 EUR below the amount')
    expect(note(passed('soft'))).toBe('it closed on 15 November 2026, but this date is optional')
    expect(note(c('deadline_winter', 'meets', { required: 'apply by 2027-05-31', entered: 'as of 2026-12-01; the window opens 2027-02-01' }))).toBe('apply from 1 February 2027 to 31 May 2027')
  })
})

describe('one programme', () => {
  it('has one sentence', () => {
    const status = (criteria: Criterion[], open: FieldKey[] = []) => statusOf(read(TUM, criteria, open))
    expect(status([c('aps', 'does_not_meet'), missing('english'), missing('class_rank')], ['english_test'])).toEqual(['does_not_meet', '1 to do, 1 to answer, 1 to check yourself'])
    expect(status([missing('english')], ['english_test'])).toEqual(['need_details', '1 to answer'])
    expect(status([c('degree', 'unknown', { reason: 'university_review' }), c('vpd', 'meets')])).toEqual(['meets', 'Nothing left to do on your side'])
    expect(status([c('aps', 'does_not_meet'), passed('hard')])).toEqual(['does_not_meet', 'The deadline for this start has passed'])
    expect(status([c('vpd', 'meets'), passed('soft')])[0]).toBe('meets') // an early date is optional
    expect(status([c('vpd', 'made_up')])).toEqual(['need_details', '1 to check yourself'])
  })

  it('shows the next date that can still be met, and none it cannot read', () => {
    const open = (day: string) => c('deadline_winter', 'meets', { required: `apply by ${day}` })
    expect(nextDate(read(TUM, [open('2027-05-31'), open('2027-03-01'), passed('hard')]).rows)).toBe('2027-03-01')
    expect(nextDate(read(TUM, [passed('hard'), open('soon'), open('2027-05-31 or later')]).rows)).toBeUndefined()
  })

  it('counts every requirement once, in the words of the home page', () => {
    const rows = [
      c('vpd', 'meets'), c('aps', 'does_not_meet'), passed('soft'), missing('english'), missing('class_rank'), c('degree', 'unknown', { reason: 'university_review' }),
      c('blocked_account_first_year', 'unknown', { reason: 'funds_route_not_comparable' }), c('gre_gate', 'not_published'), c('test_validity', 'made_up'),
    ]
    const p = read(TUM, rows, ['english_test'])
    expect(tally(p.rows).map(({ kind, n, words }) => `${kind} ${n} ${words}`)).toEqual([
      'meets 1 met', 'not_met 2 not met', 'you 1 not answered yet', 'you 2 to check yourself', 'others 2 decided by the university or the embassy', 'others 1 not published',
    ])
    expect(tally(p.rows).reduce((sum, t) => sum + t.n, 0)).toBe(rows.length)
    expect(tally(read(TUM, [c('vpd', 'meets')]).rows)).toEqual([{ kind: 'meets', n: 1, words: 'met' }])
  })

  it('says "not answered yet" only for a question that is open', () => {
    const label = (open: FieldKey[]) => read(TUM, [missing('english')], open).rows[0].at.label
    expect([label(['english_test']), label([])]).toEqual(['Not answered yet', 'Check this yourself'])
  })

  it('names the credits in single subjects by their own words, everything else shortly', () => {
    const names = read('tu-berlin-m-sc-computer-science', [missing('mathematics', { label: 'At least 18 credits in Mathematics' }), c('aps', 'meets', { label: 'APS certificate, for degrees from China' })]).rows.map((r) => r.name)
    expect(names).toEqual(['At least 18 credits in Mathematics', 'APS certificate'])
  })

  it('without a current check it says so', () => {
    const stale = readProgramme(result(TUM, [money], { status: 'rules_stale' }), new Set())
    const uncovered = readProgramme(result('x', [], { status: 'not_covered', report: null }), new Set())
    expect([statusOf(stale)[1], statusOf(uncovered)[1]]).toEqual(['Needs information or review', 'Not covered yet'])
    expect(stale.rows).toHaveLength(1) // the visa money does not depend on the programme's record
  })
})
