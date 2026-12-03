// Runtime checks for the server responses the UI reads. The server is untrusted data: a body that breaks the
// contract becomes an error, never a half-filled screen. Each schema must match the type generated from
// openapi.json exactly (the `contract` list at the bottom), so `tsc` fails when the backend changes a field.
// Screens add the schema for their response when they start using it (the report in F6, parse in F7, ...).
import * as z from 'zod/mini'
import type { components } from './schema'

type S = components['schemas']

const refusalReason = z.nullable(z.enum(['gate', 'model', 'uncited', 'extractive', 'guardrail', 'budget', 'bad_output']))

export const readiness = z.object({
  ready: z.boolean(),
  stage: z.enum(['starting', 'loading_models', 'ready', 'failed']),
})

export const programmes = z.object({
  programmes: z.array(z.object({
    slug: z.string(),
    university: z.string(),
    programme: z.string(),
    degree: z.string(),
    intakes: z.nullable(z.array(z.enum(['winter', 'summer']))),
    language_of_instruction: z.nullable(z.string()),
    rules_stale: z.boolean(),
    source_doc_ids: z.array(z.string()),
    tier: z.enum(['human', 'second_pass']),
  })),
})

export const sourcesEvent = z.object({
  chunks: z.array(z.object({
    chunk_id: z.string(),
    doc_id: z.string(),
    title: z.string(),
    section_path: z.string(),
    url: z.string(),
    rerank_score: z.nullable(z.number()),
  })),
})

export const escalatedEvent = z.object({ refusal_reason: refusalReason })

export const stepEvent = z.object({
  n: z.number(),
  tool: z.string(),
  args: z.record(z.string(), z.unknown()),
  ok: z.boolean(),
  summary: z.string(),
  markers: z.array(z.number()),
  ms: z.number(),
})

export const answerEvent = z.object({
  answered_by: z.enum(['oneshot', 'agent']),
  text: z.string(),
  refused: z.boolean(),
  refusal_reason: refusalReason,
  citations: z.array(z.object({
    marker: z.number(),
    chunk_id: z.string(),
    url: z.string(),
    title: z.string(),
    section_path: z.string(),
  })),
  cached: z.boolean(),
  used_pasted_text: z.boolean(),
  coverage: z.nullable(z.object({
    scope: z.enum(['uncovered_university', 'other_country']),
    message: z.string(),
    links: z.array(z.object({ title: z.string(), url: z.string() })),
  })),
  usage: z.object({
    llm_calls: z.number(),
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    model: z.nullable(z.string()),
  }),
})

export const errorEvent = z.object({ detail: z.string() })

// error bodies: `detail` is a message, or for a 422 the list of field errors (api/main.py strips the input from it)
export const errorBody = z.object({
  detail: z.optional(z.union([
    z.string(),
    z.array(z.object({ loc: z.array(z.union([z.string(), z.number()])), msg: z.string() })),
  ])),
})

// exact equality (an extra or missing optional field counts too), not just two-way assignability
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
const contract: [
  Same<z.infer<typeof readiness>, S['Readiness']>,
  Same<z.infer<typeof programmes>, S['ProgrammesResponse']>,
  Same<z.infer<typeof sourcesEvent>, S['SourcesEvent']>,
  Same<z.infer<typeof escalatedEvent>, S['EscalatedEvent']>,
  Same<z.infer<typeof stepEvent>, S['StepEvent']>,
  Same<z.infer<typeof answerEvent>, S['AnswerEvent']>,
  Same<z.infer<typeof errorEvent>, S['ErrorEvent']>,
] = [true, true, true, true, true, true, true]
void contract
