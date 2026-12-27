// What the report shows for an engine result: the group and row label of each criterion (D3 section 4), the words for
// headlines and tiers (wireframes section 2), and the official link of a cited page.
import sources from '../generated/sources.json'
import { safeLink } from '../api/links'
import type { Status } from '../ui/primitives'

export type Group = 'not_met' | 'you' | 'others' | 'review' | 'not_published' | 'meets'

export type Placed = { group: Group; label: string; status: Status }

/** A criterion's group, row label and chip; null for `not_applicable` (listed apart, collapsed). A verdict or reason this
 * page does not know needs review; it is never shown as met or left out. */
export function place({ verdict, reason }: { verdict: string; reason?: string | null }): Placed | null {
  const at = (group: Group, label: string, status: Status) => ({ group, label, status })
  const unpublished = at('not_published', 'Not published', 'university_decides')
  if (verdict === 'not_published') return unpublished
  if (verdict === 'meets') return at('meets', 'Meets', 'meets')
  if (verdict === 'does_not_meet') return at('not_met', reason === 'window_closed' ? 'Deadline passed' : 'Not met', 'does_not_meet')
  if (verdict === 'not_applicable') return null
  const review = at('review', 'Needs review', 'need_details')
  if (verdict !== 'unknown') return review // a reason only explains an unknown result
  if (reason === 'deadline_not_published_for_year') return unpublished
  if (reason === 'missing_fact') return at('you', 'Not answered yet', 'need_details')
  if (reason === 'date_imprecise' || reason === 'date_after_as_of') return at('you', 'Check the date', 'need_details')
  if (reason === 'university_review' || reason === 'group_membership_uncertain') return at('others', 'Decided by the university', 'university_decides')
  if (reason === 'credits_not_ects') return at('others', 'Decided by the university', 'university_decides')
  if (reason === 'funds_route_not_comparable') return at('others', 'Decided by the embassy', 'university_decides')
  return review
}

// null-prototype tables: a server value like "__proto__" finds nothing here, never an inherited object
const table = (o: Record<string, string>): Record<string, string | undefined> => Object.assign(Object.create(null), o)

export const HEADLINE = table({
  meets_checked_published_requirements: 'Meets the published requirements we checked',
  does_not_meet_published_requirements: 'Does not meet a published requirement',
  needs_information_or_review: 'Needs information or review',
  not_covered: 'Not covered yet',
})
export const TIER = { human: 'We checked these requirements by hand.', second_pass: 'These requirements had a second check, but not by hand.' } as const

type Docs = Record<string, { url: string; title: string | null } | undefined>

/** The official page a citation points to, or null: https on an allowed host only, whatever the data says. */
export function pageOf(docId: string, docs: Docs = sources.docs as Docs): { href: string; text: string } | null {
  const doc = Object.prototype.hasOwnProperty.call(docs, docId) ? docs[docId] : undefined
  if (!doc) return null
  const url = safeLink(doc.url)
  if (!url) return null
  return { href: url.href, text: doc.title ?? `Official page (${url.hostname})` }
}

export const DAAD = pageOf('daad', { daad: { url: sources.daad, title: 'DAAD database of international programmes' } })

/** "2026-12-01" -> "1 December 2026", read as a calendar date (no time-zone shift); anything else is shown as sent */
export function longDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(Date.parse(iso))) return iso
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
