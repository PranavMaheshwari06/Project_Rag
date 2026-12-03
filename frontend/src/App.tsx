import { lazy, Suspense, useEffect, useRef } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import Footer from './shell/Footer'
import Header from './shell/Header'
import './shell/shell.css'
import { NeedsServer } from './waking/Waking'

// placeholder screens until F4-F13 replace them; each sets the tab title
const SCREENS = [
  ['/', 'Home'],
  ['/ask', 'Ask'],
  ['/tracker', 'Tracker'],
  ['/trust', 'Can I trust it?'],
  ['/technical', 'Technical results'],
] as const

// screens that cannot work without the API wait behind the Waking screen (Check has its own route below)
const NEEDS_SERVER = new Set(['/ask'])
// bundles the example report's JSON, so it loads only when opened
const Example = lazy(() => import('./example/Example'))
const Check = lazy(() => import('./check/Check'))

// dev-only design board; `import.meta.env.DEV` is false in a build, so the chunk and route are left out
const DesignBoard = import.meta.env.DEV ? lazy(() => import('./design/DesignBoard')) : null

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
          {SCREENS.map(([path, heading]) => {
            const screen = <Screen heading={heading} home={path === '/'} />
            const element = NEEDS_SERVER.has(path) ? <NeedsServer key={path} to={heading}>{screen}</NeedsServer> : screen
            return <Route key={path} path={path} element={element} />
          })}
          <Route
            path="/check"
            element={
              <NeedsServer to="Check">
                <Suspense fallback={null}>
                  <Check />
                </Suspense>
              </NeedsServer>
            }
          />
          <Route
            path="/example"
            element={
              <Suspense fallback={null}>
                <Example />
              </Suspense>
            }
          />
          {DesignBoard && (
            <Route
              path="/design"
              element={
                <Suspense fallback={null}>
                  <DesignBoard />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<Screen heading="Page not found" />} />
        </Routes>
      </main>
      <Footer />
    </>
  )
}
