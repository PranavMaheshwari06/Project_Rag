import { Link, NavLink } from 'react-router'
import Logo from './Logo'

const SCREENS = [
  ['/check', 'Check'],
  ['/ask', 'Ask'],
  ['/example', 'Example report'],
] as const

export default function Header() {
  return (
    <header className="site-header">
      <div className="site-header-row">
        <Link className="brand" to="/" aria-label="MastersGapDE, home">
          <Logo />
          <span>MastersGapDE</span>
        </Link>
        <nav aria-label="Main" className="main-nav">
          {SCREENS.map(([to, label]) => (
            <NavLink key={to} to={to}>
              {label.split(' ')[0]}
              {/* no room for the second word on a phone */}
              {label.includes(' ') && <span className="wide-only">{label.slice(label.indexOf(' '))}</span>}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}
