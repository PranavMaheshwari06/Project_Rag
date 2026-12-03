import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Example, { statusOf } from './Example'

afterEach(cleanup)

describe('statusOf', () => {
  it.each([
    ['meets', null, 'meets'],
    ['does_not_meet', null, 'does_not_meet'],
    ['does_not_meet', 'window_closed', 'does_not_meet'],
    ['unknown', 'missing_fact', 'need_details'],
    ['unknown', 'university_review', 'university_decides'],
    ['not_published', null, 'university_decides'],
    ['not_applicable', null, null],
  ])('%s / %s -> %s', (verdict, reason, status) => {
    expect(statusOf(verdict, reason)).toBe(status)
  })
})

describe('/example', () => {
  it('shows the demo report without asking the server', () => {
    const fetchFn = vi.fn()
    vi.stubGlobal('fetch', fetchFn)
    render(
      <MemoryRouter>
        <Example />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Example report')
    const tum = within(screen.getByRole('region', { name: 'M.Sc. Informatics' }))
    expect(tum.getByText('TUM')).toBeTruthy()
    // the TUM acceptance case from B3: APS missing, three met, English and money need details
    const aps = tum.getByText('APS certificate, for degrees from China, India or Vietnam').closest('li')!
    expect(within(aps).getByText('Does not meet')).toBeTruthy()
    expect(tum.getAllByText('Meets')).toHaveLength(3)
    expect(tum.getAllByText('We need your details')).toHaveLength(2)
    expect(tum.getAllByText('University decides')).toHaveLength(2)
    expect(tum.queryByText(/summer term/)).toBeNull() // not_applicable rows are left out
    expect(screen.getByRole('link', { name: 'Check your own profile' }).getAttribute('href')).toBe('/check')
    expect(fetchFn).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
