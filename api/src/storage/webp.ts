/**
 * Reading and writing WebP: libwebp as WebAssembly, so the Functions host
 * still needs no native binaries.
 *
 * WebP is about a third smaller than JPEG at the same look, which is what the
 * small copies on cards and grids are kept as (see `thumbOf`), and what the app
 * sends from browsers that can make it. The codec loads once, with an await;
 * after that both ways are plain calls, on whichever thread loaded it. Whoever
 * reads a photo out of the store has already waited for it (`PhotoStore.read`).
 */
import { readFileSync } from 'node:fs';
import type { Raw } from './compress.js';

interface Codec {
  decode(data: Uint8Array): { data: Uint8ClampedArray; width: number; height: number } | null;
  encode(data: Uint8Array, width: number, height: number, options: Record<string, number>): Uint8Array | null;
}

/** libwebp's own defaults, but for the quality. */
const OPTIONS: Record<string, number> = {
  target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1,
  partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0,
  alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0,
  thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0,
};

let codec: Codec | null = null;
let loading: Promise<boolean> | null = null;

type Factory = (module: object) => Promise<object>;
/** The little of it used here: these types come with a browser's, which the API is not. */
interface Instance { exports: object }
const { WebAssembly } = globalThis as unknown as {
  WebAssembly: { Module: new (bytes: Uint8Array) => object; Instance: new (module: object, imports: object) => Instance };
};

function open(factory: Factory, wasm: string): Promise<object> {
  const compiled = new WebAssembly.Module(readFileSync(require.resolve(wasm)));
  return factory({
    noInitialRun: true,
    instantiateWasm(imports: object, done: (instance: Instance) => void) {
      const instance = new WebAssembly.Instance(compiled, imports);
      done(instance);
      return instance.exports;
    },
  });
}

/** Loads the codec, once. False when it cannot be had: photos then stay as they were sent. */
export function loadWebp(): Promise<boolean> {
  loading ??= (async () => {
    const [reader, writer] = await Promise.all([
      import('@jsquash/webp/codec/dec/webp_dec.js'), import('@jsquash/webp/codec/enc/webp_enc_simd.js'),
    ]);
    const [dec, enc] = await Promise.all([
      open(reader.default as unknown as Factory, '@jsquash/webp/codec/dec/webp_dec.wasm'),
      open(writer.default as unknown as Factory, '@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
    ]) as [Pick<Codec, 'decode'>, Pick<Codec, 'encode'>];
    codec = { decode: (data) => dec.decode(data), encode: (...given) => enc.encode(...given) };
    return true;
  })().catch(() => false);
  return loading;
}

export const webpLoaded = (): boolean => codec !== null;

const text = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

export const isWebp = (bytes: Uint8Array): boolean => bytes.length >= 30 && text(bytes, 0) === 'RIFF' && text(bytes, 8) === 'WEBP';

/** What the header claims, before a pixel of it is made room for. Null when it is not a WebP this knows. */
export function webpSize(bytes: Uint8Array): { width: number; height: number; animated: boolean } | null {
  if (!isWebp(bytes)) return null;
  const at = (offset: number) => bytes[offset]!;
  switch (text(bytes, 12)) {
    case 'VP8X':
      return {
        width: 1 + at(24) + (at(25) << 8) + (at(26) << 16),
        height: 1 + at(27) + (at(28) << 8) + (at(29) << 16),
        animated: (at(20) & 0x02) !== 0,
      };
    case 'VP8L': {
      const bits = (at(21) | (at(22) << 8) | (at(23) << 16) | (at(24) << 24)) >>> 0;
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff), animated: false };
    }
    case 'VP8 ':
      return { width: (at(26) | (at(27) << 8)) & 0x3fff, height: (at(28) | (at(29) << 8)) & 0x3fff, animated: false };
    default:
      return null;
  }
}

/** The pixels, on white where they are see-through. `loadWebp` first. */
export function decodeWebp(bytes: Uint8Array): Raw {
  const found = codec?.decode(bytes);
  if (!found) throw new Error(codec ? 'not a WebP that can be read' : 'the WebP reader is not loaded');
  const data = new Uint8Array(found.data.buffer, found.data.byteOffset, found.data.byteLength);
  for (let i = 3; i < data.length; i += 4) {
    const alpha = data[i]!;
    if (alpha === 255) continue;
    for (let c = i - 3; c < i; c += 1) data[c] = Math.round((data[c]! * alpha + 255 * (255 - alpha)) / 255);
    data[i] = 255;
  }
  return { data, width: found.width, height: found.height };
}

/** `loadWebp` first. */
export function encodeWebp(raw: Raw, quality: number): Uint8Array {
  const made = codec?.encode(raw.data, raw.width, raw.height, { ...OPTIONS, quality });
  if (!made) throw new Error('could not make a WebP');
  // A copy of its own, not a window on the codec's memory: it is handed between threads.
  return new Uint8Array(made);
}
