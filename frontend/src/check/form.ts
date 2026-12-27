// The Check form: its fields, how a filled form becomes the profile the engine reads, and its tab-lifetime storage.
// Every value is a string while the student types; '' means "not supplied" and is never sent, so the engine answers
// "we need your details" for it, never a fail. "I have none" is its own choice and is sent as [] or "none".
import type { components } from '../api/schema'
import { checkResponse } from '../api/schemas'
import COUNTRIES from '../generated/countries.json'

type Profile = components['schemas']['Profile-Input']

export type FieldKey =
  | 'degree_country' | 'citizenships' | 'citizenship_2' | 'school_country' | 'degree_title' | 'degree_completed'
  | 'total_credits' | 'credit_unit' | 'grade_obtained' | 'grade_best' | 'grade_passing'
  | 'english_test' | 'english_score' | 'english_grade' | 'english_share'
  | 'gre' | 'gre_quant' | 'gre_verbal' | 'gre_writing' | 'gre_quant_percentile' | 'gre_verbal_percentile'
  | 'gate' | 'gate_paper' | 'gate_year' | 'gate_qualified'
  | 'visa_country' | 'funds' | 'funds_amount' | 'doc_aps' | 'doc_vpd' | 'doc_saf'
export type Form = Record<FieldKey, string>

export type Field = {
  key: FieldKey
  label: string
  kind: 'text' | 'number' | 'year' | 'choice' | 'check' | 'country'
  /** where the server reports an error for it (422 `loc` without `body`) */
  path: string
  placeholder?: string
  options?: readonly (readonly [value: string, label: string])[]
  /** shown and sent only when this holds */
  when?: (f: Form) => boolean
}

/** the engine matches a rule's country names literally, so countries are picked from this list, never typed */
export const COUNTRY_NAMES: readonly string[] = COUNTRIES

export type Section = { title: string; why: string; fields: Field[]; done: (f: Form) => boolean }

const filled = (s: string) => s.trim() !== ''
const SCORE_TESTS = ['IELTS', 'TOEFL iBT', 'PTE Academic']
const GRADE_TESTS = ['CAE', 'CPE']
const greTaken = (f: Form) => f.gre === 'taken'
const gateTaken = (f: Form) => f.gate === 'taken'

