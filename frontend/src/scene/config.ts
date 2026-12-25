// Everything you may want to change about the 3D scene without touching 3D code: sizes, walking, colours, camera.
// Lengths are in model units; a bridge is 10 long. scripts/lint-style.mjs allows colours here and in no other scene file.

export const L = 10
/** where a bridge starts */
export const X0 = -L / 2
/** distance from one bridge to the next */
export const GAP = 3.5
/** as many bridges as the land has room for */
export const MAX_BRIDGES = 5
/** more than any programme asks for; keeps a wrong list from freezing the page */
export const MAX_PLANKS = 40
/** half the width of the land, and its left and right ends */
export const DEPTH = 9.6
export const OUT_L = -11.4
export const OUT_R = 12.2
export const WATER = -2.5
export const FLOOR = -3.6

/** how deep a rope bridge hangs at x, and how steep it is there */
export const deckY = (x: number) => 0.1 - 0.5 * (1 - ((2 * x) / L) ** 2)
export const slope = (x: number) => Math.atan((0.5 * 8 * x) / L / L)

/** the road along the student's bank, the start of a bridge, and the spot in front of the gate */
export const BANK_X = -6.9
export const START_X = -5.75
export const GATE_X = 5.28

/** how the student walks */
export const WALK = {
  speed: 2.2, // model units a second
  stride: 5.2, // leg swing per unit walked: higher means shorter, quicker steps
  swing: 0.62, // how far the legs swing
  bob: 0.05, // how much the body goes up and down
  pause: 3800, // milliseconds at each stop
  rounds: 2, // times every bridge is visited before the student rests
}

/** the family name in src/design/fonts.css, for the town signs */
export const SIGN_FONT = "'Road Sign', sans-serif"

/** pictures averaged into the final one when nothing moves: more means softer light and more work */
export const SAMPLES = 56
/** sharpest picture drawn, in pixels per CSS pixel */
export const MAX_RATIO = { narrow: 2, wide: 1.75 }

/** plain colours of the materials */
export const COLOR = {
  post: '#a9805a',
  plinth: '#6b4430',
  rope: '#cbb184',
  red: '#ff3a26',
  ask: '#1f6fff',
  askGlow: '#0b3fae',
  frame: '#e4e8ea',
  grass: '#dfe3cf',
  boulder: '#8f8475',
  path: '#dcc9a3',
  paving: '#cfd0cb',
  water: '#0b7288',
  stone: '#e2d3b4',
  white: '#f3f0e8',
  concrete: '#c9ccc9',
  sand: '#d58f69',
  roof: '#b5472f',
  slate: '#4b5560',
  copper: '#6fae9a',
  glass: '#25485a',
  glassGlow: '#ffbf5e',
  dark: '#2b3036',
  steel: '#8d969c',
  coat: '#ffc400',
  skin: '#a9714b',
  hair: '#1f1613',
  jeans: '#27466b',
  boot: '#4a2c1c',
  pack: '#c2452d',
  suitcase: '#0e6f73',
  bark: '#6b4d36',
  lamp: '#fff3d6',
  lampGlow: '#ffcf7a',
}

/** middle values (red, green, blue, 0 to 255) of the generated textures */
export const TEXTURE = {
  wood: [212, 158, 98],
  grass: [118, 158, 62],
  brick: [168, 86, 62],
  mortar: '#b9a393',
} as const

/** the cliffs, from layer to layer, and what lies on top */
export const LAND = {
  strata: ['#6d5a49', '#8d7560', '#a58d74', '#7f6b59', '#b29d84', '#927b66'],
  soil: '#5a4030',
  turf: '#66803a',
  fir: '#2f5d3a',
  leaf: ['#6f9a35', '#4f8a3c'],
  blade: '#7da23f',
  flowers: ['#ffffff', '#ffd21f', '#e8503a'],
}

/** a German town sign: black on yellow */
export const SIGN = { face: '#ffcb00', ink: '#111111', glow: '#ffffff' }

/** light by day and by night */
export const LIGHT = {
  shadow: '#04202c', // what the model casts on the page
  lantern: '#ffb65c',
  window: '#ffffff', // the bright window that is reflected in glass and water
  day: {
    sky: { top: '#5fa9dd', mid: '#eaf6ff', low: '#8f9a80', window: 9 },
    reflections: 0.42,
    exposure: 0.92,
    sun: { color: '#ffe9c8', intensity: 3.5, from: [-3.5, 11, 11] },
    dome: { color: '#d6e9ff', intensity: 1.9 },
    fill: { color: '#d6e9ff', ground: '#a99c80', intensity: 0.55 },
    shadowOpacity: 0.22,
    glow: { glass: 0, lamp: 0, ask: 0.25, sign: 0 },
  },
  night: {
    sky: { top: '#0c1c3a', mid: '#33507a', low: '#101820', window: 1.6 },
    reflections: 0.5,
    exposure: 1.25,
    sun: { color: '#9db9ff', intensity: 0.8, from: [-7, 12, 5] },
    dome: { color: '#5d7fc4', intensity: 0.85 },
    fill: { color: '#3d5690', ground: '#1a2030', intensity: 0.6 },
    shadowOpacity: 0.5,
    glow: { glass: 1.15, lamp: 5, ask: 0.9, sign: 0.32 },
  },
} as const

export type ViewName = 'home' | 'all' | 'lane' | 'you'
type Point = readonly [number, number, number]
/** what the camera looks at, from which side, and the width and height that must fit */
export interface Shot { at: Point; dir: Point; w: number; h: number }

/** Camera. `a` is the shape of the picture (width / height), `z` the chosen bridge, `x` the chosen plank. */
export const VIEW: Record<ViewName | 'plank', (a: number, z: number, x: number) => Shot> = {
  home: (a) => a > 1.05 ? { at: [-1.2, 2.7, -0.2], dir: [-0.56, 0.47, 0.8], w: 28.5, h: 16.4 } : { at: [1.3, -0.6, 0.3], dir: [-1, 0.8, 0.3], w: 19.6, h: 16 },
  all: (a) => a > 1.2 ? { at: [0.6, -0.9, 0], dir: [-0.92, 0.72, 0.5], w: 21.5, h: 15 } : { at: [1.5, -0.7, 0.35], dir: [-1, 0.86, 0.14], w: 20.4, h: 18.6 },
  lane: (a, z) => a > 1.2 ? { at: [0.4, 0.1, z], dir: [-0.55, 0.42, 0.74], w: 12.5, h: 6.4 } : { at: [0.5, 0.3, z], dir: [-1, 0.62, 0.42], w: 7.6, h: 9.4 },
  plank: (a, z, x) => ({ at: [x + 0.3, deckY(x) + 0.25, z], dir: [-0.8, 0.72, 0.62], w: a > 1.2 ? 7 : 4.6, h: 4.6 }),
  you: (a, z) => ({ at: [-3.6, 0.75, z], dir: [-0.2, 0.3, 0.93], w: a > 1.6 ? 8.6 : 5.4, h: 3.5 }),
}
