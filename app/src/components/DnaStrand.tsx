import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../motion';
import '../styles/DnaStrand.css';

/**
 * The double helix as a thing rather than a sign: two glossy backbones and the
 * base pairs between them, lit from the upper left, turning in real depth.
 *
 * Drawn on canvas because depth is the point: every backbone is cut where it
 * crosses the axis, and the far side, the base pairs and the near side go down
 * in that order, dimmer the further off they are.
 *
 * Every strand on the page shares one clock, at fifteen frames a second, and
 * only turns while it is on screen - and then only for a while: it slows to a
 * stop, so a page left open is not still drawing. Coming back to it sets it off
 * again. Reduced motion draws it once and leaves it.
 */

const TURN = Math.PI * 2;
/** The second backbone's place round the axis: off the straight opposite, so the grooves are uneven like the real one's. */
const GROOVE = TURN * 0.4;
/** How far the eye is above the strand: what opens its turns into loops. */
const LOOK_DOWN = 0.2;
const TURN_MS = 9000;
/** Fifteen a second: it moves less than a pixel between two, so more would show nothing. */
const FRAME_MS = 66;
/** How long it turns each time it is come upon, and how long it takes to run down after that. */
const TURNS_FOR = 9000;
const RUNS_DOWN = 5000;

interface Tone { dark: string; body: string; light: string }
const AQUA: Tone = { dark: '#07505F', body: '#1FB4C8', light: '#A5F3FC' };
const CORAL: Tone = { dark: '#7C2D12', body: '#F07B4C', light: '#FED7C3' };
/** The four bases, always met the same way round: A with T, G with C. */
const PAIRS: [Tone, Tone][] = [
  [{ dark: '#3B2A78', body: '#8B73E0', light: '#D9CFFF' }, { dark: '#7A5410', body: '#E2AE45', light: '#FDECC0' }],
  [{ dark: '#14532D', body: '#52B27C', light: '#C6F3D6' }, { dark: '#7F1D42', body: '#DB6A93', light: '#FBD0DF' }],
];
/** Which pair is on each rung: any order that does not repeat within a strand. */
const SEQUENCE = [0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0];

export interface StrandShape {
  width: number;
  height: number;
  /** Where the axis runs, from the left; the middle when left out. */
  axis?: number;
  radius: number;
  turns: number;
  rungs: number;
  /** Backbone thickness. */
  tube: number;
  /** Lean, in degrees. */
  lean?: number;
}

type Ctx = CanvasRenderingContext2D;
type Point = [x: number, y: number, z: number];

/** One lit tube: its dark edge, its body, and two passes of light towards the upper left. */
function tube(ctx: Ctx, points: Point[], width: number, tone: Tone, near: boolean) {
  const pass = (size: number, colour: string, shift: number, alpha: number) => {
    ctx.beginPath();
    points.forEach(([x, y], at) => (at ? ctx.lineTo(x - shift, y - shift) : ctx.moveTo(x - shift, y - shift)));
    ctx.lineWidth = size;
    ctx.strokeStyle = colour;
    ctx.globalAlpha = alpha;
    ctx.stroke();
  };
  // What it shades: the far side of the strand, or whatever hangs behind it.
  if (near) pass(width * 1.1, '#02060C', -width * 0.45, 0.22);
  pass(width, tone.dark, 0, 1);
  pass(width * 0.74, tone.body, width * 0.07, near ? 1 : 0.62);
  if (near) {
    pass(width * 0.36, tone.light, width * 0.15, 0.5);
    pass(width * 0.13, '#FFFFFF', width * 0.2, 0.85);
  } else {
    pass(width * 0.22, tone.light, width * 0.15, 0.22);
  }
  ctx.globalAlpha = 1;
}

