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
import { Button, Card, Eyebrow } from '../ui/primitives'
import { COUNTRY_NAMES, EMPTY, fieldFor, loadForm, MAX_CHARS, problems, saveForm, SECTIONS, shown, toProfile, type Field, type Form, type FieldKey } from './form'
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

const RESULT_KEY = 'mastersgapde.check.result'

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

  const [picker, setPicker] = useState(slugs.length === 0)
  // what is on screen at load is not animated in; motion answers the student's own actions only
  const [acted, setActed] = useState(false)
  const motion = (cls: string) => (acted ? ` ${cls}` : '')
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
    setActed(true)
    const now = chosen.map((p) => p.slug)
    setUrl((p) => {
      p.delete('programme')
      for (const s of now.includes(slug) ? now.filter((x) => x !== slug) : [...now, slug]) p.append('programme', s)
    })
  }
  const openSection = (i: number) => (setActed(true), setOpen(i))
  // the control the keyboard was on goes away: keep the reader next to where they were
  const focus = (id: string) => document.getElementById(id)?.focus()
  const reveal = (errs: Errors) => {
    const key = KEYS.find((k) => errs[k])
    if (key) (openSection(sectionOf(key)), setFocusKey(key))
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
  const goTo = (key: FieldKey) => (openSection(sectionOf(key)), setFocusKey(key))

  return (
    <div className="check">
      <div className="check-intro">
        <Eyebrow>Step 1 of 2 · your details</Eyebrow>
        <h1 id="screen-title" className="serif check-title">
          Am I eligible?
        </h1>
        <p>Four short sections. Leave anything you don’t know empty: you get “We need your details” for it, never a fail.</p>
      </div>

      {/* the whole form appears with the list (nothing arrives later above it); a failed list keeps the form usable */}
      {list !== null && (
        <>
          <Card as="section" aria-labelledby="prog-title" className="check-card">
            <div className="check-row">
              <h2 id="prog-title" className="check-h2">
                Programmes to check <span className="mono check-count">{chosen.length} selected</span>
              </h2>
              <div className="check-when">
                <div role="group" aria-label="Intake" className="check-seg">
                  {(['winter', 'summer'] as const).map((i) => (
                    <button key={i} type="button" aria-pressed={intake === i} onClick={() => intake !== i && setUrl((p) => p.set('intake', i))}>
                      {i === 'winter' ? 'Winter' : 'Summer'}
                    </button>
                  ))}
                </div>
                <label className="check-year">
                  <span>Starting year</span>
                  <select className="input" value={year} onChange={(e) => setUrl((p) => p.set('year', e.target.value))}>
                    {YEARS.map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            {list === 'error' && (
              <div className="check-chips">
                <p role="alert" className="check-alert">
                  Could not load the list of programmes. Please try again.
                </p>
                <Button variant="ghost" small onClick={() => (setList(null), setAttempt((a) => a + 1))}>
                  Try again
                </Button>
              </div>
            )}
            {list !== 'error' && <div className="check-chips">
              {chosen.map((p) => (
                <span key={p.slug} className={`check-chip${motion('m-pop')}`}>
                  {p.university} · {p.programme}
                  <button type="button" aria-label={`Remove ${p.university} ${p.programme}`} onClick={() => (toggle(p.slug), focus('picker-toggle'))}>
                    ×
                  </button>
                </span>
              ))}
              {chosen.length === 0 && <span className="check-need">Choose at least one programme.</span>}
              <Button id="picker-toggle" variant="ghost" small aria-expanded={picker} aria-controls={picker ? 'picker' : undefined}
                onClick={() => (setActed(true), setPicker((v) => !v))}>
                {picker ? 'Done' : '+ Add a programme'}
              </Button>
            </div>}
            {picker && list !== 'error' && (
              <div id="picker" role="group" aria-label="All programmes" className={`check-picker${motion('m-rise')}`}>
                {known.map((p) => {
                  const on = slugs.includes(p.slug)
                  return (
                    <button key={p.slug} type="button" aria-pressed={on} className="check-pick" onClick={() => toggle(p.slug)}>
                      <span aria-hidden="true" className="check-tick">
                        {on ? '✓' : '+'}
                      </span>
                      <span className="check-pick-text">
                        <span className="check-pick-uni">{p.university}</span>
                        <span>{p.programme}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </Card>

          <div className="check-progress">
            <div className="check-progress-row">
              <span role="status">
                {filledCount} of 4 sections filled
                {!stored && '. This browser does not let the page keep the form, so a reload will clear the form.'}
              </span>
            </div>
            <div className="check-bar">
              <div style={{ transform: `scaleX(${filledCount / SECTIONS.length})` }} />
            </div>
          </div>

          <div className="check-sections">
            {SECTIONS.map((s, i) => {
              const isOpen = open === i
              const done = s.done(form)
              const values = s.fields.filter((f) => shown(f, form) && form[f.key].trim()).map((f) => display(f, form[f.key]))
              return (
                <section key={s.title} className={`check-section${isOpen ? ' is-open' : ''}`}>
                  <h2 className="check-section-h">
                    <button id={`section-btn-${i}`} type="button" aria-expanded={isOpen} aria-controls={isOpen ? `section-${i}` : undefined}
                      onClick={() => openSection(isOpen ? -1 : i)}>
                      <span aria-hidden="true" className={`check-badge${isOpen ? ' is-open' : done ? ' is-done' : ''}`}>
                        {done && !isOpen ? '✓' : i + 1}
                      </span>
                      <span className="check-section-text">
                        <strong>{s.title}</strong>
                        <span className="check-summary">{isOpen ? 'Open now' : values.length ? values.join(' · ') : 'Not filled yet'}</span>
                      </span>
                      <span aria-hidden="true" className="check-chev">
                        ⌄
                      </span>
                    </button>
                  </h2>
                  {isOpen && (
                    <div id={`section-${i}`} className={`check-body${motion('m-rise')}`}>
                      <div className="check-fields">
                        {s.fields.filter((f) => shown(f, form)).map((f) => (
                          // a dropdown can only be wrong through a restored value, so that message does not wait for a blur
                          <FieldBox key={f.key} field={f} value={form[f.key]} error={serverErrors[f.key] ?? (touched.has(f.key) || f.kind === 'country' ? errors[f.key] : undefined)}
                            onChange={(v) => set(f.key, v)} onBlur={() => touch(f.key)} />
                        ))}
                      </div>
                      <div className="check-why">
                        <strong>Why we ask</strong>
                        <p>{s.why}</p>
                      </div>
                      {i < SECTIONS.length - 1 && (
                        <div className="check-next">
                          <Button variant="ghost" small onClick={() => (openSection(i + 1), focus(`section-btn-${i + 1}`))}>
                            Next section
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )
            })}
          </div>

          <Card id="check-actions" className="check-card check-actions">
            <Button variant="ghost" small onClick={clear}>
              Clear the form
            </Button>
            <Button onClick={submit} disabled={n === 0} aria-disabled={wait > 0 || undefined}>
              {label}
            </Button>
          </Card>

          {result && (
            <Card as="section" aria-labelledby="result-title" aria-busy={run.kind === 'checking'} className="check-card">
              <h2 id="result-title" ref={resultTitle} tabIndex={-1} className="check-h2">
                Your result
              </h2>
              {result.response.notices.map((notice, i) => (
                <p key={i} className="check-notice">
                  {notice}
                </p>
              ))}
              <Report response={result.response} nameOf={nameOf} level={3} onGoTo={goTo} still={!result.fresh} />
            </Card>
          )}

          {/* last on the page, so its arrival moves nothing below it */}
          {run.kind === 'error' && (
            <p role="alert" className="check-alert check-error-line">
              {run.error.kind === 'validation'
                ? Object.keys(serverErrors).length
                  ? 'Some details need a fix. See the marked boxes.'
                  : 'Some details could not be used. Please check the form.'
                : run.error.message}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** A value as the closed section's summary shows it: the option's words, not its code. */
function display(field: Field, value: string) {
  if (field.kind === 'check') return field.label.replace(/^I have (an? |the )?/, '')
  return field.options?.find(([v]) => v === value)?.[1] ?? value.trim()
}

type BoxProps = { field: Field; value: string; error?: string; onChange: (v: string) => void; onBlur: () => void }

function FieldBox({ field, value, error, onChange, onBlur }: BoxProps) {
  const id = `f-${field.key}`
  const errorId = `e-${field.key}`
  const message = error && (
    <span id={errorId} className="check-error">
      {error}
    </span>
  )
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {}

  if (field.kind === 'check')
    return (
      <label className="check-tick-box">
        <input id={id} type="checkbox" checked={value === 'yes'} onChange={(e) => onChange(e.target.checked ? 'yes' : '')} onBlur={onBlur} />
        <span>{field.label}</span>
      </label>
    )
  if (field.kind === 'choice')
    return (
      <fieldset id={id} className="check-field check-choice" aria-describedby={error ? errorId : undefined}>
        <legend>{field.label}</legend>
        <div className="check-options">
          {field.options!.map(([v, label]) => (
            <Button key={v} variant="ghost" small aria-pressed={value === v} onClick={() => onChange(value === v ? '' : v)} onBlur={onBlur}>
              {label}
            </Button>
          ))}
        </div>
        {message}
      </fieldset>
    )
  if (field.kind === 'country')
    return (
      <div className="check-field">
        <label htmlFor={id}>{field.label}</label>
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} {...invalid}>
          <option value="">Choose a country</option>
          {/* a value from before the list existed stays on screen beside its message, never silently replaced */}
          {value && !COUNTRY_NAMES.includes(value) && <option value={value}>{value}</option>}
          {COUNTRY_NAMES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {message}
      </div>
    )
  return (
    <div className="check-field">
      <label htmlFor={id}>{field.label}</label>
      <input id={id} className="input" type="text" autoComplete="off" spellCheck={false} maxLength={MAX_CHARS}
        inputMode={field.kind === 'number' ? 'decimal' : field.kind === 'year' ? 'numeric' : undefined}
        placeholder={field.placeholder} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} {...invalid} />
      {message}
    </div>
  )
}

