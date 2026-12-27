// The Check screen (canvas board "Check"): programme picker, intake, and the profile form in four sections, one open
// at a time. Programmes, intake and year live in the URL (D3: shareable, nothing personal); the profile lives in tab
// storage, restored synchronously so the form never renders empty and then fills; so is the last result, while the
// details on screen are still the ones it was for (D3 section 3). Paste-to-fill is F7.
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError, getProgrammes, postCheck } from '../api/client'
import type { components } from '../api/schema'
import { checkResponse } from '../api/schemas'
import { useCountdown } from '../api/useCountdown'
import Report from '../report/Report'
import { CITIES } from '../stage/cities'
import Sight from '../stage/Sight'
import { Icon } from '../ui/icons'
import { Choices, Field } from '../ui/parts'
import { Button } from '../ui/primitives'
import { COUNTRY_NAMES, EMPTY, fieldFor, loadForm, MAX_CHARS, openFields, problems, RESULT_KEY, saveForm, SECTIONS, shown, toProfile, type Field as Question, type Form, type FieldKey } from './form'
import './check.css'

type Programme = components['schemas']['Programme']
type CheckResponse = components['schemas']['CheckResponse']
type Errors = Partial<Record<FieldKey, string>>
type Run = { kind: 'idle' } | { kind: 'checking' } | { kind: 'error'; error: ApiError }

const KEYS = SECTIONS.flatMap((s) => s.fields.map((f) => f.key))
const sectionOf = (key: FieldKey) => SECTIONS.findIndex((s) => s.fields.some((f) => f.key === key))

/** today in the student's own time zone, as the engine's `as_of` */
function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** What a result was checked for; null while the form has problems (nothing could have been sent). */
function detailsKey(form: Form, intake: string, year: number, targets: string[]) {
  try {
    return JSON.stringify({ profile: toProfile(form), intake, year, targets })
  } catch {
    return null
  }
}

/** A result and the details it was checked for; `fresh` when it answers the student's own check just now. */
type Kept = { key: string; response: CheckResponse; fresh: boolean }

/** The result this tab kept, if it was for exactly these details; anything unreadable is ignored. */
function loadResult(key: string | null): Kept | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RESULT_KEY) ?? 'null') as { key?: unknown; response?: unknown } | null
    if (!key || saved?.key !== key) return null
    const parsed = checkResponse.safeParse(saved.response)
    return parsed.success ? { key, response: parsed.data, fresh: false } : null
  } catch {
    return null
  }
}

function keepResult(key: string | null, response: CheckResponse | null) {
  try {
    if (key && response) sessionStorage.setItem(RESULT_KEY, JSON.stringify({ key, response }))
    else sessionStorage.removeItem(RESULT_KEY)
  } catch {
    // blocked or full storage: the result just does not survive a reload
  }
}

const THIS_YEAR = new Date().getFullYear()
const GRADE: FieldKey[] = ['grade_obtained', 'grade_best', 'grade_passing']
const YEARS = [THIS_YEAR, THIS_YEAR + 1, THIS_YEAR + 2]

function fromUrl(params: URLSearchParams) {
  const year = Number(params.get('year'))
  return {
    slugs: [...new Set(params.getAll('programme'))],
    intake: params.get('intake') === 'summer' ? ('summer' as const) : ('winter' as const),
    year: YEARS.includes(year) ? year : THIS_YEAR + 1,
  }
}