export const SECTIONS: Section[] = [
  {
    title: 'Your degree',
    why: 'Universities ask for a degree in a related subject and set a minimum grade. We convert your grade to the German scale with the formula universities use, so we need the best and the lowest passing grade of your scale. The country of your degree, your citizenship and your school decide which other rules apply to you, such as the APS certificate.',
    done: (f) => [f.degree_country, f.degree_title, f.grade_obtained, f.grade_best, f.grade_passing].every(filled),
    fields: [
      { key: 'degree_country', label: 'Country of your degree', kind: 'country', path: 'profile.degree_country' },
      { key: 'citizenships', label: 'Citizenship', kind: 'country', path: 'profile.citizenships' },
      { key: 'citizenship_2', label: 'Second citizenship (optional)', kind: 'country', path: 'profile.citizenships' },
      { key: 'school_country', label: 'Country where you finished school', kind: 'country', path: 'profile.school_country' },
      { key: 'degree_title', label: 'Degree title', kind: 'text', path: 'profile.degree_title', placeholder: 'For example B.Tech Computer Science' },
      { key: 'degree_completed', label: 'Degree status', kind: 'choice', path: 'profile.degree_completed', options: [['yes', 'Finished'], ['no', 'Still studying']] },
      { key: 'total_credits', label: 'Total credits', kind: 'number', path: 'profile.total_credits', placeholder: 'For example 240' },
      { key: 'credit_unit', label: 'Credit unit', kind: 'choice', path: 'profile.credit_unit', options: [['ECTS', 'ECTS (also LP or CP)'], ['other', 'Another unit']] },
      { key: 'grade_obtained', label: 'Your grade', kind: 'number', path: 'profile.grade.obtained', placeholder: 'For example 8.1' },
      { key: 'grade_best', label: 'Best possible grade', kind: 'number', path: 'profile.grade.best', placeholder: 'For example 10' },
      { key: 'grade_passing', label: 'Lowest passing grade', kind: 'number', path: 'profile.grade.passing', placeholder: 'For example 5' },
    ],
  },
  {
    title: 'English',
    why: 'Every programme here is taught in English and asks for a test result, and some accept a degree taught in English instead. Leave the test empty if you would rather not say; choose "No test" only if you have none.',
    done: (f) =>
      f.english_test === 'none' ||
      (SCORE_TESTS.includes(f.english_test) && filled(f.english_score)) ||
      (GRADE_TESTS.includes(f.english_test) && filled(f.english_grade)),
    fields: [
      {
        key: 'english_test', label: 'English test', kind: 'choice', path: 'profile.language',
        options: [['IELTS', 'IELTS Academic'], ['TOEFL iBT', 'TOEFL iBT'], ['PTE Academic', 'PTE Academic'], ['CAE', 'Cambridge C1 Advanced'], ['CPE', 'Cambridge C2 Proficiency'], ['none', 'No test']],
      },
      { key: 'english_score', label: 'Overall score', kind: 'number', path: 'profile.language.0.overall', placeholder: 'For example 7.0', when: (f) => SCORE_TESTS.includes(f.english_test) },
      { key: 'english_grade', label: 'Grade', kind: 'choice', path: 'profile.language.0.grade', options: [['A', 'A'], ['B', 'B'], ['C', 'C']], when: (f) => GRADE_TESTS.includes(f.english_test) },
      { key: 'english_share', label: 'Share of your degree taught in English (%)', kind: 'number', path: 'profile.english_instruction_share', placeholder: 'For example 100' },
    ],
  },
  {
    title: 'Entrance tests',
    why: 'Some programmes ask for GRE or GATE results, often only for degrees from certain countries. "I have not taken it" and leaving it empty are different answers: leave it empty if you would rather not say.',
    // "I took it" counts only with a result: without one nothing is sent
    done: (f) =>
      (f.gre === 'none' || [f.gre_quant, f.gre_verbal, f.gre_writing, f.gre_quant_percentile, f.gre_verbal_percentile].some(filled)) &&
      (f.gate === 'none' || [f.gate_paper, f.gate_year, f.gate_qualified].some(filled)),
    fields: [
      { key: 'gre', label: 'GRE General Test', kind: 'choice', path: 'profile.gre', options: [['taken', 'I took it'], ['none', 'I have not taken it']] },
      { key: 'gre_quant', label: 'GRE quantitative', kind: 'number', path: 'profile.gre.quant', placeholder: 'For example 166', when: greTaken },
      { key: 'gre_verbal', label: 'GRE verbal', kind: 'number', path: 'profile.gre.verbal', placeholder: 'For example 152', when: greTaken },
      { key: 'gre_writing', label: 'GRE analytical writing', kind: 'number', path: 'profile.gre.writing', placeholder: 'For example 3.5', when: greTaken },
      { key: 'gre_quant_percentile', label: 'Quantitative percentile', kind: 'number', path: 'profile.gre.quant_percentile', placeholder: 'For example 89', when: greTaken },
      { key: 'gre_verbal_percentile', label: 'Verbal percentile', kind: 'number', path: 'profile.gre.verbal_percentile', placeholder: 'For example 55', when: greTaken },
      { key: 'gate', label: 'GATE', kind: 'choice', path: 'profile.gate', options: [['taken', 'I took it'], ['none', 'I have not taken it']] },
      { key: 'gate_paper', label: 'GATE paper', kind: 'text', path: 'profile.gate.paper', placeholder: 'For example CS', when: gateTaken },
      { key: 'gate_year', label: 'GATE year', kind: 'year', path: 'profile.gate.year', placeholder: 'For example 2026', when: gateTaken },
      { key: 'gate_qualified', label: 'GATE result', kind: 'choice', path: 'profile.gate.qualified', options: [['yes', 'Qualified'], ['no', 'Not qualified']], when: gateTaken },
    ],
  },
  {
    title: 'Money and visa',
    why: 'For the student visa you prove that you can pay for your first year, usually with a blocked account. The amount depends on where you apply for the visa. We compare a blocked account only; other proofs are for the embassy to judge. Documents you already have count as done.',
    done: (f) => filled(f.visa_country) && (f.funds === 'none' || (f.funds === 'blocked_account' && filled(f.funds_amount))),
    fields: [
      { key: 'visa_country', label: 'Where you apply for the visa', kind: 'country', path: 'profile.visa_country' },
      { key: 'funds', label: 'Proof of funds', kind: 'choice', path: 'profile.funds', options: [['blocked_account', 'Blocked account'], ['none', 'No proof yet']] },
      { key: 'funds_amount', label: 'Blocked account amount (EUR)', kind: 'number', path: 'profile.funds.0.amount_eur', placeholder: 'For example 11904', when: (f) => f.funds === 'blocked_account' },
      { key: 'doc_aps', label: 'I have an APS certificate', kind: 'check', path: 'profile.documents' },
      { key: 'doc_vpd', label: 'I have a uni-assist VPD', kind: 'check', path: 'profile.documents' },
      { key: 'doc_saf', label: 'I have the suitability assessment form', kind: 'check', path: 'profile.documents' },
    ],
  },
]

