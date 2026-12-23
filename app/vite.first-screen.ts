import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import postcss, { type AtRule, type Container, type Rule } from 'postcss';
import { build, type Plugin } from 'vite';

/**
 * Home's first screen, on the glass before the app is.
 *
 * On a slow phone the app's code takes about three seconds to arrive, and the
 * loading screen was all there was to see. But a guest's first screen - the
 * header, what Figmark is, the way in - is the same for everybody, so the
 * build draws it once (src/firstScreen.tsx, with the app's own components) and
 * writes it, with just the styles it uses, into index.html, in the
 * loading screen's place. Azure answers `/` with index.html whatever its routes
 * say, so that file is Home's; the page without it is app.html, which every
 * other address falls back to (staticwebapp.config.json).
 * It hands over to the app without a visible change (components/Preloader.tsx).
 */

/** Whether this address opens on Home as nothing but Home. Runs in the browser. */
export const HOME_IS_OPEN = "location.pathname === '/' && !location.search && !location.hash";

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The markup, from the app's own components, built for Node and run once. */
async function drawHome(): Promise<string> {
  const result = await build({
    configFile: false,
    root: HERE,
    logLevel: 'error',
    plugins: [{
      // Nothing fetched later is on the first screen: leaving it out keeps this to a few seconds.
      name: 'figmark-first-screen-only',
      enforce: 'pre',
      transform(code, id) {
        // Addresses of files, not code: Home draws without them, and the photo reader's is 11 MB.
        code = code.replace(/^import (\w+) from '@mediapipe-wasm[^']*';$/gm, "const $1 = '';");
        if (id.includes('node_modules') || !/\.tsx?$/.test(id)) return undefined;
        return { code: code.replace(/\bimport\(\s*'[^']+'\s*\)/g, 'Promise.resolve({})'), map: null };
      },
    }, react()],
    resolve: { alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) } },
    ssr: { noExternal: true },
    build: { ssr: 'src/firstScreen.tsx', write: false, minify: false, rollupOptions: { output: { inlineDynamicImports: true } } },
  });
  const first = Array.isArray(result) ? result[0] : result;
  const entry = first && 'output' in first ? first.output.find((item) => item.type === 'chunk' && item.isEntry) : undefined;
  if (!entry || entry.type !== 'chunk') throw new Error('first screen: nothing was built');
  const dir = `${HERE}node_modules/.cache/figmark`;
  const file = `${dir}/first-screen-${process.pid}-${Date.now()}.mjs`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, entry.code);
  try {
    const module = await import(pathToFileURL(file).href) as { homeMarkup: () => string };
    const markup = module.homeMarkup();
    // React marks a part it gave up on, which would leave a hole here.
    if (markup.includes('<!--$!-->') || !markup.includes('fmintro')) throw new Error('first screen: Home did not draw');
    return markup;
  } finally {
    rmSync(file, { force: true });
  }
}

/** Only what is on the first screen: the footer is far below it, and React's own notes are not needed. */
function trimmed(markup: string): string {
  return markup
    .replace(/<footer class="sitefoot">[\s\S]*?<\/footer>/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/ data-discover="true"/g, '')
    // The app's page keeps its ids to itself.
    .replace(/ (id|aria-labelledby|aria-controls)="[^"]*"/g, '');
}

