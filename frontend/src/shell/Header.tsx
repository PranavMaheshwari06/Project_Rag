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
        <Link className="brand" to="/">
          <Logo />
          MastersGapDE
        </Link>
        <nav aria-label="Main" className="main-nav">
          {SCREENS.map(([to, label]) => (
            // no room for the third on a phone
            <NavLink key={to} to={to} className={to === '/example' ? 'wide-only' : undefined}>
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}
