import type { RegionBox } from '../../shared/models.js';

/**
 * The scanner service: YOLO11 object detection, run as its own program
 * (scanner/, AGPL-3.0, published on its own). Figmark sends it a photo over
 * HTTP and reads back boxes; nothing of it is built into Figmark.
 *
 * Off unless SCANNER_URL is set. Any failure - not set, down, slow, a bad
 * answer - is no boxes, and the other readers' boxes stand.
 */
const TIMEOUT_MS = 8_000;
const MAX_BOXES = 120;

export function scannerAvailable(): boolean {
  return Boolean(process.env.SCANNER_URL);
}

export async function scannerBoxes(bytes: Uint8Array, contentType: string): Promise<RegionBox[]> {
  const base = process.env.SCANNER_URL;
  if (!base) return [];
  try {
    const response = await fetch(new URL('/detect', base), {
      method: 'POST',
      headers: {
        'Content-Type': contentType || 'application/octet-stream',
        ...(process.env.SCANNER_TOKEN ? { Authorization: `Bearer ${process.env.SCANNER_TOKEN}` } : {}),
      },
      body: bytes,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { boxes?: { box?: unknown }[] };
    return (Array.isArray(body.boxes) ? body.boxes : []).slice(0, MAX_BOXES).map((entry) => cleanBox(entry?.box)).filter((box): box is RegionBox => box !== null);
  } catch {
    return [];
  }
}

function cleanBox(value: unknown): RegionBox | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [x, y, w, h] = value as number[];
  if (x! < 0 || y! < 0 || w! <= 0 || h! <= 0 || x! + w! > 1.001 || y! + h! > 1.001) return null;
  return [x!, y!, w!, h!] as RegionBox;
}
