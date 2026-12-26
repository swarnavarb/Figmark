import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import postcss, { type AtRule, type Container, type Rule } from 'postcss';
import { build, type Plugin } from 'vite';

/**
 * Home's and Discover's first screens, on the glass before the app is.
 *
 * On a slow phone the app's code takes about three seconds to arrive, and the
 * loading screen was all there was to see. But a guest's first screen - the
 * header, what Figmark is, the way in - is the same for everybody, so the
 * build draws it once (src/firstScreen.tsx, with the app's own components) and
 * writes it, with just the styles it uses, into index.html, in the
 * loading screen's place. Azure answers `/` with index.html whatever its routes
 * say, so that file is Home's; the page without it is app.html, which every
 * other address falls back to (staticwebapp.config.json).
 * Discover's is written the same way into a page of its own, which /discover is
 * rewritten to: its header and tabs, over the skeletons its posts load into.
 * It hands over to the app without a visible change (components/Preloader.tsx).
 */

/** Whether this address opens on Home as nothing but Home. Runs in the browser. */
const HOME_IS_OPEN = "location.pathname === '/' && !location.search && !location.hash";

/** Discover as it opens: a tab or a search in the address draws something else, and so does a screen with room for its second column (DeskColumns.tsx). */
const DISCOVER_IS_OPEN = "location.pathname === '/discover' && !location.search && !location.hash && !matchMedia('(min-width: 1100px)').matches";

/** Whether the first screen written into this page (its figmark-first meta) is the one the address opens. */
export const FIRST_IS_OPEN = `(function (meta) {
    return Boolean(meta) && (meta.content === 'discover' ? ${DISCOVER_IS_OPEN} : ${HOME_IS_OPEN});
  })(document.querySelector('meta[name="figmark-first"]'))`;

/** The page /discover is answered with. Not discover.html: Azure would answer /discover with that by itself, or redirect. */
const DISCOVER_FILE = 'first-discover.html';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The markup, from the app's own components, built for Node and run once. */
async function drawScreens(): Promise<{ home: string; discover: string }> {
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
    const module = await import(pathToFileURL(file).href) as { homeMarkup: () => string; discoverMarkup: () => string };
    const home = module.homeMarkup();
    const discover = module.discoverMarkup();
    // React marks a part it gave up on, which would leave a hole here.
    if (home.includes('<!--$!-->') || !home.includes('fmintro')) throw new Error('first screen: Home did not draw');
    if (discover.includes('<!--$!-->') || !discover.includes('dischero__title')) throw new Error('first screen: Discover did not draw');
    return { home, discover };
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
function stylesFor(markup: string, css: string, tone: 'buy' | 'discover'): string {
  const classes = new Set([...markup.matchAll(/ class="([^"]*)"/g)].flatMap((found) => found[1]!.split(/\s+/)));
  const tags = new Set([...markup.matchAll(/<([a-z][\w-]*)/g)].map((found) => found[1]!));
  for (const tag of ['html', 'body']) tags.add(tag);
  const reaches = (selector: string): boolean => {
    if (/:(hover|active|focus|focus-visible|focus-within|checked|disabled)\b/.test(selector.replace(/:not\([^()]*\)/g, ''))) return false;
    const bare = selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
    if (/\[data-tone=/.test(bare) && !new RegExp(`\\[data-tone=["']?${tone}`).test(bare)) return false;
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
      // A chunk's styles come after those of what it imports, as the page links them.
      const stylesOf = (...from: string[]): string => {
        const sheets = new Set<string>();
        const seen = new Set<string>();
        const collect = (name: string) => {
          if (seen.has(name)) return;
          seen.add(name);
          const chunk = named.get(name);
          chunk?.imports.forEach(collect);
          chunk?.viteMetadata?.importedCss.forEach((sheet) => sheets.add(sheet));
        };
        from.forEach(collect);
        return [...sheets].map((name) => {
          const sheet = bundle[name];
          return sheet?.type === 'asset' ? String(sheet.source) : '';
        }).join('\n');
      };
      const holding = (page: string) => chunks.find((chunk) => Object.keys(chunk.modules).some((id) => id.endsWith(`/src/pages/${page}.tsx`)));
      const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === 'main');
      const home = holding('FeedPage');
      const discover = holding('DiscoverPage');
      if (!entry || !home || !discover) { this.error('first screen: Home or Discover is not in the build'); return; }

      const drawn = await drawScreens();
      const index = bundle['index.html'];
      if (index?.type !== 'asset') { this.error('first screen: no index.html to write Home from'); return; }
      const plain = String(index.source);
      const put = (page: string, at: string, text: string) => {
        if (!page.includes(at)) this.error(`first screen: index.html has no ${at}`);
        return page.replace(at, () => text + at);
      };
      /** The plain page with one first screen, and the styles it uses, written into it. */
      const write = (name: 'home' | 'discover', tone: 'buy' | 'discover', css: string): string => {
        const markup = trimmed(drawn[name]);
        let page = put(plain, '<script src="/boot/viewport.js">', `<meta name="figmark-first" content="${name}" />\n    `);
        // Before the app's stylesheet, so every rule of that still has the last word.
        page = put(page, '<link rel="preload" href="/fonts/archivo', `<style>${stylesFor(markup, css, tone)}</style>\n    `);
        page = put(page, '<div class="fmload" aria-hidden="true">', `<div class="boot__page">${markup}</div>\n      `);
        return put(page, '</body>', '  <script src="/boot/home.js"></script>\n  ');
      };
      // The wave at the foot of the band, only named in the styles: found late otherwise.
      const wave = Object.keys(bundle).find((name) => /buy-waves[^/]*\.svg$/.test(name));
      if (!wave) { this.error('first screen: no buy-waves.svg'); return; }
      this.emitFile({ type: 'asset', fileName: 'app.html', source: plain });
      this.emitFile({ type: 'asset', fileName: DISCOVER_FILE, source: write('discover', 'discover', stylesOf(entry.fileName, discover.fileName)) });
      index.source = put(write('home', 'buy', stylesOf(entry.fileName, home.fileName)),
        '<script src="/boot/viewport.js">', `<link rel="preload" href="/${wave}" as="image" fetchpriority="high" />\n    `);
    },
  };
}