const FIELDS = SECTIONS.flatMap((s) => s.fields)
const COUNTRY_KEYS = new Set(FIELDS.filter((f) => f.kind === 'country').map((f) => f.key))
export const EMPTY = Object.fromEntries(FIELDS.map((f) => [f.key, ''])) as Form
export const shown = (field: Field, f: Form) => !field.when || field.when(f)

/** The questions on screen without an answer; the report sends the student to these only. */
export const openFields = (f: Form): FieldKey[] => FIELDS.filter((field) => shown(field, f) && !filled(f[field.key])).map((field) => field.key)

/** the longest real value (a degree title) is far below this; inputs carry the same cap */
export const MAX_CHARS = 200

/** A decimal as the exact string the API reads ("8,1" -> "8.1"); undefined if it is not a plain non-negative number. */
function decimal(s: string): string | undefined {
  const t = s.trim().replace(',', '.')
  return /^\d{1,9}(\.\d{1,6})?$/.test(t) ? t : undefined
}

const NOT_A_NUMBER = 'Enter a number, like 8.1, or leave it empty.'
// a whole amount written with a thousands separator ("11,904") must not be read as 11.904; grades keep the decimal comma
const WHOLE: FieldKey[] = ['total_credits', 'funds_amount']
const THOUSANDS = /^\d{1,3}([.,]\d{3})+$/

const RANGES: Partial<Record<FieldKey, [min: number, max: number, step: number, message: string]>> = {
  english_share: [0, 100, 0, 'Enter a share from 0 to 100.'],
  gre_quant: [130, 170, 1, 'Enter a score from 130 to 170.'],
  gre_verbal: [130, 170, 1, 'Enter a score from 130 to 170.'],
  gre_writing: [0, 6, 0.5, 'Enter a score from 0 to 6 in half steps, like 3.5.'],
  gre_quant_percentile: [0, 99, 1, 'Enter a percentile from 0 to 99.'],
  gre_verbal_percentile: [0, 99, 1, 'Enter a percentile from 0 to 99.'],
}

/** Messages keyed by field, for the boxes in use; an empty object means the form can be sent. */
export function problems(f: Form): Partial<Record<FieldKey, string>> {
  const out: Partial<Record<FieldKey, string>> = {}
  for (const field of FIELDS) {
    const v = f[field.key]
    if (!shown(field, f) || !filled(v)) continue
    if (field.kind === 'number' && decimal(v) === undefined) out[field.key] = NOT_A_NUMBER
    const range = RANGES[field.key], x = Number(decimal(v))
    if (range && (x < range[0] || x > range[1] || (range[2] && x % range[2] !== 0))) out[field.key] ??= range[3]
    if (WHOLE.includes(field.key) && THOUSANDS.test(v.trim())) out[field.key] = 'Enter digits only, without separators, like 11904.'
    if (field.kind === 'country' && !COUNTRY_NAMES.includes(v)) out[field.key] = 'Choose a country from the list.'
    if (field.kind === 'year' && !(/^\d{4}$/.test(v.trim()) && +v >= 1900 && +v <= 2100)) out[field.key] = 'Enter a year, like 2026.'
  }
  const grade = [f.grade_obtained, f.grade_best, f.grade_passing]
  if (!out.grade_obtained && grade.some(filled) && !grade.every(filled))
    out.grade_obtained = 'Fill all three grade boxes, or leave all three empty.'
  // the API's rule and words (eligibility/profile.py): obtained between passing and best, either direction, best != passing
  // NaN for a box that is not a number: the guard below runs only when all three passed the number check above
  const [obtained, best, passing] = grade.map((g) => Number(decimal(g)))
  if (!out.grade_obtained && !out.grade_best && !out.grade_passing && grade.every(filled) &&
    (best === passing || obtained < Math.min(best, passing) || obtained > Math.max(best, passing)))
    out.grade_obtained = 'Your grade must lie between the lowest passing grade and the best grade.'
  return out
}

