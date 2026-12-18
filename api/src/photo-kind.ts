import type { RegionBox } from '../../shared/models.js';
import { shrinkPixels } from '../../shared/photo-things.js';
import type { Raw } from './storage/compress.js';

/**
 * Photographed or drawn: told from the pixels alone, with no outside AI.
 *
 * Product DNA follows the things in a photo to their products. A share card
 * ("I finished 1st on the leaderboard"), a screenshot, a badge or a poster of
 * words has no product in it - only letters, a drawn medal and flat colour -
 * and the shape finder will happily number each of them as a "thing". So
 * before anything is looked for, the picture is read for what kind it is.
 *
 * What a camera leaves and a drawing does not is texture. Cut the picture
 * into small blocks: a block of a photo holds many slightly different
 * colours (light, grain, surface), a drawn block holds one flat colour, a
 * smooth gradient, or two-tone text. The picture is first averaged down hard
 * - which wipes out JPEG noise, so a share card re-sent at low quality does
 * not start to look like a photo - and stretched to its full range of light,
 * so a dark photo's texture still counts. The share of rich blocks stays high
 * for any photo, and for a collage of photos laid out on a flat canvas.
 *
 * Tuned on the scan fixtures (shelves, boxed, in hand, collages) against
 * share cards, screenshots and drawn medals, each also re-sent small at JPEG
 * quality 50, large at 92, darkened and blurred: no drawing has more than
 * 8% rich blocks, no photo fewer than 18%. Between 9% and 13% it is `unsure`.
 */
export type PictureKind = 'photo' | 'graphic' | 'unsure';

export interface PictureReading {
  kind: PictureKind;
  /** A few words on why, for staff. */
  why: string;
  /** Share of the picture's blocks with photo-like texture, 0 to 1. */
  rich: number;
  /** The box round the photographed part of the picture, when there is one. */
  subject: RegionBox | null;
  /** Whether a box of the picture is mostly photographed rather than drawn. */
  photographic: (box: RegionBox) => boolean;
}

/** For telling the kind: averaged down this far, in blocks this wide, colours to 4 bits a channel. */
const KIND_EDGE = 64;
const KIND_BLOCK = 6;
const KIND_COLOURS = 20;
/** For telling a thing from a drawn shape: finer, so a small thing has blocks of its own. */
const THING_EDGE = 128;
const THING_BLOCK = 8;
const THING_COLOURS = 16;
/** A thing's box must be at least this much photo-like texture to be a thing. */
const THING_RICH = 0.25;

const PHOTO_RICH = 0.13;
const GRAPHIC_RICH = 0.09;

/** Stretch the picture's light so its darkest and brightest 2% sit at the ends: a dark photo reads like a bright one. */
function stretched(data: Uint8ClampedArray): Uint8ClampedArray {
  const hist = new Uint32Array(256);
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) hist[Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)]! += 1;
  let lo = 0; let hi = 255; let seen = 0;
  for (; lo < 255; lo += 1) { seen += hist[lo]!; if (seen > n * 0.02) break; }
  seen = 0;
  for (; hi > 0; hi -= 1) { seen += hist[hi]!; if (seen > n * 0.02) break; }
  // A nearly flat picture is not blown up into noise.
  const gain = 255 / Math.max(24, hi - lo);
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = (data[i]! - lo) * gain; out[i + 1] = (data[i + 1]! - lo) * gain; out[i + 2] = (data[i + 2]! - lo) * gain; out[i + 3] = 255;
  }
  return out;
}

/** Distinct colours per block, row by row. */
function blockColours(raw: Raw, edge: number, block: number): { counts: Uint16Array; cols: number; rows: number } {
  const small = shrinkPixels(raw.data, raw.width, raw.height, edge);
  const data = stretched(small.data);
  const w = small.width; const h = small.height;
  const cols = Math.max(1, Math.floor(w / block));
  const rows = Math.max(1, Math.floor(h / block));
  const counts = new Uint16Array(cols * rows);
  const seen = new Set<number>();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      seen.clear();
      for (let y = row * block; y < Math.min(h, (row + 1) * block); y += 1) {
        for (let x = col * block; x < Math.min(w, (col + 1) * block); x += 1) {
          const i = (y * w + x) * 4;
          seen.add(((data[i]! >> 4) << 8) | ((data[i + 1]! >> 4) << 4) | (data[i + 2]! >> 4));
        }
      }
      counts[row * cols + col] = seen.size;
    }
  }
  return { counts, cols, rows };
}

