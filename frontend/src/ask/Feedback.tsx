// "Report a problem" under an answer: a note stored only with the student's tick, tied to the answer by its request id
// (the id is also how a note gets deleted, per the privacy notice). The note and the tick live in this component only:
// never in tab storage.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ApiError, postFeedback } from '../api/client'
import { Button } from '../ui/primitives'

const MAX_NOTE = 500 // the API's limit (api/routes/feedback.py)

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; days: number } | { kind: 'failed'; message: string }

export default function Feedback({ requestId }: { requestId: string }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [state, setState] = useState<State>({ kind: 'idle' })
  const inflight = useRef<AbortController | null>(null)
  useEffect(() => () => inflight.current?.abort(), [])
  // the control the keyboard was on goes away each time: Cancel hands focus back to the opener, a save to the saved line
  const handBack = useRef(false)
  const saved = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (state.kind === 'sent') saved.current?.focus()
    else if (!open && handBack.current) (document.getElementById(`fb-open-${requestId}`)?.focus(), (handBack.current = false))
  }, [open, state.kind, requestId])

  async function submit() {
    // the button is off without both, but Enter in a form can still arrive
    if (!note.trim() || !agreed || state.kind === 'sending') return
    const ctl = new AbortController()
    inflight.current = ctl
    setState({ kind: 'sending' })
    try {
      const res = await postFeedback({ request_id: requestId, note: note.trim(), consent: true }, { signal: ctl.signal })
      setState({ kind: 'sent', days: res.kept_days })
    } catch (e) {
      if (ctl.signal.aborted) return
      // no countdown: the real wait for a full box can be a day
      setState({ kind: 'failed', message: e instanceof ApiError && e.kind === 'rate_limited' ? 'The limit for notes is reached. Try again later.' : 'Your note was not saved.' })
    }
  }

  if (state.kind === 'sent')
    return (
      <p ref={saved} tabIndex={-1} className="ask-note ask-saved">{`Saved for ${state.days} days. Reference: ${requestId}`}</p>
    )
  if (!open)
    return (
      <Button id={`fb-open-${requestId}`} variant="ghost" small aria-expanded="false" onClick={() => setOpen(true)}>
        Report a problem
      </Button>
    )
  const sending = state.kind === 'sending'
  return (
    <form className="ask-feedback" onSubmit={(e) => (e.preventDefault(), void submit())}>
      <label htmlFor={`fb-note-${requestId}`}>What is wrong with this answer?</label>
      <textarea id={`fb-note-${requestId}`} className="input" autoFocus rows={3} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
      <span className="ask-note">Leave out names and ID numbers. {note.length} of {MAX_NOTE} characters.</span>
      <label className="ask-tick">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        I agree that this note may be stored so the maintainer can read it.
      </label>
      <span className="ask-note">
        {/* a new tab: leaving this screen would drop the note and the tick */}
        <Link to="/privacy" target="_blank" rel="noopener noreferrer">Privacy</Link>: how long it is kept and how to have it deleted.
      </span>
      {state.kind === 'failed' && <p role="alert" className="ask-note">{state.message}</p>}
      <div className="ask-feedback-actions">
        <Button type="submit" small disabled={!note.trim() || !agreed || sending}>
          {sending ? 'Sending…' : 'Send note'}
        </Button>
        <Button variant="ghost" small onClick={() => ((handBack.current = true), setOpen(false))}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
