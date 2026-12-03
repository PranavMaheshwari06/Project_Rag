// Logo A, "The gap" (Q-L, changed from B to A on 2026-12-03): you on the left, the requirement on the right, the gap between.
export default function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <polygon className="logo-you" points="4,5 19,5 11,27 4,27" />
      <polygon className="logo-req" points="23,5 28,5 28,27 15,27" />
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
