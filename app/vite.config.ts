import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import postcss, { type AtRule, type Plugin as PostcssPlugin, type Root, type Rule } from 'postcss';
import { defineConfig, type Plugin } from 'vite';
import { FIRST_IS_OPEN, firstScreen } from './vite.first-screen';

/** The pages people arrive on from outside, and the file each is written in. */
const ARRIVALS: [path: string, module: string][] = [
  ['^/$', 'FeedPage.tsx'],
  ['^/discover', 'DiscoverPage.tsx'],
  ['^/listing/', 'ListingPage.tsx'],
  ['^/shop$', 'ShopPage.tsx'],
  ['^/social$', 'SocialPage.tsx'],
  ['^/order/', 'OrderPage.tsx'],
  ['^/purchases$', 'PurchasesPage.tsx'],
  ['^/services', 'ServicesPage.tsx'],
  ['^/welcome', 'WelcomePage.tsx'],
];

/**
 * A page's own code is asked for with the app's, not after it.
 *
 * Each page is a chunk the app imports once it is running, so on a phone the
 * page's files were not even requested for the first two seconds. This writes
 * /boot/pages.js, which knows the files of the pages above and starts fetching
 * the one being opened straight away, with the answers it opens on; the app's
 * import and requests then find them there.
 * A file of its own, as the rest of /boot is, because the CSP refuses inline script.
 */
function pagesFirst(): Plugin {
  return {
    name: 'figmark-pages-first',
    enforce: 'post',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html, context) => (context.filename.endsWith('index.html')
        ? html.replace('<script src="/boot/tone.js"></script>', '<script src="/boot/tone.js"></script>\n    <script src="/boot/pages.js"></script>')
        : html),
    },
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).flatMap((item) => (item.type === 'chunk' ? [item] : []));
      const named = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
      const reach = (from: string, seen = new Set<string>()): Set<string> => {
        if (seen.has(from)) return seen;
        seen.add(from);
        for (const next of named.get(from)?.imports ?? []) reach(next, seen);
        return seen;
      };
      const main = chunks.find((chunk) => chunk.isEntry && chunk.name === 'main');
      const already = main ? reach(main.fileName) : new Set<string>();
      const pages = ARRIVALS.map(([path, module]) => {
        const home = chunks.find((chunk) => Object.keys(chunk.modules).some((id) => id.endsWith(`/src/pages/${module}`)));
        if (!home) this.error(`boot/pages.js: no chunk holds ${module}`);
        const js = [...reach(home!.fileName)].filter((name) => !already.has(name));
        const css = js.flatMap((name) => [...(named.get(name)?.viteMetadata?.importedCss ?? [])]);
        return [path, js, css];
      });
      const source = `(function () {
  var pages = ${JSON.stringify(pages)};
  var add = function (rel, href, as) {
    var link = document.createElement('link');
    link.rel = rel; link.href = '/' + href; link.crossOrigin = '';
    if (as) link.as = as;
    document.head.appendChild(link);
  };
  document.documentElement.setAttribute('data-opening', '');
  // Somebody new at the front door is sent to the welcome tour (src/main.tsx), so
  // Home's first screen is not theirs to see and its reads are not theirs to wait for.
  // Keep in step with src/onboarding.ts.
  var member = false, returning = false, newcomer = false;
  try {
    member = localStorage.getItem('figmark:member') === '1';
    returning = member || localStorage.getItem('figmark.returning') === '1';
    newcomer = location.pathname === '/' && !returning && localStorage.getItem('figmark.onboarded') !== '1';
  } catch (e) { /* Storage refused: a guest's Home, until the app says otherwise. */ }
  var path = newcomer ? '/welcome' : location.pathname;
  // The tour is violet to the top edge, the bar under the clock included (.boottop in loader.css).
  if (path === '/welcome') document.documentElement.setAttribute('data-tour', '');
  // Home's own first screen, or Discover's, is in the page (vite.first-screen.ts): shown in the logo's place.
  if (!newcomer && ${FIRST_IS_OPEN}) {
    document.documentElement.setAttribute('data-first', '');
    if (member) document.documentElement.setAttribute('data-member', '');
    if (returning) document.documentElement.setAttribute('data-returning', '');
  }
  // The answers the page starts with, asked for now rather than once it runs.
  add('preload', 'api/bootstrap', 'fetch');
  if (path === '/' && !location.search) add('preload', 'api/feed?sort=newest', 'fetch');
  // An item's own address, spelled as the app spells it (warmListingRead in
  // src/pageLoaders.ts, viewSourceFor in src/cameFrom.ts): any difference would
  // be a second request, and count the view twice.
  var item = /^\\/listing\\/([^/]+)/.exec(location.pathname);
  if (item) {
    try {
      var asked = new URLSearchParams(location.search), sent = new URLSearchParams(), ref = asked.get('ref'), from = 'direct';
      if (ref) { sent.set('ref', ref); from = 'affiliate'; }
      else if (asked.get('post')) from = 'channel';
      else if (asked.get('via')) from = 'share';
      else if (document.referrer && new URL(document.referrer).host !== location.host) from = 'external';
      sent.set('from', from);
      add('preload', 'api/listings/' + encodeURIComponent(decodeURIComponent(item[1])) + '?' + sent, 'fetch');
    } catch (e) { /* An address the app will refuse too. */ }
  }
  if (/^\\/discover\\/?$/.test(location.pathname)) {
    var plain = true;
    try { plain = (localStorage.getItem('figmark.discover.interests') || '[]') === '[]'; } catch (e) { /* Storage refused: nothing stored. */ }
    if (plain) add('preload', 'api/social/discover?stream=1', 'fetch');
    add('preload', 'api/social/discover?lists=1&finds=0', 'fetch');
    add('preload', 'api/social/discover?finds=1', 'fetch');
  }
  pages.some(function (page) {
    if (!new RegExp(page[0]).test(path)) return false;
    page[1].forEach(function (file) { add('modulepreload', file); });
    page[2].forEach(function (file) { add('preload', file, 'style'); });
    return true;
  });
})();
`;
      this.emitFile({ type: 'asset', fileName: 'boot/pages.js', source });
    },
  };
}

