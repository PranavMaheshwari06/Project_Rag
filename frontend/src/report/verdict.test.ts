import { describe, expect, it } from 'vitest'
import { fieldOf, GROUPS, HEADLINE, longDate, pageOf, place } from './verdict'

describe('place: D3 section 4, keyed on verdict and reason', () => {
  it.each([
    ['does_not_meet', null, 'not_met', 'Does not meet', 'does_not_meet'],
    ['does_not_meet', 'window_closed', 'not_met', 'Window closed', 'does_not_meet'],
    ['unknown', 'missing_fact', 'you', 'Needs your info', 'need_details'],
    ['unknown', 'date_imprecise', 'you', 'Check the date', 'need_details'],
    ['unknown', 'date_after_as_of', 'you', 'Check the date', 'need_details'],
    ['unknown', 'university_review', 'others', 'The university decides', 'university_decides'],
    ['unknown', 'group_membership_uncertain', 'others', 'The university decides', 'university_decides'],
    ['unknown', 'funds_route_not_comparable', 'others', 'The embassy decides', 'university_decides'],
    ['unknown', 'credits_not_ects', 'others', 'Not in ECTS', 'university_decides'],
    ['unknown', 'missing_request_date', 'review', 'Needs review', 'need_details'],
    ['unknown', null, 'review', 'Needs review', 'need_details'],
    ['unknown', 'deadline_not_published_for_year', 'not_published', 'Not published', 'university_decides'],
    ['not_published', null, 'not_published', 'Not published', 'university_decides'],
    ['meets', null, 'meets', 'Meets', 'meets'],
  ] as const)('%s / %s -> %s, "%s"', (verdict, reason, group, label, status) => {
    expect(place({ verdict, reason })).toEqual({ group, label, status })
  })

  it('does not show what does not apply', () => {
    expect(place({ verdict: 'not_applicable', reason: null })).toBeNull()
  })

  it('lists the groups in the order the student can act on them', () => {
    expect(GROUPS.map((g) => g.title)).toEqual(['Not met', 'You can answer', 'Someone else decides', 'Needs review', 'Not published', 'Meets'])
  })
})

describe('fieldOf: the box a missing fact is answered in', () => {
  it.each([
    ['english', 'english_test'],
    ['gre_or_gate', 'gre'],
    ['entrance_test', 'gre'],
    ['grade_cgpa', 'grade_obtained'],
    ['degree_credits', 'total_credits'],
    ['degree_ects', 'total_credits'],
    ['blocked_account_first_year', 'funds'],
    ['aps', 'doc_aps'],
    ['vpd', 'doc_vpd'],
    ['suitability_form', 'doc_saf'],
  ])('%s -> %s', (rule, key) => {
    expect(fieldOf(rule)).toBe(key)
  })

  it('has no box for a fact the form does not ask', () => {
    expect(fieldOf('class_rank')).toBeUndefined()
    expect(fieldOf('degree')).toBeUndefined()
  })
})

describe('pageOf: an official link only from the allow-list', () => {
  it('links a cited page by its title, or by its host when the registry gives none', () => {
    expect(pageOf('de/rules/aps-india-faqs')).toEqual({ href: 'https://aps-india.de/faqs/', text: 'APS India FAQs' })
    expect(pageOf('de/tum/informatics-msc/department')).toEqual({ href: expect.stringMatching(/^https:\/\/www\.cit\.tum\.de\//), text: 'Official page · www.cit.tum.de' })
  })

  it('gives no link for an unknown id or a page off the allow-list', () => {
    expect(pageOf('de/nope')).toBeNull()
    expect(pageOf('__proto__')).toBeNull()
    expect(pageOf('x', { x: { url: 'https://evil.example/', title: 'Looks official' } })).toBeNull()
    expect(pageOf('x', { x: { url: 'http://www.tum.de/', title: 'Not https' } })).toBeNull()
    expect(pageOf('x', { x: { url: 'javascript:alert(1)//www.tum.de', title: 'Script' } })).toBeNull()
    expect(pageOf('x', { x: { url: 'not a url', title: null } })).toBeNull()
    expect(pageOf('x', { x: { url: 'https://user:pw@www.tum.de/', title: null } })).toBeNull()
    expect(pageOf('x', { x: { url: 'https://www.tum.de:8443/', title: null } })).toBeNull()
    expect(pageOf('x', { x: { url: 'https://evil.example#@www.tum.de', title: null } })).toBeNull()
  })
})

describe('longDate', () => {
  it('writes the engine date in words, the same in every time zone', () => {
    expect(longDate('2026-12-01')).toBe('1 December 2026')
    expect(longDate('garbage')).toBe('garbage')
  })
})

describe('word tables', () => {
  it('find nothing for a key that is not theirs', () => {
    expect(HEADLINE['__proto__']).toBeUndefined()
    expect(HEADLINE['constructor']).toBeUndefined()
  })
})
