// Larger shared parts: form questions that say when they are still open, the answer sheet, and a row of official links.
import type { ReactNode } from 'react'
import { safeLink } from '../api/links'
import { Button } from './primitives'
import './ui.css'

const Open = () => <span className="tag">Not answered yet</span>

type QuestionProps = {
  /** also the id of the input; the hint and the error derive theirs from it */
  id: string
  label: string
  /** an open question is dashed and says so, so nobody takes it for a choice already made */
  answered: boolean
  hint?: string
  error?: string
}

const describedBy = ({ id, hint, error }: QuestionProps) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined

const Notes = ({ id, hint, error }: QuestionProps) => (
  <>
    {hint && <small id={`${id}-hint`}>{hint}</small>}
    {error && (
      <p id={`${id}-error`} role="alert" className="q-error">
        {error}
      </p>
    )}
  </>
)

export type InputProps = { id: string; className: string; 'aria-describedby'?: string; 'aria-invalid'?: true }

/** One question with a text box or a dropdown; `children` gets the attributes that tie the input to its label and notes. */
export function Field({ children, ...q }: QuestionProps & { children: (input: InputProps) => ReactNode }) {
  return (
    <div className={`q${q.answered ? '' : ' is-open'}`}>
      <label htmlFor={q.id}>
        {q.label}
        {!q.answered && <Open />}
      </label>
      {children({ id: q.id, className: 'input', 'aria-describedby': describedBy(q), 'aria-invalid': q.error ? true : undefined })}
      <Notes {...q} />
    </div>
  )
}

type ChoicesProps = Omit<QuestionProps, 'answered'> & {
  options: readonly (readonly [value: string, label: string])[]
  /** '' while the question is open */
  value: string
  onChange: (value: string) => void
}

/** One question with a few answers to choose from. "Clear answer" opens it again: '' is never the same as "none". */
export function Choices({ options, value, onChange, ...rest }: ChoicesProps) {
  const q = { ...rest, answered: value !== '' }
  return (
    <fieldset id={q.id} className={`q${q.answered ? '' : ' is-open'}`} aria-describedby={describedBy(q)}>
      <legend>
        {q.label}
        {!q.answered && <Open />}
      </legend>
      <div className="q-options">
        {options.map(([v, label]) => (
          <label key={v}>
            <input type="radio" name={q.id} value={v} checked={value === v} onChange={() => onChange(v)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <Notes {...q} />
      {q.answered && (
        <Button
          variant="link"
          onClick={(e) => {
            // the button goes away: keep the keyboard on the question it reopened
            e.currentTarget.closest('fieldset')?.querySelector('input')?.focus()
            onChange('')
          }}
        >
          Clear answer
        </Button>
      )}
    </fieldset>
  )
}

/** A question, its answer and its sources, visibly apart. Text only: nothing here is ever parsed as HTML. */
export function AnswerSheet({ question, children, sources }: { question: string; children: ReactNode; sources?: ReactNode }) {
  return (
    <div className="sheet">
      <p className="sheet-question">{question}</p>
      <div className="sheet-body">{children}</div>
      {sources && (
        <div className="sheet-sources">
          <h3>Sources</h3>
          {sources}
        </div>
      )}
    </div>
  )
}

/** A link to an official page. An address outside the source registry shows its text only. */
export function OutLink({ url, className, children }: { url: string; className?: string; children: ReactNode }) {
  const href = safeLink(url)?.href
  return href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    <span>{children}</span>
  )
}

export function LinkRow({ links }: { links: readonly { url: string; text: string }[] }) {
  return (
    <div className="link-row">
      {links.map(({ url, text }) => <OutLink key={url} url={url}>{text}</OutLink>)}
    </div>
  )
}
