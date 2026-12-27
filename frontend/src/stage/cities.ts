// The eight cities, from north to south, each with one building people know it by, made of plain blocks.
// The 3D stage draws the list as blocks; the footer draws the same list flat, as a skyline.
import { BLOCK } from './config'

/** x, y (centre, counted from the ground), z, width, height, depth, colour, turn */
export type Block = readonly [number, number, number, number, number, number, string, number]
const { brick, copper, sand, ochre, slate, stone, dark, red } = BLOCK
const T8 = Math.PI / 4

/** a wall made of n x m blocks, its foot at y */
const wall = (o: Block[], x: number, y: number, z: number, w: number, h: number, d: number, n: number, m: number, c: string) => {
  for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) o.push([x + ((a + 0.5) / n - 0.5) * w, y + ((b + 0.5) / m) * h, z, (w / n) * 0.985, (h / m) * 0.985, d, c, 0]);
};
/** eight-sided slab: two square blocks, one turned */
const slab = (o: Block[], x: number, y: number, z: number, w: number, h: number, c: string) => { const s = w * 0.86; o.push([x, y + h / 2, z, s, h, s, c, 0], [x, y + h / 2, z, s, h * 0.98, s, c, T8]); };
/** a pitched roof: three slabs, each narrower */
const roof = (o: Block[], x: number, y: number, z: number, w: number, h: number, d: number, c: string) => { for (let l = 0; l < 3; l++) o.push([x, y + ((l + 0.5) * h) / 3, z, w, (h / 3) * 0.98, d * (1 - l * 0.3), c, 0]); };

