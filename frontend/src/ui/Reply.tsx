// A written answer as text: paragraphs, lists, bold and the numbers of its sources as buttons. Nothing in it is read as HTML.
import type { CSSProperties, ReactNode } from 'react'
import './ui.css'

export type Page = { url: string; title: string }

/** The answer unchanged, but with one number for each page (an answer numbers every passage), in the order it names them.
 * A number without a citation stays text: the word joiner keeps it from being read as the number of another page. */
export function byPage({ text, citations }: { text: string; citations: readonly (Page & { marker: number })[] }): { text: string; pages: Page[] } {
  const pages: Page[] = []
  const merged = text.replace(/(?:[^\S\n]*,?[^\S\n]*\[\d+\])+/g, (run) => {
    const markers = [...run.matchAll(/\d+/g)].map(([n]) => Number(n))
    const cited = markers.flatMap((n) => citations.find((c) => c.marker === n) ?? [])
    if (!cited.length) return run.replace(/\[/g, '[\u2060')
    const numbers = cited.map((c) => {
      const known = pages.findIndex((p) => p.url === c.url)
      return known < 0 ? pages.push({ url: c.url, title: c.title }) : known + 1
    })
    const lost = markers.filter((n) => !citations.some((c) => c.marker === n))
    return '\u00a0' + [...new Set(numbers)].sort((a, b) => a - b).map((n) => `[${n}]`).join('') + lost.map((n) => `[\u2060${n}]`).join('')
  })
  // a source the words do not name is still shown
  for (const { url, title } of citations) if (!pages.some((p) => p.url === url)) pages.push({ url, title })
  // requirements cited from the same page each have their own title
  const titled = pages.map(({ url }) => ({ url, title: [...new Set(citations.filter((c) => c.url === url).map((c) => c.title))].join('; ') }))
  return { text: merged, pages: titled }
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
