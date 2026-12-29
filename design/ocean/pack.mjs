/**
 * Packs what build_reef.py wrote into the file the scene reads: points
 * reordered to compress and draw well, then meshopt-encoded. The scene unpacks
 * it with the decoder that comes with three.js (design/ocean/scene/models.ts).
 *
 *   npm install --no-save meshoptimizer
 *   node design/ocean/pack.mjs /tmp/reef.raw design/ocean/scene
 *
 * reef.bin is what every screen needs; reef-wide.bin the sides only a wide one shows.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const need = createRequire(process.env.MESHOPT_FROM ?? import.meta.url);
const { MeshoptEncoder } = need('meshoptimizer');
await MeshoptEncoder.ready;

const [, , from, to] = process.argv;
const raw = readFileSync(from);
const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
const headLength = raw.readUInt32LE(0);
const head = JSON.parse(raw.subarray(4, 4 + headLength).toString());
const STRIDE = 16;
let at = 4 + headLength;
const files = { 'reef.bin': { head: [], parts: [] }, 'reef-wide.bin': { head: [], parts: [] } };
for (const item of head) {
  const points = bytes.slice(at, at + item.vertices * STRIDE);
  at += points.length;
  const index = new Uint32Array(bytes.slice(at, at + item.indices * 4).buffer);
  at += item.indices * 4;
  const [remap, unique] = MeshoptEncoder.reorderMesh(index, true, true);
  const sorted = new Uint8Array(unique * STRIDE);
  for (let i = 0; i < item.vertices; i += 1) {
    if (remap[i] !== 0xffffffff) sorted.set(points.subarray(i * STRIDE, (i + 1) * STRIDE), remap[i] * STRIDE);
  }
  const wide = unique > 65535 ? 4 : 2;
  const tight = wide === 2 ? new Uint8Array(new Uint16Array(index).buffer) : new Uint8Array(index.buffer);
  const v = MeshoptEncoder.encodeGltfBuffer(sorted, unique, STRIDE, 'ATTRIBUTES');
  const f = MeshoptEncoder.encodeGltfBuffer(tight, item.indices, wide, 'TRIANGLES');
  const file = files[item.name === 'wings' ? 'reef-wide.bin' : 'reef.bin'];
  file.parts.push(v, f);
  file.head.push(Object.assign(item, { vertices: unique, wide, v: v.length, f: f.length }));
  console.log(item.name.padEnd(8), `${unique} points`, `${((v.length + f.length) / 1024).toFixed(0)} KB`);
}
for (const [name, { head: list, parts }] of Object.entries(files)) {
  const json = Buffer.from(JSON.stringify(list));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  // Gzipped here, as the site's host leaves .bin alone.
  const packed = gzipSync(Buffer.concat([size, json, ...parts]), { level: 9 });
  writeFileSync(join(to, name), packed);
  console.log(name, `${(packed.length / 1024).toFixed(0)} KB`);
}
