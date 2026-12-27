// The example report: a real engine response for a synthetic applicant (scripts/export_ui_demo.py), bundled so it
// works while the server sleeps, shown with the same report as the Check screen.
import { useEffect } from 'react'
import type { components } from '../api/schema'
import type { FieldKey } from '../check/form'
import demo from '../generated/demo/india-cs.json'
import names from '../generated/demo/programmes.json'
import Report from '../report/Report'
import { Button } from '../ui/primitives'

const nameOf = (slug: string) => (names as Record<string, { university: string; programme: string } | undefined>)[slug]
/** the questions this applicant left open; Example.test.tsx compares them with the profile the engine was given */
export const OPEN: FieldKey[] = [
  'citizenship_2', 'school_country', 'total_credits', 'credit_unit', 'english_share',
  'gre_verbal', 'gre_quant_percentile', 'gre_verbal_percentile', 'visa_country', 'funds', 'doc_aps', 'doc_saf',
]

export default function Example() {
  useEffect(() => {
    document.title = 'Example report · MastersGapDE'
  }, [])
  return (
    <>
      <div className="screen-head">
        <h1 id="screen-title">Example report</h1>
        <p>
          A made-up student from India with a B.Tech in computer science and IELTS 7.0, checked against {demo.results.length} programmes for
          the winter term {demo.results[0].report.starting_year}. This is what your own report looks like.
        </p>
        <Button to="/check">Check your own profile</Button>
      </div>
      <Report response={demo as components['schemas']['CheckResponse']} nameOf={nameOf} open={OPEN} />
    </>
  )
}
