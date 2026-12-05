import { Link } from 'react-router'
import Logo, { Wordmark } from './Logo'
import TrustLine from './TrustLine'

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-cols">
        <div className="footer-about">
          <span className="brand">
            <Logo />
            <Wordmark />
          </span>
          <p>
            Checks published requirements for English-taught master’s programmes in Germany. Not an admission
            decision. Not affiliated with any university.
          </p>
          <TrustLine />
        </div>
        <nav aria-label="Product" className="footer-nav">
          <span className="eyebrow">Product</span>
          <Link to="/check">Check</Link>
          <Link to="/ask">Ask</Link>
          <Link to="/tracker">Tracker</Link>
        </nav>
        <nav aria-label="Trust" className="footer-nav footer-nav-wide">
          <span className="eyebrow">Trust</span>
          <Link to="/trust">Can I trust it?</Link>
          <Link to="/technical">Technical results</Link>
        </nav>
        <div className="footer-data">
          <span className="eyebrow">Your data</span>
          <p>
            No accounts. Your check form, last result and Ask conversation stay in this browser tab until you close it.
            Profiles are not stored, and request logs do not include them.
          </p>
        </div>
      </div>
      <div className="site-footer-base">
        <span>© 2026 MastersGapDE</span>
        <Link to="/technical">Methods and test results</Link>
      </div>
      <div aria-hidden="true" className="footer-wordmark serif">
        Read the sentence.
      </div>
    </footer>
  )
}
