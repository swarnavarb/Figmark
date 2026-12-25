import {
  BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group,
  LatheGeometry, Matrix4, Euler, Mesh, MeshStandardMaterial, Path, PlaneGeometry, Quaternion, SRGBColorSpace, Shape, SphereGeometry,
  TorusGeometry, Vector2, Vector3, type BufferGeometry, type Material, type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The toys, boxes and furniture of the welcome tour, built from simple solids.
 *
 * One unit is 100 units of the page's 390 x 300 picture box, so a model here
 * and a label drawn over it in SVG share one ruler. Things that stand have
 * their origin at their feet.
 *
 * A model that never bends is merged into one mesh with its colours on the
 * vertices: a scene is then a few dozen draw calls, which is what keeps this
 * smooth on an ordinary phone.
 */

/* ── Time ── */
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** How far through a move that starts at `from` and lasts `dur` seconds: 0 to 1. */
export const at = (t: number, from: number, dur: number) => clamp((t - from) / dur);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (k: number) => k * k * (3 - 2 * k);
export const outCubic = (k: number) => 1 - (1 - k) ** 3;
export const outBack = (k: number) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
/** Falling under gravity, then two shrinking bounces. */
export function drop(k: number) {
  if (k < 0.5) return (k / 0.5) ** 2;
  if (k < 0.8) return 1 - 0.16 * (1 - ((k - 0.65) / 0.15) ** 2);
  return 1 - 0.035 * (1 - ((k - 0.9) / 0.1) ** 2);
}
/** Lands `thing` at height `y`, falling from `high` above, with the squash of a landing. */
export function land(thing: Object3D, t: number, from: number, y: number, high = 3.2, dur = 0.85, size = 1) {
  const k = at(t, from, dur);
  thing.visible = k > 0;
  thing.position.y = y + high * (1 - drop(k));
  const hit = Math.max(0, 1 - Math.abs(k - 0.52) / 0.1) * 0.14;
  thing.scale.set(size * (1 + hit * 0.7), size * (1 - hit), size * (1 + hit * 0.7));
}

/* ── Materials ── */
export function stuff(color: string, rough = 0.5, more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) {
  return new MeshStandardMaterial({ color, roughness: rough, ...more });
}
const painted = new Map<string, MeshStandardMaterial>();
/** Vertex-coloured, shared by every merged model of the same sheen. */
function paint(rough: number, metal = 0) {
  const key = `${rough}/${metal}`;
  let made = painted.get(key);
  if (!made) painted.set(key, (made = new MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal })));
  return made;
}

/* ── Solids ── */
export type Piece = BufferGeometry;
type V3 = [number, number, number];
/** A solid, coloured and put in its place, ready to merge. */
export function bit(geometry: BufferGeometry, color: string, pos: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]): Piece {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute('uv');
  flat.applyMatrix4(new Matrix4().compose(new Vector3(...pos), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...size)));
  const { r, g, b } = new Color(color);
  const count = flat.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) colors.set([r, g, b], i * 3);
  flat.setAttribute('color', new BufferAttribute(colors, 3));
  return flat;
}
export const box = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const ball = (r: number) => new SphereGeometry(r, 28, 20);
export const rod = (r1: number, r2: number, h: number, seg = 32) => new CylinderGeometry(r1, r2, h, seg);
export const pill = (r: number, len: number) => new CapsuleGeometry(r, len, 8, 18);
export const ring = (r: number, tube: number) => new TorusGeometry(r, tube, 12, 40);

export function solid(geometry: BufferGeometry, material: Material, pos: V3 = [0, 0, 0]) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...pos);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
export function fuse(pieces: Piece[], rough = 0.42, metal = 0) {
  return solid(mergeGeometries(pieces)!, paint(rough, metal));
}
export function group(...things: Object3D[]) {
  const made = new Group();
  if (things.length > 0) made.add(...things);
  return made;
}

