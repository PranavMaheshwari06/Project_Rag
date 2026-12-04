// What the report shows for an engine result: the group and row label of each criterion (D3 section 4), the words for
// headlines and tiers (wireframes section 2), the box "Go to field" opens, and the official link of a cited page.
import type { FieldKey } from '../check/form'
import hosts from '../generated/hosts.json'
import sources from '../generated/sources.json'
import type { Status } from '../ui/primitives'

export type Group = 'not_met' | 'you' | 'others' | 'review' | 'not_published' | 'meets'

/** in this order: what the student can act on first */
export const GROUPS: { id: Group; title: string }[] = [
  { id: 'not_met', title: 'Not met' },
  { id: 'you', title: 'You can answer' },
  { id: 'others', title: 'Someone else decides' },
  { id: 'review', title: 'Needs review' },
  { id: 'not_published', title: 'Not published' },
  { id: 'meets', title: 'Meets' },
]

export type Placed = { group: Group; label: string; status: Status }

/** A criterion's group, row label and chip; null for `not_applicable` (listed apart, collapsed). */
export function place({ verdict, reason }: { verdict: string; reason?: string | null }): Placed | null {
  const at = (group: Group, label: string, status: Status) => ({ group, label, status })
  if (reason === 'deadline_not_published_for_year' || verdict === 'not_published') return at('not_published', 'Not published', 'university_decides')
  if (verdict === 'meets') return at('meets', 'Meets', 'meets')
  if (verdict === 'does_not_meet') return at('not_met', reason === 'window_closed' ? 'Window closed' : 'Does not meet', 'does_not_meet')
  if (verdict !== 'unknown') return null
  if (reason === 'missing_fact') return at('you', 'Needs your info', 'need_details')
  if (reason === 'date_imprecise' || reason === 'date_after_as_of') return at('you', 'Check the date', 'need_details')
  if (reason === 'university_review' || reason === 'group_membership_uncertain') return at('others', 'The university decides', 'university_decides')
  if (reason === 'credits_not_ects') return at('others', 'Not in ECTS', 'university_decides')
  if (reason === 'funds_route_not_comparable') return at('others', 'The embassy decides', 'university_decides')
  return at('review', 'Needs review', 'need_details')
}

// null-prototype tables: a server value like "__proto__" finds nothing here, never an inherited object
const table = (o: Record<string, string>): Record<string, string | undefined> => Object.assign(Object.create(null), o)

export const HEADLINE = table({
  meets_checked_published_requirements: 'Meets the published requirements we checked',
  does_not_meet_published_requirements: 'Does not meet a published requirement',
  needs_information_or_review: 'Needs information or review',
  not_covered: 'Not covered yet',
})
export const BLOCK_HEADLINE = table({
  ...HEADLINE,
  ready_on_checked_items: 'Ready on the items we checked',
  items_still_needed: 'Items still needed',
  funds_cover_checked_reference: 'Funds cover the amount we checked',
  funds_shortfall: 'Funds fall short',
  no_checked_items: 'Nothing to check',
})
export const TIER = { human: 'Checked by hand', second_pass: 'Second-pass check (not hand-verified)' } as const
export const SEVERITY = { hard: 'required', soft: 'preferred', info: 'for information' } as const

// rule id prefix -> the form box that answers it; ids are the rule files' (data/eligibility/rules, finance.json)
const FIELDS: [RegExp, FieldKey][] = [
  [/^english/, 'english_test'],
  [/^(gre|gate|entrance)/, 'gre'],
  [/^(grade|min_grade)/, 'grade_obtained'],
  [/^(degree_credits|degree_ects|credit)/, 'total_credits'],
  [/^blocked_account/, 'funds'],
  [/^aps$/, 'doc_aps'],
  [/^vpd$/, 'doc_vpd'],
  [/^suitability_form$/, 'doc_saf'],
]
export const fieldOf = (ruleId: string) => FIELDS.find(([re]) => re.test(ruleId))?.[1]

type Docs = Record<string, { url: string; title: string | null } | undefined>
const ALLOWED = new Set<string>(hosts)

/** The official page a citation points to, or null: https on an allowed host only, whatever the data says. */
export function pageOf(docId: string, docs: Docs = sources.docs as Docs): { href: string; text: string } | null {
  const doc = Object.prototype.hasOwnProperty.call(docs, docId) ? docs[docId] : undefined
  if (!doc) return null
  let url: URL
  try {
    url = new URL(doc.url)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !ALLOWED.has(url.hostname) || url.username || url.password || url.port) return null
  return { href: url.href, text: doc.title ?? `Official page · ${url.hostname}` }
}

export const DAAD = pageOf('daad', { daad: { url: sources.daad, title: 'DAAD database of international programmes' } })

/** "2026-12-01" -> "1 December 2026", read as a calendar date (no time-zone shift); anything else is shown as sent */
export function longDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
