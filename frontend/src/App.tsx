import { useEffect, useRef } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import Footer from './shell/Footer'
import Header from './shell/Header'
import './shell/shell.css'

// placeholder screens until F4-F13 replace them; each sets the tab title
const SCREENS = [
  ['/', 'Home'],
  ['/check', 'Check'],
  ['/ask', 'Ask'],
  ['/tracker', 'Tracker'],
  ['/trust', 'Can I trust it?'],
  ['/technical', 'Technical results'],
] as const

function Screen({ heading, home = false }: { heading: string; home?: boolean }) {
  useEffect(() => {
    document.title = home ? 'MastersGapDE' : `${heading} · MastersGapDE`
  }, [heading, home])
  return (
    <h1 id="screen-title" className="serif screen-title">
      {heading}
    </h1>
  )
}

export default function App() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const shown = useRef(pathname)

  // a route change moves focus to the new content so screen readers and keyboards start there; the first load does not.
  // Comparing paths (not a "first run" flag) keeps StrictMode's double effect from focusing on load.
  useEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    main.current?.focus()
  }, [pathname])

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" ref={main} tabIndex={-1} aria-labelledby="screen-title" className="site-main">
        <Routes>
          {SCREENS.map(([path, heading]) => (
            <Route key={path} path={path} element={<Screen heading={heading} home={path === '/'} />} />
          ))}
          <Route path="*" element={<Screen heading="Page not found" />} />
        </Routes>
      </main>
      <Footer />
    </>
  )
}
