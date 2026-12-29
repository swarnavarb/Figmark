import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Sphere, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import middle from '../assets/reef.bin?url';
import sides from '../assets/reef-wide.bin?url';

/** What design/ocean/build_reef.py modelled, by name. */
export type ModelName = 'bed' | 'reef' | 'chest' | 'hoard' | 'lid' | 'diver' | 'keeper' | 'fish' | 'coin' | 'wings';
/** The wings are only read for a screen wide enough to show them. */
export type Models = Record<Exclude<ModelName, 'wings'>, BufferGeometry> & { wings?: BufferGeometry };

interface Entry { name: ModelName; vertices: number; indices: number; wide: 2 | 4; v: number; f: number; lo: [number, number, number]; span: number }
const STRIDE = 16;

/**
 * Reads and unpacks them. Each point is 16 bytes: where it is (to 1/65535 of
 * the model's size), what it is made of and how much sun reaches it, which way
 * it faces and how it moves, its colour and how open it is.
 */
export async function loadModels(wide: boolean): Promise<Models> {
  const files = await Promise.all([...(wide ? [middle, sides] : [middle]).map(fetchPacked), MeshoptDecoder.ready.then(() => null)]);
  const models = {} as Models;
  for (const file of files) if (file) unpack(file, models);
  return models;
}

/** The files are gzipped as they are, not by the server. */
async function fetchPacked(url: string): Promise<ArrayBuffer> {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`reef ${answer.status}`);
  return new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function unpack(file: ArrayBuffer, models: Models): void {
  const bytes = new Uint8Array(file);
  const length = new DataView(file).getUint32(0, true);
  const list = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as Entry[];
  let at = 4 + length;
  for (const entry of list) {
    const points = new Uint8Array(entry.vertices * STRIDE);
    MeshoptDecoder.decodeGltfBuffer(points, entry.vertices, STRIDE, bytes.subarray(at, at += entry.v), 'ATTRIBUTES', 'NONE');
    const order = new Uint8Array(entry.indices * entry.wide);
    MeshoptDecoder.decodeGltfBuffer(order, entry.indices, entry.wide, bytes.subarray(at, at += entry.f), 'TRIANGLES', 'NONE');

    const shape = new BufferGeometry();
    const whole = new Uint16Array(points.buffer);
    const where = new Float32Array(entry.vertices * 3);
    for (let i = 0; i < entry.vertices; i += 1) {
      for (let k = 0; k < 3; k += 1) where[i * 3 + k] = entry.lo[k]! + (whole[i * 8 + k]! / 65535) * entry.span;
    }
    shape.setAttribute('position', new BufferAttribute(where, 3));
    shape.setAttribute('kind', new InterleavedBufferAttribute(new InterleavedBuffer(whole, STRIDE / 2), 1, 3, false));
    shape.setAttribute('facing', new InterleavedBufferAttribute(new InterleavedBuffer(new Int8Array(points.buffer), STRIDE), 4, 8, true));
    shape.setAttribute('tint', new InterleavedBufferAttribute(new InterleavedBuffer(points, STRIDE), 4, 12, true));
    shape.setIndex(new BufferAttribute(entry.wide === 2 ? new Uint16Array(order.buffer) : new Uint32Array(order.buffer), 1));
    shape.boundingSphere = new Sphere(new Vector3(...entry.lo).addScalar(entry.span / 2), entry.span);
    models[entry.name] = shape;
  }
}
