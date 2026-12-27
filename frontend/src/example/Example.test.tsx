import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import applicant from '../../../data/eligibility/examples/synthetic_india_cs.json'
import { EMPTY, openFields, toProfile, type Form } from '../check/form'
import demo from '../generated/demo/india-cs.json'
import home from '../generated/home.json'
import Example, { OPEN } from './Example'

afterEach(cleanup)

// the made-up applicant as they would fill the form
const FORM: Form = {
  ...EMPTY, degree_country: 'India', citizenships: 'India', degree_title: 'B.Tech Computer Science and Engineering', degree_completed: 'yes',
  grade_obtained: '8.1', grade_best: '10', grade_passing: '5', english_test: 'IELTS', english_score: '7.0', gre: 'taken', gre_quant: '166', gre_writing: '3.5',
  gate: 'taken', gate_paper: 'CS', gate_year: '2026', gate_qualified: 'yes', doc_vpd: 'yes',
}

describe('/example', () => {
  it('shows the bundled report without asking the server', () => {
    const fetchFn = vi.fn()
    vi.stubGlobal('fetch', fetchFn)
    render(<MemoryRouter><Example /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Example report')
    expect(screen.getByText(/made-up student/).textContent).toContain('checked against 4 programmes for the winter term 2027')
    expect(screen.getByRole('link', { name: 'Check your own profile' }).getAttribute('href')).toBe('/check')
    expect(fetchFn).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('names exactly the questions its applicant left open', () => {
    expect(toProfile(FORM)).toEqual({ schema_version: 'profile-v5', ...applicant })
    expect(OPEN).toEqual(openFields(FORM))
  })

  it('checks the programmes of the home page', () => {
    expect(demo.results.map((r) => r.slug).sort()).toEqual(home.trips.map((t) => t.slug).sort())
  })
})
