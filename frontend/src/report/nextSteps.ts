// Turns the engine's results into the report's lists: do next, still to answer, check yourself, you already have, not in
// your hands. It only sorts and words them: no verdict is made or changed here.
import type { components } from '../api/schema'
import type { FieldKey } from '../check/form'
import facts from '../generated/rule-facts.json'
import type { Kind } from '../ui/icons'
import type { Status } from '../ui/primitives'
import { HEADLINE, longDate, place, type Placed } from './verdict'

export type Result = components['schemas']['CheckResponse']['results'][number]
export type Criterion = NonNullable<Result['report']>['criteria'][number]

/** every requirement that applies is in exactly one of these */
export type List = 'todo' | 'answer' | 'self' | 'have' | 'uni' | 'passed'

export type Row = {
  c: Criterion
  list: List
  /** the result's group, word and look, as in verdict.ts */
  at: Placed
  kind: Kind
  /** the requirement in a few words */
  name: string
  /** what is behind the result, in the student's terms; may be empty */
  note: string
  /** the open question that would settle it; only in `answer` */
  field?: FieldKey
  /** the last day to apply, as sent (2027-05-31); only while it can still be met */
  by?: string
}
export type Programme = { slug: string; rows: Row[]; notApplicable: Criterion[]; state: 'checked' | 'not_covered' | 'stale' }

const KIND: Record<Status, Kind> = { meets: 'meets', does_not_meet: 'not_met', need_details: 'you', university_decides: 'others' }

// profile fact (eligibility/profile.py) -> the form boxes that supply it, in the order the student meets them. A fact the
// form does not ask for (class rank, credits per subject) is absent: nothing to go back to.
const BOXES = new Map<string, FieldKey[]>([
  ['degree_country', ['degree_country']], ['citizenships', ['citizenships']], ['school_country', ['school_country']], ['visa_country', ['visa_country']],
  ['degree_completed', ['degree_completed']], ['credit_unit', ['total_credits', 'credit_unit']], ['total_credits', ['total_credits', 'credit_unit']],
  ['grade.obtained', ['grade_obtained']], ['grade.best', ['grade_obtained']], ['grade.percent_of_best', ['grade_obtained']],
  ['language', ['english_test', 'english_score', 'english_grade']], ['english_instruction_share', ['english_share']],
  ['gre.quant', ['gre', 'gre_quant']], ['gre.verbal', ['gre', 'gre_verbal']], ['gre.writing', ['gre', 'gre_writing']],
  ['gre.quant_percentile', ['gre', 'gre_quant_percentile']], ['gre.verbal_percentile', ['gre', 'gre_verbal_percentile']],
  ['gate.paper', ['gate', 'gate_paper']], ['gate.qualified', ['gate', 'gate_qualified']],
  ['funds', ['funds', 'funds_amount']],
  ['documents.aps_certificate', ['doc_aps']], ['documents.vpd', ['doc_vpd']], ['documents.suitability_assessment_form', ['doc_saf']],
])

/** The first question the rule reads that is still open; none when all of them are answered or the form has no such question. */
function questionFor(slug: string, ruleId: string, open: ReadonlySet<FieldKey>): FieldKey | undefined {
  const rules = new Map(Object.entries(facts as Record<string, Record<string, string[]>>)).get(slug)
  const reads = rules && new Map(Object.entries(rules)).get(ruleId)
  return reads?.flatMap((fact) => BOXES.get(fact) ?? []).find((box) => open.has(box))
}

