// The Product DNA scanner's first question, from pixels alone: is this a
// photo of something, or a drawn picture - a share card, a screenshot, a
// poster of words - that must never carry Product DNA? Real sale photos
// (test-fixtures/scan, test-fixtures/photos) against drawn pictures
// (test-fixtures/kind), each also re-sent the ways people re-send them:
// small at JPEG quality 50, and darkened. A drawn picture must read as one
// and leave no "things"; a photo must read as one and keep at least one.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dist = new URL('../api/dist/', import.meta.url);
const { readPicture } = await import(new URL('api/src/photo-kind.js', dist));
const { localThings } = await import(new URL('api/src/photo-sales.js', dist));
const { decodeJpeg, encodeJpeg } = await import(new URL('api/src/storage/compress.js', dist));
const { shrinkPixels } = await import(new URL('shared/photo-things.js', dist));

const fixtures = new URL('../test-fixtures/', import.meta.url);
const read = (folder) => readdirSync(new URL(folder, fixtures)).filter((name) => name.endsWith('.jpg'))
  .map((name) => ({ name: `${folder}${name}`, raw: decodeJpeg(new Uint8Array(readFileSync(new URL(`${folder}${name}`, fixtures)))) }));

/** The same picture re-sent small and at low quality, and darkened. */
function variants({ name, raw }) {
  const small = shrinkPixels(raw.data, raw.width, raw.height, 480);
  const lowQ = decodeJpeg(encodeJpeg({ data: new Uint8Array(small.data.buffer), width: small.width, height: small.height }, 50));
  const dark = new Uint8Array(raw.data.length);
  for (let i = 0; i < raw.data.length; i += 1) dark[i] = (i % 4 === 3) ? 255 : raw.data[i] * 0.45;
  return [{ name, raw }, { name: `${name} (small, q50)`, raw: lowQ }, { name: `${name} (dark)`, raw: { data: dark, width: raw.width, height: raw.height } }];
}

/** The scanner's own things, exactly as the server reads them. */
async function thingsOf(raw) {
  return (await localThings(raw, encodeJpeg(raw, 85), 'image/jpeg')).things;
}

let passed = 0;
for (const entry of read('kind/').flatMap(variants)) {
  const picture = readPicture(entry.raw);
  assert.equal(picture.kind, 'graphic', `${entry.name} is drawn, read as ${picture.kind} (rich ${picture.rich.toFixed(3)})`);
  assert.equal((await thingsOf(entry.raw)).length, 0, `${entry.name}: a drawn picture has no things`);
  console.log(`  ok  drawn: ${entry.name} (rich ${picture.rich.toFixed(3)})`);
  passed += 1;
}
for (const entry of [...read('scan/'), ...read('photos/')].flatMap(variants)) {
  const picture = readPicture(entry.raw);
  assert.equal(picture.kind, 'photo', `${entry.name} is a photo, read as ${picture.kind} (rich ${picture.rich.toFixed(3)})`);
  const things = await thingsOf(entry.raw);
  assert.ok(things.length > 0, `${entry.name}: a photo of things keeps at least one`);
  console.log(`  ok  photo: ${entry.name} (rich ${picture.rich.toFixed(3)}, ${things.length} thing${things.length === 1 ? '' : 's'})`);
  passed += 1;
}
console.log(`\n${passed} photo-kind checks passed`);