function draw(ctx: Ctx, shape: StrandShape, angle: number) {
  const { width, height, radius, turns, rungs, tube: thick, lean = 0 } = shape;
  const axis = shape.axis ?? width / 2;
  const margin = radius * LOOK_DOWN + thick;
  const long = height - margin * 2;
  const place = (t: number, phase: number): Point => {
    const round = angle + phase + t * turns * TURN;
    const z = Math.sin(round);
    return [axis + Math.cos(round) * radius, margin + t * long + z * radius * LOOK_DOWN, z];
  };

  /** A backbone, cut where it crosses from one side of the axis to the other. */
  const runs = (phase: number) => {
    const steps = Math.ceil(turns * 36);
    const cut: { near: boolean; points: Point[] }[] = [];
    for (let step = 0; step <= steps; step += 1) {
      const point = place(step / steps, phase);
      const side = point[2] >= 0;
      const last = cut[cut.length - 1];
      if (last && last.near === side) last.points.push(point);
      else {
        // Shares its first point with the run before, so no gap shows.
        cut.push({ near: side, points: last ? [last.points[last.points.length - 1]!, point] : [point] });
      }
    }
    return cut;
  };
  const backbones = [
    ...runs(0).map((run) => ({ ...run, tone: AQUA })),
    ...runs(GROOVE).map((run) => ({ ...run, tone: CORAL })),
  ];

  const halves: { points: Point[]; tone: Tone; z: number }[] = [];
  for (let at = 0; at < rungs; at += 1) {
    const t = (at + 0.5) / rungs;
    const a = place(t, 0);
    const b = place(t, GROOVE);
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const pair = PAIRS[SEQUENCE[at % SEQUENCE.length]!]!;
    halves.push({ points: [a, mid], tone: pair[0], z: (a[2] + mid[2]) / 2 });
    halves.push({ points: [mid, b], tone: pair[1], z: (b[2] + mid[2]) / 2 });
  }
  halves.sort((one, other) => one.z - other.z);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.translate(axis, height / 2);
  ctx.rotate((lean * Math.PI) / 180);
  ctx.translate(-axis, -height / 2);
  for (const run of backbones) if (!run.near) tube(ctx, run.points, thick, run.tone, false);
  for (const half of halves) tube(ctx, half.points, thick * 0.56, half.tone, half.z >= 0);
  for (const run of backbones) if (run.near) tube(ctx, run.points, thick, run.tone, true);
  ctx.restore();
}

/* ---- one clock for every strand on screen ---------------------------------- */

/** Draws the strand where it is by now, and says whether it is still going. */
type Paint = (now: number) => boolean;
const turning = new Set<Paint>();
let waiting = false;
function tick(now: number) {
  for (const paint of turning) if (!paint(now)) turning.delete(paint);
  // Asleep between frames, rather than asked sixty times a second whether it is time.
  waiting = turning.size > 0;
  if (waiting) window.setTimeout(() => requestAnimationFrame(tick), FRAME_MS - 16);
}
function turn(paint: Paint) {
  turning.add(paint);
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(tick);
}

export function DnaStrand({ shape, phase = 0, still = false, sharpness = 2, className = '' }: {
  /** Kept by the caller outside its render, so the strand is not set up again each time. */
  shape: StrandShape;
  /** Where in its turn it starts, 0 to 1: a row of them should not turn as one. */
  phase?: number;
  still?: boolean;
  /** Pixels drawn per pixel shown, at most. Under 1 it comes out soft, as if out of focus. */
  sharpness?: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const sheet = canvas.current;
    const ctx = sheet?.getContext('2d');
    if (!sheet || !ctx) return undefined;
    const scale = Math.min(window.devicePixelRatio || 1, sharpness);
    sheet.width = Math.round(shape.width * scale);
    sheet.height = Math.round(shape.height * scale);
    // How far it had come, in milliseconds of turning, when it was last set off; and how far since.
    let before = 0, since = 0, setOff = 0;
    const show = () => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, shape.width, shape.height);
      draw(ctx, shape, ((before + since) / TURN_MS + phase) * TURN);
    };
    const paint = (now: number) => {
      setOff ||= now;
      const on = now - setOff, down = Math.min(1, Math.max(0, on - TURNS_FOR) / RUNS_DOWN);
      since = Math.min(on, TURNS_FOR) + RUNS_DOWN * (down - (down * down) / 2);
      show();
      return down < 1;
    };
    show();
    if (still || reduced || typeof IntersectionObserver === 'undefined') return undefined;
    const watch = new IntersectionObserver((entries) => {
      if (!entries[entries.length - 1]!.isIntersecting) {
        turning.delete(paint);
        return;
      }
      before += since;
      since = 0;
      setOff = 0;
      turn(paint);
    });
    watch.observe(sheet);
    return () => {
      watch.disconnect();
      turning.delete(paint);
    };
  }, [shape, phase, still, sharpness, reduced]);

  return (
    <canvas ref={canvas} className={`dstrand ${className}`.trim()} aria-hidden="true"
      style={{ width: shape.width, height: shape.height }} />
  );
}
