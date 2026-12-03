import { Link, NavLink } from 'react-router'
import { Button } from '../ui/primitives'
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
        <Button to="/check" small>
          Check a programme
        </Button>
      </div>
    </header>
  )
}
