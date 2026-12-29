import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { Pose } from './tale';

/** Eight arms, each a tube along a curve that is set anew every frame. */
export const ARMS = 8;
const ALONG = 26, ROUND = 9;

export function armShape(): BufferGeometry {
  const points = ARMS * (ALONG + 1) * ROUND;
  const where = new Float32Array(points * 3), tint = new Uint8Array(points * 4), facing = new Float32Array(points * 4), kind = new Float32Array(points);
  const order: number[] = [];
  let i = 0;
  for (let arm = 0; arm < ARMS; arm += 1) {
    for (let step = 0; step <= ALONG; step += 1) {
      for (let k = 0; k < ROUND; k += 1) {
        // Mottled like the rest of it, darker towards the tips.
        const spot = 0.5 + 0.5 * Math.sin(step * 1.9 + arm * 2.7 + Math.sin(k * 2.1 + step) * 1.4);
        where.set([arm, step / ALONG, (k / ROUND) * Math.PI * 2], i * 3);
        tint.set([168 + spot * 58, 52 + spot * 58, 34 + spot * 28, 232], i * 4);
        facing.set([0, 1, 0, 0], i * 4);
        kind[i] = 9 + 255 * 256;
        if (step < ALONG) {
          const next = i - k + ((k + 1) % ROUND);
          order.push(i, next, i + ROUND, next, next + ROUND, i + ROUND);
        }
        i += 1;
      }
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(where, 3));
  shape.setAttribute('tint', new BufferAttribute(tint, 4, true));
  shape.setAttribute('facing', new BufferAttribute(facing, 4));
  shape.setAttribute('kind', new BufferAttribute(kind, 1));
  shape.setIndex(order);
  return shape;
}

/**
 * Bends them. At rest they spill over the rim of the chest and curl at the
 * tips. Arm 0 takes the pearl, arm 1 brings the coin and then waves.
 */
export function bendArms(curves: Vector3[], pose: Pose, time: number): void {
  const { at, rise, reach, give, wave } = pose.keeper;
  for (let arm = 0; arm < ARMS; arm += 1) {
    // The first two are the pair on the diver's side.
    const way = arm === 0 ? 0.62 : arm === 1 ? -0.25 : 0.62 + (arm - 0.55) * ((Math.PI * 2 - 0.87) / 7);
    const cos = Math.cos(way), sin = Math.sin(way);
    const live = Math.sin(time * 1.1 + arm * 1.9), slow = Math.sin(time * 0.6 + arm * 2.6);
    const [a, b, c, d] = [curves[arm * 4]!, curves[arm * 4 + 1]!, curves[arm * 4 + 2]!, curves[arm * 4 + 3]!];
    a.set(at.x + cos * 0.036, at.y + 0.008, at.z + sin * 0.036);
    // Out over the edge, down the side, the tip turned up. Pulled in as it sinks.
    const out = (0.17 + 0.03 * slow) * rise, wide = Math.abs(cos) * 0.13 + 0.05;
    b.set(at.x + cos * (0.09 + out * 0.4), at.y + 0.05 * rise + 0.02 * live * rise, at.z + sin * (0.07 + out * 0.3));
    c.set(at.x + cos * (0.13 + out + wide), at.y + (0.03 + 0.03 * slow) * rise - 0.03, at.z + sin * (0.11 + out * 0.7));
    d.set(at.x + cos * (0.10 + out + wide * 1.2) + 0.03 * live * rise, at.y - (0.09 - 0.035 * live) * rise - 0.03, at.z + sin * (0.13 + out * 0.8));
    const to = arm === 0 ? reach : arm === 1 ? give : 0;
    if (to > 0) {
      const goal = arm === 0 ? pose.pearl.at : pose.coin.at;
      const tip = arm === 0 && !pose.pearl.seen ? pose.hand : goal;
      b.lerp(HOLD.set(at.x + 0.10, at.y + 0.16, at.z + 0.06), to);
      c.lerp(HOLD.set(tip.x - 0.12, tip.y + 0.10, tip.z + 0.05), to);
      d.lerp(HOLD.set(tip.x + 0.012, tip.y - 0.016, tip.z + 0.01), to);
    }
    if (arm === 1 && wave > 0) {
      const swing = Math.sin(time * 5.2) * 0.075;
      b.lerp(HOLD.set(at.x + 0.10, at.y + 0.13, at.z + 0.05), wave);
      c.lerp(HOLD.set(at.x + 0.15 + swing * 0.4, at.y + 0.26, at.z + 0.05), wave);
      d.lerp(HOLD.set(at.x + 0.16 + swing * 1.7, at.y + 0.37, at.z + 0.05), wave);
    }
  }
}
const HOLD = new Vector3();
