import { describe, expect, it } from 'vitest'
import { problems } from './lint-style.mjs'

describe('style lint', () => {
  it.each([
    ['src/a.css', '.a { color: #fff; }'],
    ['src/a.css', '.a { background: rgba(0, 0, 0, .5); }'],
    ['src/a.css', '.a { margin: 12px; }'],
    ['src/a.css', '.a { transition: color .2s; }'],
    ['src/a.css', '.a { margin: -4px; }'],
    ['src/a.css', '.a { width: 2PX; }'],
    ['src/a.css', '.a { color: oklch(70% .1 90); }'],
    ['src/a.css', '.a { color: color-mix(in srgb, var(--fg), transparent); }'],
    ['src/a.tsx', "const s = { fill: '#E6C77A' }"],
    ['index.html', '<link href="https://fonts.googleapis.com/css2?family=Inter">'],
    ['src/design/tokens.css', "@import url('https://fonts.gstatic.com/x.css');"],
  ])('flags %s: %s', (file, line) => {
    expect(problems(file, line)).toHaveLength(1)
  })

  it.each([
    ['src/a.css', '.a { margin: 0; padding: var(--space-12) 0px; line-height: 1.6; width: 100%; }'],
    ['src/a.css', '@media (max-width: 640px) {'],
    ['src/design/tokens.css', ':root { --bg: #0B0B0D; --space-12: 12px; }'],
    ['src/a.tsx', '<a href="#main">Skip to content</a>'],
  ])('allows %s: %s', (file, line) => {
    expect(problems(file, line)).toEqual([])
  })
})
