// The student: how they look, and one walking pose for each moment.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { WALK } from './config'
import { ball, cylinder, Kit, type Materials } from './kit'

const { PI, sin, cos, abs, max } = Math

type Limb = { upper: T.Group; lower: T.Group }
export interface Student { group: T.Group; legs: [Limb, Limb]; arms: [Limb, Limb]; suitcase: T.Group }

export function student(M: Materials): Student {
  const group = new T.Group()
  const capsule = (r: number, h: number) => new T.CapsuleGeometry(r, h, 6, 12)

  // coat, head, backpack
  const k = new Kit(M)
  const outline = [[0, 0.84], [0.1, 0.84], [0.165, 0.79], [0.19, 0.68], [0.2, 0.52], [0.232, 0.38], [0.222, 0.36], [0, 0.38]]
  k.add('coat', new T.LatheGeometry(outline.map(([r, y]) => new T.Vector2(r, y)), 28))
  k.add('coat', new T.TorusGeometry(0.115, 0.05, 12, 24), 0, 0.85, 0, PI / 2)
  k.add('skin', ball(0.17), 0.01, 1.02, 0)
  k.add('hair', new T.SphereGeometry(0.183, 24, 16, 0, 2 * PI, 0, PI * 0.56), -0.018, 1.035, 0, 0, 0, 0.32)
  k.add('hair', ball(0.09), -0.17, 1.12, 0)
  k.box('pack', 0.17, 0.36, 0.3, -0.24, 0.62, 0, 0.06)
  k.box('pack', 0.08, 0.17, 0.22, -0.34, 0.55, 0, 0.035)
  k.add('suitcase', capsule(0.05, 0.24), -0.23, 0.85, 0, PI / 2) // a rolled mat on the backpack
  for (const s of [-1, 1]) {
    k.add('dark', ball(0.017), 0.165, 1.03, s * 0.06)
    k.add('skin', ball(0.03), 0.02, 1.01, s * 0.168)
    k.add('pack', new T.TorusGeometry(0.14, 0.018, 8, 20, PI), 0.02, 0.67, s * 0.11)
  }
  k.build(group)

  // a limb has two parts, so knees and elbows bend
  const limb = (y: number, z: number, joint: number, upper: Kit, lower: Kit): Limb => {
    const a = upper.build(), b = lower.build()
    b.position.y = -joint
    a.add(b)
    a.position.set(0, y, z)
    group.add(a)
    return { upper: a, lower: b }
  }
  const leg = (z: number) => limb(0.41, z, 0.175,
    new Kit(M).add('jeans', capsule(0.062, 0.11), 0, -0.08, 0),
    new Kit(M).add('jeans', capsule(0.054, 0.08), 0, -0.06, 0).add('boot', new RoundedBoxGeometry(0.18, 0.09, 0.11, 3, 0.035), 0.03, -0.185, 0))
  const arm = (z: number) => limb(0.75, z, 0.16,
    new Kit(M).add('coat', capsule(0.052, 0.1), 0, -0.08, 0),
    new Kit(M).add('coat', capsule(0.047, 0.08), 0, -0.055, 0).add('skin', ball(0.047), 0, -0.15, 0))
  const legs: [Limb, Limb] = [leg(-0.085), leg(0.085)]
  const arms: [Limb, Limb] = [arm(-0.225), arm(0.225)]
  arms[0].upper.rotation.x = 0.16
  arms[1].upper.rotation.x = -0.16

  const c = new Kit(M)
  c.box('suitcase', 0.17, 0.42, 0.3, 0, 0.27, 0, 0.045)
  for (let i = -1; i < 2; i++) c.box('suitcase', 0.19, 0.36, 0.022, 0, 0.27, i * 0.08, 0.01)
  for (const s of [-1, 1]) {
    c.add('dark', cylinder(0.035, 0.035, 0.03), 0, 0.035, s * 0.1, PI / 2)
    c.add('steel', cylinder(0.009, 0.009, 0.3, 6), 0, 0.6, s * 0.07)
  }
  c.add('dark', cylinder(0.016, 0.016, 0.17, 8), 0, 0.75, 0, PI / 2)
  const suitcase = c.build()
  suitcase.position.set(-0.2, 0, 0.37)
  group.add(suitcase)
  group.rotation.order = 'YXZ'
  return { group, legs, arms, suitcase }
}

/** `phase`: where the legs are in a step; `amount`: 0 standing, 1 walking. Returns how far the body rises. */
export function pose({ group, legs, arms, suitcase }: Student, phase: number, amount: number): number {
  const s = sin(phase) * amount, c = cos(phase) * amount
  legs[0].upper.rotation.z = s * WALK.swing
  legs[1].upper.rotation.z = -s * WALK.swing
  // the leg that swings forward bends
  legs[0].lower.rotation.z = -max(0, c) * 1.15 - amount * 0.1
  legs[1].lower.rotation.z = -max(0, -c) * 1.15 - amount * 0.1
  arms[0].upper.rotation.z = -s * WALK.swing * 0.95
  arms[0].lower.rotation.z = 0.12 + amount * 0.55 - s * 0.2
  // this hand pulls the suitcase
  arms[1].upper.rotation.z = -0.38 + s * 0.1
  arms[1].lower.rotation.z = 0.1
  suitcase.rotation.z = 0.16 + amount * 0.2 + s * 0.02
  group.rotation.z = -0.085 * amount
  group.rotation.x = s * 0.035
  return abs(cos(phase)) * WALK.bob * amount
}