const BUILD = {
  frauenkirche(o: Block[]) { // the west front: two towers with round caps, the gable between them, the long roof behind
    wall(o, 0, 0, -0.42, 0.86, 0.72, 0.7, 3, 2, brick); roof(o, 0, 0.72, -0.42, 0.9, 0.42, 0.72, red);
    wall(o, 0, 0, 0.1, 0.34, 0.7, 0.3, 1, 2, brick);
    o.push([0, 0.78, 0.1, 0.24, 0.16, 0.28, brick, 0], [0, 0.92, 0.1, 0.12, 0.12, 0.26, brick, 0], [0, 0.2, 0.26, 0.14, 0.34, 0.03, dark, 0]);
    for (const x of [-0.36, 0.36]) {
      wall(o, x, 0, 0.1, 0.36, 1.32, 0.36, 1, 5, brick);
      slab(o, x, 1.32, 0.1, 0.36, 0.12, copper); slab(o, x, 1.44, 0.1, 0.41, 0.14, copper); slab(o, x, 1.58, 0.1, 0.27, 0.1, copper);
      o.push([x, 1.74, 0.1, 0.07, 0.14, 0.07, ochre, 0]);
    }
  },
  palace(o: Block[]) {
    for (const s of [-1, 1]) for (let a = 0; a < 3; a++) {
      const x = s * (0.36 + a * 0.2), z = 0.08 + a * 0.13;
      o.push([x, 0.2, z, 0.2, 0.4, 0.3, ochre, -s * 0.5], [x, 0.46, z, 0.2, 0.12, 0.24, slate, -s * 0.5]);
    }
    wall(o, 0, 0, 0.1, 0.56, 0.56, 0.36, 3, 2, ochre);
    roof(o, 0, 0.56, 0.1, 0.58, 0.2, 0.38, slate);
    slab(o, 0, 0, -0.26, 0.38, 0.62, ochre); slab(o, 0, 0.62, -0.26, 0.38, 0.62, ochre);
    slab(o, 0, 1.24, -0.26, 0.44, 0.07, stone); slab(o, 0, 1.31, -0.26, 0.34, 0.16, slate); slab(o, 0, 1.47, -0.26, 0.2, 0.14, slate);
    o.push([0, 1.7, -0.26, 0.06, 0.18, 0.06, ochre, 0]);
  },
  cathedral(o: Block[]) {
    slab(o, -0.05, 0, 0, 0.72, 0.42, stone); slab(o, -0.05, 0.42, 0, 0.58, 0.32, stone);
    slab(o, -0.05, 0.74, 0, 0.62, 0.12, slate); slab(o, -0.05, 0.86, 0, 0.52, 0.12, slate); slab(o, -0.05, 0.98, 0, 0.34, 0.12, slate);
    o.push([-0.05, 1.18, 0, 0.1, 0.16, 0.1, ochre, 0]);
    wall(o, 0.55, 0, 0, 0.5, 0.92, 0.36, 4, 2, stone); roof(o, 0.55, 0.92, 0, 0.5, 0.34, 0.4, slate);
    wall(o, -0.62, 0, 0, 0.32, 1.12, 0.32, 1, 4, stone);
    for (let l = 0; l < 4; l++) o.push([-0.62, 1.2 + l * 0.17, 0, 0.27 - l * 0.065, 0.17, 0.27 - l * 0.065, slate, 0]);
  },
  ludwigskirche(o: Block[]) {
    wall(o, 0, 0, 0, 1.3, 0.62, 0.42, 5, 2, sand); wall(o, 0, 0, 0.18, 0.56, 0.74, 0.5, 3, 2, sand);
    roof(o, 0, 0.62, 0, 1.34, 0.28, 0.46, red);
    o.push([0, 0.8, 0.2, 0.62, 0.1, 0.52, stone, 0], [0, 0.9, 0.2, 0.4, 0.1, 0.44, stone, 0]);
    for (const x of [-0.55, -0.33, 0.33, 0.55]) o.push([x, 0.98, 0.17, 0.06, 0.16, 0.06, stone, 0]);
    wall(o, 0, 0.84, -0.16, 0.36, 0.62, 0.36, 1, 3, sand);
    o.push([0, 1.49, -0.16, 0.44, 0.07, 0.44, stone, 0], [0, 1.57, -0.16, 0.3, 0.1, 0.3, stone, 0]);
  },
  weddingtower(o: Block[]) {
    wall(o, 0.05, 0, 0, 0.56, 1.24, 0.36, 2, 5, brick);
    [0.16, 0.3, 0.42, 0.3, 0.16].forEach((h, k) => {
      const x = 0.05 + (k - 2) * 0.112;
      o.push([x, 1.24 + h / 2, 0, 0.106, h, 0.36, brick, 0], [x, 1.24 + h + 0.03, 0, 0.09, 0.06, 0.3, copper, 0]);
    });
    o.push([0.05, 0.98, 0.19, 0.3, 0.07, 0.03, stone, 0], [0.05, 0.7, 0.19, 0.3, 0.07, 0.03, stone, 0]);
    wall(o, -0.56, 0, 0.06, 0.6, 0.4, 0.4, 3, 1, stone); o.push([-0.56, 0.44, 0.06, 0.66, 0.08, 0.46, slate, 0]);
    wall(o, 0.62, 0, 0.06, 0.5, 0.3, 0.4, 2, 1, stone); o.push([0.62, 0.34, 0.06, 0.55, 0.08, 0.46, slate, 0]);
  },
  brandenburg(o: Block[]) {
    for (let k = 0; k < 6; k++) for (const z of [-0.18, 0.18]) o.push([(k - 2.5) * 0.235, 0.42, z, 0.105, 0.78, 0.13, sand, 0]);
    for (let k = 0; k < 6; k++) o.push([(k - 2.5) * 0.235, 0.025, 0, 0.18, 0.05, 0.56, stone, 0]);
    wall(o, 0, 0.81, 0, 1.38, 0.13, 0.56, 6, 1, sand); wall(o, 0, 0.94, 0, 1.3, 0.2, 0.48, 6, 1, stone);
    o.push([0, 1.18, 0, 0.6, 0.09, 0.4, sand, 0]);
    for (let k = 0; k < 4; k++) o.push([(k - 1.5) * 0.1, 1.3, 0.12, 0.07, 0.16, 0.18, copper, 0]);
    o.push([0, 1.31, -0.06, 0.24, 0.18, 0.1, copper, 0], [0, 1.5, -0.06, 0.08, 0.22, 0.08, copper, 0], [0, 1.65, -0.06, 0.2, 0.05, 0.05, copper, 0]);
    for (const s of [-1, 1]) o.push([s * 0.84, 0.2, 0, 0.24, 0.4, 0.42, sand, 0], [s * 0.84, 0.44, 0, 0.28, 0.08, 0.46, stone, 0]);
  },
  dome(o: Block[]) {
    wall(o, 0, 0, 0, 0.92, 0.66, 0.78, 4, 2, sand);
    for (const s of [-1, 1]) { wall(o, s * 0.42, 0.66, 0.3, 0.17, 0.34, 0.17, 1, 2, sand); o.push([s * 0.42, 1.06, 0.3, 0.1, 0.13, 0.1, slate, 0]); }
    [[0.86, 0.12], [0.84, 0.14], [0.76, 0.14], [0.62, 0.13], [0.44, 0.12], [0.3, 0.1]].reduce((y, [w, h]) => { slab(o, 0, y, 0, w, h, sand); return y + h; }, 0.66);
    slab(o, 0, 1.41, 0, 0.19, 0.2, stone); slab(o, 0, 1.61, 0, 0.22, 0.07, sand); o.push([0, 1.74, 0, 0.05, 0.14, 0.05, ochre, 0]);
  },
  tvtower(o: Block[]) {
    slab(o, 0, 0, 0, 0.42, 0.1, stone); slab(o, 0, 0.1, 0, 0.26, 0.12, stone);
    for (let l = 0; l < 5; l++) o.push([0, 0.32 + l * 0.21, 0, 0.17 - l * 0.012, 0.21, 0.17 - l * 0.012, stone, 0]);
    slab(o, 0, 1.24, 0, 0.36, 0.08, slate); slab(o, 0, 1.32, 0, 0.5, 0.09, stone); slab(o, 0, 1.41, 0, 0.54, 0.09, dark); slab(o, 0, 1.5, 0, 0.46, 0.06, stone);
    for (let l = 0; l < 4; l++) o.push([0, 1.62 + l * 0.12, 0, 0.055, 0.12, 0.055, l % 2 ? stone : red, 0]);
    for (const [x, z, h] of [[-0.58, 0.1, 0.34], [-0.42, -0.14, 0.44], [0.46, 0.12, 0.3], [0.64, -0.08, 0.42]]) o.push([x, h / 2, z, 0.2, h, 0.2, copper, 0], [x, h + 0.05, z, 0.12, 0.1, 0.12, copper, 0]);
  },
};

