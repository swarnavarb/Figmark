/**
 * Films the treasure scene (scene/) in a browser, frame by frame. A hundred
 * pixels are a unit in there, and the row on Discover is shorter than that
 * likes, so it is drawn on a bigger sheet and taken down to size.
 *
 *   node design/ocean/film.mjs look 8,12,19.2    a few moments, to look at
 *   node design/ocean/film.mjs still             the whole band at the last one, and who swims in it by themselves
 *   node design/ocean/film.mjs roll [from to]    every frame; the ones already there are skipped
 *   node design/ocean/film.mjs diver [from to]   the same, of the diver alone on nothing: they swim in front of the cards
 *
 * They go to $OUT/ocean, where design/stories/cut.py finds them with the
 * others. Needs Playwright and a Chromium.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../app/', import.meta.url));
const scene = fileURLToPath(new URL('./scene/', import.meta.url));
const need = createRequire(`${root}package.json`);
const { createServer } = await import(need.resolve('vite'));
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');

const SIZE = 0.66, WIDE = 688, STRIP = 90, TALL = 450, FPS = 24;
/** The whole tale, from the first sight of the diver round to it again, and a second over for the ends to be laid across each other (cut.py). The picture is the two of them waving. */
const FROM = 7.2, TO = FROM + 31, PICTURE = 19.2;
const [, , what = 'look', ...rest] = process.argv;
const out = join(process.env.OUT ?? join(tmpdir(), 'stories'), 'ocean');
mkdirSync(out, { recursive: true });
const width = Math.round(WIDE / SIZE), height = Math.round((what === 'roll' ? STRIP : TALL) / SIZE);

const page_ = {
  name: 'film',
  configureServer: (server) => { server.middlewares.use('/film', (_, answer) => {
    answer.setHeader('content-type', 'text/html');
    answer.end(`<!doctype html><body style="margin:0"><div id="box" style="position:relative;width:${width}px;height:${height}px">
      <canvas id="back" style="position:absolute;inset:0;width:100%;height:100%"></canvas><canvas id="front" style="position:absolute;inset:0;width:100%;height:100%"></canvas></div>
      <script type="module">import { draw } from '/@fs${scene}stage.ts';
      const by = (id) => document.getElementById(id);
      window.shoot = (t, part) => { by('back').hidden = part === 'diver'; return draw(by('box'), by('back'), by('front'), t, part); };</script></body>`);
  }); },
};
const vite = await createServer({
  root, configFile: false, plugins: [page_], logLevel: 'error', cacheDir: join(tmpdir(), 'ocean-film'),
  resolve: { alias: { three: join(root, 'node_modules/three') } },
  server: { port: 0, host: '127.0.0.1', fs: { strict: false }, hmr: false, watch: null },
  optimizeDeps: { entries: [] },
});
await vite.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 * SIZE });
// The same specks every time, so that it can be rolled in pieces.
await page.addInitScript(() => { let n = 7; Math.random = () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; });
page.on('console', (line) => { if (line.type() === 'error') console.log(line.text().slice(0, 1800)); });
page.on('pageerror', (error) => console.log(String(error)));
await page.goto(`${vite.resolvedUrls.local[0]}film`);
await page.waitForFunction(() => 'shoot' in window, null, { timeout: 60_000 });
const take = async (t, name, part = 'all') => {
  await page.evaluate(([v, p]) => window.shoot(v, p), [t, part]);
  await page.screenshot({ path: join(out, name), omitBackground: part === 'diver' });
};
if (what === 'look') for (const t of (rest[0] ?? '12').split(',')) await take(Number(t), `look-${t}.png`);
else if (what === 'still') { await take(PICTURE, 'still.png', 'sea'); await take(PICTURE, 'diver.png', 'diver'); }
else {
  const last = Math.round((TO - FROM) * FPS);
  const part = what === 'diver' ? 'diver' : 'sea';
  for (let f = Number(rest[0] ?? 0); f <= Math.min(last, Number(rest[1] ?? last)); f += 1) {
    const name = `${String(f).padStart(4, '0')}-${part === 'sea' ? '0000' : part}.png`;
    if (!existsSync(join(out, name))) await take(FROM + f / FPS, name, part);
  }
}
await browser.close();
await vite.close();
