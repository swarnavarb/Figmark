/**
 * Photo compression: every stored photo is 70-90 KB, or the smaller of what was
 * sent and the recompressed picture.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../api/package.json', import.meta.url));
const { encode } = require('jpeg-js');
const { compressPhoto, compressPhotoAsync, PHOTO_MAX_BYTES, PHOTO_MIN_BYTES } = await import(
  new URL('../api/dist/api/src/storage/compress.js', import.meta.url)
);

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

/** A detailed picture: smooth colour plus noise, which JPEG cannot squeeze hard. */
function photo(width, height, quality, noise = 40) {
  const data = Buffer.alloc(width * height * 4);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = Math.min(255, (x * 255) / width + rnd() * noise);
      data[i + 1] = Math.min(255, (y * 255) / height + rnd() * noise);
      data[i + 2] = Math.min(255, 128 + rnd() * noise);
      data[i + 3] = 255;
    }
  }
  return new Uint8Array(encode({ data, width, height }, quality).data);
}

check('a big photo comes down into 70-90 KB', () => {
  const big = photo(1600, 1200, 95);
  assert.ok(big.byteLength > 400_000, `fixture should be large, was ${big.byteLength}`);
  const out = compressPhoto(big, 'image/jpeg');
  assert.equal(out.recompressed, true);
  assert.equal(out.contentType, 'image/jpeg');
  assert.ok(out.bytes.byteLength <= PHOTO_MAX_BYTES, `over the cap: ${out.bytes.byteLength}`);
  assert.ok(out.bytes.byteLength >= PHOTO_MIN_BYTES, `squeezed too far: ${out.bytes.byteLength}`);
  assert.equal(out.originalBytes, big.byteLength);
});

check('what is kept is never larger than what was sent', () => {
  for (const [w, h, q] of [[320, 240, 60], [800, 600, 50], [1000, 700, 90], [64, 64, 95]]) {
    const sent = photo(w, h, q, 10);
    const out = compressPhoto(sent, 'image/jpeg');
    assert.ok(out.bytes.byteLength <= sent.byteLength, `${w}x${h}q${q}: ${out.bytes.byteLength} > ${sent.byteLength}`);
  }
});

check('a photo already small and tight is kept as it was sent', () => {
  const tiny = photo(48, 48, 30, 0);
  const out = compressPhoto(tiny, 'image/jpeg');
  assert.equal(out.recompressed, false);
  assert.equal(out.bytes, tiny);
});

check('anything that is not a readable JPEG comes back untouched for the caller to size-check', () => {
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const kept = compressPhoto(png, 'image/png');
  assert.equal(kept.bytes, png);
  assert.equal(kept.recompressed, false);
  const broken = new Uint8Array([255, 216, 255, 0, 1, 2, 3]);
  const same = compressPhoto(broken, 'image/jpeg');
  assert.equal(same.bytes, broken);
});

{
  // Off the request thread, the answer is the very same picture.
  const big = photo(1200, 900, 92);
  const [here, there] = [compressPhoto(big, 'image/jpeg'), await compressPhotoAsync(big, 'image/jpeg')];
  check('compressing on the worker thread gives the same picture, and its pixels for the fingerprint', () => {
    assert.equal(there.recompressed, true);
    assert.deepEqual(Buffer.from(there.bytes), Buffer.from(here.bytes));
    assert.ok(there.pixels && there.pixels.width > 0 && there.pixels.data.length === there.pixels.width * there.pixels.height * 4);
  });
}

check('a photo bigger than a card gets a small copy for cards; a small one does not', () => {
  const big = compressPhoto(photo(1600, 1200, 92), 'image/jpeg');
  assert.ok(big.thumb, 'a thumbnail is made');
  assert.ok(big.thumb.byteLength < big.bytes.byteLength / 2, `thumb ${big.thumb.byteLength} vs ${big.bytes.byteLength}`);
  const decoded = require('jpeg-js').decode(Buffer.from(big.thumb));
  assert.equal(Math.max(decoded.width, decoded.height), 480);
  assert.equal(compressPhoto(photo(400, 300, 80), 'image/jpeg').thumb, undefined);
});

const { MemoryPhotoStore } = await import(new URL('../api/dist/api/src/storage/memory-store.js', import.meta.url));
{
  const store = new MemoryPhotoStore();
  const big = compressPhoto(photo(1600, 1200, 92), 'image/jpeg');
  const stored = await store.upload(big.bytes, big.contentType, 'usr_x', big.thumb);
  check('the small copy is stored beside its photo, never listed on its own, and goes with it', () => {
    assert.match(stored.thumbUrl, /\.t\.jpg$/);
  });
  assert.equal((await store.publicInfo(stored.blobName)).hasThumb, true);
  assert.deepEqual((await store.list()).map((entry) => entry.name), [stored.blobName]);
  await store.remove('public', stored.blobName);
  assert.equal(await store.read(stored.blobName.replace(/\.jpg$/, '.t.jpg')), null);
}

