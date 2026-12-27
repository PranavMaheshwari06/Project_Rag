// The numbers of the home page: measured ones from the committed evaluation results (scripts/export_ui_results.py),
// calculated ones from the engine (scripts/export_ui_home.py).
import home from '../generated/home.json'
import { coverage, eligibility, refusal, retrieval } from '../generated/results.json'

const search = retrieval.modes.find((m) => m.name === 'hybrid_rerank')! // the search the app uses

/** 2026-12-01 as "1 December 2026", or without the year */
export const day = (iso: string, year = false) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: year ? 'numeric' : undefined, timeZone: 'UTC' })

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
  pages: home.pages,
  ...home.ielts, // asked, has, margin
  as_of: day(home.as_of, true),
}

/** puts the numbers into a text; a name without a number stops the page in tests, never shows as {name} */
export const fill = (text: string) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(NUM, name)) throw new Error(`no such number: ${name}`)
    return String(NUM[name as keyof typeof NUM])
  })
