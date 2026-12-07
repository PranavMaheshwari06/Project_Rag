// The conversation: one turn per question, kept in tab storage (D3 section 3) so a reload loses nothing received.
// A turn with neither an answer nor an error, and no request running, was interrupted.
import * as z from 'zod/mini'
import type { ChatEvent } from '../api/client'
import { answerEvent, sourcesEvent, stepEvent } from '../api/schemas'

export const STORAGE_KEY = 'mastersgapde.ask'

const turn = z.object({
  id: z.number(),
  query: z.string(),
  // which extra went with the question, never its content: "Ask again" needs to know what to ask for
  used: z.optional(z.enum(['profile', 'page'])),
  // the answer's x-request-id: what a note about it cites. Turns stored before this have none, and offer no note
  requestId: z.optional(z.string()),
  chunks: z.optional(sourcesEvent.shape.chunks),
  escalated: z.optional(z.boolean()),
  steps: z.array(stepEvent),
  answer: z.optional(answerEvent),
  error: z.optional(z.object({ message: z.string(), retryAt: z.optional(z.number()) })),
})
export type Turn = z.infer<typeof turn>

export type Used = NonNullable<Turn['used']>

export const newTurn = (id: number, query: string, used?: Used): Turn => ({ id, query, ...(used && { used }), steps: [] })

export function apply(t: Turn, event: ChatEvent): Turn {
  switch (event.type) {
    case 'sources':
      return { ...t, chunks: event.data.chunks }
    case 'escalated':
      return { ...t, escalated: true }
    case 'step':
      return { ...t, steps: [...t.steps, event.data] }
    case 'answer':
      return { ...t, answer: event.data }
    case 'error': // the contract's fixed message; it never echoes the question
      return { ...t, error: { message: event.data.detail } }
  }
}

const TOOLS: Record<string, string> = Object.assign(Object.create(null), {
  search_sources: 'Searched official pages',
  get_requirements: 'Read the programme requirements',
  check_eligibility: 'Checked the requirements',
  convert_grade: 'Converted the grade',
})

/** What has happened so far, one line per event. */
export function progress(t: Turn): { text: string; failed?: boolean; ms?: number }[] {
  return [
    ...(t.chunks ? [{ text: `Searched official pages: ${t.chunks.length} ${t.chunks.length === 1 ? 'passage' : 'passages'}` }] : []),
    ...(t.escalated ? [{ text: 'The first pass could not answer. Looking further.' }] : []),
    ...t.steps.map((s) => ({ text: `${TOOLS[s.tool] ?? s.tool}: ${s.summary}`, failed: !s.ok, ms: s.ms })),
  ]
}

export function loadTurns(): Turn[] {
  try {
    const parsed = z.array(turn).safeParse(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]'))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

/** False when the browser would not keep it. */
export function saveTurns(turns: Turn[]): boolean {
  try {
    if (turns.length) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns))
    else sessionStorage.removeItem(STORAGE_KEY)
    return true
  } catch {
    return false
  }
}
