// The measured numbers of the home page, from the committed evaluation results (scripts/export_ui_results.py).
import { coverage, eligibility, refusal, retrieval } from '../generated/results.json'

const search = retrieval.modes.find((m) => m.name === 'hybrid_rerank')! // the search the app uses

export const NUM = {
  agree: eligibility.headline_agreement.agree,
  cases: eligibility.headline_agreement.total,
  critAgree: eligibility.criterion_agreement.agree,
  critTotal: eligibility.criterion_agreement.total,
  recall: Math.round(search.recall_at_5 * 100),
  queries: search.query_count,
  declined: refusal.should_decline.refused,
  unanswerable: refusal.should_decline.items,
  programmes: coverage.programmes,
  universities: coverage.universities,
  human: coverage.human,
  second: coverage.second_pass,
}

/** puts the measured numbers into a text; a name without a number stops the page in tests, never shows as {name} */
export const fill = (text: string) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(NUM, name)) throw new Error(`no measured number: ${name}`)
    return String(NUM[name as keyof typeof NUM])
  })
