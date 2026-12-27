/** scrolls the page to a place in a pinned section, 0 (its start) to 1, so what is shown and the scroll never disagree */
export function goAlong(track: HTMLElement, done: number, behavior: ScrollBehavior) {
  const { top, height } = track.getBoundingClientRect(), header = track.closest('.home')!.getBoundingClientRect().top + scrollY
  scrollTo({ top: scrollY + top - header + done * (height - innerHeight + header), behavior })
}
