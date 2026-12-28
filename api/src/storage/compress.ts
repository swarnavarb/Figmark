import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { decode, encode } from 'jpeg-js';
import { decodeWebp, encodeWebp, loadWebp, webpLoaded, webpSize } from './webp.js';

/**
 * What every stored photo is brought down to: 70-90 KB.
 *
 * The browser does the heavy lifting before upload (`app/src/imageCompress.ts`),
 * but the API cannot trust that it did - a script or an old client sends
 * whatever it likes - so this is the check that actually holds. It is plain
 * JavaScript and WebAssembly on purpose, like the share-card renderer: nothing
 * native, so the Functions host needs no binaries.
 *
 * It reads JPEG and WebP, which are what the browser makes of every picture.
 * PNG and GIF would each need another library, so the server's rule for those
 * is simple: small enough as sent, or refused.
 */
export const PHOTO_MAX_BYTES = 90 * 1024;
export const PHOTO_MIN_BYTES = 70 * 1024;

/** Quality never goes below this: under it a photo stops being a photo. */
const FLOOR_QUALITY = 35;
const CEILING_QUALITY = 92;
/** How far a photo is shrunk, one step at a time, when quality alone cannot do it. */
const SCALES = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.3];
/** The longest side any stored photo needs: wider than any screen it is drawn on. */
const LONG_EDGE_MAX = 2560;
/** Above what any photo small enough to be sent here (MAX_PHOTO_BYTES) really holds. */
const MAX_MEGAPIXELS = 24;

export interface CompressedPhoto {
  bytes: Uint8Array;
  contentType: string;
  /** What was uploaded, and what is being kept; the smaller of the two. */
  originalBytes: number;
  /** True when the recompressed picture was the smaller one and is the one kept. */
  recompressed: boolean;
  /** Set when a JPEG or a still WebP could not be decoded - which a real photo always can. */
  undecodable?: true;
  /** With `undecodable`: a whole picture, only with more pixels than are read here. */
  tooManyPixels?: true;
  /** The kept picture's pixels, when it was decoded: its fingerprint needs no second decode. */
  pixels?: Raw;
  /** A small copy for cards and grids (THUMB_EDGE on its long side), when the photo is bigger than that. */
  thumb?: Uint8Array;
}

/** The long side of a card's copy: sharp on a phone grid at 2x, a fraction of the bytes. */
export const THUMB_EDGE = 480;
const THUMB_QUALITY = 72;

/** The small copy of decoded pixels, or nothing when the photo is already that small. WebP: a third fewer bytes on every grid. */
function thumbOf(raw: Raw): Uint8Array | undefined {
  const edge = Math.max(raw.width, raw.height);
  if (edge <= THUMB_EDGE) return undefined;
  const small = shrinkRaw(raw, THUMB_EDGE / edge);
  return webpLoaded() ? encodeWebp(small, THUMB_QUALITY) : encodeAt(small, THUMB_QUALITY);
}

export interface Raw {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Average the source pixels under each destination pixel: right for shrinking. */
export function shrinkRaw(source: Raw, scale: number): Raw {
  if (scale >= 1) return source;
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.floor((y * source.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * source.height) / height));
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.floor((x * source.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * source.width) / width));
      let r = 0; let g = 0; let b = 0; let n = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const at = (sy * source.width + sx) * 4;
          r += source.data[at]!; g += source.data[at + 1]!; b += source.data[at + 2]!;
          n += 1;
        }
      }
      const out = (y * width + x) * 4;
      data[out] = r / n; data[out + 1] = g / n; data[out + 2] = b / n; data[out + 3] = 255;
    }
  }
  return { data, width, height };
}

const encodeAt = (raw: Raw, quality: number): Uint8Array =>
  new Uint8Array(encode({ data: raw.data, width: raw.width, height: raw.height }, quality).data);

/** Pixels back to a JPEG, at this quality. */
export const encodeJpeg = encodeAt;

/**
 * The highest quality that still fits `limit` at this size, or the smallest
 * encoding there is when none does. Highest, not lowest: stopping as soon as it
 * fits is what keeps a photo near 90 KB instead of far under it.
 */
function bestFit(raw: Raw, limit: number, encodeAs: typeof encodeAt): { bytes: Uint8Array; fits: boolean } {
  let low = FLOOR_QUALITY;
  let high = CEILING_QUALITY;
  let best: Uint8Array | null = null;
  let smallest = encodeAs(raw, low);
  if (smallest.byteLength > limit) return { bytes: smallest, fits: false };
  best = smallest;
  // Quality is monotonic enough in size that a binary search finds the edge.
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    const tried = encodeAs(raw, mid);
    if (tried.byteLength <= limit) { best = tried; low = mid; } else { high = mid; }
  }
  smallest = best;
  return { bytes: smallest, fits: true };
}

/**
 * Compress a photo and keep whichever is smaller: what was sent, or the
 * recompressed picture.
 *
 * Anything that is not a JPEG or a WebP, or is one the decoder cannot read,
 * comes back untouched for the caller to size-check. So does a moving WebP.
 */
