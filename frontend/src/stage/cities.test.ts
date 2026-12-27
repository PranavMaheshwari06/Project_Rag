import { expect, it } from 'vitest'
import programmes from '../generated/demo/programmes.json'
import { CITIES, outline } from './cities'

it('has one city for each covered university, from north to south', () => {
  expect(CITIES.map((c) => c.uni).sort()).toEqual([...new Set(Object.values(programmes).map((p) => p.university))].sort())
  const north = CITIES.map((c) => c.latitude)
  expect(north).toEqual([...north].sort((a, b) => b - a))
})

it('builds every city from blocks that stand on the ground and fit their place', () => {
  for (const { city, blocks } of CITIES) {
    expect(blocks.length, city).toBeGreaterThan(20)
    for (const [x, y, , w, h] of blocks) {
      expect(y - h / 2, city).toBeGreaterThan(-0.01)
      expect(y + h / 2, city).toBeLessThan(2.06) // the height of the skyline picture
      expect(Math.abs(x) + w / 2, city).toBeLessThan(1.3) // half the room between two cities
    }
    expect(outline(blocks, 0)).toMatch(/^(M[-\d.]+ [-\d.]+h[\d.]+v[\d.]+h-[\d.]+z)+$/)
  }
})
