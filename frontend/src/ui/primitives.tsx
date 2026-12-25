// The small shared parts. Screens compose these; styles are in ui.css.
import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'
import { Icon, type Kind } from './icons'
import './ui.css'

type Look = { variant?: 'primary' | 'ghost' | 'link'; small?: boolean }
type ButtonProps = Look &
  (
    | ({ to: string } & Omit<LinkProps, 'to' | 'className'>)
    | ({ to?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'>)
  )

/** The main action (primary, a yellow town sign), a second one (ghost) or an underlined one (link). With `to` it is a
 * router link that looks the same. */
export function Button(props: ButtonProps) {
  const className = props.variant === 'link' ? 'btn-link' : `btn ${props.variant === 'ghost' ? 'btn-ghost' : 'btn-hl'}${props.small ? ' btn-sm' : ''}`
  if (props.to !== undefined) {
    const { variant: _v, small: _s, ...link } = props
    return <Link className={className} {...link} />
  }
  const { variant: _v, small: _s, to: _t, type = 'button', ...button } = props
  return <button type={type} className={className} {...button} />
}

type CardProps = HTMLAttributes<HTMLElement> & { as?: 'div' | 'section' | 'article'; hover?: boolean }

export function Card({ as: Tag = 'div', hover = false, className, ...rest }: CardProps) {
  return <Tag className={['card', hover && 'card-hover', className].filter(Boolean).join(' ')} {...rest} />
}

export const Pill = ({ children }: { children: ReactNode }) => <span className="pill">{children}</span>

export const Eyebrow = ({ children }: { children: ReactNode }) => <span className="eyebrow">{children}</span>

/** The four results the UI shows. Mapping engine values onto these is the report's job (D6, G14). */
export type Status = 'meets' | 'does_not_meet' | 'need_details' | 'university_decides'

const STATUS: Record<Status, [kind: Kind, word: string]> = {
  meets: ['meets', 'Meets'],
  does_not_meet: ['not_met', 'Does not meet'],
  need_details: ['you', 'We need your details'],
  university_decides: ['others', 'University decides'],
}

/** Icon, word and colour together, never colour alone. Keyed by status, so it pops once per verdict, not per render.
 * `label` replaces the word where the report names the row more precisely ("Window closed", "The embassy decides");
 * `still` drops the pop where the chip was not brought by the student's action (a report restored on reload). */
export function StatusChip({ status, label, still = false }: { status: Status; label?: string; still?: boolean }) {
  const [kind, word] = STATUS[status]
  return (
    <span key={status} className={`st st-${kind}${still ? '' : ' m-pop'}`}>
      <Icon name={kind} />
      {label ?? word}
    </span>
  )
}

/** The highlighter: only for a sentence quoted from an official page. */
export const QuoteHighlight = ({ children }: { children: ReactNode }) => <mark className="hl">{children}</mark>

type MeterProps = {
  label: string
  value: number
  min: number
  /** the ends of the scale drawn */
  lo: number
  hi: number
  /** the engine's verdict; not computed here, because on some scales (German grades) lower is better */
  meets: boolean
  /** the visible reading, also the accessible one (role=img hides the children) */
  text: string
}

const pct = (x: number, lo: number, hi: number) =>
  hi > lo ? `${+(Math.min(1, Math.max(0, (x - lo) / (hi - lo))) * 100).toFixed(3)}%` : '0%'

/** Your value as a bar growing towards the university's minimum line. */
export function Meter({ label, value, min, lo, hi, meets, text }: MeterProps) {
  return (
    <div
      role="img"
      aria-label={`${label}: ${text}, ${meets ? 'meets' : 'does not meet'} the minimum`}
      className={`meter ${meets ? 'meter-ok' : 'meter-no'}`}
      style={{ '--value': pct(value, lo, hi), '--min': pct(min, lo, hi) } as CSSProperties}
    >
      <span className="meter-label">{label}</span>
      <span className="meter-track">
        <span className="meter-fill m-grow-x" />
        <span className="meter-min" />
      </span>
      <span className="meter-text mono">{text}</span>
    </div>
  )
}
