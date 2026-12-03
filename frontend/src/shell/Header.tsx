import { Link, NavLink } from 'react-router'
import Logo, { Wordmark } from './Logo'

const SCREENS = [
  ['/check', 'Check'],
  ['/ask', 'Ask'],
  ['/tracker', 'Tracker'],
  ['/trust', 'Can I trust it?'],
] as const

export default function Header() {
  return (
    <header className="site-header">
      <div className="site-header-row">
        <Link className="brand" to="/">
          <Logo />
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="main-nav">
          {SCREENS.map(([to, label]) => (
            <NavLink key={to} to={to}>
              {label}
            </NavLink>
          ))}
        </nav>
        <Link className="cta" to="/check">
          Check a programme
        </Link>
      </div>
    </header>
  )
}
