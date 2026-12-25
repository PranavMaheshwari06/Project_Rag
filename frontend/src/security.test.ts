// Text from the server, from official pages and from the visitor is only ever shown as React text. This search keeps every
// way of turning text into HTML or code out of the app.
import { describe, expect, it } from 'vitest'

const BANNED = /dangerouslySetInnerHTML|\b(inner|outer)HTML\b|insertAdjacentHTML|createContextualFragment|document\.write|DOMParser|srcdoc|\beval\s*\(|new\s+Function\b|javascript:|set(Timeout|Interval)\(\s*['"`]/i
const lines = (source: Record<string, string>) =>
  Object.entries(source).flatMap(([file, text]) => text.split('\n').map((line, i) => ({ at: `${file}:${i + 1}`, line })))

const files = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true })

describe('no text becomes HTML or code', () => {
  it('searches the real source', () => {
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['./App.tsx', './ask/Ask.tsx', './report/Report.tsx', './ui/parts.tsx']))
  })

  it('finds none in src/', () => {
    expect(lines(files).filter(({ line }) => BANNED.test(line)).map(({ at, line }) => `${at} ${line.trim()}`)).toEqual([])
  })

  it.each([
    '<p dangerouslySetInnerHTML={{ __html: quote }} />', 'el.innerHTML = answer', 'el.outerHTML = answer', "el.insertAdjacentHTML('beforeend', x)",
    'range.createContextualFragment(x)', 'document.write(x)', "new DOMParser().parseFromString(x, 'text/html')", '<iframe srcDoc={x} />',
    'eval(x)', 'new Function(x)', '<a href="javascript:alert(1)">', "setTimeout('alert(1)', 5)",
  ])('would catch: %s', (line) => {
    expect(BANNED.test(line)).toBe(true)
  })
})

it('the browser code reads no setting but the API address', () => {
  const read = lines(files).flatMap(({ line }) => [...line.matchAll(/import\.meta\.env\.(\w+)/g)].map((m) => m[1]))
  expect([...new Set(read)].sort()).toEqual(['DEV', 'VITE_API_BASE'])
})
