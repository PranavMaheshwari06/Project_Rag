import { afterEach, describe, expect, it } from 'vitest'
import { EMPTY, fieldFor, loadForm, problems, saveForm, SECTIONS, STORAGE_KEY, toProfile, type Form } from './form'

const form = (values: Partial<Form>): Form => ({ ...EMPTY, ...values })

afterEach(() => sessionStorage.clear())

describe('toProfile: empty means not supplied', () => {
  it('an empty form sends no facts at all, never a 0 or a false', () => {
    expect(toProfile(EMPTY)).toEqual({ schema_version: 'profile-v5' })
  })

  it('whitespace-only boxes are empty too', () => {
    expect(toProfile(form({ degree_country: '  ', total_credits: ' ', grade_obtained: ' ' }))).toEqual({ schema_version: 'profile-v5' })
  })
})

describe('toProfile: values', () => {
  it('sends numbers as exact decimal strings and accepts a decimal comma', () => {
    const p = toProfile(form({ grade_obtained: '8,1', grade_best: '10', grade_passing: '5', total_credits: '240' }))
    expect(p.grade).toEqual({ obtained: '8.1', best: '10', passing: '5' })
    expect(p.total_credits).toBe('240')
  })

  it('sends both citizenships, once each, and maps the choices', () => {
    const p = toProfile(form({ degree_country: 'India', citizenships: 'India', citizenship_2: 'Nepal', degree_completed: 'no', credit_unit: 'ECTS' }))
    expect(p).toMatchObject({ degree_country: 'India', citizenships: ['India', 'Nepal'], degree_completed: false, credit_unit: 'ECTS' })
    expect(toProfile(form({ citizenships: 'India', citizenship_2: 'India' })).citizenships).toEqual(['India'])
    expect(toProfile(form({ citizenship_2: 'Nepal' })).citizenships).toEqual(['Nepal'])
  })

  it('a score test carries its overall score, a Cambridge test its grade', () => {
    expect(toProfile(form({ english_test: 'IELTS', english_score: '7' })).language).toEqual([{ test: 'IELTS', overall: '7' }])
    expect(toProfile(form({ english_test: 'CAE', english_grade: 'B', english_score: '7' })).language).toEqual([{ test: 'CAE', grade: 'B' }])
    expect(toProfile(form({ english_test: 'TOEFL iBT' })).language).toEqual([{ test: 'TOEFL iBT' }])
  })

  it('GRE and GATE send only the boxes filled in', () => {
    const p = toProfile(form({ gre: 'taken', gre_quant: '166', gre_writing: '3.5', gate: 'taken', gate_paper: 'CS', gate_year: '2026', gate_qualified: 'yes' }))
    expect(p.gre).toEqual({ quant: '166', writing: '3.5' })
    expect(p.gate).toEqual({ paper: 'CS', year: 2026, qualified: true })
  })

  it('"taken" with no score filled is still not supplied', () => {
    expect(toProfile(form({ gre: 'taken', gate: 'taken' }))).toEqual({ schema_version: 'profile-v5' })
  })

  it('a blocked account becomes one proof of funds; documents become their keys', () => {
    const p = toProfile(form({ funds: 'blocked_account', funds_amount: '11904', doc_aps: 'yes', doc_vpd: 'yes' }))
    expect(p.funds).toEqual([{ route: 'blocked_account', amount_eur: '11904' }])
    expect(p.documents).toEqual(['aps_certificate', 'vpd'])
  })

  it('fields of a choice not taken are ignored even if they hold values', () => {
    const p = toProfile(form({ gre: 'none', gre_quant: '166', funds: 'none', funds_amount: '500', english_test: 'none', english_score: '7' }))
    expect(p).toEqual({ schema_version: 'profile-v5', gre: 'none', language: [], funds: [] })
  })
})

describe('toProfile: "I have none" differs from not supplied', () => {
  it.each([
    ['english_test', 'language', []],
    ['gre', 'gre', 'none'],
    ['gate', 'gate', 'none'],
    ['funds', 'funds', []],
  ] as const)('%s = none -> %s = %j', (key, fact, sent) => {
    expect(toProfile(form({ [key]: 'none' }))[fact]).toEqual(sent)
    expect(fact in toProfile(form({ [key]: '' }))).toBe(false)
  })
})

