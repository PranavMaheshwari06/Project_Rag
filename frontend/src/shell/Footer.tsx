import { Link } from 'react-router'
import { TRUST } from './TrustLine'

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-row">
        <div>
          <span className="brand">MastersGapDE</span>
          <p>
            Checks published requirements for English-taught master’s programmes in Germany. Not an admission decision.
            Not affiliated with any university.
          </p>
          <p>{TRUST}</p>
        </div>
        <nav aria-label="Footer">
          <Link to="/check">Check</Link>
          <Link to="/ask">Ask</Link>
          <Link to="/example">Example report</Link>
        </nav>
        <nav aria-label="About">
          <Link to="/privacy">Privacy</Link>
        </nav>
      </div>
    </footer>
  )
}
