/**
 * Takes pictures of the treasure scene, both sheets over each other, by
 * running the app's own code in a browser. With no times it takes the still
 * the row shows before the scene is ready, on slow phones and under reduced
 * motion:
 *
 *   node design/ocean/still.mjs app/src/assets/reef-still
 *   node design/ocean/still.mjs /tmp/reef 402 491 2 3,8,12,14.4,17   (a few moments, to look at)
 *
 * Needs Playwright and a Chromium.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../app/', import.meta.url));
const need = createRequire(`${root}package.json`);
const { createServer } = await import(need.resolve('vite'));
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const [, , out, width = '1400', height = '620', scale = '1.5', times = '', under = ''] = process.argv;

const stillPage = {
  name: 'still',
  configureServer: (server) => { server.middlewares.use('/still', (_, answer) => {
  answer.setHeader('content-type', 'text/html');
  answer.end(`<!doctype html><body style="margin:0;background:#000"><div id="box" style="position:relative;width:${width}px;height:${height}px">
    <canvas id="back" style="position:absolute;inset:0;width:100%;height:100%"></canvas>${under}<canvas id="front" style="position:absolute;inset:0;width:100%;height:100%"></canvas></div>
    <script type="module">import { drawStill } from '/src/ocean/stage.ts'; import { STILL_AT } from '/src/ocean/tale.ts';
    const by = (id) => document.getElementById(id);
    window.shoot = (t) => drawStill(by('box'), by('back'), by('front'), t ?? STILL_AT);</script></body>`);
  }); },
};
const vite = await createServer({ root, plugins: [stillPage], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error', optimizeDeps: { include: ['three', 'three/examples/jsm/libs/meshopt_decoder.module.js'] } });
await vite.listen();
const at = vite.resolvedUrls.local[0] ?? vite.resolvedUrls.network[0];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) }, deviceScaleFactor: Number(scale) });
page.on('console', (line) => { if (['error', 'warning'].includes(line.type())) console.log(line.text().slice(0, 1800)); });
page.on('pageerror', (error) => console.log(String(error)));
await page.goto(`${at}still`);
await page.waitForFunction(() => 'shoot' in window, null, { timeout: 20_000 });
for (const t of times ? times.split(',').map(Number) : [null]) {
  await page.evaluate((v) => window.shoot(v), t);
  if (t !== null) {
    writeFileSync(`${out}-${t}.png`, await page.screenshot());
    continue;
  }
  // The two sheets apart, for the cards go between them.
  for (const [id, name] of [['back', `${out}.webp`], ['front', `${out}-front.webp`]]) {
    const url = await page.evaluate((from) => document.getElementById(from).toDataURL('image/webp', 0.8), id);
    writeFileSync(name, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  }
}
await browser.close();
await vite.close();