export default function Check() {
  const [params, setParams] = useSearchParams()
  const { slugs, intake, year } = fromUrl(params)
  const setUrl = (change: (p: URLSearchParams) => void) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      change(next)
      return next
    }, { replace: true })
    invalidate()
  }

  const [list, setList] = useState<Programme[] | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const ctl = new AbortController()
    getProgrammes({ signal: ctl.signal }).then(
      (r) => setList(r.programmes),
      (e) => !(e instanceof ApiError && e.kind === 'aborted') && setList('error'),
    )
    return () => ctl.abort()
  }, [attempt])

  const [allShown, setPicker] = useState(slugs.length === 0)
  const picker = allShown || slugs.length === 0 // a link to plain /check empties the choice without a new mount
  const [form, setForm] = useState(loadForm)
  const [stored, setStored] = useState(true)
  useEffect(() => setStored(saveForm(form)), [form])
  const [open, setOpen] = useState(0)
  const [touched, setTouched] = useState<ReadonlySet<FieldKey>>(new Set())

  useEffect(() => {
    document.title = 'Check · MastersGapDE'
  }, [])

  const [run, setRun] = useState<Run>({ kind: 'idle' })
  // stays while a re-check runs, so nothing jumps; shown only while the details on screen are the ones it was for,
  // however they changed (the form, the picker, or a link or Back that rewrote the URL)
  const details = detailsKey(form, intake, year, slugs)
  const [kept, setKept] = useState<Kept | null>(() => loadResult(details))
  const result = kept && kept.key === details ? kept : null
  const [serverErrors, setServerErrors] = useState<Errors>({})
  const inflight = useRef<AbortController | null>(null)
  useEffect(() => () => stopRequest(), [])
  const wait = useCountdown(run.kind === 'error' ? run.error.retryAt : undefined)
  const resultTitle = useRef<HTMLHeadingElement>(null)
  // a new result takes the reader to it, unless they have moved on to something else meanwhile
  useEffect(() => {
    const at = document.activeElement
    if (!result?.fresh) return
    if (!at || at === document.body || document.getElementById('check-actions')?.contains(at)) resultTitle.current?.focus()
  }, [result])

  function stopRequest() {
    inflight.current?.abort()
    inflight.current = null
  }
  /** The details changed: a running check or a shown result would be for the old ones. A 429 wait still holds. */
  function invalidate() {
    stopRequest()
    setKept(null)
    keepResult(null, null)
    setRun((r) => (r.kind === 'error' && (r.error.retryAt ?? 0) > Date.now() ? r : { kind: 'idle' }))
  }
  // a box to move to once its section has rendered (after a problem stops a check)
  const [focusKey, setFocusKey] = useState<FieldKey | null>(null)
  useEffect(() => {
    if (!focusKey) return
    const box = document.getElementById(`f-${focusKey}`)
    ;(box instanceof HTMLInputElement || box instanceof HTMLSelectElement ? box : box?.querySelector<HTMLElement>('button, input'))?.focus()
    setFocusKey(null)
  }, [focusKey])

  const errors = problems(form)
  const set = (key: FieldKey, value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    setServerErrors(({ [key]: _fixed, ...rest }) => rest)
    invalidate()
  }
  // the three grade boxes are one answer: leaving any of them shows the grade message (it sits on the first box)
  const touch = (key: FieldKey) =>
    setTouched((t) => {
      const keys = GRADE.includes(key) ? GRADE : [key]
      return keys.every((k) => t.has(k)) ? t : new Set([...t, ...keys])
    })
  const filledCount = SECTIONS.filter((s) => s.done(form)).length

  const known = Array.isArray(list) ? list : []
  const chosen = slugs.flatMap((s) => known.filter((p) => p.slug === s))
  const n = chosen.length
  // rebuilt from the known programmes, so a stale slug in a shared link leaves the URL on the first change
  const toggle = (slug: string) => {
    const now = chosen.map((p) => p.slug)
    setUrl((p) => {
      p.delete('programme')
      for (const s of now.includes(slug) ? now.filter((x) => x !== slug) : [...now, slug]) p.append('programme', s)
    })
  }
  // the control the keyboard was on goes away: keep the reader next to where they were
  const focus = (id: string) => document.getElementById(id)?.focus()
  const focusIn = (id: string) => document.getElementById(id)?.querySelector('input')?.focus()
  const reveal = (errs: Errors) => {
    const key = KEYS.find((k) => errs[k])
    if (key) (setOpen(sectionOf(key)), setFocusKey(key))
    return key
  }

  async function submit() {
    if (n === 0 || wait > 0) return // aria-disabled keeps focus on the button, so the click still arrives
    setTouched(new Set(KEYS))
    if (reveal(problems(form))) return invalidate() // shown beside the box; nothing is sent
    stopRequest() // a newer check replaces one still running
    const ctl = new AbortController()
    inflight.current = ctl
    setRun({ kind: 'checking' })
    setServerErrors({})
    try {
      const sent = detailsKey(form, intake, year, slugs) // the URL's slugs, as the restore on reload reads them
      const res = await postCheck({
        profile: toProfile(form), profile_confirmed: true, country: 'Germany', intake, starting_year: year, as_of: today(), targets: chosen.map((p) => p.slug),
      }, { signal: ctl.signal })
      if (inflight.current !== ctl) return
      if (sent) setKept({ key: sent, response: res, fresh: true })
      keepResult(sent, res)
      setRun({ kind: 'idle' })
    } catch (e) {
      if (inflight.current !== ctl || (e instanceof ApiError && e.kind === 'aborted')) return
      const error = e instanceof ApiError ? e : new ApiError('bad_response', 'The server sent an answer this page cannot read.')
      const mapped: Errors = {}
      for (const [path, message] of Object.entries(error.fieldErrors ?? {})) {
        const key = fieldFor(path)
        if (key) mapped[key] ??= message
      }
      setServerErrors(mapped)
      reveal(mapped)
      setRun({ kind: 'error', error })
    }
  }

  function clear() {
    invalidate()
    setForm(EMPTY)
    setTouched(new Set())
    setServerErrors({})
  }

  const label =
    n === 0 ? 'Choose a programme first' :
    wait > 0 ? `Check again in ${wait} s` :
    run.kind === 'checking' ? 'Checking…' :
    `Check ${n} ${n === 1 ? 'programme' : 'programmes'}${intake === 'summer' ? ' for summer' : ''}`
  const nameOf = (slug: string) => known.find((p) => p.slug === slug)
  const goTo = (key: FieldKey) => (setOpen(sectionOf(key)), setFocusKey(key))

  const universities = [...new Set(known.map((p) => p.university))]
  const listed = (university: string) => known.filter((p) => p.university === university && (picker || slugs.includes(p.slug)))

  return (
    <div className="check">
      <div className="screen-head">
        <h1 id="screen-title">Check your profile</h1>
        <p>Choose your programmes and answer what you know. What you leave empty is listed as “not answered yet”, never as a fail.</p>
      </div>

      {/* the whole form appears with the list (nothing arrives later above it); a failed list keeps the form usable */}
      {list !== null && (
        <>
          <section className="split" aria-labelledby="prog-title">
            <div className="split-head">
              <h2 id="prog-title">Programmes</h2>
              <p role="status">{n === 0 ? 'Choose at least one programme.' : `${n} chosen`}</p>
            </div>
            {list === 'error' ? (
              <div className="check-failed">
                <p role="alert">Could not load the list of programmes. Please try again.</p>
                <Button variant="ghost" small onClick={() => (setList(null), setAttempt((a) => a + 1))}>Try again</Button>
              </div>
            ) : (
              <div>
                <div id="picker" role="group" aria-label="Programmes to choose" className="check-unis">
                  {universities.filter((u) => listed(u).length > 0).map((u) => (
                    <div key={u} className="check-uni">
                      <Sight blocks={CITIES.find((c) => c.uni === u)?.blocks ?? []} />
                      <div>
                        <h3>{u}</h3>
                        {listed(u).map((p) => (
                          <label key={p.slug}>
                            <input type="checkbox" checked={slugs.includes(p.slug)} onChange={() => (toggle(p.slug), setPicker(true))} />
                            <span className="sr-only">{u}: </span>{p.programme}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                {!picker && <Button variant="link" aria-controls="picker" onClick={() => (setPicker(true), focusIn('picker'))}>Show all {known.length} programmes</Button>}
              </div>
            )}
          </section>

          <section className="split" aria-labelledby="start-title">
            <div className="split-head">
              <h2 id="start-title">Start</h2>
              <p>Deadlines depend on the semester.</p>
            </div>
            <div className="check-start">
              <fieldset className="q">
                <legend>Semester</legend>
                <div className="q-options">
                  {(['winter', 'summer'] as const).map((i) => (
                    <label key={i}>
                      <input type="radio" name="intake" checked={intake === i} onChange={() => setUrl((p) => p.set('intake', i))} />
                      <span>{i === 'winter' ? 'Winter' : 'Summer'}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="q">
                <label htmlFor="start-year">Starting year</label>
                <select id="start-year" className="input" value={year} onChange={(e) => setUrl((p) => p.set('year', e.target.value))}>
                  {YEARS.map((y) => <option key={y}>{y}</option>)}
                </select>
              </div>
            </div>
          </section>

          <section className="split" aria-labelledby="details-title">
            <div className="split-head">
              <h2 id="details-title">Your details</h2>
              <p role="status">
                {filledCount} of 4 parts filled.
                {!stored && ' This browser does not let the page keep the form, so a reload will clear it.'}
              </p>
              <p>They stay in this browser tab until you press “Check”. We do not store them on the server.</p>
            </div>
            <div>
              {SECTIONS.map((s, i) => {
                const isOpen = open === i
                const values = s.fields.filter((f) => shown(f, form) && form[f.key].trim()).map((f) => display(f, form[f.key]))
                return (
                  <section key={s.title} className="check-part">
                    <h3>
                      <button id={`section-btn-${i}`} type="button" aria-expanded={isOpen} aria-controls={isOpen ? `section-${i}` : undefined}
                        onClick={() => setOpen(isOpen ? -1 : i)}>
                        <span>
                          {s.title}
                          {!isOpen && <small>{values.length ? values.join(', ') : 'Not filled yet'}</small>}
                        </span>
                        {s.done(form) && <span className="st st-meets"><Icon name="meets" />Filled</span>}
                        <Icon name="down" />
                      </button>
                    </h3>
                    {isOpen && (
                      <div id={`section-${i}`} className="check-body">
                        <p className="check-why">{s.why}</p>
                        <div className="check-fields">
                          {s.fields.filter((f) => shown(f, form)).map((f) => (
                            // a dropdown can only be wrong through a restored value, so that message does not wait for a blur
                            <FieldBox key={f.key} field={f} value={form[f.key]} error={serverErrors[f.key] ?? (touched.has(f.key) || f.kind === 'country' ? errors[f.key] : undefined)}
                              onChange={(v) => set(f.key, v)} onBlur={() => touch(f.key)} />
                          ))}
                        </div>
                        {i < SECTIONS.length - 1 && (
                          <Button variant="ghost" small onClick={() => (setOpen(i + 1), focus(`section-btn-${i + 1}`))}>
                            Next: {SECTIONS[i + 1].title}
                          </Button>
                        )}
                      </div>
                    )}
                  </section>
                )
              })}
              <div id="check-actions" className="check-actions">
                <Button onClick={submit} disabled={n === 0} aria-disabled={wait > 0 || undefined}>{label}</Button>
                <Button variant="link" onClick={clear}>Clear the form</Button>
              </div>
              {run.kind === 'error' && (
                <p role="alert" className="q-error">
                  {run.error.kind === 'validation'
                    ? Object.keys(serverErrors).length
                      ? 'Some details need a fix. See the marked boxes.'
                      : 'Some details could not be used. Please check the form.'
                    : run.error.message}
                </p>
              )}
            </div>
          </section>

          {result && (
            <section aria-labelledby="result-title" aria-busy={run.kind === 'checking'} className="check-result">
              <h2 id="result-title" ref={resultTitle} tabIndex={-1}>Your result</h2>
              <Report response={result.response} nameOf={nameOf} open={openFields(form)} level={3} onGoTo={goTo} />
            </section>
          )}
        </>
      )}
    </div>
  )
}

/** A value as the closed section's summary shows it: the option's words, not its code. */
function display(field: Question, value: string) {
  if (field.kind === 'check') return field.label.replace(/^I have (an? |the )?/, '')
  return field.options?.find(([v]) => v === value)?.[1] ?? value.trim()
}

type BoxProps = { field: Question; value: string; error?: string; onChange: (v: string) => void; onBlur: () => void }

function FieldBox({ field, value, error, onChange, onBlur }: BoxProps) {
  const id = `f-${field.key}`
  if (field.kind === 'check')
    return (
      <label className="check-have">
        <input id={id} type="checkbox" checked={value === 'yes'} onChange={(e) => onChange(e.target.checked ? 'yes' : '')} onBlur={onBlur} />
        <span>{field.label}</span>
      </label>
    )
  if (field.kind === 'choice') return <Choices id={id} label={field.label} options={field.options!} value={value} onChange={onChange} error={error} />
  return (
    <Field id={id} label={field.label} error={error}>
      {(input) => field.kind === 'country' ? (
        <select {...input} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur}>
          <option value="">Choose a country</option>
          {/* a value from before the list existed stays on screen beside its message, never silently replaced */}
          {value && !COUNTRY_NAMES.includes(value) && <option value={value}>{value}</option>}
          {COUNTRY_NAMES.map((c) => <option key={c}>{c}</option>)}
        </select>
      ) : (
        <input {...input} type="text" autoComplete="off" spellCheck={false} maxLength={MAX_CHARS}
          inputMode={field.kind === 'number' ? 'decimal' : field.kind === 'year' ? 'numeric' : undefined}
          placeholder={field.placeholder} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
      )}
    </Field>
  )
}
