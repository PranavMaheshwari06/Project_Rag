import { expect, it } from 'vitest'
import { passed, place, through, type Box } from './story'

const box = (top: number, height: number): Box => ({ top, height, bottom: top + height })
const page = (y: number, gap = 0) => [box(-y, 900), box(900 - y, 200), box(1100 + gap - y, 1500)]

it.each([0, 500])('stands in one section and turns into the next around their border, without a jump; %d px of text may stand between two', (gap) => {
  expect(place(page(0), 800)).toEqual({ a: 0, b: 0, t: 1 })
  expect(place(page(500), 800)).toMatchObject({ a: 0, b: 1, t: 0.5 }) // the border is at the middle of the screen
  expect(place(page(4000), 800)).toEqual({ a: 2, b: 2, t: 1 }) // past the last section: the footer
  // position along the page as one number, for every scroll position
  const along = Array.from({ length: 2300 }, (_, y) => place(page(y, gap), 800)).map(({ a, b, t }) => (a === b ? a : a + t))
  along.slice(1).forEach((v, i) => {
    expect(v, `at ${i + 1}`).toBeGreaterThanOrEqual(along[i])
    expect(v - along[i], `at ${i + 1}`).toBeLessThan(0.02)
  })
  expect(new Set(along.map(Math.floor))).toEqual(new Set([0, 1, 2]))
  expect(along).toContain(1) // a short section still stands for a moment
})

it('measures a pinned track from the moment it is pinned to the moment it lets go', () => {
  expect(through(box(300, 2000), 800, 64)).toBe(0)
  expect(through(box(64, 2000), 800, 64)).toBe(0)
  expect(through(box(64 - (2000 - 800 + 64) / 2, 2000), 800, 64)).toBeCloseTo(0.5)
  expect(through(box(800 - 2000, 2000), 800, 64)).toBe(1)
  expect(through(box(-3000, 700), 800, 64)).toBe(1) // shorter than the screen: no division by zero
})

it('measures how far a section has moved up the screen', () => {
  expect([passed(box(800, 400), 800), passed(box(200, 400), 800), passed(box(-400, 400), 800)]).toEqual([0, 0.5, 1])
})