/**
 * The loading screen paints before anything else has arrived.
 *
 * Its rules are written into index.html rather than linked, which saves a
 * round trip. And the app's own stylesheet, which Vite links in the head, no
 * longer blocks that first paint: a head stylesheet holds back the whole page
 * until it has downloaded, so the loading screen used to appear only after
 * 65 KB of styles it does not use. It is fetched at the same priority as before
 * (the preload), but applied by main.tsx, and the loading screen covers the
 * page until it is in (components/Preloader.tsx). The CSP allows inline styles
 * and no inline script, so the switch is made from the bundle, not an onload.
 */
function bootFirst(): Plugin {
  const loader = fileURLToPath(new URL('public/boot/loader.css', import.meta.url));
  return {
    name: 'figmark-boot-first',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        if (!context.filename.endsWith('index.html')) return html;
        const rules = readFileSync(loader, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\s*\n\s*/g, ' ')
          .trim();
        let page = html.replace(/<link rel="stylesheet" href="\/boot\/loader\.css"\s*\/?>/, `<style>${rules}</style>`);
        if (context.bundle) {
          page = page.replace(
            /<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">/g,
            '<link rel="preload" as="style" crossorigin href="$1">\n    <link rel="stylesheet" crossorigin href="$1" media="print" data-fm-css>',
          );
        }
        return page;
      },
    },
  };
}

/**
 * Motion follows the reader's choice, not only the phone's.
 *
 * The stylesheets say what changes with reduced motion the usual way, in
 * `@media (prefers-reduced-motion: reduce)` blocks (and a few
 * `no-preference` ones). A media query cannot be switched off from a menu, so
 * each block is rewritten here: its rules move out of the query and under
 * `:where(:root[data-motion="reduced"])` (or `:not(...)` for no-preference), which
 * src/motion.ts sets from the profile menu's switch, falling back to the
 * phone's own setting. Any other condition in the same query stays a query.
 */
const MOTION_FEATURE = /\(\s*prefers-reduced-motion\s*:\s*(reduce|no-preference)\s*\)/;
// In :where(), so a rule weighs exactly what it did inside the query and the
// cascade between rules is unchanged.
const MOTION_ON = '[data-motion="reduced"]';
const MOTION_OFF = ':not([data-motion="reduced"])';

function underMotion(selector: string, scope: string): string {
  const trimmed = selector.trim();
  // The root itself: the condition goes on it rather than above it.
  const root = trimmed.match(/^(html|:root)(?![\w-])/);
  if (root) return `${root[1]}:where(${scope})${trimmed.slice(root[1]!.length)}`;
  return `:where(:root${scope}) ${trimmed}`;
}

