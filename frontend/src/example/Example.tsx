// The example report: a real engine response for a synthetic applicant (B3, scripts/export_ui_demo.py), bundled so it
// works while the server sleeps, shown with the same report as the Check screen.
import { useEffect } from 'react'
import type { components } from '../api/schema'
import Report from '../report/Report'
import { Button, Eyebrow } from '../ui/primitives'
import demo from '../generated/demo/india-cs.json'
import names from '../generated/demo/programmes.json'
import './example.css'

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
          A made-up applicant with a four-year B.Tech in computer science from India and IELTS 7.0, checked against two programmes for
          the winter term {demo.results[0].report.starting_year}. Every line is a requirement from the university's
          official pages.
        </p>
      </div>
      <Report response={demo as components['schemas']['CheckResponse']} nameOf={nameOf} />
      <div>
        <Button to="/check">Check your own profile</Button>
      </div>
    </div>
  )
}