export function compressPhoto(input: Uint8Array, contentType: string): CompressedPhoto {
  const untouched: CompressedPhoto = {
    bytes: input, contentType, originalBytes: input.byteLength, recompressed: false,
  };
  if (!canDecode(contentType)) return untouched;
  const webp = contentType === 'image/webp';
  if (webp && webpSize(input)?.animated) return untouched;

  let raw: Raw;
  try {
    raw = decodePhoto(input, contentType);
  } catch (err) {
    // The decoder's own words for its two caps, on pixels and on memory.
    const big = /limit exceeded/.test(err instanceof Error ? err.message : '');
    return { ...untouched, undecodable: true, ...(big ? { tooManyPixels: true as const } : {}) };
  }

  let candidate: Uint8Array | null = null;
  let kept: Raw = raw;
  if (webp && input.byteLength <= PHOTO_MAX_BYTES) {
    // The app made it, and once is enough: again would only lose more of it.
    candidate = null;
  } else if (input.byteLength <= PHOTO_MAX_BYTES) {
    // Already small enough: one gentle pass, kept only if it really is smaller.
    candidate = encodeAt(raw, 75);
  } else {
    // Nothing is shown wider than LONG_EDGE_MAX, so a bigger picture is brought
    // down to it before any encoding: every try after that is far cheaper.
    const base = shrinkRaw(raw, Math.min(1, LONG_EDGE_MAX / Math.max(raw.width, raw.height)));
    // A scale too big to fit costs one encoding at the floor quality to rule out (see bestFit).
    for (const scale of SCALES) {
      const shrunk = shrinkRaw(base, scale);
      const { bytes, fits } = bestFit(shrunk, PHOTO_MAX_BYTES, webp ? encodeWebp : encodeAt);
      if (!candidate || bytes.byteLength < candidate.byteLength) { candidate = bytes; kept = shrunk; }
      if (fits) { candidate = bytes; kept = shrunk; break; }
    }
  }

  if (candidate && candidate.byteLength < input.byteLength) {
    return { bytes: candidate, contentType, originalBytes: input.byteLength, recompressed: true, pixels: kept, thumb: thumbOf(kept) };
  }
  return { ...untouched, pixels: raw, thumb: thumbOf(raw) };
}

/**
 * A JPEG's pixels, refusing any that claim more than a phone takes. The cap
 * is what stops a small file that declares an enormous picture from tying up
 * the worker, and its memory, decoding it.
 */
export function decodeJpeg(bytes: Uint8Array): Raw {
  const decoded = decode(Buffer.from(bytes), {
    useTArray: true, formatAsRGBA: true, maxResolutionInMP: MAX_MEGAPIXELS, maxMemoryUsageInMB: 128,
  });
  return { data: decoded.data as unknown as Uint8Array, width: decoded.width, height: decoded.height };
}

/** The kinds `decodePhoto` reads. WebP only once its reader is loaded, which reading a photo from the store does. */
export const canDecode = (contentType: string): boolean =>
  contentType === 'image/jpeg' || (contentType === 'image/webp' && webpLoaded());

/** A JPEG's or a WebP's pixels, with the same cap on how many. */
export function decodePhoto(bytes: Uint8Array, contentType: string): Raw {
  if (contentType !== 'image/webp') return decodeJpeg(bytes);
  const size = webpSize(bytes);
  if (!size) throw new Error('not a WebP');
  if (size.width * size.height > MAX_MEGAPIXELS * 1_000_000) throw new Error('pixel limit exceeded');
  return decodeWebp(bytes);
}

/* ── Off the request thread ─────────────────────────────────────────────── */

type Job = { resolve: (out: CompressedPhoto) => void; reject: (err: Error) => void };

let worker: Worker | null = null;
let workerBroken = false;
let nextJob = 0;
const jobs = new Map<number, Job>();

function compressWorker(): Worker | null {
  if (worker || workerBroken) return worker;
  try {
    worker = new Worker(join(__dirname, 'compress-worker.js'));
    worker.on('message', (reply: { id: number; out?: CompressedPhoto; failed?: string }) => {
      const job = jobs.get(reply.id);
      jobs.delete(reply.id);
      if (!job) return;
      if (reply.out) job.resolve(reply.out);
      else job.reject(new Error(reply.failed ?? 'compression failed'));
    });
    worker.on('error', () => {
      // A worker that died takes its jobs with it; they are done here instead.
      worker = null;
      for (const job of jobs.values()) job.reject(new Error('compression worker stopped'));
      jobs.clear();
    });
    // The host may exit with the worker idle.
    worker.unref();
  } catch {
    workerBroken = true;
    worker = null;
  }
  return worker;
}

/**
 * `compressPhoto`, on a worker thread when it is a JPEG or a WebP - the kinds
 * that cost anything - and on this one if no worker can be had.
 */
export async function compressPhotoAsync(input: Uint8Array, contentType: string): Promise<CompressedPhoto> {
  if (contentType !== 'image/jpeg' && contentType !== 'image/webp') return compressPhoto(input, contentType);
  const thread = compressWorker();
  if (!thread) return compressHere(input, contentType);
  const id = nextJob++;
  try {
    return await new Promise<CompressedPhoto>((resolve, reject) => {
      // A worker that never answers must not hold the upload for ever.
      const timer = setTimeout(() => { jobs.delete(id); reject(new Error('compression timed out')); }, 20_000);
      jobs.set(id, {
        resolve: (out) => { clearTimeout(timer); resolve(out); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      thread.postMessage({ id, bytes: input, contentType });
    });
  } catch {
    return compressHere(input, contentType);
  }
}

async function compressHere(input: Uint8Array, contentType: string): Promise<CompressedPhoto> {
  await loadWebp();
  return compressPhoto(input, contentType);
}