const motionFollowsChoice: PostcssPlugin = {
  postcssPlugin: 'figmark-motion-follows-choice',
  AtRule: {
    media(atRule) {
      const found = atRule.params.match(MOTION_FEATURE);
      if (!found) return;
      const scope = found[1] === 'reduce' ? MOTION_ON : MOTION_OFF;
      atRule.walkRules((rule) => {
        // Keyframe steps (from, 50%) are not selectors.
        if (rule.parent?.type === 'atrule' && /keyframes$/i.test((rule.parent as AtRule).name)) return;
        rule.selectors = rule.selectors.map((selector) => underMotion(selector, scope));
      });
      const rest = atRule.params
        .replace(MOTION_FEATURE, '')
        .replace(/^\s*and\s+|\s+and\s*$/gi, '')
        .replace(/\s+and\s+and\s+/gi, ' and ')
        .trim();
      if (rest) atRule.params = rest;
      else atRule.replaceWith(...(atRule.nodes ?? []));
    },
  },
};

/**
 * Hover belongs to a mouse.
 *
 * A phone has no hover, but it fakes one on every tap and keeps it until the
 * next tap somewhere else: a card tapped to open it stays lifted when you come
 * back, a button stays lit after its job is done. So every `:hover` rule moves
 * under `@media (hover: hover) and (pointer: fine)`, here at build time rather
 * than by hand in each of the stylesheets' ~180 hover rules, and a new one is
 * covered without anyone remembering to.
 *
 * Only the `:hover` selectors move. In `.x:hover, .x:active { … }` the
 * `:active` half stays where it was, so a finger still gets press feedback and
 * a keyboard still gets `:focus-visible`. The moved copy goes straight after
 * the rule it came from, so source order, and with it the cascade, is
 * unchanged. Rules already inside a hover query are left alone.
 */
const HOVER_QUERY = '(hover: hover) and (pointer: fine)';
const hoverMoved = new WeakSet<Rule>();

function insideHoverQuery(rule: Rule): boolean {
  for (let node: Rule['parent'] | Root['parent'] = rule.parent; node; node = node.parent) {
    if (node.type !== 'atrule') continue;
    const at = node as AtRule;
    if (/keyframes$/i.test(at.name)) return true;
    if (at.name === 'media' && /\bhover\b/.test(at.params)) return true;
  }
  return false;
}

const hoverNeedsAPointer: PostcssPlugin = {
  postcssPlugin: 'figmark-hover-needs-a-pointer',
  Rule(rule) {
    if (hoverMoved.has(rule) || !rule.selector.includes(':hover') || insideHoverQuery(rule)) return;
    const hover = rule.selectors.filter((selector) => selector.includes(':hover'));
    const rest = rule.selectors.filter((selector) => !selector.includes(':hover'));
    const moved = rule.clone({ selectors: hover });
    hoverMoved.add(moved);
    const query = postcss.atRule({ name: 'media', params: HOVER_QUERY });
    query.append(moved);
    rule.after(query);
    if (rest.length) rule.selectors = rest;
    else rule.remove();
  },
};

export default defineConfig({
  plugins: [react(), bootFirst(), pagesFirst(), firstScreen()],
  css: {
    postcss: { plugins: [motionFollowsChoice, hoverNeedsAPointer] },
  },
  resolve: {
    alias: {
      // The domain model is shared with the API rather than duplicated, so a
      // change to a wire contract breaks the typecheck on both sides at once.
      '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
      // MediaPipe's WebAssembly, which its package does not export: imported
      // with ?url, so it is served from this site under a hashed name.
      '@mediapipe-wasm': fileURLToPath(new URL('node_modules/@mediapipe/tasks-vision/wasm', import.meta.url)),
    },
  },
  server: {
    // Mirrors the Static Web Apps routing, so `/api/*` works the same locally
    // as it does in the deployed app.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:7071',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    // No source maps: the whole of dist is deployed, so a map - linked or
    // not - hands the original source to anybody who asks for it.
    sourcemap: false,
    rollupOptions: {
      // Two entry points, two bundles. The operations console shares nothing
      // with the marketplace but the API and the stylesheet: it is a different
      // audience, a different risk profile, and eventually a different host, so
      // it must not be reachable by clicking around inside the app.
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        admin: fileURLToPath(new URL('admin.html', import.meta.url)),
      },
      output: {
        // Dozens of one-kilobyte files each cost a trip: small ones that are
        // always wanted together travel together.
        experimentalMinChunkSize: 4_000,
        // React and the router change far less often than the app: kept in a
        // chunk of their own, a deploy of the app leaves them cached.
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'vendor';
          return undefined;
        },
      },
    },
  },
});