// WebP: what the app sends from browsers that can make it, and what every small copy is.
const { decodeWebp, encodeWebp, isWebp, loadWebp, webpLoaded, webpSize } = await import(new URL('../api/dist/api/src/storage/webp.js', import.meta.url));
const { decodeJpeg, shrinkRaw } = await import(new URL('../api/dist/api/src/storage/compress.js', import.meta.url));
{
  const { likeness, printsOf } = await import(new URL('../api/dist/api/src/image-hash.js', import.meta.url));
  const before = compressPhoto(photo(1600, 1200, 92, 5), 'image/jpeg');
  check('until its reader is loaded a WebP is kept as sent and small copies are JPEG', () => {
    assert.equal(webpLoaded(), false);
    assert.equal(isWebp(before.thumb), false);
  });
  assert.equal(await loadWebp(), true);
  const shelf = new Uint8Array(readFileSync(new URL('../test-fixtures/photos/shelf.jpg', import.meta.url)));
  const raw = shrinkRaw(decodeJpeg(shelf), 0.5);
  const sent = encodeWebp(raw, 60);

  check('a small copy is a WebP, well under the JPEG it was', () => {
    const jpeg = before.thumb.byteLength;
    const now = compressPhoto(photo(1600, 1200, 92, 5), 'image/jpeg').thumb;
    assert.equal(isWebp(now), true);
    assert.equal(Math.max(webpSize(now).width, webpSize(now).height), 480);
    assert.ok(now.byteLength < jpeg * 0.8, `${now.byteLength} vs ${jpeg}`);
  });

  const out = await compressPhotoAsync(sent, 'image/webp');
  check('a WebP small enough is kept as sent, with its pixels and a small copy', () => {
    assert.ok(sent.byteLength <= PHOTO_MAX_BYTES, String(sent.byteLength));
    assert.deepEqual(Buffer.from(out.bytes), Buffer.from(sent));
    assert.equal(out.contentType, 'image/webp');
    assert.equal(out.pixels.width, raw.width);
    assert.equal(isWebp(out.thumb), true);
  });

  const heavy = await compressPhotoAsync(encodeWebp(raw, 98), 'image/webp');
  check('a heavy one is brought down, still a WebP', () => {
    assert.equal(heavy.recompressed, true);
    assert.equal(isWebp(heavy.bytes), true);
    assert.ok(heavy.bytes.byteLength <= PHOTO_MAX_BYTES && heavy.bytes.byteLength > PHOTO_MIN_BYTES, String(heavy.bytes.byteLength));
  });

  check('the same picture is recognised whether it is sent as a JPEG or a WebP', () => {
    const [a, b] = [printsOf(shelf, 'image/jpeg'), printsOf(sent, 'image/webp')];
    assert.ok(b, 'a WebP has a fingerprint');
    assert.equal(likeness(a.hash, b.hash).samePhoto, true);
  });

  check('a small file claiming an enormous picture is refused before any room is made for it', () => {
    const huge = new Uint8Array(sent.length + 18);
    huge.set([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88, 10, 0, 0, 0, 0, 0, 0, 0, 0xff, 0x3f, 0, 0xff, 0x3f, 0]);
    huge.set(sent.subarray(12), 30);
    assert.deepEqual(webpSize(huge), { width: 16384, height: 16384, animated: false });
    const refused = compressPhoto(huge, 'image/webp');
    assert.equal(refused.undecodable && refused.tooManyPixels, true);
    huge[20] = 0x02;
    assert.equal(compressPhoto(huge, 'image/webp').undecodable, undefined, 'a moving one is left for the caller to size-check');
    assert.equal(compressPhoto(sent.slice(0, 400), 'image/webp').undecodable, true, 'half a picture is damaged');
  });

  check('see-through parts come out white, not black', () => {
    const clear = decodeWebp(encodeWebp({ data: new Uint8Array(16 * 16 * 4), width: 16, height: 16 }, 90));
    assert.deepEqual([...clear.data.slice(0, 4)], [255, 255, 255, 255]);
  });

  const store = new MemoryPhotoStore();
  const kept = await store.upload(out.bytes, out.contentType, 'usr_x', out.thumb);
  const small = await store.read(kept.blobName.replace(/\.webp$/, '.t.jpg'));
  check('stored as what it is, its small copy too', () => {
    assert.match(kept.blobName, /\.webp$/);
    assert.equal(small.contentType, 'image/webp');
  });
}

console.log(`${passed} checks passed`);
