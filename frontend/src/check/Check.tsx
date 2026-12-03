// The Check screen (canvas board "Check"): programme picker, intake, and the profile form in four sections, one open
// at a time. Programmes, intake and year live in the URL (D3: shareable, nothing personal); the profile lives in tab
// storage, restored synchronously so the form never renders empty and then fills. Paste-to-fill is F7.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError, getProgrammes } from '../api/client'
import type { components } from '../api/schema'
import { Button, Card, Eyebrow } from '../ui/primitives'
import { loadForm, MAX_CHARS, problems, saveForm, SECTIONS, shown, type Field, type FieldKey } from './form'
import './check.css'

type Programme = components['schemas']['Programme']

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
  const setUrl = (change: (p: URLSearchParams) => void) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      change(next)
      return next
    }, { replace: true })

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

  const errors = problems(form)
  const set = (key: FieldKey, value: string) => setForm((f) => ({ ...f, [key]: value }))
  // the three grade boxes are one answer: leaving any of them shows the grade message (it sits on the first box)
  const touch = (key: FieldKey) =>
    setTouched((t) => {
      const keys = GRADE.includes(key) ? GRADE : [key]
      return keys.every((k) => t.has(k)) ? t : new Set([...t, ...keys])
    })
  const filledCount = SECTIONS.filter((s) => s.done(form)).length

  const known = Array.isArray(list) ? list : []
  const chosen = slugs.flatMap((s) => known.filter((p) => p.slug === s))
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
                    <button key={i} type="button" aria-pressed={intake === i} onClick={() => setUrl((p) => p.set('intake', i))}>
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
                          <FieldBox key={f.key} field={f} value={form[f.key]} error={touched.has(f.key) ? errors[f.key] : undefined}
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
        <input type="checkbox" checked={value === 'yes'} onChange={(e) => onChange(e.target.checked ? 'yes' : '')} onBlur={onBlur} />
        <span>{field.label}</span>
      </label>
    )
  if (field.kind === 'choice')
    return (
      <fieldset className="check-field check-choice" aria-describedby={error ? errorId : undefined}>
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