/** The profile the engine reads. Throws if `problems` is not empty: a bad box is never sent as 0 or dropped. */
export function toProfile(f: Form): Profile {
  if (Object.keys(problems(f)).length) throw new Error('the form has problems; show them before sending')
  const text = (s: string) => (filled(s) ? s.trim() : undefined)
  const num = (s: string) => (filled(s) ? decimal(s) : undefined)
  const yesNo = (s: string) => (s === 'yes' ? true : s === 'no' ? false : undefined)
  const some = <T extends object>(o: T) => (Object.values(o).some((v) => v !== undefined) ? o : undefined)

  const citizenships = [...new Set([f.citizenships, f.citizenship_2].filter(filled))]
  const obtained = num(f.grade_obtained)
  const grade = obtained ? { obtained, best: num(f.grade_best)!, passing: num(f.grade_passing)! } : undefined // problems() saw all three
  const language =
    f.english_test === 'none' ? [] :
    SCORE_TESTS.includes(f.english_test) ? [{ test: f.english_test, overall: num(f.english_score) }] :
    GRADE_TESTS.includes(f.english_test) ? [{ test: f.english_test, grade: text(f.english_grade) }] : undefined
  const gre =
    f.gre === 'none' ? ('none' as const) :
    greTaken(f) ? some({ quant: num(f.gre_quant), verbal: num(f.gre_verbal), writing: num(f.gre_writing), quant_percentile: num(f.gre_quant_percentile), verbal_percentile: num(f.gre_verbal_percentile) }) : undefined
  const gate =
    f.gate === 'none' ? ('none' as const) :
    gateTaken(f) ? some({ paper: text(f.gate_paper), year: filled(f.gate_year) ? Number(f.gate_year) : undefined, qualified: yesNo(f.gate_qualified) }) : undefined
  const amount = num(f.funds_amount)
  const funds = f.funds === 'none' ? [] : f.funds === 'blocked_account' && amount ? [{ route: 'blocked_account' as const, amount_eur: amount }] : undefined
  const documents = ([['doc_aps', 'aps_certificate'], ['doc_vpd', 'vpd'], ['doc_saf', 'suitability_assessment_form']] as const)
    .filter(([k]) => f[k] === 'yes')
    .map(([, key]) => key)

  const profile: Profile = {
    schema_version: 'profile-v5',
    degree_country: text(f.degree_country),
    citizenships: citizenships.length ? citizenships : undefined,
    school_country: text(f.school_country),
    degree_title: text(f.degree_title),
    degree_completed: yesNo(f.degree_completed),
    total_credits: num(f.total_credits),
    credit_unit: f.credit_unit === 'ECTS' || f.credit_unit === 'other' ? f.credit_unit : undefined,
    grade,
    language,
    english_instruction_share: num(f.english_share),
    gre,
    gate,
    visa_country: text(f.visa_country),
    funds,
    documents: documents.length ? documents : undefined,
  }
  return JSON.parse(JSON.stringify(profile)) // undefined keys vanish, nested ones too: "not supplied" is an absent field
}

/** The box a server error belongs to: the field whose path is the error's or contains it, else the first field
 * inside the error's object (`profile.grade` -> the grade box). */
export function fieldFor(path: string): FieldKey | undefined {
  const owner = FIELDS.filter((f) => path === f.path || path.startsWith(f.path + '.')).sort((a, b) => b.path.length - a.path.length)[0]
  if (owner) return owner.key
  return path.split('.').length >= 2 ? FIELDS.find((f) => f.path.startsWith(path + '.'))?.key : undefined
}

export const STORAGE_KEY = 'mastersgapde.check.form'

/** The form as this tab left it, read synchronously so the first render already holds it. */
export function loadForm(): Form {
  const form = { ...EMPTY }
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}')
    if (saved && typeof saved === 'object')
      for (const key of Object.keys(EMPTY) as FieldKey[]) {
        const v = Object.prototype.hasOwnProperty.call(saved, key) ? (saved as Record<string, unknown>)[key] : undefined
        // countries were free text once: a stray space must not turn "India" into a value the list lacks
        if (typeof v === 'string' && v.length <= MAX_CHARS) form[key] = COUNTRY_KEYS.has(key) ? v.trim() : v
      }
  } catch {
    // blocked storage or a broken entry: start empty
  }
  return form
}

/** false when the browser refuses tab storage (the screen then says a reload loses the form) */
export function saveForm(form: Form): boolean {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(form))
    return true
  } catch {
    return false
  }
}

/** The last result this tab kept. Check writes it and drops it on any edit; Ask reads it. */
export const RESULT_KEY = 'mastersgapde.check.result'

export type Checked = { profile: Profile; intake: 'winter' | 'summer'; year: number }

/** The details of the last check, if this tab still holds one (the form was not edited since); null otherwise. Check's
 * entry is the only confirmation: pressing Check is what makes the details the student's own. */
export function loadChecked(): Checked | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(RESULT_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return null
    // an entry counts only if it holds a real check response, as Check reads it: the details were really checked
    if (!checkResponse.safeParse((saved as { response?: unknown }).response).success) return null
    const key: unknown = (saved as { key?: unknown }).key
    const d: unknown = typeof key === 'string' ? JSON.parse(key) : undefined
    if (!d || typeof d !== 'object') return null
    const { profile, intake, year } = d as Record<string, unknown>
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null
    if ((profile as { schema_version?: unknown }).schema_version !== 'profile-v5') return null
    if (intake !== 'winter' && intake !== 'summer') return null
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) return null
    return { profile: profile as Profile, intake, year }
  } catch {
    return null
  }
}
