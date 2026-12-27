// The engine's results as the page counts them.
import type { Kind } from '../ui/icons'

/** from the student's bank to the city: what is met first, then what is missing, then the rest */
export const ORDER: Kind[] = ['meets', 'not_met', 'you', 'others']

/** an unknown verdict or reason is never shown as met */
export const kindOf = ({ verdict, reason }: { verdict: string; reason: string | null }): Kind =>
  verdict === 'meets' ? 'meets' : verdict === 'does_not_meet' ? 'not_met' : reason === 'missing_fact' ? 'you' : 'others'

export const count = (kinds: readonly Kind[], kind: Kind) => kinds.filter((k) => k === kind).length
