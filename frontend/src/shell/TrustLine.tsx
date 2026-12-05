// Shown in the footer of every page and on the report.
import { Link } from 'react-router'

export default function TrustLine() {
  return (
    <p className="trust-line">
      AI-assisted information, not official advice. Confirm with the university or embassy. <Link to="/privacy">Privacy</Link>
    </p>
  )
}