describe('problems', () => {
  it('a clean or empty form has none', () => {
    expect(problems(EMPTY)).toEqual({})
    expect(problems(form({ grade_obtained: '1.7', grade_best: '1', grade_passing: '4' }))).toEqual({})
  })

  it('a box that is not a number is never sent as 0: it is a problem beside that box', () => {
    const p = problems(form({ total_credits: 'about 240', grade_obtained: '8.1.2', grade_best: '10', grade_passing: '5' }))
    expect(Object.keys(p).sort()).toEqual(['grade_obtained', 'total_credits'])
    expect(p.total_credits).toMatch(/number/)
    expect(() => toProfile(form({ total_credits: 'abc' }))).toThrow()
  })

  it('rejects exponents and negative numbers', () => {
    expect(Object.keys(problems(form({ total_credits: '1e9', funds: 'blocked_account', funds_amount: '-5' })))).toEqual(['total_credits', 'funds_amount'])
  })

  it('an amount or a credit count with a thousands separator is asked again, not read as a decimal', () => {
    const p = problems(form({ total_credits: '1,200', funds: 'blocked_account', funds_amount: '11,904' }))
    expect(p).toEqual({ total_credits: expect.stringMatching(/digits only/), funds_amount: expect.stringMatching(/digits only/) })
    expect(problems(form({ funds: 'blocked_account', funds_amount: '11904', total_credits: '180.5', grade_obtained: '8,125', grade_best: '10', grade_passing: '5' }))).toEqual({})
  })

  it('a grade needs all three boxes or none', () => {
    expect(problems(form({ grade_obtained: '8.1' }))).toEqual({ grade_obtained: expect.stringMatching(/all three/) })
  })

  it.each([
    ['above the best grade', '120', '100', '50'],
    ['below the passing grade', '4', '10', '5'],
    ['outside a scale where lower is better', '0.7', '1', '4'],
    ['on a scale whose best is its passing grade', '0', '0', '0'],
  ])('a grade %s is a problem beside "Your grade", in the API\'s words', (_, obtained, best, passing) => {
    expect(problems(form({ grade_obtained: obtained, grade_best: best, grade_passing: passing }))).toEqual({
      grade_obtained: 'Your grade must lie between the lowest passing grade and the best grade.',
    })
  })

  it.each([
    ['10', '10', '5'], ['5', '10', '5'], ['5.01', '10', '5'], ['1', '1', '4'], ['4', '1', '4'], ['8,1', '10', '5'],
  ])('a grade on its scale (%s with best %s, passing %s) is fine, the ends included', (obtained, best, passing) => {
    expect(problems(form({ grade_obtained: obtained, grade_best: best, grade_passing: passing }))).toEqual({})
  })

  it('a grade box that is not a number gets only its own message, never the range message on top', () => {
    expect(problems(form({ grade_obtained: '8', grade_best: 'ten', grade_passing: '5' }))).toEqual({ grade_best: expect.stringMatching(/number/) })
  })

  it('a share is a percentage and a year is a year', () => {
    expect(Object.keys(problems(form({ english_share: '120', gate: 'taken', gate_year: '26' }))).sort()).toEqual(['english_share', 'gate_year'])
  })

  it('checks only the fields in use', () => {
    expect(problems(form({ gre: 'none', gre_quant: 'x' }))).toEqual({})
  })
})

describe('countries come from the list', () => {
  it.each(['degree_country', 'citizenships', 'citizenship_2', 'school_country', 'visa_country'] as const)(
    '%s: a value that is not on the list (typed before the dropdown) is a problem, never sent', (key) => {
      expect(problems(form({ [key]: 'Indian' }))).toEqual({ [key]: 'Choose a country from the list.' })
      expect(problems(form({ [key]: 'India' }))).toEqual({})
    })

  it('a citizenship pair typed into the old single box is not split or dropped silently', () => {
    expect(Object.keys(problems(form({ citizenships: 'India, Nepal' })))).toEqual(['citizenships'])
  })
})

describe('fieldFor: a server error path finds its box', () => {
  it.each([
    ['profile.grade.obtained', 'grade_obtained'],
    ['profile.grade', 'grade_obtained'],
    ['profile.language.0.overall', 'english_score'],
    ['profile.funds.0.amount_eur', 'funds_amount'],
    ['profile.gate.year', 'gate_year'],
    ['profile.total_credits', 'total_credits'],
    ['profile.citizenships', 'citizenships'],
  ])('%s -> %s', (path, key) => {
    expect(fieldFor(path)).toBe(key)
  })

  it('a path no box owns has no field', () => {
    expect(fieldFor('targets')).toBeUndefined()
    expect(fieldFor('profile.subject_credits.x')).toBeUndefined()
  })
})

describe('sections', () => {
  it('every field is in exactly one section', () => {
    const keys = SECTIONS.flatMap((s) => s.fields.map((f) => f.key))
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.sort()).toEqual(Object.keys(EMPTY).sort())
  })
})

describe('a section is done only with facts that are sent', () => {
  const done = (title: string, f: Partial<Form>) => SECTIONS.find((s) => s.title === title)!.done(form(f))
  it('English: a grade left over from a Cambridge test does not count for IELTS', () => {
    expect(done('English', { english_test: 'IELTS', english_grade: 'B' })).toBe(false)
    expect(done('English', { english_test: 'IELTS', english_score: '7' })).toBe(true)
    expect(done('English', { english_test: 'CAE', english_grade: 'B' })).toBe(true)
    expect(done('English', { english_test: 'none' })).toBe(true)
  })
  it('entrance tests: "I took it" needs a result', () => {
    expect(done('Entrance tests', { gre: 'taken', gate: 'none' })).toBe(false)
    expect(done('Entrance tests', { gre: 'taken', gre_quant: '166', gate: 'none' })).toBe(true)
  })
})

describe('tab storage', () => {
  it('round-trips the form', () => {
    expect(saveForm(form({ degree_country: 'India' }))).toBe(true)
    expect(loadForm().degree_country).toBe('India')
  })

  it('nothing stored, or broken JSON, gives an empty form', () => {
    expect(loadForm()).toEqual(EMPTY)
    sessionStorage.setItem(STORAGE_KEY, '{not json')
    expect(loadForm()).toEqual(EMPTY)
  })

  it('trims a country typed into the old text box, so "India " is still India', () => {
    sessionStorage.setItem(STORAGE_KEY, '{"degree_country":"India ","degree_title":"B.Tech "}')
    expect(loadForm()).toEqual(form({ degree_country: 'India', degree_title: 'B.Tech ' }))
  })

  it('keeps only known keys with short string values', () => {
    sessionStorage.setItem(STORAGE_KEY, '{"degree_country":"India","grade_best":10,"evil":"x","__proto__":{"a":1},"degree_title":"' + 'x'.repeat(5000) + '"}')
    const f = loadForm()
    expect(f).toEqual(form({ degree_country: 'India' }))
    expect(Object.prototype.hasOwnProperty.call(f, 'evil')).toBe(false)
  })
})
