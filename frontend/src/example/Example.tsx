// The example report: a real engine response for a synthetic applicant (B3, scripts/export_ui_demo.py), bundled so it
// works while the server sleeps. A short view per programme; F6 replaces it with the full report screen.
import { useEffect } from 'react'
import { Button, Card, Eyebrow, StatusChip, type Status } from '../ui/primitives'
import demo from '../generated/demo/india-cs.json'
import names from '../generated/demo/programmes.json'
import './example.css'

/** Engine verdict -> the four results the UI shows; null = not shown (does not apply).
 * ponytail: provisional mapping; F6 (D6/G14) owns the final one and should move this next to the report. */
export function statusOf(verdict: string, reason: string | null): Status | null {
  if (verdict === 'meets' || verdict === 'does_not_meet') return verdict
  if (verdict === 'unknown') return reason === 'university_review' ? 'university_decides' : 'need_details'
  if (verdict === 'not_published') return 'university_decides'
  return null
}

const nameOf = (slug: string) => (names as Record<string, { university: string; programme: string } | undefined>)[slug]

export default function Example() {
  useEffect(() => {
    document.title = 'Example report · MastersGapDE'
  }, [])
  return (
    <div className="example">
      <div className="example-intro">
        <Eyebrow>Example</Eyebrow>
        <h1 id="screen-title" className="serif example-title">
          Example report
        </h1>
        <p>
          A made-up applicant with a four-year B.Tech in computer science from India, checked against two programmes for
          the winter term {demo.results[0].report.starting_year}. Every line is a requirement from the university's
          official pages.
        </p>
      </div>
      {demo.results.map(({ slug, report }) => {
        const name = nameOf(slug)
        const title = name?.programme ?? slug
        const rows = report.criteria.flatMap((c) => {
          const status = statusOf(c.verdict, c.reason)
          return status ? [{ id: c.rule_id, label: c.label, status }] : []
        })
        return (
          <Card as="section" key={slug} aria-labelledby={`p-${slug}`} className="example-card">
            {name && <Eyebrow>{name.university}</Eyebrow>}
            <h2 id={`p-${slug}`} className="serif example-name">
              {title}
            </h2>
            <ul className="example-rows">
              {rows.map((r) => (
                <li key={r.id}>
                  <span>{r.label}</span>
                  <StatusChip status={r.status} />
                </li>
              ))}
            </ul>
          </Card>
        )
      })}
      <div>
        <Button to="/check">Check your own profile</Button>
      </div>
    </div>
  )
}
