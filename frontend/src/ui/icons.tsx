// The four results as a small icon. Decorative: a word always stands beside them.

export type Kind = 'meets' | 'not_met' | 'you' | 'others'

const ICONS: Record<Kind | 'down' | 'left' | 'right', string> = {
  meets: 'm4 13 5 5L20 6',
  not_met: 'M6 6l12 12M18 6 6 18',
  you: 'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3',
  others: 'M3 9l9-5 9 5zM5 20h14M6 10v7M12 10v7M18 10v7',
  down: 'm6 9 6 6 6-6',
  left: 'M8 5 4 9l4 4M4 9h9a6 6 0 0 1 0 12h-2',
  right: 'm16 5 4 4-4 4M20 9h-9a6 6 0 0 0 0 12h2',
}

export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)
