import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import notice from '../generated/privacy.md?raw'
import Privacy, { Notice } from './Privacy'

afterEach(cleanup)

const lines = notice.split('\n')
const bare = (s: string) => s.replace(/\s/g, '')

describe('Privacy', () => {
  it('puts the whole notice on the page: no word lost, no markdown left over', () => {
    const { container } = render(<Privacy />)
    const words = notice
      .replace(/^\|[-| ]+\|$/gm, '') // the table's separator row
      .replace(/^(#+|-) /gm, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\*\*|`|\|/g, '')
    expect(bare(container.textContent!)).toBe(bare(words))
    expect(document.title).toBe('Privacy · MastersGapDE')
  })

  it('keeps headings, list items, table cells and links as such', () => {
    const { container } = render(<Privacy />)
    expect(screen.getByRole('heading', { level: 1 }).id).toBe('screen-title')
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(lines.filter((l) => l.startsWith('## ')).length)
    expect(screen.getAllByRole('listitem')).toHaveLength(lines.filter((l) => l.startsWith('- ')).length)
    const rows = lines.filter((l) => l.startsWith('|')).length - 1 // less the separator
    expect(screen.getAllByRole('row')).toHaveLength(rows)
    expect(screen.getAllByRole('columnheader')).toHaveLength(2)
    // the first cell names its row, so a screen reader says which input an answer is about
    expect(screen.getAllByRole('rowheader')).toHaveLength(rows - 1)
    expect(screen.getAllByRole('cell')).toHaveLength(rows - 1)
    const hrefs = [...notice.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1])
    expect(hrefs.length).toBeGreaterThan(0)
    const links = [...container.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(hrefs)
    expect(links.every((a) => a.getAttribute('rel') === 'noreferrer')).toBe(true)
  })

  it.each(['http://example.com', 'javascript:void', '//example.com', '/relative'])('does not link to %s', (url) => {
    const { container } = render(<Notice source={`Read [the terms](${url}) first.`} />)
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toBe('Read the terms first.')
  })

  it('shows markup in the notice as text', () => {
    const { container } = render(<Notice source={'A <img src=x onerror=alert(1)> tag.'} />)
    expect(container.querySelector('img')).toBeNull()
  })

  it.each([
    '### A third level',
    '1. a numbered item',
    '> a quote',
    '```\ncode\n```',
    '* a starred item',
    'an *italic* word',
    '- one\n  - nested',
    'text\n- a list without a blank line',
    '## A heading\nwith text under it',
    'a [link](https://example.com/A_(b)) with brackets in its address',
    '<!-- a note GitHub would hide -->',
    'see <https://example.com>',
    'an _underlined_ word',
    '__bold__ with underscores',
    '![a picture](https://example.com/a.png)',
    'A title\n=====',
  ])('refuses markdown it cannot render: %j', (source) => {
    // called as a plain function: it parses at once, and React logs nothing
    expect(() => Notice({ source })).toThrow(/privacy notice/)
  })
})