export function readPicture(raw: Raw): PictureReading {
  const kindGrid = blockColours(raw, KIND_EDGE, KIND_BLOCK);
  let richCount = 0;
  let x0 = kindGrid.cols; let y0 = kindGrid.rows; let x1 = -1; let y1 = -1;
  kindGrid.counts.forEach((count, at) => {
    if (count < KIND_COLOURS) return;
    richCount += 1;
    const col = at % kindGrid.cols; const row = Math.floor(at / kindGrid.cols);
    x0 = Math.min(x0, col); y0 = Math.min(y0, row); x1 = Math.max(x1, col); y1 = Math.max(y1, row);
  });
  const rich = richCount / kindGrid.counts.length;

  let kind: PictureKind;
  let why: string;
  if (rich >= PHOTO_RICH) {
    kind = 'photo'; why = '';
  } else if (rich <= GRAPHIC_RICH) {
    kind = 'graphic'; why = 'Drawn picture, not a photo: flat colour, text or a share card';
  } else {
    kind = 'unsure'; why = 'Could not tell whether this is a photo or a drawn picture';
  }

  // Where the photographed part of the picture is: what a thing is looked for in when nothing else stands out.
  const subject: RegionBox | null = x1 < 0 ? null : [
    x0 / kindGrid.cols, y0 / kindGrid.rows, (x1 - x0 + 1) / kindGrid.cols, (y1 - y0 + 1) / kindGrid.rows,
  ];

  const thingGrid = blockColours(raw, THING_EDGE, THING_BLOCK);
  const photographic = (box: RegionBox) => {
    const { counts, cols, rows } = thingGrid;
    const c0 = Math.max(0, Math.floor(box[0] * cols)); const c1 = Math.min(cols, Math.ceil((box[0] + box[2]) * cols));
    const r0 = Math.max(0, Math.floor(box[1] * rows)); const r1 = Math.min(rows, Math.ceil((box[1] + box[3]) * rows));
    let all = 0; let textured = 0;
    for (let row = r0; row < r1; row += 1) {
      for (let col = c0; col < c1; col += 1) {
        all += 1;
        if (counts[row * cols + col]! >= THING_COLOURS) textured += 1;
      }
    }
    return all > 0 && textured / all >= THING_RICH;
  };

  return { kind, why, rich, subject, photographic };
}

/** Sharpness is read this wide, in blocks this wide; blocks this sharp next to the sharpest are in focus. */
const SHARP_EDGE = 192;
const SHARP_BLOCK = 8;
const SHARP_SHARE = 0.45;

/**
 * Where the camera focused: the box round the sharpest patch of the photo.
 * What is for sale is what the photo was taken of - a figure held up to the
 * camera, with the room behind thrown soft - even when nothing about its
 * colour sets it off from what is around it. Null when the focus runs to the
 * photo's edges (a shelf, a flat lay: the shapes find those) or covers most
 * of it, or is too small to be a thing.
 */
export function sharpSubject(raw: Raw): RegionBox | null {
  const small = shrinkPixels(raw.data, raw.width, raw.height, SHARP_EDGE);
  const W = small.width; const H = small.height;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < gray.length; i += 1) gray[i] = 0.299 * small.data[i * 4]! + 0.587 * small.data[i * 4 + 1]! + 0.114 * small.data[i * 4 + 2]!;
  const cols = Math.floor(W / SHARP_BLOCK); const rows = Math.floor(H / SHARP_BLOCK);
  if (cols < 4 || rows < 4) return null;
  const sharp = new Float32Array(cols * rows);
  const values: number[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      values.length = 0;
      for (let y = Math.max(1, row * SHARP_BLOCK); y < Math.min(H - 1, (row + 1) * SHARP_BLOCK); y += 1) {
        for (let x = Math.max(1, col * SHARP_BLOCK); x < Math.min(W - 1, (col + 1) * SHARP_BLOCK); x += 1) {
          const i = y * W + x;
          values.push(Math.abs(4 * gray[i]! - gray[i - 1]! - gray[i + 1]! - gray[i - W]! - gray[i + W]!));
        }
      }
      values.sort((a, b) => a - b);
      // The block's sharpest tenth: a sharp edge on a plain surface still counts.
      sharp[row * cols + col] = values.length > 0 ? values[Math.floor(values.length * 0.9)]! : 0;
    }
  }
  let max = 0;
  for (const value of sharp) max = Math.max(max, value);
  if (max <= 0) return null;
  // The sharp blocks, joined into patches; the patch with the most sharpness in it is where the camera focused.
  const seen = new Uint8Array(sharp.length);
  let best: { sum: number; x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let start = 0; start < sharp.length; start += 1) {
    if (seen[start] || sharp[start]! < SHARP_SHARE * max) continue;
    const queue = [start]; seen[start] = 1;
    let sum = 0; let x0 = cols; let y0 = rows; let x1 = 0; let y1 = 0;
    while (queue.length > 0) {
      const at = queue.pop()!;
      const col = at % cols; const row = Math.floor(at / cols);
      sum += sharp[at]!;
      x0 = Math.min(x0, col); x1 = Math.max(x1, col); y0 = Math.min(y0, row); y1 = Math.max(y1, row);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const c = col + dx; const r = row + dy;
          if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
          const next = r * cols + c;
          if (!seen[next] && sharp[next]! >= SHARP_SHARE * max) { seen[next] = 1; queue.push(next); }
        }
      }
    }
    if (!best || sum > best.sum) best = { sum, x0, y0, x1, y1 };
  }
  if (!best) return null;
  if (best.x0 === 0 || best.y0 === 0 || best.x1 === cols - 1 || best.y1 === rows - 1) return null;
  const box: RegionBox = [best.x0 / cols, best.y0 / rows, (best.x1 - best.x0 + 1) / cols, (best.y1 - best.y0 + 1) / rows];
  const area = box[2] * box[3];
  return area >= 0.03 && area <= 0.6 ? box : null;
}
