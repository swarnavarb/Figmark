/**
 * Compress a picture to 90 KB or less before it goes anywhere: to a 64 KB
 * WebP where the browser can make one, which looks like a 90 KB JPEG, and to
 * that JPEG where it cannot (Safari).
 *
 * The canvas does the work in the browser because the bytes cross the wire
 * either way and the smaller number is the one worth sending. Quality is
 * searched for, not fixed: the highest quality that still fits, so a
 * photo lands near the top of the range rather than far under it, and a photo
 * that cannot fit at any quality is shrunk a step and tried again.
 *
 * The result is compared with what was chosen, and the smaller of the two is
 * what is sent: a tiny PNG that this would only make bigger stays as it is.
 * The API repeats the same rule (`api/src/storage/compress.ts`), so a client
 * that skips this still cannot store a large photo.
 */
export const PHOTO_MAX_BYTES = 90 * 1024;
/** What a WebP needs to look like a JPEG of the size asked for. */
const WEBP_SHARE = 0.71;

const MAX_EDGE = 1600;
const SCALES = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.3];
const FLOOR_QUALITY = 0.35;
const CEILING_QUALITY = 0.92;

const read = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Could not read that file.'));
  reader.readAsDataURL(blob);
});

type Kind = 'image/webp' | 'image/jpeg';
const toBlob = (canvas: HTMLCanvasElement, kind: Kind, quality: number) => new Promise<Blob | null>((resolve) => {
  canvas.toBlob(resolve, kind, quality);
});

/** WebP where the browser writes it: one that cannot hands back a PNG without a word. Asked once. */
let kindMade: Promise<Kind> | null = null;
const bestKind = () => kindMade ??= (async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return (await toBlob(canvas, 'image/webp', 0.8))?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
})();

async function decode(blob: Blob): Promise<{ draw: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { draw: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch { /* fall through to <img>, which reads a few more formats */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Could not decode that image.'));
      element.src = url;
    });
    return { draw: image, width: image.width, height: image.height, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The highest quality that fits at this canvas size, or the smallest there is. */
async function bestFit(canvas: HTMLCanvasElement, kind: Kind, limit: number): Promise<{ blob: Blob; fits: boolean } | null> {
  const smallest = await toBlob(canvas, kind, FLOOR_QUALITY);
  if (!smallest) return null;
  if (smallest.size > limit) return { blob: smallest, fits: false };
  let best = smallest;
  let low = FLOOR_QUALITY;
  let high = CEILING_QUALITY;
  for (let step = 0; step < 6; step += 1) {
    const mid = (low + high) / 2;
    const tried = await toBlob(canvas, kind, mid);
    if (!tried) break;
    if (tried.size <= limit) { best = tried; low = mid; } else { high = mid; }
  }
  return { blob: best, fits: true };
}

/**
 * The picture as a data URL, compressed to `limit` bytes - or untouched when
 * it could not be decoded here, which the API will size-check and explain.
 */
export async function compressImage(file: Blob, limit = PHOTO_MAX_BYTES): Promise<string> {
  let compressed: Blob | null = null;
  let oversized = false;
  try {
    const image = await decode(file);
    const kind = await bestKind();
    const most = kind === 'image/webp' ? Math.round(limit * WEBP_SHARE) : limit;
    try {
      const base = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
      oversized = base < 1;
      for (const step of SCALES) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * base * step));
        canvas.height = Math.max(1, Math.round(image.height * base * step));
        const context = canvas.getContext('2d');
        if (!context) break;
        // JPEG has no transparency: without a ground a clear PNG goes black. WebP has it, and is given the same.
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image.draw, 0, 0, canvas.width, canvas.height);
        const found = await bestFit(canvas, kind, most);
        if (!found) break;
        if (!compressed || found.blob.size < compressed.size) compressed = found.blob;
        if (found.fits) { compressed = found.blob; break; }
      }
    } finally {
      image.close();
    }
  } catch {
    return read(file);
  }
  // Whichever is smaller - but never one with more pixels than are shown, which the API may refuse however few bytes it is.
  return read(compressed && (oversized || compressed.size < file.size) ? compressed : file);
}
