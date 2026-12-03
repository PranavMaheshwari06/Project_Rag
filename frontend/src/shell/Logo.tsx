// Logo B, "Threshold" (Q-L, 2026-12-03): your score as a bar stopping short of the university's minimum line.
export default function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <rect className="logo-bar" x="3" y="13" width="18" height="6" rx="3" />
      <rect className="logo-line" x="25" y="5" width="4" height="22" rx="2" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="wordmark serif">
      MastersGap<span className="wordmark-de">DE</span>
    </span>
  )
}
