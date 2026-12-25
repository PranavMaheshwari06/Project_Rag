// Shown on the report; the footer of every page says the same.
import { Link } from 'react-router'

export const TRUST = 'AI-assisted information, not official advice. Confirm with the university or embassy.'

export default function TrustLine() {
  return (
    <p className="trust-line">
      {TRUST} <Link to="/privacy">Privacy</Link>
    </p>
  )
}