const LIST: { city: string; uni: string; sight: string; latitude: number; build: keyof typeof BUILD }[] = [
  { city: 'Berlin', uni: 'TU Berlin', sight: 'the Brandenburg Gate', latitude: 52.51, build: 'brandenburg' },
  { city: 'Dresden', uni: 'TU Dresden', sight: 'the Frauenkirche', latitude: 51.05, build: 'dome' },
  { city: 'Aachen', uni: 'RWTH Aachen', sight: 'Aachen Cathedral', latitude: 50.78, build: 'cathedral' },
  { city: 'Darmstadt', uni: 'TU Darmstadt', sight: 'the Wedding Tower', latitude: 49.87, build: 'weddingtower' },
  { city: 'Saarbrücken', uni: 'Saarland University', sight: 'the Ludwigskirche', latitude: 49.24, build: 'ludwigskirche' },
  { city: 'Karlsruhe', uni: 'KIT', sight: 'Karlsruhe Palace', latitude: 49.01, build: 'palace' },
  { city: 'Stuttgart', uni: 'University of Stuttgart', sight: 'the TV tower', latitude: 48.78, build: 'tvtower' },
  { city: 'Munich', uni: 'TUM', sight: 'the Frauenkirche', latitude: 48.14, build: 'frauenkirche' },
]
/** `uni` is the short name that generated/demo/programmes.json uses */
export const CITIES = LIST.map(({ build, ...city }) => {
  const blocks: Block[] = []
  BUILD[build](blocks)
  return { ...city, blocks }
})

/** the front of a building as one SVG path, its middle at x0 */
export const outline = (blocks: readonly Block[], x0: number) =>
  blocks
    .map(([x, y, , w, h, , , turn]) => {
      const wide = turn === T8 ? w * 1.2 : w
      return `M${(x0 + x - wide / 2).toFixed(3)} ${(-y - h / 2).toFixed(3)}h${wide.toFixed(3)}v${h.toFixed(3)}h${(-wide).toFixed(3)}z`
    })
    .join('')