/* ── Drawn surfaces ── */
type Draw = (pen: CanvasRenderingContext2D, w: number, h: number) => void;
export function drawn(w: number, h: number, draw: Draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d')!;
  draw(pen, w, h);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return Object.assign(texture, { redraw: (next: Draw) => { next(pen, w, h); texture.needsUpdate = true; } });
}
export function panel(pen: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  pen.fillStyle = fill;
  pen.beginPath();
  pen.roundRect(x, y, w, h, r);
  pen.fill();
}
export const DISPLAY = "'Bricolage Grotesque', Archivo, sans-serif";
export const BODY = 'Archivo, sans-serif';
export function face(w: number, h: number, texture: CanvasTexture, rough = 0.6, more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) {
  return new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: texture, roughness: rough, ...more }));
}

/* ── The figure ── */
export interface Paintwork { body: string; dark: string; limb: string; heart: string; eye: string; visor: string }
export const RED: Paintwork = { body: '#FF4B3E', dark: '#D62F2F', limb: '#FFF1DE', heart: '#FFC229', eye: '#6FF6EC', visor: '#1C1438' };
export const GOLD: Paintwork = { body: '#FFB400', dark: '#E07B00', limb: '#FFDF8A', heart: '#FF4B3E', eye: '#FFFFFF', visor: '#3A1230' };
const botHead = (p: Paintwork) => [
  bit(box(0.42, 0.32, 0.36, 0.14), p.limb, [0, 0.16, 0]),
  bit(box(0.33, 0.15, 0.06, 0.03), p.visor, [0, 0.17, 0.17]),
  bit(ball(0.034), p.eye, [-0.075, 0.175, 0.197], [0, 0, 0], [1, 1, 0.5]), bit(ball(0.034), p.eye, [0.075, 0.175, 0.197], [0, 0, 0], [1, 1, 0.5]),
  bit(rod(0.017, 0.017, 0.12), p.dark, [0, 0.37, 0]), bit(ball(0.042), p.heart, [0, 0.45, 0]),
  bit(rod(0.06, 0.06, 0.05), p.body, [-0.22, 0.16, 0], [0, 0, Math.PI / 2]), bit(rod(0.06, 0.06, 0.05), p.body, [0.22, 0.16, 0], [0, 0, Math.PI / 2]),
];
const botArm = (p: Paintwork) => [
  bit(ball(0.085), p.dark, [0, 0, 0]), bit(pill(0.068, 0.16), p.limb, [0, -0.14, 0]),
  bit(ring(0.062, 0.018), p.heart, [0, -0.23, 0], [Math.PI / 2, 0, 0]), bit(ball(0.085), p.body, [0, -0.31, 0]),
];
const botBody = (p: Paintwork) => [
  bit(box(0.48, 0.4, 0.34, 0.11), p.body, [0, 0.58, 0]),
  bit(box(0.36, 0.1, 0.3, 0.04), p.dark, [0, 0.37, 0]),
  bit(rod(0.09, 0.09, 0.05), p.limb, [0, 0.6, 0.165], [Math.PI / 2, 0, 0]), bit(ball(0.066), p.heart, [0, 0.6, 0.18], [0, 0, 0], [1, 1, 0.5]),
  bit(box(0.1, 0.028, 0.03, 0.01), p.dark, [-0.13, 0.46, 0.165]), bit(box(0.1, 0.028, 0.03, 0.01), p.dark, [0.13, 0.46, 0.165]),
  bit(pill(0.078, 0.16), p.limb, [-0.115, 0.22, 0]), bit(pill(0.078, 0.16), p.limb, [0.115, 0.22, 0]),
  bit(box(0.2, 0.11, 0.29, 0.05), p.body, [-0.12, 0.055, 0.03]), bit(box(0.2, 0.11, 0.29, 0.05), p.body, [0.12, 0.055, 0.03]),
  bit(rod(0.07, 0.07, 0.05), p.dark, [0, 0.79, 0]),
];
/** 1.25 tall. Its head and arms move. */
export function makeBot(p: Paintwork = RED) {
  const body = fuse(botBody(p), 0.3);
  const head = fuse(botHead(p), 0.3);
  const left = fuse(botArm(p), 0.3);
  const right = fuse(botArm(p), 0.3);
  head.position.y = 0.8;
  left.position.set(-0.32, 0.7, 0);
  right.position.set(0.32, 0.7, 0);
  left.rotation.z = -0.12;
  right.rotation.z = 0.12;
  return Object.assign(group(body, head, left, right), { head, left, right });
}
/** The same figure as one still piece, for a crowd of them. */
export function botGeometry(p: Paintwork) {
  const lift = (pieces: Piece[], x: number, y: number) => pieces.map((piece) => piece.translate(x, y, 0));
  return mergeGeometries([...botBody(p), ...lift(botHead(p), 0, 0.8), ...lift(botArm(p), -0.33, 0.7), ...lift(botArm(p), 0.33, 0.7)])!;
}

