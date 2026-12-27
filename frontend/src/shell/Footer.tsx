import { Link } from 'react-router'
import { safeLink } from '../api/links'
import Skyline from './Skyline'
import { TRUST } from './TrustLine'

const OFFICIAL = [
  ['DAAD: requirements', 'https://www.daad.de/en/studying-in-germany/requirements/overview/'],
  ['uni-assist: how to apply', 'https://www.uni-assist.de/en/apply-in-6-steps/'],
  ['APS India', 'https://aps-india.de/'],
] as const

export default function Footer() {
  return (
    <footer className="site-footer">
      <Skyline />
      <div className="site-footer-ground">
        <div className="site-footer-row">
          <p className="site-footer-say">The universities set the requirements and decide. We help you apply prepared.</p>
          <nav aria-labelledby="foot-use">
            <h2 id="foot-use">Use it</h2>
            <Link to="/check">Check my profile</Link>
            <Link to="/ask">Ask a question</Link>
            <Link to="/example">Example report</Link>
          </nav>
          <nav aria-labelledby="foot-about">
            <h2 id="foot-about">Understand it</h2>
            <Link to="/#how">How a check works</Link>
            <Link to="/#tests">How we test it</Link>
            <Link to="/privacy">Privacy</Link>
          </nav>
          <nav aria-labelledby="foot-official">
            <h2 id="foot-official">Official pages</h2>
            {OFFICIAL.map(([label, url]) => {
              const link = safeLink(url)
              return link && (
                <a key={url} href={link.href} target="_blank" rel="noopener noreferrer">
                  {label}
                </a>
              )
            })}
          </nav>
          <div className="site-footer-legal">
            <p>
              MastersGapDE checks published requirements. Not an admission decision. Not affiliated with any university.
            </p>
            <p>{TRUST}</p>
          </div>
        </div>
      </div>
    </footer>
  )
}