type Topic = {
  key: string
  /** as a thing to do */
  todo: string
  /** as a thing to have or to answer */
  name: string
  /** the box to change once the student has it; none where there is nothing to get */
  field?: FieldKey
}
const TOPICS: [RegExp, Topic][] = [
  [/^aps$/, { key: 'aps', todo: 'Get your APS certificate', name: 'APS certificate', field: 'doc_aps' }],
  [/^vpd$/, { key: 'vpd', todo: 'Get your VPD from uni-assist', name: 'VPD from uni-assist', field: 'doc_vpd' }],
  [/^suitability_form$/, { key: 'form', todo: 'Fill in the suitability assessment form', name: 'Suitability assessment form', field: 'doc_saf' }],
  [/^english$/, { key: 'english', todo: 'Reach the English score they ask for', name: 'English test', field: 'english_test' }],
  [/^(gre|gre_gate|gre_or_gate|entrance_test|entrance_exam|selection_entry)$/, { key: 'test', todo: 'Get the GRE or GATE result they ask for', name: 'GRE or GATE result', field: 'gre' }],
  [/^degree_(ects|credits)$/, { key: 'credits', todo: 'Check the credits of your degree', name: 'Credits of your degree' }],
  [/^grade/, { key: 'grade', todo: 'Check your grade', name: 'Your grade' }],
  [/^blocked_account/, { key: 'funds', todo: 'Fill your blocked account for the visa', name: 'Blocked account for the visa', field: 'funds' }],
  [/^deadline_.*early$/, { key: 'early', todo: 'Apply before the early deadline', name: 'Early deadline' }],
  [/^deadline/, { key: 'deadline', todo: 'Apply before the deadline', name: 'Deadline' }],
  [/^class_rank$/, { key: 'rank', todo: 'Check your rank in your class', name: 'Your rank in your class' }],
  [/^german$/, { key: 'german', todo: 'Prove your German level', name: 'Your German level' }],
  [/^(credit_minimums|foundations_total|theoretical_cs|computer_engineering|practical_cs|mathematics|additional_cs|core_courses)$/, { key: 'courses', todo: 'Check your credits in single subjects', name: 'Credits in single subjects' }],
  [/^degree(_field)?$/, { key: 'subject', todo: 'Check the subject of your degree', name: 'Subject of your degree' }],
  [/^(curricular_content|core_courses_match|credit_counting|module_assignment|module_profile|subject_allocation)$/, { key: 'content', todo: 'Check how your courses match', name: 'How your courses match' }],
  [/^(examination_board|admission_board)$/, { key: 'board', todo: 'Read how the board decides', name: 'Decision of the board' }],
  [/^aptitude_assessment$/, { key: 'aptitude', todo: 'Read how the assessment works', name: 'Aptitude assessment' }],
  [/^min_grade$/, { key: 'grade', todo: 'Check your grade', name: 'Your grade' }],
  [/^branch_campus$/, { key: 'campus', todo: 'Check where your campus was', name: 'Degree from a branch campus' }],
  [/^english_components$/, { key: 'sections', todo: 'Check your section scores', name: 'IELTS section scores' }],
  [/^english_validity$/, { key: 'english_age', todo: 'Check the date of your English certificate', name: 'Date of your English certificate' }],
  [/^test_validity$/, { key: 'test_age', todo: 'Check the date of your GRE or GATE', name: 'Date of your GRE or GATE' }],
]
// questions that are not the topic of the requirement they decide: a certificate can depend on the country of the degree
const COUNTRIES: Partial<Record<FieldKey, string>> = {
  degree_country: 'Country of your degree', citizenships: 'Your citizenship', school_country: 'Country where you finished school', visa_country: 'Country where you apply for the visa',
}
const QUESTIONS: Partial<Record<FieldKey, string>> = { ...COUNTRIES, degree_completed: 'Whether your degree is finished', english_share: 'Share of your degree taught in English' }

const subjectOf = (c: Criterion): Topic => TOPICS.find(([re]) => re.test(c.rule_id))?.[1] ?? { key: `${c.rule_id} ${c.label}`, todo: c.label, name: c.label }

/** several rules on the credits in single subjects can stand in one programme: each keeps its own words */
const nameOf = (c: Criterion) => { const t = subjectOf(c); return t.key === 'courses' ? c.label : t.name }

function topicOf({ c, field }: Row): Topic {
  const question = field && QUESTIONS[field]
  return question ? { key: field, todo: question, name: question, field } : subjectOf(c)
}

const DAY = '(\\d{4}-\\d{2}-\\d{2})'
const LAST_DAY = new RegExp(`^apply by ${DAY}$`), FIRST_DAY = new RegExp(`the window opens ${DAY}$`)
const amount = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 })

/** "you have 5.5, 1 below the minimum"; empty when the engine compared more than one number */
function compared({ entered, required, margin }: Criterion): string {
  if (!entered || !margin || !/^\d+(\.\d+)?$/.test(entered) || !/^-?\d+(\.\d+)?$/.test(margin) || !required?.startsWith('>')) return ''
  const by = Number(margin)
  return `you have ${entered}, ${by ? `${amount(Math.abs(by))} ${by > 0 ? 'above' : 'below'} the minimum` : 'exactly the minimum'}`
}

const UNDECIDED = new Map([
  ['credits_not_ects', 'your credits are not in ECTS, so the university converts them'],
  ['funds_route_not_comparable', 'we compare a blocked account only; the embassy judges every other proof'],
  ['deadline_not_published_for_year', 'the university has not published this date yet'],
])

function noteOf(c: Criterion, list: List, day: string | undefined): string {
  const funds = c.category === 'finance', short = c.margin && /^-\d+(\.\d+)?$/.test(c.margin) ? amount(-Number(c.margin)) : ''
  if (list === 'passed') return `${day ? `it closed on ${longDate(day)}` : 'the time to apply is over'}${c.severity === 'soft' ? ', but this date is optional' : ''}`
  if (list === 'have') {
    if (day) {
      const from = c.entered?.match(FIRST_DAY)?.[1]
      return from ? `apply from ${longDate(from)} to ${longDate(day)}` : `apply by ${longDate(day)}`
    }
    return funds ? 'your account holds the amount' : c.category === 'readiness' && c.required?.startsWith('one of') ? 'you have this document' : compared(c)
  }
  if (list === 'todo') {
    if (funds) return short ? `${short} EUR below the amount` : 'still needed for the visa'
    if (c.category === 'readiness') return 'you still need this'
    return c.entered === 'not reported' ? 'you said you do not have it' : compared(c)
  }
  if (list === 'uni') return UNDECIDED.get(c.reason ?? '') ?? (/^(one of|[<>]=?) /.test(c.required ?? '') ? '' : (c.required ?? '').replace(/ ?\(R\d+\)/g, ''))
  if (list === 'self' && c.reason === 'missing_fact')
    return /^english$/.test(c.rule_id) ? 'what you entered does not settle this; another proof may count, such as a degree taught in English' : 'compare it with your own documents'
  return ''
}

