import { lazy, Suspense, useEffect, useRef } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router'
import Home from './home/Home'
import Footer from './shell/Footer'
import Header from './shell/Header'
import './shell/shell.css'
import { NeedsServer } from './waking/Waking'

// planned screens that were dropped: an old link leads home
const GONE = ['/tracker', '/trust', '/technical']

// bundles the example report's JSON, so it loads only when opened
const Example = lazy(() => import('./example/Example'))
const Check = lazy(() => import('./check/Check'))
const Ask = lazy(() => import('./ask/Ask'))
const Privacy = lazy(() => import('./privacy/Privacy'))

// dev-only design board; `import.meta.env.DEV` is false in a build, so the chunk and route are left out
const DesignBoard = import.meta.env.DEV ? lazy(() => import('./design/DesignBoard')) : null

function Screen({ heading }: { heading: string }) {
  useEffect(() => {
    document.title = `${heading} · MastersGapDE`
  }, [heading])
  return (
    <h1 id="screen-title">{heading}</h1>
  )
}

export default function App() {
  const { pathname, hash, key } = useLocation()
  const how = useNavigationType()
  const main = useRef<HTMLElement>(null)
  const shown = useRef(pathname)

  // a link to a part of a page (/#how) goes to that part; Back does not, it keeps the position the browser restores
  useEffect(() => {
    const part = hash && (how !== 'POP' || key === 'default') && document.getElementById(hash.slice(1))
    if (!part) return
    part.scrollIntoView?.()
    part.focus({ preventScroll: true })
  }, [pathname, hash, key, how])

  // a route change opens the new page at its top and moves focus to its content, so screen readers and keyboards start
  // there; the first load does neither, and Back keeps the position the browser restores.
  // Comparing paths (not a "first run" flag) keeps StrictMode's double effect from focusing on load.
  useEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    if (hash) return
    if (how !== 'POP') window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [pathname, hash, how])

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" ref={main} tabIndex={-1} aria-labelledby="screen-title" className="site-main">
        <Routes>
          <Route path="/" element={<Home />} />
          {GONE.map((path) => (
            <Route key={path} path={path} element={<Navigate to="/" replace />} />
          ))}
          {/* these two need the API, so they wait behind the Waking screen */}
          <Route
            path="/ask"
            element={
              <NeedsServer key="ask" to="Ask">
                <Suspense fallback={null}>
                  <Ask />
                </Suspense>
              </NeedsServer>
            }
          />
          <Route
            path="/check"
            element={
              <NeedsServer key="check" to="Check">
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
          <Route
            path="/privacy"
            element={
              <Suspense fallback={null}>
                <Privacy />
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