/** The rules that can reach something in `markup`. Nothing moves in it, so no animations. */
function stylesFor(markup: string, css: string): string {
  const classes = new Set([...markup.matchAll(/ class="([^"]*)"/g)].flatMap((found) => found[1]!.split(/\s+/)));
  const tags = new Set([...markup.matchAll(/<([a-z][\w-]*)/g)].map((found) => found[1]!));
  for (const tag of ['html', 'body']) tags.add(tag);
  const reaches = (selector: string): boolean => {
    if (/:(hover|active|focus|focus-visible|focus-within|checked|disabled)\b/.test(selector.replace(/:not\([^()]*\)/g, ''))) return false;
    const bare = selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
    if (/\[data-tone=/.test(bare) && !/\[data-tone=["']?buy/.test(bare)) return false;
    // `:where(.a, .b)` is reached through any one of its choices.
    const lists = [...bare.matchAll(/:(?:is|where)\(([^()]*)\)/g)].map((found) => found[1]!);
    if (lists.some((list) => !list.split(',').some(reaches))) return false;
    const plain = bare.replace(/:(?:is|where)\([^()]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+/g, ' ');
    if ([...plain.matchAll(/\.([\w-]+)/g)].some((found) => !classes.has(found[1]!))) return false;
    return !plain.replace(/[.#][\w-]+/g, ' ').match(/[a-z][\w-]*/gi)?.some((tag) => !tags.has(tag.toLowerCase()));
  };
  const root = postcss.parse(css);
  root.walkAtRules(/keyframes$/i, (rule) => { rule.remove(); });
  root.walkAtRules('font-face', (rule) => {
    // The two faces index.html already preloads; the rest come with the app's stylesheet.
    if (!/(archivo|bricolage)-latin\.woff2/.test(rule.toString())) rule.remove();
  });
  root.walkRules((rule: Rule) => {
    rule.selectors = rule.selectors.filter(reaches);
    if (!rule.selector.trim()) { rule.remove(); return; }
    rule.walkDecls(/^(animation|transition|will-change)/, (decl) => { decl.remove(); });
  });
  // Variables nothing left here reads, until none are left over.
  for (let before = -1; before !== root.toString().length;) {
    before = root.toString().length;
    const read = new Set([...root.toString().matchAll(/var\(\s*(--[\w-]+)/g)].map((found) => found[1]!));
    root.walkDecls(/^--/, (decl) => { if (!read.has(decl.prop)) decl.remove(); });
  }
  root.walkAtRules('property', (rule) => { rule.remove(); });
  const empty = (box: Container) => box.nodes?.length === 0;
  root.walkRules((rule) => { if (empty(rule)) rule.remove(); });
  for (let again = true; again;) {
    again = false;
    root.walkAtRules((rule: AtRule) => { if (rule.nodes && empty(rule)) { rule.remove(); again = true; } });
  }
  root.walkComments((comment) => { comment.remove(); });
  return root.toString().replace(/\s*\n\s*/g, '');
}

export function firstScreen(): Plugin {
  return {
    name: 'figmark-first-screen',
    enforce: 'post',
    apply: 'build',
    async generateBundle(_, bundle) {
      const chunks = Object.values(bundle).flatMap((item) => (item.type === 'chunk' ? [item] : []));
      const named = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
      const sheets = new Set<string>();
      const seen = new Set<string>();
      // A chunk's styles come after those of what it imports, as the page links them.
      const collect = (name: string) => {
        if (seen.has(name)) return;
        seen.add(name);
        const chunk = named.get(name);
        chunk?.imports.forEach(collect);
        chunk?.viteMetadata?.importedCss.forEach((sheet) => sheets.add(sheet));
      };
      const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === 'main');
      const home = chunks.find((chunk) => Object.keys(chunk.modules).some((id) => id.endsWith('/src/pages/FeedPage.tsx')));
      if (!entry || !home) { this.error('first screen: Home is not in the build'); return; }
      collect(entry.fileName);
      collect(home.fileName);
      const css = [...sheets].map((name) => {
        const sheet = bundle[name];
        return sheet?.type === 'asset' ? String(sheet.source) : '';
      }).join('\n');

      const markup = trimmed(await drawHome());
      const index = bundle['index.html'];
      if (index?.type !== 'asset') { this.error('first screen: no index.html to write Home from'); return; }
      const put = (page: string, at: string, text: string) => {
        if (!page.includes(at)) this.error(`first screen: index.html has no ${at}`);
        return page.replace(at, () => text + at);
      };
      let page = String(index.source);
      page = put(page, '<script src="/boot/viewport.js">', '<meta name="figmark-first" content="" />\n    ');
      // The wave at the foot of the band, only named in the styles: found late otherwise.
      const wave = Object.keys(bundle).find((name) => /buy-waves[^/]*\.svg$/.test(name));
      if (!wave) { this.error('first screen: no buy-waves.svg'); return; }
      page = put(page, '<script src="/boot/viewport.js">', `<link rel="preload" href="/${wave}" as="image" fetchpriority="high" />\n    `);
      // Before the app's stylesheet, so every rule of that still has the last word.
      page = put(page, '<link rel="preload" href="/fonts/archivo', `<style>${stylesFor(markup, css)}</style>\n    `);
      page = put(page, '<div class="fmload" aria-hidden="true">', `<div class="boot__page">${markup}</div>\n      `);
      page = put(page, '</body>', '  <script src="/boot/home.js"></script>\n  ');
      this.emitFile({ type: 'asset', fileName: 'app.html', source: String(index.source) });
      index.source = page;
    },
  };
}
