// Where the student walks. No 3D code here, so the rules can be tested on their own.
// A visit is: along the bank, out over the planks that are laid, a pause at the first gap, back to the bank.
import { BANK_X, GATE_X, START_X, WALK, X0 } from './config'

/** one bridge: planks laid from the student's side without a gap, all planks, width of a plank, place along the bank */
export interface Lane { met: number; n: number; w: number; z: number }
/** `tour`: visit every bridge in turn; otherwise go to bridge `sel` and stay there */
export interface Plan { tour: boolean; sel: number }
export interface Walk { phase: 'along' | 'out' | 'stand' | 'back'; lane: number; visits: number }

/** how far one bridge can be walked: to the last laid plank, or to the gate when every plank is laid */
export const stopX = ({ met, n, w }: Lane) => (!met ? START_X : met === n ? GATE_X : X0 + (met - 0.5) * w)

export const begin = (lane = 0): Walk => ({ phase: 'along', lane, visits: 0 })

/** the point the student is heading for */
export function target(s: Walk, lanes: readonly Lane[]): { x: number; z: number } {
  const lane = lanes[s.lane]
  if (!lane) return { x: BANK_X, z: 0 }
  return { x: s.phase === 'out' || s.phase === 'stand' ? stopX(lane) : BANK_X, z: lane.z }
}

/** what follows when that point is reached, or when a pause is over; the same object back means: stay */
export function arrive(s: Walk, lanes: readonly Lane[], { tour, sel }: Plan): Walk {
  if (s.phase === 'along') return { ...s, phase: 'out' }
  if (s.phase === 'out') return { ...s, phase: 'stand', visits: s.visits + 1 }
  if (s.phase === 'back') return { ...s, phase: 'along', lane: tour ? (s.lane + 1) % lanes.length : sel }
  const more = tour ? s.visits < lanes.length * WALK.rounds : s.lane !== sel
  return more ? { ...s, phase: 'back' } : s
}

/** another bridge was chosen while the student is somewhere else: leave this one first, never cross the water */
export function steer(s: Walk, { tour, sel }: Plan): Walk {
  if (tour || s.lane === sel) return s
  return s.phase === 'along' ? { ...s, lane: sel } : { ...s, phase: 'back' }
}