/* ── What else people collect ── */
export function makeSneaker(main = '#7C4DFF', trim = '#FFC229') {
  const side = new Shape();
  side.moveTo(-0.44, 0.06);
  side.bezierCurveTo(-0.49, 0.2, -0.46, 0.36, -0.42, 0.45);
  side.bezierCurveTo(-0.32, 0.4, -0.22, 0.4, -0.12, 0.47);
  side.bezierCurveTo(0, 0.34, 0.12, 0.27, 0.28, 0.23);
  side.bezierCurveTo(0.42, 0.2, 0.47, 0.14, 0.45, 0.06);
  side.closePath();
  const bevel = { bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.07, bevelSegments: 5, curveSegments: 18 };
  const upper = new ExtrudeGeometry(side, { depth: 0.16, ...bevel });
  const swoop = new Shape();
  swoop.moveTo(-0.3, 0.13);
  swoop.bezierCurveTo(-0.1, 0.1, 0.05, 0.2, 0.14, 0.3);
  swoop.bezierCurveTo(-0.02, 0.24, -0.14, 0.2, -0.3, 0.24);
  swoop.closePath();
  const flash = new ExtrudeGeometry(swoop, { depth: 0.01, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 });
  const laces = [0, 1, 2, 3].map((n) => bit(pill(0.018, 0.13), '#FFFFFF', [-0.03 + n * 0.075, 0.43 - n * 0.052, 0], [Math.PI / 2, 0.15, 0]));
  return fuse([
    bit(upper, main, [0, 0.05, -0.08]), bit(flash, trim, [0, 0.05, 0.152]), bit(flash.clone(), trim, [0, 0.05, -0.165]),
    bit(box(1.03, 0.12, 0.34, 0.06), '#FFFFFF', [0.005, 0.06, 0]), bit(box(1.0, 0.035, 0.345, 0.017), trim, [0.005, 0.018, 0]),
    bit(box(0.1, 0.12, 0.2, 0.04), trim, [-0.47, 0.38, 0]), ...laces,
  ], 0.55);
}
export function star(pen: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  pen.fillStyle = fill;
  pen.beginPath();
  for (let n = 0; n < 10; n += 1) {
    const reach = n % 2 ? r * 0.46 : r;
    const angle = -Math.PI / 2 + (n * Math.PI) / 5;
    pen.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  pen.closePath();
  pen.fill();
}
/** A graded trading card in its clear case. */
export function makeCard() {
  const art = drawn(256, 360, (pen, w, h) => {
    panel(pen, 0, 0, w, h, 0, '#FFC229');
    const glow = pen.createLinearGradient(0, 0, w, h);
    glow.addColorStop(0, '#FF4B6E'); glow.addColorStop(1, '#7C2BE8');
    pen.fillStyle = glow; pen.fillRect(18, 18, w - 36, 226);
    pen.fillStyle = 'rgba(255,255,255,.16)';
    for (let n = 0; n < 7; n += 1) { pen.save(); pen.translate(w / 2, 130); pen.rotate((n * Math.PI) / 3.5); pen.fillRect(-9, 0, 18, 220); pen.restore(); }
    pen.fillStyle = '#FFC229'; pen.fillRect(0, 244, w, h);
    star(pen, w / 2, 132, 78, '#FFF6DF');
    panel(pen, 18, 262, w - 36, 34, 8, '#FFFFFF'); panel(pen, 18, 306, 130, 16, 8, '#E08A00'); panel(pen, 18, 330, 90, 12, 6, '#E08A00');
  });
  const picture = face(0.5, 0.7, art, 0.25);
  picture.position.set(0, 0.45, 0.031);
  const label = solid(box(0.5, 0.1, 0.03, 0.01), stuff('#E32636', 0.4), [0, 0.88, 0.02]);
  const shell = solid(box(0.62, 0.98, 0.1, 0.04), stuff('#EAF6FF', 0.05, { transparent: true, opacity: 0.32 }), [0, 0.49, 0]);
  shell.castShadow = false;
  const back = solid(box(0.52, 0.86, 0.03, 0.01), stuff('#F5EFFF', 0.6), [0, 0.49, 0]);
  return group(back, picture, label, shell);
}
export const paintCity: Draw = (pen, w, h) => {
  const sky = pen.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#3A2A9B'); sky.addColorStop(0.5, '#FF5D8F'); sky.addColorStop(0.75, '#FFC46B');
  pen.fillStyle = sky; pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#FFF1C9'; pen.beginPath(); pen.arc(w * 0.62, h * 0.42, w * 0.15, 0, 7); pen.fill();
  const rows: Array<[string, number, number]> = [['#A8478F', 0.56, 5], ['#5B2A86', 0.66, 4], ['#2A1650', 0.77, 3]];
  rows.forEach(([ink, top, wide], row) => {
    pen.fillStyle = ink;
    for (let n = 0; n < wide + 2; n += 1) {
      const bw = w / wide;
      const lift = ((n * 37 + row * 53) % 23) / 100;
      pen.fillRect(n * bw - bw * 0.3, h * (top - lift), bw * 0.86, h);
    }
    pen.fillStyle = '#FFD98A';
    for (let n = 0; n < 16 && row > 0; n += 1) pen.fillRect(((n * 61 + row * 29) % 97) / 100 * w, h * (top + 0.05 + ((n * 17) % 19) / 100), w * 0.018, h * 0.02);
  });
  pen.strokeStyle = 'rgba(255,255,255,.35)'; pen.lineWidth = w * 0.006;
  for (let n = 0; n < 46; n += 1) { const x = ((n * 71) % 100) / 100 * w; const y = ((n * 43) % 100) / 100 * h; pen.beginPath(); pen.moveTo(x, y); pen.lineTo(x - w * 0.02, y + h * 0.05); pen.stroke(); }
};
export function makeFrame(w = 0.8, h = 0.98, art = drawn(320, 400, paintCity)) {
  const picture = face(w - 0.2, h - 0.2, art, 0.55);
  picture.position.set(0, h / 2, 0.032);
  return group(fuse([
    bit(box(w, 0.07, 0.07, 0.015), '#F3E3C6', [0, 0.035, 0]), bit(box(w, 0.07, 0.07, 0.015), '#F3E3C6', [0, h - 0.035, 0]),
    bit(box(0.07, h, 0.07, 0.015), '#F3E3C6', [-w / 2 + 0.035, h / 2, 0]), bit(box(0.07, h, 0.07, 0.015), '#F3E3C6', [w / 2 - 0.035, h / 2, 0]),
    bit(new BoxGeometry(w - 0.06, h - 0.06, 0.02), '#FFFFFF', [0, h / 2, 0.012]),
  ], 0.6), picture);
}
/** A round vinyl bird. */
export function makeBird() {
  const outline = [[0, 0], [0.2, 0], [0.27, 0.05], [0.29, 0.2], [0.26, 0.38], [0.18, 0.52], [0.08, 0.59], [0, 0.6]].map(([x, y]) => new Vector2(x, y));
  return fuse([
    bit(new LatheGeometry(outline, 36), '#6FD3EE'), bit(ball(0.2), '#F7FDFF', [0, 0.2, 0.12], [0, 0, 0], [0.95, 1, 0.9]),
    bit(ball(0.026), '#1C1438', [-0.085, 0.42, 0.215]), bit(ball(0.026), '#1C1438', [0.085, 0.42, 0.215]),
    bit(new CylinderGeometry(0, 0.045, 0.1, 16), '#FF9F1C', [0, 0.365, 0.265], [Math.PI / 2, 0, 0]),
    bit(ball(0.1), '#46B4D8', [-0.28, 0.24, 0], [0, 0, -0.25], [0.45, 1.5, 0.9]), bit(ball(0.1), '#46B4D8', [0.28, 0.24, 0], [0, 0, 0.25], [0.45, 1.5, 0.9]),
    bit(ball(0.06), '#FF9F1C', [-0.1, 0.015, 0.2], [0, 0, 0], [1, 0.4, 1.3]), bit(ball(0.06), '#FF9F1C', [0.1, 0.015, 0.2], [0, 0, 0], [1, 0.4, 1.3]),
  ], 0.25);
}
export function makeBooks() {
  const books: Array<[number, number, string]> = [[0.14, 0.78, '#F2A93B'], [0.11, 0.88, '#E4482E'], [0.17, 0.7, '#12998F'], [0.12, 0.82, '#F6EBD8']];
  let x = 0;
  return fuse(books.flatMap(([w, h, ink], n) => {
    const mid = x + w / 2;
    x += w + 0.012;
    const lean = n === 3 ? -0.1 : 0;
    return [
      bit(box(w, h, 0.56, 0.018), ink, [mid + (n === 3 ? 0.05 : 0), h / 2, 0], [0, 0, lean]),
      ...(n === 3 ? [] : [bit(new BoxGeometry(w + 0.002, 0.05, 0.3), n % 2 ? '#FFD98A' : '#FFFFFF', [mid, h - 0.16, 0.132])]),
    ];
  }), 0.7);
}
export function makePlant() {
  const pot = [[0, 0], [0.17, 0], [0.22, 0.32], [0.245, 0.32], [0.245, 0.38], [0.2, 0.38], [0.18, 0.33], [0, 0.33]].map(([x, y]) => new Vector2(x, y));
  const leaves = Array.from({ length: 11 }, (_, n) => {
    const turn = n * 2.4;
    const lean = 0.25 + (n % 4) * 0.2;
    const long = 0.3 + ((n * 7) % 5) * 0.03;
    const spin = new Matrix4().makeRotationFromEuler(new Euler(0, turn, lean, 'YXZ'));
    const tip = new Vector3(0, long, 0).applyMatrix4(spin);
    const leaf = bit(ball(0.1), n % 3 ? '#22A06B' : '#4CC38A', [0, 0, 0], [0, 0, 0], [0.75, long * 6, 0.16]);
    leaf.applyMatrix4(spin);
    return leaf.translate(tip.x * 0.75, 0.34 + tip.y * 0.6, tip.z * 0.75);
  });
  return fuse([bit(new LatheGeometry(pot, 32), '#FFF1DC'), bit(rod(0.185, 0.185, 0.02), '#4B2E1E', [0, 0.335, 0]), ...leaves], 0.55);
}

/* ── Boxes ── */
const CARD = '#CF9A5F';
function board() {
  return drawn(256, 256, (pen, w, h) => {
    pen.fillStyle = CARD; pen.fillRect(0, 0, w, h);
    for (let n = 0; n < 900; n += 1) {
      pen.fillStyle = n % 2 ? 'rgba(90,50,15,.07)' : 'rgba(255,235,200,.09)';
      pen.fillRect(((n * 733) % 997) / 997 * w, ((n * 389) % 991) / 991 * h, 2 + (n % 9) * 3, 1);
    }
  });
}
let cardboard: MeshStandardMaterial | null = null;
export const kraft = () => (cardboard ??= new MeshStandardMaterial({ map: board(), roughness: 0.88, side: DoubleSide }));
/** An open-topped carton. Its four flaps hinge; `flaps(0)` is shut, `flaps(1)` wide open. */
export function makeCarton(w: number, h: number, d: number, label = '') {
  const skin = 0.03;
  const wall = kraft();
  const made = group(
    solid(new BoxGeometry(w, skin, d), wall, [0, skin / 2, 0]),
    solid(new BoxGeometry(w, h, skin), wall, [0, h / 2, d / 2]), solid(new BoxGeometry(w, h, skin), wall, [0, h / 2, -d / 2]),
    solid(new BoxGeometry(skin, h, d), wall, [-w / 2, h / 2, 0]), solid(new BoxGeometry(skin, h, d), wall, [w / 2, h / 2, 0]),
  );
  const hinge = (x: number, z: number, fw: number, fd: number, ox: number, oz: number) => {
    const arm = group(solid(new BoxGeometry(fw, skin * 0.7, fd), wall, [ox, 0, oz]));
    arm.position.set(x, h, z);
    made.add(arm);
    return arm;
  };
  const front = hinge(0, d / 2, w, d / 2, 0, -d / 4);
  const back = hinge(0, -d / 2, w, d / 2, 0, d / 4);
  const left = hinge(-w / 2, 0, w / 2.4, d * 0.98, w / 4.8, 0);
  const right = hinge(w / 2, 0, w / 2.4, d * 0.98, -w / 4.8, 0);
  if (label) {
    const slip = face(w * 0.5, h * 0.42, drawn(320, 180, (pen, lw, lh) => {
      panel(pen, 0, 0, lw, lh, 10, '#FFFFFF');
      pen.fillStyle = '#1C1438'; pen.font = `700 46px ${DISPLAY}`; pen.fillText(label, 22, 62);
      for (let n = 0; n < 34; n += 1) pen.fillRect(22 + n * 8, 90, 2 + ((n * 5) % 4) * 1.4, 66);
    }), 0.7);
    slip.position.set(0, h * 0.48, d / 2 + skin / 2 + 0.004);
    made.add(slip);
  }
  const flaps = (k: number) => {
    front.rotation.x = mix(0, 2.25, k); back.rotation.x = mix(0, -2.1, k);
    left.rotation.z = mix(0, 2.2, k); right.rotation.z = mix(0, -2.2, k);
  };
  flaps(0);
  return Object.assign(made, { flaps });
}

/* ── The verified badge ── */
export function makeTick(r = 0.6) {
  const edge = new Shape();
  const lobes = 10;
  for (let n = 0; n <= 200; n += 1) {
    const angle = (n / 200) * Math.PI * 2;
    const reach = r * (0.93 + 0.07 * Math.cos(angle * lobes));
    if (n === 0) edge.moveTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    else edge.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  const coin = new ExtrudeGeometry(edge, { depth: r * 0.16, bevelEnabled: true, bevelSize: r * 0.05, bevelThickness: r * 0.06, bevelSegments: 5 });
  const s = r * 0.1;
  const check = (z: number, flip: number) => [
    bit(pill(s, r * 0.3), '#FFFFFF', [flip * -r * 0.21, -r * 0.12, z], [0, 0, flip * Math.PI / 4]),
    bit(pill(s, r * 0.66), '#FFFFFF', [flip * r * 0.13, r * 0.01, z], [0, 0, flip * -Math.PI / 4.6]),
  ];
  return fuse([bit(coin, '#1597F2', [0, 0, -r * 0.08]), ...check(r * 0.16, 1), ...check(-r * 0.16, -1)], 0.22);
}

/* ── A phone whose screen is a drawing ── */
export function makePhone(w: number, h: number, screen: CanvasTexture) {
  const glass = new Mesh(new PlaneGeometry(w - 0.09, h - 0.09), new MeshStandardMaterial({ map: screen, roughness: 0.35, emissive: '#FFFFFF', emissiveMap: screen, emissiveIntensity: 0.35 }));
  glass.position.z = 0.053;
  return group(fuse([
    bit(box(w, h, 0.1, 0.05), '#1A1430'), bit(box(0.015, 0.3, 0.05, 0.006), '#5B5478', [w / 2 + 0.004, h * 0.18, 0]),
  ], 0.25, 0.3), glass);
}
/** Only the frame of a phone: what is behind it shows through, as a camera does. */
export function makeFinder(w: number, h: number) {
  const outer = new Shape();
  const soft = (target: Shape | Path, hw: number, hh: number, r: number) => {
    target.moveTo(-hw + r, -hh); target.lineTo(hw - r, -hh); target.quadraticCurveTo(hw, -hh, hw, -hh + r);
    target.lineTo(hw, hh - r); target.quadraticCurveTo(hw, hh, hw - r, hh); target.lineTo(-hw + r, hh);
    target.quadraticCurveTo(-hw, hh, -hw, hh - r); target.lineTo(-hw, -hh + r); target.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  };
  soft(outer, w / 2, h / 2, 0.2);
  const hole = new Path();
  soft(hole, w / 2 - 0.07, h / 2 - 0.07, 0.14);
  outer.holes.push(hole);
  const frame = new ExtrudeGeometry(outer, { depth: 0.07, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 3, curveSegments: 14 });
  return fuse([bit(frame, '#1A1430'), bit(box(0.3, 0.05, 0.03, 0.02), '#1A1430', [0, h / 2 - 0.13, 0.05])], 0.25, 0.3);
}

export function makePlane() {
  const nose = [[0, 0.62], [0.05, 0.6], [0.095, 0.52], [0.115, 0.4], [0.115, -0.3], [0.08, -0.52], [0.03, -0.64], [0, -0.65]].reverse().map(([x, y]) => new Vector2(x, y));
  const wing = new Shape();
  wing.moveTo(0.02, 0.16); wing.lineTo(0.62, -0.14); wing.lineTo(0.62, -0.24); wing.lineTo(0.02, -0.1); wing.closePath();
  const tail = new Shape();
  tail.moveTo(0, -0.4); tail.lineTo(0.24, -0.58); tail.lineTo(0.24, -0.66); tail.lineTo(0, -0.58); tail.closePath();
  const slab = { depth: 0.022, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 };
  const w = () => new ExtrudeGeometry(wing, slab);
  const f = () => new ExtrudeGeometry(tail, slab);
  // Built nose up along y, then laid down to fly along +x with its belly to -y.
  const pieces = [
    bit(new LatheGeometry(nose, 28), '#FFFFFF'),
    bit(w(), '#E6E9F5', [0, 0, -0.03]), bit(w(), '#E6E9F5', [0, 0, -0.008], [0, Math.PI, 0]),
    bit(f(), '#7C4DFF', [0, 0, 0.01]), bit(f(), '#7C4DFF', [0, 0, 0.03], [0, Math.PI, 0]), bit(f(), '#7C4DFF', [0.012, 0, 0.05], [0, -Math.PI / 2, 0]),
    bit(pill(0.045, 0.12), '#7C4DFF', [0.27, 0.04, -0.07]), bit(pill(0.045, 0.12), '#7C4DFF', [-0.27, 0.04, -0.07]),
    ...Array.from({ length: 7 }, (_, n) => [-1, 1].map((s) => bit(ball(0.014), '#2B6CB0', [s * 0.108, 0.3 - n * 0.09, 0.035]))).flat(),
    bit(ball(0.07), '#2B6CB0', [0, 0.49, 0.045], [0, 0, 0], [0.9, 0.8, 0.8]),
  ];
  const mesh = fuse(pieces, 0.3);
  // nose +y -> +x, top +z -> +y
  mesh.geometry.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 0, -1).negate(), new Vector3(1, 0, 0), new Vector3(0, 1, 0)));
  return mesh;
}
/** A handful of paper confetti, thrown from one spot. */
export function makeConfetti(count: number, power = 3.4) {
  const inks = ['#FF4B3E', '#FFC229', '#4CC38A', '#6FD3EE', '#FF8FB8', '#FFFFFF'].map((ink) => stuff(ink, 0.6, { side: DoubleSide }));
  const slip = new PlaneGeometry(0.07, 0.045);
  const bits = Array.from({ length: count }, (_, n) => {
    const mesh = new Mesh(slip, inks[n % inks.length]);
    const turn = n * 2.399;
    const push = power * (0.55 + ((n * 37) % 45) / 100);
    return { mesh, vx: Math.cos(turn) * push * 0.42, vz: Math.sin(turn) * push * 0.25, vy: push, spin: 3 + (n % 7) };
  });
  const cloud = group(...bits.map((one) => one.mesh));
  /** `s` seconds after the throw; `floor` is where it comes to rest. */
  const fly = (s: number, floor: number) => {
    cloud.visible = s > 0;
    for (const { mesh, vx, vy, vz, spin } of bits) {
      // Paper: quick to slow down, slow to fall.
      const slowed = (1 - Math.exp(-1.6 * s)) / 1.6;
      const y = vy * slowed - 0.62 * s * s * (s < 1 ? s : 1);
      const down = y <= floor;
      mesh.position.set(vx * slowed + (down ? 0 : Math.sin(s * spin * 0.7) * 0.05), Math.max(y, floor + 0.004), vz * slowed);
      if (down) mesh.rotation.set(-Math.PI / 2, 0, spin); else mesh.rotation.set(s * spin, s * spin * 0.6, spin);
    }
  };
  fly(0, 0);
  return Object.assign(cloud, { fly });
}
export function forget() {
  painted.forEach((made) => made.dispose());
  painted.clear();
  cardboard?.map?.dispose();
  cardboard?.dispose();
  cardboard = null;
}
