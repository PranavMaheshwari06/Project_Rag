// Ask on the home page: stored answers with their sources, shown without a request. The question box carries a question to
// Ask, unsent. Answers are shown as text: nothing in them is read as HTML.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { carried, MAX_QUERY } from '../ask/draft'
import { CHAT } from '../content/home'
import { useMedia, useReducedMotion } from '../design/motion'
import answers from '../generated/answers.json'
import home from '../generated/home.json'
import { OutLink } from '../ui/parts'
import { Button, QuoteHighlight } from '../ui/primitives'
import { AnswerText, byPage } from '../ui/Reply'
import { fill } from './numbers'

/** The words appear one by one, once for each question, from when the conversation is first on the screen. They are in the page all the time. */
function useTyping(open: number) {
  const still = useReducedMotion()
  const talk = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  const read = useRef(new Set<number>())
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      watch.disconnect()
      setSeen(true)
    }, { threshold: 0.3 })
    watch.observe(talk.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!seen) return
    const shown = read.current
    return () => void shown.add(open)
  }, [seen, open])
  return { talk, typing: still || read.current.has(open) ? '' : seen ? ' is-typing' : ' is-waiting' }
}

export default function Chat() {
  const go = useNavigate()
  const still = useReducedMotion()
  const narrow = useMedia('(max-width: 1120px)')
  const [question, setQuestion] = useState('')
  const [open, setOpen] = useState(0)
  const [source, setSource] = useState(1)
  const [announce, setAnnounce] = useState('')
  const proof = useRef<HTMLDivElement>(null)
  const { talk, typing } = useTyping(open)
  const { text, pages } = byPage(answers[open])
  const page = pages[source - 1], { hostname } = new URL(page.url)
  const show = (n: number) => {
    setSource(n)
    setAnnounce(`Source ${n} of ${pages.length}: ${pages[n - 1].title}`)
  }
  const ask = (e: FormEvent) => {
    e.preventDefault()
    carried.question = question.trim()
    go('/ask')
  }
  const box = (
    <form className="own" onSubmit={ask}>
      <label htmlFor="home-q">{CHAT.own}</label>
      <div>
        <textarea id="home-q" className="input" rows={2} autoComplete="off" maxLength={MAX_QUERY} placeholder={CHAT.hint} value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            e.currentTarget.form!.requestSubmit()
          }} />
        <Button type="submit">Ask</Button>
      </div>
    </form>
  )
  return (
    <>
      {narrow && box}
      <div className="chat">
        <div>
          <p className="small" id="home-examples">{CHAT.examples}</p>
          <div className="pick" role="group" aria-labelledby="home-examples">
            {answers.map((a, i) => (
              <button key={a.question} type="button" aria-pressed={i === open}
                onClick={() => { setOpen(i); setSource(1); setAnnounce(`Showing the answer to: ${CHAT.titles[a.question]}`) }}>
                {CHAT.titles[a.question]}
              </button>
            ))}
          </div>
        </div>
        <div className="talk" ref={talk}>
          <div className={`turns${typing}`}>
            <h3>{CHAT.titles[answers[open].question]}</h3>
            <AnswerText key={open} text={text} pages={pages} at={source} onSource={(n) => {
              show(n)
              proof.current?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }) // on a phone the source stands below the answer
            }} />
          </div>
          {!narrow && box}
        </div>
        <div className="proof" ref={proof}>
          <div>
            <p className="small">{pages.length > 1 ? `Source ${source} of ${pages.length}` : 'Source'}</p>
            {pages.length > 1 && (
              <ol>
                {pages.map((p, i) => (
                  <li key={p.url}><button type="button" aria-pressed={source === i + 1} aria-label={`Source ${i + 1}: ${p.title}`} onClick={() => show(i + 1)}>{i + 1}</button></li>
                ))}
              </ol>
            )}
          </div>
          <div className="source">
            <p><b>{CHAT.from[hostname] ?? hostname}</b></p>
            <p className="page">{page.title}</p>
            <blockquote>
              <span className="sr-only">Quoted from the official page: </span>
              <QuoteHighlight>{home.said[page.url as keyof typeof home.said]}</QuoteHighlight>
            </blockquote>
            <OutLink url={page.url} className="btn btn-ghost">{CHAT.open}</OutLink>
          </div>
        </div>
        <p role="status" className="sr-only">{announce}</p>
      </div>
      <ul className="why">
        {CHAT.why.map(([title, why]) => <li key={title}><h3>{title}</h3><p>{fill(why)}</p></li>)}
      </ul>
    </>
  )
}
