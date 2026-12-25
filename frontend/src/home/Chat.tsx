// The chat on the home page: a box whose question is carried to Ask, and stored answers with their sources. No request
// is made here, so it works while the server sleeps.
import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { carried, MAX_QUERY } from '../ask/draft'
import { CHAT, tidy } from '../content/home'
import answers from '../generated/answers.json'
import { AnswerSheet, LinkRow } from '../ui/parts'
import { Button } from '../ui/primitives'

export interface Answer {
  question: string
  text: string
  citations: { marker: number; url: string; title: string; section: string }[]
}

/** An answer as text: paragraphs, "* " lists and **bold**; each [n] with a source becomes a button. Never parsed as HTML. */
export function AnswerText({ text, markers, onMark }: { text: string; markers: readonly number[]; onMark: (marker: number) => void }) {
  const inline = (line: string) =>
    // split on a capture group: odd parts are the matches; the comma between two numbers goes with the first one
    line.split(/(\*\*.+?\*\*| ?\[\d+\],?)/).map((part, i) => {
      if (i % 2 === 0) return part
      if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
      const marker = Number(/\d+/.exec(part)![0])
      if (!markers.includes(marker)) return part
      return (
        <button key={i} type="button" className="cite" aria-label={`Source ${marker}`} onClick={() => onMark(marker)}>
          {marker}
        </button>
      )
    })
  const blocks: string[][] = [] // a list keeps its lines together
  const bullet = /^\s*[*-]\s+/
  for (const line of text.split('\n').filter((l) => l.trim())) {
    const before = blocks[blocks.length - 1]
    if (bullet.test(line) && before && bullet.test(before[0])) before.push(line)
    else blocks.push([line])
  }
  return blocks.map((lines, i) =>
    bullet.test(lines[0]) ? (
      <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(bullet, ''))}</li>)}</ul>
    ) : (
      <p key={i}>{inline(lines[0])}</p>
    ),
  )
}

export function StoredAnswer({ answer: { question, text, citations } }: { answer: Answer }) {
  const [marked, setMarked] = useState<number>()
  const list = useRef<HTMLOListElement>(null)
  const mark = (marker: number) => {
    setMarked(marker)
    list.current?.querySelector<HTMLElement>(`[data-marker="${marker}"]`)?.focus()
  }
  return (
    <AnswerSheet
      question={tidy(question)}
      sources={
        <ol className="sources" ref={list}>
          {citations.map((c) => (
            <li key={c.marker} data-marker={c.marker} tabIndex={-1} aria-current={marked === c.marker || undefined}>
              <b>{c.marker}</b>
              <div>
                <LinkRow links={[{ url: c.url, text: c.title }]} />
                <span>{c.section}</span>
              </div>
            </li>
          ))}
        </ol>
      }
    >
      <AnswerText text={text} markers={citations.map((c) => c.marker)} onMark={mark} />
    </AnswerSheet>
  )
}

export default function Chat() {
  const go = useNavigate()
  const [question, setQuestion] = useState('')
  const [open, setOpen] = useState(0)
  const [announce, setAnnounce] = useState('')
  const ask = (e: FormEvent) => {
    e.preventDefault()
    carried.question = question.trim()
    go('/ask')
  }
  return (
    <div className="home-row home-chat">
      <div>
        <h2 id="home-chat">{CHAT.title}</h2>
        <p className="home-lead">{CHAT.text}</p>
        <form className="askbox" onSubmit={ask}>
          <label htmlFor="home-q" className="sr-only">Your question</label>
          <input id="home-q" type="text" className="input" autoComplete="off" maxLength={MAX_QUERY} placeholder={CHAT.hint}
            value={question} onChange={(e) => setQuestion(e.target.value)} />
          <Button type="submit">Ask</Button>
        </form>
        <h3>{CHAT.more}</h3>
        <ul className="home-questions">
          {answers.map((a, i) => (
            <li key={a.question}>
              <button type="button" aria-pressed={i === open} onClick={() => { setOpen(i); setAnnounce(`Showing the answer to: ${tidy(a.question)}`) }}>{tidy(a.question)}</button>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <StoredAnswer key={open} answer={answers[open]} />
        <p role="status" className="sr-only">{announce}</p>
      </div>
    </div>
  )
}
