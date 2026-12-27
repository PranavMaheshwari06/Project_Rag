// The colours of tokens.css, checked as numbers: every text colour on every surface it is used on, by day and by night.
import { describe, expect, it } from 'vitest'
import css from './tokens.css?raw'

type Tokens = Record<string, string>
const read = (block: string): Tokens =>
  Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

const [before, rest] = css.split('@media (prefers-color-scheme: dark)'), [after, dark] = rest.split(/^\.night \{/m)
const day = read(before)
const night = { ...day, ...read(after) }

/** the hex value of a token, through var() */
function hex(tokens: Tokens, name: string): string {
  const value = tokens[name] ?? ''
  const other = /^var\(--([\w-]+)\)$/.exec(value)
  if (other) return hex(tokens, other[1])
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`--${name} is not a plain colour: ${value || 'missing'}`)
  return value
}
function luminance(colour: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// [text, surface, minimum]: 7 for reading text, 4.5 for the rest, 3 for outlines of controls and the focus ring
const PAIRS: [string, string, number][] = [
  ['ink', 'paper', 7], ['ink', 'fill', 7], ['muted', 'paper', 7], ['muted', 'fill', 4.5],
  ['on-mark', 'mark', 7], ['on-sign', 'sign', 7], ['on-sign', 'sign-hi', 7],
  ['on-deep', 'deep', 7], ['on-deep-2', 'deep', 7], ['sign', 'deep', 4.5], ['ink', 'card', 7], ['muted', 'card', 4.5], ['focus', 'card', 3],
  ['paper', 'ink', 7], // pressed choices, the question on an answer sheet, the toast
  ...['ok', 'no', 'you', 'uni'].flatMap((c): [string, string, number][] => [[c, 'paper', 4.5], [c, 'card', 4.5], [c, 'fill', 4.5]]),
  ['focus', 'paper', 3], ['focus', 'fill', 3],
  // the home page: its second text colour, gold as text, and the three step panels
  ...['paper', 'tint', 'gold-tint', 'tile-blue', 'tile-gold', 'tile-green', 'card'].flatMap((s): [string, string, number][] => [['ink', s, 7], ['ink-2', s, 7], ['focus', s, 4.5]]),
  ['muted', 'tint', 4.5], ['you', 'tile-blue', 4.5], ['ok', 'tile-green', 4.5],
  // the old screens' names, until their screens are replaced
  ...['fg', 'muted', 'faint', 'fg-soft', 'fg-body', 'need'].flatMap((c): [string, string, number][] =>
    ['bg', 's1', 's2', 's3'].map((s) => [c, s, 4.5])),
  ['hl-ink', 'hl', 7], ['line2', 'bg', 3], ['line2', 's1', 3],
]

describe.each([['day', day], ['night', night]] as const)('contrast by %s', (_, tokens) => {
  it.each(PAIRS)('%s on %s is at least %d : 1', (text, surface, min) => {
    expect(contrast(hex(tokens, text), hex(tokens, surface))).toBeGreaterThanOrEqual(min)
  })
})

it('a part that is always dark has the night colours', () => {
  const own = read(dark)
  expect(Object.keys(own).length).toBeGreaterThan(8)
  expect(own).toEqual(Object.fromEntries(Object.keys(own).map((k) => [k, night[k]])))
})

it('every token used in a stylesheet or a component exists', () => {
  const files = import.meta.glob<string>(['../**/*.css', '../**/*.tsx', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true })
  const all = Object.values(files).join('\n')
  // set on the element itself, in its component
  const local = new Set(['i', 'len', 'value', 'min', 'nth', 'tile', 'tile-ink'])
  const missing = [...all.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]).filter((n) => !(n in day) && !local.has(n))
  expect([...new Set(missing)]).toEqual([])
})

it('every font file has a licence beside it, and every face is served from this site', async () => {
  const files = Object.keys(import.meta.glob('../../public/fonts/*', { query: '?url' })).map((f) => f.split('/').pop()!)
  const licences = files.filter((f) => f.startsWith('LICENSE-')).map((f) => f.slice(8, -4))
  const fonts = files.filter((f) => f.endsWith('.woff2'))
  expect(fonts.length).toBeGreaterThan(0)
  expect(fonts.filter((f) => !licences.some((l) => f.startsWith(`${l}-`)))).toEqual([])
  const faces = (await import('./fonts.css?raw')).default
  const used = [...faces.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1])
  expect(used.map((u) => u.replace('/fonts/', '')).sort()).toEqual([...fonts].sort())
})
