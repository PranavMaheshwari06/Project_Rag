import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { HERO } from './content/home'
import { forgetReady } from './waking/useServerReady'

// a warm server: /check and /ask open after one /ready answer (the Waking cases are in waking/Waking.test.tsx)
beforeEach(() => {
  forgetReady()
  vi.stubGlobal('scrollTo', vi.fn()) // jsdom has none
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ready: true, stage: 'ready' }))))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const at = (path: string) =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </StrictMode>,
  )

const main = () => screen.getByRole('main')
const current = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'page')
    .map((a) => a.textContent)

describe('routes', () => {
  it.each([
    ['/', HERO.title, 'MastersGapDE'],
    ['/check', 'Check your profile', 'Check · MastersGapDE'],
    ['/ask', 'Ask about applying.', 'Ask · MastersGapDE'],
    // dropped screens lead home
    ['/tracker', HERO.title, 'MastersGapDE'],
    ['/trust', HERO.title, 'MastersGapDE'],
    ['/technical', HERO.title, 'MastersGapDE'],
    ['/nope', 'Page not found', 'Page not found · MastersGapDE'],
    ['/example', 'Example report', 'Example report · MastersGapDE'],
    ['/privacy', 'Privacy notice', 'Privacy · MastersGapDE'],
  ])('%s shows its heading and tab title', async (path, heading, title) => {
    at(path)
    expect((await within(main()).findByRole('heading', { level: 1 })).textContent).toBe(heading)
    expect(screen.getByRole('main', { name: heading })).toBe(main())
    // set in an effect, which can run after the heading shows (a lazy screen on a slow machine)
    await waitFor(() => expect(document.title).toBe(title))
    // the trust line and the Privacy link are in the footer of every page
    const footer = within(screen.getByRole('contentinfo'))
    expect(footer.getByText(/AI-assisted information, not official advice/).textContent).toBe(
      'AI-assisted information, not official advice. Confirm with the university or embassy.',
    )
    expect(footer.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy')
  })
})

describe('/design (dev builds only)', () => {
  it('shows the design board with every primitive', async () => {
    at('/design')
    const board = within(main())
    expect((await board.findByRole('heading', { level: 1 })).textContent).toBe('The system behind every screen.')
    expect(screen.getByRole('main', { name: 'The system behind every screen.' })).toBe(main())
    expect(board.getAllByText('We need your details').length).toBeGreaterThan(0)
    expect(board.getByRole('img', { name: 'GRE writing: 3.5 · 4.0 needed, does not meet the minimum' })).toBeTruthy()
    expect(board.getByRole('button', { name: 'Pause motion' })).toBeTruthy()
    fireEvent.click(board.getByRole('button', { name: 'Primary action' }))
    expect(screen.getByRole('status').textContent).toContain('This is the toast')
  })
})

describe('header and footer', () => {
  it('lists the three screens and marks only the current one', () => {
    at('/ask')
    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Check', '/check'],
      ['Ask', '/ask'],
      ['Example report', '/example'],
    ])
    expect(current()).toEqual(['Ask'])
  })

  it('carries the disclaimer in the footer, and no link to a dropped screen anywhere', () => {
    at('/')
    const footer = within(screen.getByRole('contentinfo'))
    expect(footer.getByText(/Not an admission decision. Not affiliated with any university./)).toBeTruthy()
    const targets = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(targets.filter((t) => ['/tracker', '/trust', '/technical'].includes(t!))).toEqual([])
  })

  it('has a skip link to the main content', () => {
    at('/')
    expect(screen.getByRole('link', { name: 'Skip to content' }).getAttribute('href')).toBe('#main')
    expect(main().id).toBe('main')
  })

  it('opens a new page at its top, and leaves the position alone on Back', async () => {
    const Back = () => {
      const go = useNavigate()
      return <button onClick={() => go(-1)}>test back</button>
    }
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
        <Back />
      </MemoryRouter>,
    )
    expect(scrollTo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('link', { name: 'Privacy' }))
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    vi.mocked(scrollTo).mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'test back' }))
    expect((await within(main()).findByRole('heading', { level: 1 })).textContent).toBe(HERO.title)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('goes to the named part of the home page from anywhere, and moves the focus there', async () => {
    at('/privacy')
    for (const [link, id] of [['How a check works', 'how'], ['How we test it', 'tests']]) {
      fireEvent.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: link }))
      await waitFor(() => expect(document.activeElement?.id).toBe(id))
    }
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('moves focus to the main content on page change, not on first load', async () => {
    at('/')
    expect(document.activeElement).toBe(document.body)
    fireEvent.click(screen.getAllByRole('link', { name: 'Check' })[0])
    expect((await within(main()).findByRole('heading', { level: 1 })).textContent).toBe('Check your profile')
    expect(document.activeElement).toBe(main())
  })
})
