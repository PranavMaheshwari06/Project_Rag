import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Example from './Example'

afterEach(cleanup)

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
    // the TUM acceptance case from B3: APS missing, four met, the money needs an answer
    const aps = tum.getByText('APS certificate, for degrees from China, India or Vietnam').closest('article')!
    expect(within(aps).getByText('Does not meet')).toBeTruthy()
    expect(tum.getByText('4 of 8 requirements met.', { exact: false })).toBeTruthy()
    expect(tum.getAllByText('Needs your info')).toHaveLength(1)
    expect(tum.getAllByText('The university decides')).toHaveLength(2)
    expect(tum.queryByRole('button', { name: 'Go to field' })).toBeNull() // no form here
    expect(screen.getByRole('link', { name: 'Check your own profile' }).getAttribute('href')).toBe('/check')
    expect(fetchFn).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
