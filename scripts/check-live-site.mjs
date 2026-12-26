/**
 * Asks a site that was just deployed whether it works: its pages answer, its
 * API answers, and what the API says of itself.
 *
 *   node scripts/check-live-site.mjs https://the-site
 *
 * A deploy can succeed and leave the site broken - the upload is all the
 * deploy action checks. No answer fails the run. "Degraded" is a warning on
 * it: the site is up, and something named here needs somebody.
 */
const site = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(site)) {
  console.error('::error::check-live-site needs the address of the site.');
  process.exit(1);
}

const TRIES = 10;
const WAIT_MS = 12_000;

/** Tried again for about two minutes: the first answer after a deploy waits on a cold start. */
async function read(path, good) {
  let last = '';
  for (let at = 1; at <= TRIES; at += 1) {
    try {
      const response = await fetch(`${site}${path}`, { signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'figmark-deploy-check' } });
      const text = await response.text();
      if (response.ok && good(text)) return text;
      last = `answered ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (at < TRIES) await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
  console.error(`::error::${site}${path} is not working after the deploy: ${last}.`);
  process.exit(1);
}

const isJson = (text) => {
  try { return typeof JSON.parse(text) === 'object'; } catch { return false; }
};

await read('/', (text) => text.includes('id="root"'));
await read('/discover', (text) => text.includes('id="root"') && text.includes('content="discover"'));
await read('/app.html', (text) => text.includes('id="root"'));
const health = JSON.parse(await read('/api/health', isJson));
await read('/api/feed?limit=1', isJson);

if (health.status === 'ok') {
  console.log(`${site} is up and healthy.`);
} else {
  const missing = health.data?.missingContainers ?? [];
  console.log(`::warning::${site} is up but ${health.status}.${missing.length ? ` The database is missing: ${missing.join(', ')}.` : ''} See ${site}/api/health.`);
}
