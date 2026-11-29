// The scanner service seam (api/src/scanner.ts): Figmark sends a photo to
// SCANNER_URL and reads back boxes; any failure is no boxes. A stand-in
// scanner here plays the service (scanner/, YOLO11), so CI needs no model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const dist = new URL('../api/dist/', import.meta.url);
const { scannerBoxes, scannerAvailable } = await import(new URL('api/src/scanner.js', dist));
const { thingsInPhoto } = await import(new URL('api/src/photo-things.js', dist));
const { decodeJpeg } = await import(new URL('api/src/storage/compress.js', dist));

let reply = { status: 200, body: { model: 'stand-in', boxes: [{ box: [0.1, 0.1, 0.2, 0.3], label: 'person', score: 0.9 }] } };
let seenAuth = null; let seenBytes = 0;
const server = createServer((req, res) => {
  seenAuth = req.headers.authorization ?? null;
  let n = 0; req.on('data', (c) => { n += c.length; });
  req.on('end', () => { seenBytes = n; res.writeHead(reply.status, { 'Content-Type': 'application/json' }); res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)); });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}`;
const photo = new Uint8Array(readFileSync(new URL('../test-fixtures/scan/poison-ivy-boxed.jpg', import.meta.url)));
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };

await check('off unless SCANNER_URL is set', async () => {
  delete process.env.SCANNER_URL;
  assert.equal(scannerAvailable(), false);
  assert.deepEqual(await scannerBoxes(photo, 'image/jpeg'), []);
});
process.env.SCANNER_URL = url; process.env.SCANNER_TOKEN = 'secret';
await check('sends the photo with the token and reads its boxes', async () => {
  assert.deepEqual(await scannerBoxes(photo, 'image/jpeg'), [[0.1, 0.1, 0.2, 0.3]]);
  assert.equal(seenAuth, 'Bearer secret');
  assert.equal(seenBytes, photo.length);
});
await check('its boxes join the server\'s reading of the photo', async () => {
  reply.body.boxes = [{ box: [0.62, 0.05, 0.3, 0.2], label: 'teddy_bear', score: 0.8 }];
  const { things } = await thingsInPhoto(photo, 'image/jpeg', decodeJpeg(photo));
  assert.ok(things.some((thing) => thing.boxes.some((box) => Math.abs(box[0] - 0.62) < 1e-6 && Math.abs(box[1] - 0.05) < 1e-6)), 'the scanner\'s box is among the things');
});
await check('a bad answer, an error or bad boxes are no boxes', async () => {
  reply = { status: 500, body: { error: 'x' } };
  assert.deepEqual(await scannerBoxes(photo, 'image/jpeg'), []);
  reply = { status: 200, body: 'not json' };
  assert.deepEqual(await scannerBoxes(photo, 'image/jpeg'), []);
  reply = { status: 200, body: { boxes: [{ box: [0.9, 0.9, 0.5, 0.5] }, { box: [-1, 0, 1, 1] }, { box: 'x' }, { box: [0.2, 0.2, 0.1, 0.1] }] } };
  assert.deepEqual(await scannerBoxes(photo, 'image/jpeg'), [[0.2, 0.2, 0.1, 0.1]]);
});
await check('a scanner that is down is no boxes', async () => {
  process.env.SCANNER_URL = 'http://127.0.0.1:9';
  assert.deepEqual(await scannerBoxes(photo, 'image/jpeg'), []);
});
server.close();
console.log(`\n${passed} scanner checks passed`);
