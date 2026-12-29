import { Vector3 } from 'three';

/**
 * The story, told on a loop: a trade.
 *
 * - Quiet. Gold leaks from under the lid of a chest half-buried by a wreck.
 * - A diver comes down out of the light, torch first, and follows it.
 * - The lid goes up - pushed from inside. Something lives in there, and the
 *   gold is its own: a small octopus, who comes up for a look.
 * - The diver holds out a pearl. An arm takes it, looks it over, and brings it
 *   home. Another arm comes back with one gold coin.
 * - A fair trade. The diver goes up with the find; the keeper waves, sinks
 *   back into its hoard and pulls the lid shut behind it.
 *
 * pose() says where everyone is at a given moment. It is the only thing that
 * knows the plot; the rest of the folder draws what it says.
 */
export const LOOP = 30;
/** The moment the still picture shows: the pearl changing hands. */
export const STILL_AT = 14.4;

/** Where the chest sits (CHEST_AT in design/ocean/build_reef.py), and the mouth of it. */
export const CHEST = new Vector3(0.34, -2.05, 0.30);
export const MOUTH = new Vector3(0.34, -1.74, 0.30);
/** Metres to units. */
export const DIVER_SIZE = 0.52;
const HAND = new Vector3(-1.10, -0.165, 0.17);
const LIPS = new Vector3(-0.985, 0.03, 0.02);
const TORCH = new Vector3(-1.07, -0.09, -0.17);

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** From 0 to 1 between two moments, easing at both ends. */
export const over = (t: number, from: number, to: number) => {
  const k = clamp((t - from) / (to - from));
  return k * k * k * (k * (k * 6 - 15) + 10);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface Pose {
  diver: { at: Vector3; pitch: number; roll: number; yaw: number; beat: number; kick: number };
  /** The diver's empty hand, mouth and torch, in the scene. */
  hand: Vector3;
  lips: Vector3;
  torch: Vector3;
  torchWay: Vector3;
  torchOn: number;
  /** 0 shut, 1 open. */
  lid: number;
  /** The gold's light, 0 to 1. */
  gold: number;
  keeper: { rise: number; look: number; wave: number; reach: number; give: number; at: Vector3 };
  pearl: { at: Vector3; seen: boolean };
  coin: { at: Vector3; seen: boolean; shine: number };
  /** How startled the fish are, and how drawn to the light. */
  fright: number;
  drawn: number;
}

/** A path through points in time, smooth at each: [when, x, y, z, pitch, yaw]. */
type Stop = [t: number, x: number, y: number, z: number, pitch: number, yaw: number];
function along(stops: Stop[], t: number): number[] {
  let i = 0;
  while (i < stops.length - 2 && t > stops[i + 1]![0]) i += 1;
  const a = stops[Math.max(i - 1, 0)]!, b = stops[i]!, c = stops[i + 1]!, d = stops[Math.min(i + 2, stops.length - 1)]!;
  const span = c[0] - b[0];
  const k = clamp((t - b[0]) / span);
  const k2 = k * k, k3 = k2 * k;
  return [1, 2, 3, 4, 5].map((n) => {
    const into = ((c[n]! - a[n]!) / Math.max(c[0] - a[0], 0.01)) * span;
    const out = ((d[n]! - b[n]!) / Math.max(d[0] - b[0], 0.01)) * span;
    return (2 * k3 - 3 * k2 + 1) * b[n]! + (k3 - 2 * k2 + k) * into + (-2 * k3 + 3 * k2) * c[n]! + (k3 - k2) * out;
  });
}

/** A point on the diver, out in the scene. */
function onDiver(diver: Pose['diver'], local: Vector3): Vector3 {
  return local.clone().multiplyScalar(DIVER_SIZE)
    .applyAxisAngle(X, diver.roll).applyAxisAngle(Z, diver.pitch).applyAxisAngle(Y, diver.yaw).add(diver.at);
}
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

/** @param half half the width of what can be seen, so the diver comes and goes past its edge. */
export function pose(time: number, half: number): Pose {
  const t = ((time % LOOP) + LOOP) % LOOP;
  const bob = Math.sin(time * 1.05) * 0.028;
  const stay: [number, number] = [1.10, -1.25];
  const [x, y, z, pitch, yaw] = along([
    [1.5, half + 1.3, 1.15, 0.1, 0.42, 0.15],
    [5.5, Math.min(half * 0.72, 1.9), 0.18, 0.4, 0.52, 0.30],
    [9.2, stay[0] + 0.24, stay[1] + 0.30, 0.55, 0.42, 0.50],
    [11.2, stay[0], stay[1], 0.52, 0.30, 0.34],
    [18.2, stay[0], stay[1] + 0.01, 0.52, 0.27, 0.34],
    [20.2, stay[0] - 0.10, stay[1] + 0.42, 0.62, -0.18, 0.30],
    [23.5, -half * 0.28, 0.02, 0.75, -0.46, -0.10],
    [28.0, -half - 1.3, 1.35, 0.6, -0.40, -0.20],
  ], t) as [number, number, number, number, number];
  // Reaching out for the coin, and a small bow when it is had.
  const lean = (over(t, 12.4, 13.6) - over(t, 14.6, 15.4)) * 0.06 + (over(t, 15.4, 16.4) - over(t, 17.0, 17.8)) * 0.05;
  const bow = (over(t, 17.0, 17.5) - over(t, 17.6, 18.2)) * 0.12;
  const swim = 1 - over(t, 8.6, 10.6) * 0.82 + over(t, 18.0, 19.4) * 0.95;
  const diver = {
    at: new Vector3(x - lean, y + bob, z),
    pitch: pitch + bow + Math.sin(time * 0.8) * 0.02,
    roll: 0.10 + Math.sin(time * 0.55) * 0.07,
    yaw,
    // Kicks add up, so a change of pace does not jump the legs.
    beat: beats(t) + Math.floor(time / LOOP) * beats(LOOP),
    kick: 0.35 + swim * 0.62,
  };
  const hand = onDiver(diver, HAND);
  const torch = onDiver(diver, TORCH);
  const ahead = onDiver(diver, new Vector3(TORCH.x - 1, TORCH.y + 0.02, TORCH.z)).sub(torch).normalize();
  // It searches on the way down, then settles on the chest.
  const found = over(t, 6.0, 8.4) * (1 - over(t, 18.2, 19.6));
  const search = new Vector3(ahead.x, ahead.y - 0.28 + Math.sin(t * 1.5) * 0.22, ahead.z - 0.1).normalize();
  const torchWay = search.lerp(MOUTH.clone().sub(torch).normalize(), found).normalize();
  const torchOn = over(t, 2.4, 3.6) * (1 - over(t, 11.2, 12.6) * 0.72) * (1 - over(t, 24.0, 26.5));

  const peek = over(t, 9.6, 10.5) * 0.13 + Math.sin(t * 9) * 0.008 * (over(t, 9.6, 10) - over(t, 10.8, 11.2));
  const lid = clamp(peek + over(t, 11.0, 12.5) * 0.87 - over(t, 21.8, 23.6));
  const rise = over(t, 11.7, 13.2) - over(t, 20.8, 22.4);
  const seep = 0.085 + 0.045 * Math.sin(time * 1.3) + 0.02 * Math.sin(time * 3.1);
  const gold = seep + lid * 0.92 * (0.94 + 0.06 * Math.sin(time * 2.3));

  const reach = over(t, 12.9, 14.0) - over(t, 14.5, 15.6);
  const give = over(t, 15.2, 16.6) - over(t, 16.9, 18.0);
  const wave = over(t, 18.4, 19.2) - over(t, 20.4, 21.2);
  const keeperAt = new Vector3(MOUTH.x - 0.015, MOUTH.y - 0.26 + rise * 0.235 + Math.sin(time * 1.4) * 0.006 * rise, MOUTH.z - 0.015);

  // The pearl goes from hand to arm to hoard; the coin comes the other way.
  const home = new Vector3(MOUTH.x + 0.05, MOUTH.y - 0.03, MOUTH.z + 0.10);
  const lift = (k: number) => new Vector3(0, Math.sin(k * Math.PI) * 0.10, 0);
  const took = over(t, 14.4, 15.7);
  const pearl = { at: hand.clone().lerp(home, took).add(lift(took)), seen: t > 11.6 && t < 15.75 };
  const got = over(t, 15.2, 16.6);
  const coin = { at: home.clone().lerp(hand, got).add(lift(got)), seen: t > 15.15 && t < 28.2, shine: over(t, 16.4, 16.9) - over(t, 17.4, 18.6) };

  return {
    diver, hand, torch, torchWay, torchOn, lid, gold,
    lips: onDiver(diver, LIPS),
    keeper: { rise, look: mix(0.0, 0.42, over(t, 18.4, 19.4)), wave, reach, give, at: keeperAt },
    pearl, coin,
    fright: over(t, 6.2, 7.6) - over(t, 9.5, 12.5),
    drawn: over(t, 12.2, 15.5) - over(t, 21.5, 24.5),
  };
}

/** How far round its kick the diver is: quick while travelling, barely turning over while it waits. */
function beats(t: number): number {
  const quick = 5.2, slow = 1.9;
  return quick * Math.min(t, 9.6) + slow * (clamp((t - 9.6) / 9) * 9) + quick * Math.max(t - 18.6, 0);
}
