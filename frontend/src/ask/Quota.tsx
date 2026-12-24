// What is left of today's written answers: asked on opening Ask, after each answer, and when a wait is over. The
// numbers are the server's; if it does not say, nothing is shown, because a question works either way.
import { useEffect, useState } from 'react'
import { getQuota } from '../api/client'
import type { components } from '../api/schema'
import { useCountdown } from '../api/useCountdown'

type Known = components['schemas']['Quota'] & { until?: number }

export default function Quota({ busy }: { busy: boolean }) {
  const [quota, setQuota] = useState<Known | null>(null)
  const wait = useCountdown(quota?.until)
  const over = quota?.until !== undefined && wait === 0
  useEffect(() => {
    if (busy) return
    const ctl = new AbortController()
    getQuota({ signal: ctl.signal }).then(
      (q) => setQuota({ ...q, until: q.retry_after_s ? Date.now() + q.retry_after_s * 1000 : undefined }),
      () => ctl.signal.aborted || setQuota(null),
    )
    return () => ctl.abort()
  }, [busy, over])

  const says = quota && line(quota, wait)
  return says ? (
    <p id="ask-quota" data-testid="quota" className="ask-note">
      {says}
    </p>
  ) : null
}

function line({ state, left, limit }: Known, wait: number): string | null {
  switch (state) {
    case 'ok':
      return `${left} of ${limit} written answers left today. Eligibility checks do not use them.`
    case 'minute':
      return `The next written answer is ready in ${span(wait)}. Until then you get passages quoted from official pages.`
    case 'used_up':
      return `You have used today’s written answers. You still get passages quoted from official pages. Written answers return in ${span(wait)}.`
    case 'everyone':
      return 'Written answers are used up for today for all visitors. Passages quoted from official pages still work.'
    case 'off':
      return null
  }
}

function span(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.ceil(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
