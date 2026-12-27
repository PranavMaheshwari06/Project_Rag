// Ask on the home page: stored answers with their sources, shown without a request. The question box carries a question to
// Ask, unsent. Answers are shown as text: nothing in them is read as HTML.
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { carried, MAX_QUERY } from '../ask/draft'
import { CHAT } from '../content/home'
import { useMedia, useReducedMotion } from '../design/motion'
import answers from '../generated/answers.json'
import home from '../generated/home.json'
import { OutLink } from '../ui/parts'
import { Button, QuoteHighlight } from '../ui/primitives'
import { fill } from './numbers'

type Answer = (typeof answers)[number]
export type Page = { url: string; title: string }

/** The answer unchanged, but with one number for each page (a stored answer numbers every passage), in the order it names them. */
export function byPage({ text, citations }: Answer): { text: string; pages: Page[] } {
  const pages: Page[] = []
  const merged = text.replace(/(?:\s*,?\s*\[\d+\])+/g, (run) => {
    const cited = [...run.matchAll(/\d+/g)].map(([n]) => citations.find((c) => c.marker === Number(n)))
    if (cited.some((c) => !c)) return run
    const numbers = cited.map((c) => {
      const known = pages.findIndex((p) => p.url === c!.url)
      return known < 0 ? pages.push({ url: c!.url, title: c!.title }) : known + 1
    })
    return '\u00a0' + [...new Set(numbers)].sort((a, b) => a - b).map((n) => `[${n}]`).join('')
  })
  return { text: merged, pages }
}

type TextProps = { text: string; pages: readonly Page[]; at?: number; onSource: (n: number) => void }

/** Paragraphs, "* " lists, **bold** and [n] as a button. --i counts the words, so they can appear one after the other. */
export function AnswerText({ text, pages, at, onSource }: TextProps) {
  let i = 0
  const word = () => ({ className: 'w', style: { '--i': i++ } as CSSProperties })
  const plain = (part: string): ReactNode[] =>
    part.split(/\[(\d+)\]/).flatMap((bit, k) => {
      const page = pages[Number(bit) - 1]
      if (k % 2 && page)
        return [<button key={`${k}`} type="button" {...word()} className="cite w" aria-label={`Source ${bit}: ${page.title}`} aria-pressed={at === Number(bit)} onClick={() => onSource(Number(bit))}>{bit}</button>]
      return ((k % 2 ? `[${bit}]` : bit).match(/\s*\S+\s*|\s+/g) ?? []).map((w, j) => <span key={`${k}.${j}`} {...word()}>{w}</span>)
    })
  const inline = (line: string) => line.split('**').map((part, k) => (k % 2 ? <strong key={k}>{plain(part)}</strong> : <span key={k}>{plain(part)}</span>))
  const blocks: string[][] = [] // a list keeps its lines together
  const bullet = /^\s*[*-]\s+/
  for (const line of text.split('\n').filter((l) => l.trim())) {
    const before = blocks[blocks.length - 1]
    if (bullet.test(line) && before && bullet.test(before[0])) before.push(line)
    else blocks.push([line])
  }
  const shown = blocks.map((lines, b) =>
    bullet.test(lines[0]) ? <ul key={b}>{lines.map((l, j) => <li key={j}>{inline(l.replace(bullet, ''))}</li>)}</ul> : <p key={b}>{inline(lines[0])}</p>,
  )
  return <div className="reply" style={{ '--len': i } as CSSProperties}>{shown}</div>
}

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
