// Where the reader is on the page: which section stands at the middle of the screen, and how far it has turned into its
// neighbour. Plain numbers in, plain numbers out, so it can be tested without a page.
export interface Box { top: number; bottom: number; height: number }
export const clamp = (x: number) => Math.min(1, Math.max(0, x))

/** the place along the page as one number: 2 is the third section, 2.25 the same one a quarter of the way into the fourth */
export function place(sections: readonly Box[], screen: number): number {
  const mid = screen / 2
  for (let a = 0, b = 1; b < sections.length; a++, b++) {
    const one = sections[a], two = sections[b], border = (one.bottom + two.top) / 2 // text without a scene may stand between them
    const zone = Math.min(screen * 0.3, one.height * 0.38, two.height * 0.38) // a short section still gets a moment of its own
    if (mid <= border - zone) return a
    if (mid < border + zone) return a + (mid - border + zone) / (2 * zone)
  }
  return sections.length - 1
}

/** one step from the place shown to the place wanted; a jump over more than a section, or the first place, is taken at once */
export const settle = (at: number, goal: number, dt: number) => {
  const left = goal - at
  return Math.abs(left) > 0.002 && Math.abs(left) <= 1 ? at + left * (1 - Math.exp(-dt * 9)) : goal
}

/** how far a pinned track has scrolled under its pin: 0 at the start, 1 at the end */
export const through = (track: Box, screen: number, header: number) =>
  clamp((header - track.top) / Math.max(1, track.height - screen + header))

/** how far a section has moved up the screen */
export const passed = (s: Box, screen: number) => clamp((screen - s.top) / (screen + s.height))
