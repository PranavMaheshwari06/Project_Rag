// The privacy notice, read from a copy of docs/privacy-notice.md (make ui-contract). A renderer for only what the
// notice uses: "#"/"##" headings, paragraphs, a "- " list, a table, bold, inline code and https links. Anything else
// throws, so the tests fail instead of the page showing a garbled or shortened notice. Every string is a text node.
// The links are not on the registry allow-list (safeLink): the notice is our own committed file, https only.
import { useEffect, type ReactNode } from 'react'
import notice from '../generated/privacy.md?raw'
import './privacy.css'

const refuse = (text: string): never => {
  throw new Error(`privacy notice: unsupported markdown: ${text}`)
}

const TOKEN = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/

function inline(text: string): ReactNode[] {
  // split with a capture group: the odd parts are the tokens
  return text.split(TOKEN).map((part, i) => {
    if (i % 2 === 0) return /[*`]|\]\(|<!--|<https?:|(^|\W)_\w/.test(part) ? refuse(part) : part
    if (part.startsWith('**')) return <strong key={i}>{inline(part.slice(2, -2))}</strong>
    if (part.startsWith('`')) return <code key={i} className="mono">{part.slice(1, -1)}</code>
    const [, label, url] = /^\[(.+)\]\((.+)\)$/.exec(part)!
    if (url.includes('(')) refuse(part) // TOKEN ends the address at the first ")", which would cut it short
    return url.startsWith('https://') ? <a key={i} href={url} rel="noreferrer">{label}</a> : label
  })
}

// a line that opens a block this renderer does not know, or indentation outside a list item
const UNKNOWN = /^(###|>|```|~~~|\d+\. |[*+] |---|\s)/

function block(source: string, key: number): ReactNode {
  const lines = source.split('\n')
  // an image, or a heading underlined with "=": both would otherwise show as stray characters
  if (/!\[|^=+$/m.test(source)) refuse(source)
  if (source.startsWith('- ')) {
    if (lines.some((l) => !/^(- | {2}(?![-*+] |\d+\. )\S)/.test(l))) refuse(source)
    return (
      <ul key={key}>
        {source.slice(2).split('\n- ').map((item, i) => (
          <li key={i}>{inline(item.replace(/\n\s+/g, ' '))}</li>
        ))}
      </ul>
    )
  }
  if (source.startsWith('|')) {
    if (lines.some((l) => !/^\|.*\|$/.test(l)) || !/^\|[-| ]+\|$/.test(lines[1] ?? '')) refuse(source)
    const [head, , ...body] = lines.map((l) => l.slice(1, -1).split('|').map((cell) => cell.trim()))
    return (
      <table key={key}>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th key={i} scope="col">{inline(cell)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row">{inline(cell)}</th>
                ) : (
                  <td key={i}>{inline(cell)}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    )
  }
  if (lines.some((l) => UNKNOWN.test(l) || l.startsWith('- ') || l.startsWith('|'))) refuse(source)
  const heading = /^(##?) (.+)$/.exec(source)
  if (heading)
    return heading[1] === '#' ? (
      <h1 key={key} id="screen-title" className="serif screen-title">{inline(heading[2])}</h1>
    ) : (
      <h2 key={key} className="serif">{inline(heading[2])}</h2>
    )
  if (source.startsWith('#')) refuse(source)
  return <p key={key}>{inline(lines.join(' '))}</p>
}

export function Notice({ source }: { source: string }) {
  return <>{source.trim().split(/\n{2,}/).map(block)}</>
}

export default function Privacy() {
  useEffect(() => {
    document.title = 'Privacy · MastersGapDE'
  }, [])
  return (
    <div className="privacy">
      <Notice source={notice} />
    </div>
  )
}
