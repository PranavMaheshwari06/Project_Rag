// Runtime checks for the server responses the UI reads. The server is untrusted data: a body that breaks the
// contract becomes an error, never a half-filled screen. Each schema must match the type generated from
// openapi.json exactly (the `contract` list at the bottom), so `tsc` fails when the backend changes a field.
// Screens add the schema for their response when they start using it (the report in F6, parse in F7, ...).
import * as z from 'zod/mini'
import type { components } from './schema'

type S = components['schemas']

const refusalReason = z.nullable(z.enum(['gate', 'model', 'uncited', 'extractive', 'guardrail', 'redirect', 'budget', 'bad_output']))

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
  quoted: z.boolean(),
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

export const quota = z.object({
  state: z.enum(['ok', 'minute', 'used_up', 'everyone', 'off']),
  left: z.number(),
  limit: z.number(),
  retry_after_s: z.number(),
})

export const errorEvent = z.object({ detail: z.string() })

export const feedbackStored = z.object({ stored: z.boolean(), kept_days: z.number() })

const counts = z.record(z.string(), z.number())
const headline = z.enum(['meets_checked_published_requirements', 'does_not_meet_published_requirements', 'needs_information_or_review', 'not_covered'])
const maybe = <T extends z.ZodMiniType>(t: T) => z.optional(z.nullable(t))

export const checkResponse = z.object({
  // information only, never an input to a verdict; numbers stay strings (Decimal on the server)
  grade_estimate: maybe(z.object({
    best: z.string(),
    estimate: z.boolean(),
    formula: z.string(),
    german: z.string(),
    german_rounded: z.string(),
    obtained: z.string(),
    passing: z.string(),
  })),
  notices: z.array(z.string()),
  request_id: z.string(),
  results: z.array(z.object({
    headline: z.string(),
    report: maybe(z.object({
      admission: z.object({ counts, headline }),
      as_of: maybe(z.string()),
      criteria: z.array(z.object({
        action: maybe(z.string()),
        category: z.enum(['admission', 'readiness', 'finance']),
        citations: z.array(z.object({ doc_id: z.string(), quote: z.string() })),
        entered: maybe(z.string()),
        label: z.string(),
        margin: maybe(z.string()),
        reason: maybe(z.string()),
        required: maybe(z.string()),
        rule_id: z.string(),
        severity: z.enum(['hard', 'soft', 'info']),
        verdict: z.enum(['meets', 'does_not_meet', 'unknown', 'not_published', 'not_applicable']),
      })),
      finance: z.object({ counts, headline: z.enum(['funds_cover_checked_reference', 'funds_shortfall', 'needs_information_or_review', 'no_checked_items']) }),
      finance_sha256: maybe(z.string()),
      headline,
      intake: maybe(z.enum(['winter', 'summer'])),
      notices: z.array(z.string()),
      profile_schema_version: z.string(),
      readiness: z.object({ counts, headline: z.enum(['ready_on_checked_items', 'items_still_needed', 'needs_information_or_review', 'no_checked_items']) }),
      record_sha256: z.string(),
      rules_schema_version: z.string(),
      rules_stale: z.boolean(),
      ruleset_sha256: z.string(),
      schema_version: z.string(),
      slug: z.string(),
      starting_year: maybe(z.number()),
      tier: maybe(z.enum(['human', 'second_pass'])),
    })),
    slug: z.string(),
    status: z.enum(['checked', 'not_covered', 'rules_stale']),
  })),
})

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
  Same<z.infer<typeof checkResponse>, S['CheckResponse']>,
  Same<z.infer<typeof feedbackStored>, S['FeedbackStored']>,
  Same<z.infer<typeof quota>, S['Quota']>,
] = [true, true, true, true, true, true, true, true, true, true]
void contract