/** One result as rows. `open` holds the form's questions without an answer: the engine's reply says "missing" for those
 * and also for some answers it cannot use, and nobody should be sent back to a question they have answered. */
export function readProgramme(result: Result, open: ReadonlySet<FieldKey>): Programme {
  const rows: Row[] = [], notApplicable: Criterion[] = []
  for (const c of result.report?.criteria ?? []) {
    const at = place(c)
    if (!at) {
      notApplicable.push(c)
      continue
    }
    const field = at.group === 'you' && c.reason === 'missing_fact' ? questionFor(result.slug, c.rule_id, open) : undefined
    const list: List =
      at.group === 'not_met' ? (c.reason === 'window_closed' ? 'passed' : 'todo') :
      at.group === 'you' ? (field ? 'answer' : 'self') :
      at.group === 'review' ? 'self' :
      at.group === 'meets' ? 'have' : 'uni'
    // an answer that does not settle it is not an open question
    const label = list === 'self' && at.label === 'Not answered yet' ? 'Check this yourself' : at.label
    const day = c.required?.match(LAST_DAY)?.[1]
    rows.push({ c, list, at: { ...at, label }, kind: KIND[at.status], name: nameOf(c), note: noteOf(c, list, day), field, by: list === 'have' ? day : undefined })
  }
  const state = result.status === 'not_covered' || !result.report ? 'not_covered' : result.report.rules_stale || result.status === 'rules_stale' ? 'stale' : 'checked'
  return { slug: result.slug, rows, notApplicable, state }
}

export type Entry = Topic & { items: { slug: string; row: Row }[] }

/** All programmes' rows by list, the same topic from several programmes as one entry. */
export function nextSteps(programmes: readonly Programme[]): Record<List, Entry[]> {
  const out: Record<List, Entry[]> = { todo: [], answer: [], self: [], have: [], uni: [], passed: [] }
  for (const { slug, rows } of programmes)
    for (const row of rows) {
      const topic = topicOf(row), list = out[row.list]
      let entry = list.find((e) => e.key === topic.key)
      if (!entry) list.push((entry = { ...topic, items: [] }))
      entry.items.push({ slug, row })
    }
  // visa money comes after everything the application itself needs; a country comes first, because other questions depend
  // on it; then what most programmes ask for
  const visa = (e: Entry) => Number(e.items.every((i) => i.row.c.category === 'finance'))
  const country = (e: Entry) => Number(e.key in COUNTRIES)
  const askedBy = (e: Entry) => new Set(e.items.map((i) => i.slug)).size
  for (const list of Object.values(out)) list.sort((a, b) => visa(a) - visa(b) || country(b) - country(a) || askedBy(b) - askedBy(a))
  return out
}

/** One short sentence for a programme, from the same lists. */
export function statusOf({ rows, state }: Programme): [Status, string] {
  if (state === 'not_covered') return ['university_decides', HEADLINE.not_covered!]
  if (state === 'stale') return ['need_details', HEADLINE.needs_information_or_review!]
  if (rows.some((r) => r.list === 'passed' && r.c.severity === 'hard')) return ['does_not_meet', 'The deadline for this start has passed']
  const count = (list: List) => rows.filter((r) => r.list === list).length
  const todo = count('todo'), answer = count('answer'), self = count('self')
  const parts = [todo && `${todo} to do`, answer && `${answer} to answer`, self && `${self} to check yourself`].filter(Boolean)
  if (parts.length) return [todo ? 'does_not_meet' : 'need_details', parts.join(', ')]
  return ['meets', 'Nothing left to do on your side']
}

/** The first last day that can still be met, or undefined. */
export const nextDate = (rows: readonly Row[]) => rows.flatMap((r) => r.by ?? []).sort()[0]

/** How many requirements have which result, in the words of the home page; every requirement is counted once. */
export function tally(rows: readonly Row[]): { kind: Kind; n: number; words: string }[] {
  const n = (list: (r: Row) => boolean) => rows.filter(list).length
  const embassy = rows.some((r) => r.at.label === 'Decided by the embassy')
  return ([
    ['meets', n((r) => r.list === 'have'), 'met'],
    ['not_met', n((r) => r.list === 'todo' || r.list === 'passed'), 'not met'],
    ['you', n((r) => r.list === 'answer'), 'not answered yet'],
    ['you', n((r) => r.list === 'self'), 'to check yourself'],
    ['others', n((r) => r.list === 'uni' && r.at.group === 'others'), `decided by the university${embassy ? ' or the embassy' : ''}`],
    ['others', n((r) => r.at.group === 'not_published'), 'not published'],
  ] as const).filter(([, count]) => count > 0).map(([kind, count, words]) => ({ kind, n: count, words }))
}
