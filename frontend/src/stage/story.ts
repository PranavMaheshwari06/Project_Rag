// Where the reader is on the page: which section stands at the middle of the screen, and how far it has turned into its
// neighbour. Plain numbers in, plain numbers out, so it can be tested without a page.
export interface Box { top: number; bottom: number; height: number }
export const clamp = (x: number) => Math.min(1, Math.max(0, x))

/** a is the section shown, b the one it turns into, t how far (0 to 1) */
export function place(sections: readonly Box[], screen: number): { a: number; b: number; t: number } {
  const mid = screen / 2
  let at = sections.findIndex((s) => mid < s.bottom)
  if (at < 0) at = sections.length - 1
  const here = sections[at], before = sections[at - 1], after = sections[at + 1]
  // a short section still gets a moment of its own
  const zone = (other: Box) => Math.min(screen * 0.3, here.height * 0.38, other.height * 0.38)
  if (after && mid > here.bottom - zone(after)) return { a: at, b: at + 1, t: clamp((mid - here.bottom + zone(after)) / (2 * zone(after))) }
  if (before && mid < here.top + zone(before)) return { a: at - 1, b: at, t: clamp((mid - here.top + zone(before)) / (2 * zone(before))) }
  return { a: at, b: at, t: 1 }
}

/** how far a pinned track has scrolled under its pin: 0 at the start, 1 at the end */
export const through = (track: Box, screen: number, header: number) =>
  clamp((header - track.top) / Math.max(1, track.height - screen + header))

/** how far a section has moved up the screen */
export const passed = (s: Box, screen: number) => clamp((screen - s.top) / (screen + s.height))
