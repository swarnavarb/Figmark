import { LinearSRGBColorSpace, WebGLRenderer } from 'three';
import { loadModels } from './models';
import { buildWorld, type World } from './world';

/**
 * One sea for the whole page. Discover can have several of these rows, and a
 * phone gives a page only a few WebGL contexts, so there is a single renderer
 * that draws whichever row is on screen and copies the result into that row's
 * own two canvases: one behind its cards, one in front.
 *
 * Thirty frames a second, only while a row can be seen. A phone that cannot
 * keep up is asked for fewer pixels, twice, and then left with the still. A
 * sea that did not open, or was lost, is tried again on a later visit.
 */
interface Row {
  box: HTMLElement;
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  seen: boolean;
  /** Seconds into the story: each row starts it from the top when it is first seen. */
  clock: number;
  onDrawn: (ok: boolean) => void;
  drawn: boolean;
}

const FRAME_MS = 1000 / 30;
const SHARPNESS = [2, 1.5, 1.1];
const rows = new Set<Row>();
let renderer: WebGLRenderer | null = null;
let world: World | null = null;
let opening: Promise<void> | null = null;
/** Times the sea may fail to open, or be taken away by the browser, before the page keeps to the still. */
const TRIES = 3;
let level = 0, frame = 0, last = 0, slow = 0, dead = false, closing = 0, failed = 0;

function open(): Promise<void> {
  opening ??= loadModels(window.innerWidth > 520).then(async (models) => {
    const canvas = document.createElement('canvas');
    const mine = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' });
    renderer = mine;
    renderer.outputColorSpace = LinearSRGBColorSpace;      // the shaders finish the colour themselves
    renderer.setClearColor(0, 0);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      // Closing the sea ends its context too, which is no failure of the phone's.
      if (renderer === mine) lost();
    });
    const built = buildWorld(renderer, models);
    await built.ready();
    // Lost while it was being built: nothing left to draw with.
    if (renderer === mine) world = built;
    else built.dispose();
  }).catch((err: unknown) => {
    // Counted once, however many rows were waiting for it.
    lost();
    throw err;
  });
  return opening;
}

/** Back to the still for good: this phone cannot keep up. */
function giveUp() {
  dead = true;
  stop();
}

/** Back to the still for now: the next row to come on screen tries again. */
function lost() {
  failed += 1;
  if (failed >= TRIES) dead = true;
  stop();
}

function stop() {
  cancelAnimationFrame(frame);
  frame = 0;
  for (const row of rows) {
    row.drawn = false;
    row.onDrawn(false);
  }
  close();
}

function close() {
  const [oldWorld, old] = [world, renderer];
  world = null;
  renderer = null;
  opening = null;
  oldWorld?.dispose();
  old?.dispose();
  old?.forceContextLoss();
}

function paint(row: Row) {
  if (!world || !renderer) return;
  const width = row.box.clientWidth, height = row.box.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, SHARPNESS[level]!);
  world.frame(width, height, scale);
  const from = renderer.domElement;
  world.draw(row.clock, (sheet) => {
    const to = row[sheet];
    if (to.width !== from.width || to.height !== from.height) {
      to.width = from.width;
      to.height = from.height;
    }
    const ctx = to.getContext('2d');
    if (!ctx) return;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(from, 0, 0);
  });
  if (!row.drawn) {
    row.drawn = true;
    row.onDrawn(true);
  }
}

function tick(now: number) {
  frame = 0;
  const live = [...rows].filter((row) => row.seen);
  if (!live.length || dead || document.hidden) { last = 0; return; }
  frame = requestAnimationFrame(tick);
  const since = last ? now - last : FRAME_MS;
  if (since < FRAME_MS - 4) return;
  last = now;
  for (const row of live) {
    row.clock += Math.min(since, 100) / 1000;
    paint(row);
  }
  // Half as slow again as it should be, for a second and a half: ask for less.
  slow = since > FRAME_MS * 1.5 && since < 1000 ? slow + since : Math.max(0, slow - since * 2);
  if (slow > 1500) {
    slow = 0;
    if (level < SHARPNESS.length - 1) level += 1;
    else giveUp();
  }
}

const wake = () => { if (!frame && world && !dead) { last = 0; frame = requestAnimationFrame(tick); } };
document.addEventListener('visibilitychange', wake);

/** Puts the sea in a row. The answer takes it out again. */
export function enter(box: HTMLElement, back: HTMLCanvasElement, front: HTMLCanvasElement, onDrawn: (ok: boolean) => void): () => void {
  const row: Row = { box, back, front, seen: false, clock: 1, onDrawn, drawn: false };
  rows.add(row);
  window.clearTimeout(closing);
  if (dead) onDrawn(false);
  else void open().then(() => { if (rows.size) wake(); else close(); }).catch(() => undefined);
  const watch = new IntersectionObserver((entries) => {
    row.seen = entries[entries.length - 1]!.isIntersecting;
    if (row.seen) wake();
  });
  watch.observe(box);
  return () => {
    watch.disconnect();
    rows.delete(row);
    // Nobody left to draw for: give the memory back, unless they come straight back.
    if (!rows.size) closing = window.setTimeout(() => { if (!rows.size && world) close(); }, 8000);
  };
}

/** For design/ocean/still.mjs, which takes the still picture: draws one moment into two canvases. */
export async function drawStill(box: HTMLElement, back: HTMLCanvasElement, front: HTMLCanvasElement, clock: number): Promise<void> {
  await open();
  const row: Row = { box, back, front, seen: false, clock, onDrawn: () => undefined, drawn: true };
  paint(row);
}
