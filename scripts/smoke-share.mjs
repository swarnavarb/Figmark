/**
 * Sharing out of the app: opens, sends, invites, a shop's growth quests and
 * the link previews WhatsApp and the rest read.
 *
 * Calls the compiled handlers directly, the way smoke-api does, against the
 * in-memory store. Run `npm run build:api` first.
 */
import assert from 'node:assert/strict';
import { fixtures, useFixtures } from './fixtures.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The app's index.html, as the preview route reads it - from disk, the way the dev server serves it.
const shellDir = mkdtempSync(join(tmpdir(), 'figmark-og-'));
process.env.FIGMARK_SHELL_FILE = join(shellDir, 'index.html');
writeFileSync(process.env.FIGMARK_SHELL_FILE, '<!doctype html><html><head><meta charset="UTF-8" /><title>Figmark</title><meta property="og:title" content="old" /></head><body><div id="root"></div><script type="module" src="/assets/main.js"></script></body></html>');

const fns = new URL('../api/dist/api/src/functions/', import.meta.url);
const shared = new URL('../api/dist/shared/', import.meta.url);
const { loginRoute: login, signupRoute: rawSignup, meRoute: me } = await import(new URL('auth-routes.js', fns));
const { verifiedSignup } = await import('./verified-signup.mjs');
const signup = verifiedSignup(rawSignup);
const {
  createListingRoute: createListingRaw, affiliateLinkRoute: affiliateLink, openShortLinkRoute: openShortLink,
  createOrderRoute: createOrder, editListingRoute: editListing, bumpListingRoute: bump,
} = await import(new URL('catalog-routes.js', fns));
const {
  logShareRoute: logShare, myInviteRoute: myInvite, openInviteRoute: openInvite,
  growthRoute: growth, growthClaimRoute: claimGrowth,
} = await import(new URL('share-routes.js', fns));
const { ogRoute: og, ogCardRoute: ogCard, linkPreviewRoute: linkPreview, injectMeta, trustedOrigin } = await import(new URL('og-routes.js', fns));
const { questMeRoute: questMe, questClaimRoute: questClaim } = await import(new URL('quest-routes.js', fns));
const { questView, emptyQuestState, XP } = await import(new URL('quest.js', shared));
const { growthView, claimGrowth: claimRule } = await import(new URL('store-growth.js', shared));
await useFixtures();
const { getRepository } = await import(new URL('../api/dist/api/src/data/index.js', import.meta.url));

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
const BROWSER = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/128 Mobile Safari/537.36';
const req = ({ headers = {}, body, query = {}, params = {} } = {}) => ({
  headers: new Headers(headers),
  query: new URLSearchParams(query),
  params,
  json: async () => {
    if (body === undefined) throw new Error('no body');
    return body;
  },
});
const cookiesOf = (response) => [...(response.headers?.entries?.() ?? [])]
  .filter(([name]) => name.toLowerCase() === 'set-cookie').map(([, value]) => value);
const cookieHeader = (lines) => lines.map((line) => line.split(';')[0]).join('; ');

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

let seq = 0;
const newPerson = async (name, headers = {}) => {
  seq += 1;
  const made = await signup(req({
    headers,
    body: { acceptTerms: true, displayName: name, email: `share${seq}@figmark.example`, phone: `+91900006${String(1000 + seq).slice(-4)}`, password: 'longenough1' },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return { id: made.jsonBody.user.id, headers: { authorization: `Bearer ${made.jsonBody.token}` } };
};

const session = await login(req({ body: { identifier: 'demo@figmark.in', password: 'figmark123' } }), ctx);
const shop = { id: session.jsonBody.user.id, headers: { authorization: `Bearer ${session.jsonBody.token}` } };
const repository = await getRepository();

/* ── The quest rules ───────────────────────────────────────────────────── */
console.log('quest rules');

const facts = (over = {}) => ({
  orders: [], reviewsWritten: [], ratingsReceived: [], pageRatings: [], likes: [], follows: [], posts: [], wants: { total: 0, week: '', inWeek: 0, month: '', inMonth: 0 },
  disputesLost: 0, collection: [], hasBio: false, hasTags: false, shares: 0, referredSales: 0,
  shareOpens: [], sharesSent: [], invites: [], invitedSellers: 0, ...over,
});

await check('sharing is a quest every day, opens every week and a friend every month', async () => {
  const view = questView('u1', facts(), emptyQuestState());
  const ids = view.tasks.map((task) => task.id);
  assert.ok(ids.includes('daily-share1'));
  assert.ok(ids.includes('weekly-opens2'));
  assert.ok(ids.includes('monthly-invite1'));
});

await check('making a link earns nothing; somebody opening it does', async () => {
  const linksOnly = questView('u1', facts({ shares: 12 }), emptyQuestState());
  assert.equal(linksOnly.tasks.find((task) => task.id === 'ms-shares-1').progress, 0, 'a link nobody opened is not a share');
  assert.equal(linksOnly.xp, 0);
  const now = new Date().toISOString();
  const opened = questView('u1', facts({ shareOpens: [{ createdAt: now }, { createdAt: now }] }), emptyQuestState());
  assert.equal(opened.tasks.find((task) => task.id === 'weekly-opens2').claimable, true);
  assert.ok(opened.breakdown.some((line) => line.label === 'People who opened your links' && line.xp > 0));
});

await check('a seller you brought in is worth five friends', async () => {
  const view = questView('u1', facts({ invitedSellers: 1 }), emptyQuestState());
  assert.equal(view.breakdown.find((line) => line.label === 'Shops you brought in').xp, 5 * XP.invite, 'five friends at the invite rate');
  assert.equal(view.tasks.find((task) => task.id.startsWith('ms-scouts-')).claimable, true);
});

/* Every listing says how long it takes to arrive; these are about sharing, so they all take a typical one. */
const createListing = (request, ctx) => createListingRaw({
  ...request, headers: request.headers, query: request.query, params: request.params,
  json: async () => ({ deliveryEta: { minDays: 20, maxDays: 25 }, ...(await request.json()) }),
}, ctx);

/* ── Opens ─────────────────────────────────────────────────────────────── */
console.log('\nopens');

const listing = (await createListing(req({
  headers: shop.headers,
  body: { title: 'Shared Figure', priceMinor: 30_000, quantityAvailable: 5, affiliateMinor: 3_000, category: 'Figures', tags: ['figure'] },
}), ctx)).jsonBody.listing;
const sharer = await newPerson('Sharer Sam');
const { code: refCode } = (await affiliateLink(req({ headers: sharer.headers, params: { id: listing.id }, body: {} }), ctx)).jsonBody;

await check('a friend opening a shared link counts once, however often they tap it', async () => {
  // A response carries one cookie on Azure, and opening the link needs it for
  // the referral - so the visitor cookie comes first, from /api/auth/me.
  const landed = cookiesOf(await me(req({ headers: { 'user-agent': BROWSER } }), ctx));
  assert.ok(landed.some((line) => line.startsWith('fm_vid=')), 'a guest gets a visitor cookie so a second tap is recognised');
  assert.deepEqual(cookiesOf(await me(req({ headers: { 'user-agent': BROWSER, cookie: cookieHeader(landed) } }), ctx)), [], 'and only once');
  const first = await openShortLink(req({ headers: { 'user-agent': BROWSER, cookie: cookieHeader(landed) }, params: { code: refCode } }), ctx);
  assert.equal(first.status, 200);
  const sent = cookiesOf(first);
  assert.equal(sent.length, 1, 'one Set-Cookie per response');
  assert.ok(sent[0].startsWith('fm_ref='), 'and it is the referral');
  await openShortLink(req({ headers: { 'user-agent': BROWSER, cookie: cookieHeader([...landed, ...sent]) }, params: { code: refCode } }), ctx);
  assert.equal((await repository.getUserById(sharer.id)).shareOpens.length, 1);
});

await check('preview bots and the sharer themselves are not opens', async () => {
  await openShortLink(req({ headers: { 'user-agent': 'WhatsApp/2.23.20.0 A' }, params: { code: refCode } }), ctx);
  await openShortLink(req({ headers: { 'user-agent': 'facebookexternalhit/1.1' }, params: { code: refCode } }), ctx);
  await openShortLink(req({ headers: { ...sharer.headers, 'user-agent': BROWSER }, params: { code: refCode } }), ctx);
  assert.equal((await repository.getUserById(sharer.id)).shareOpens.length, 1);
});

await check('the shop hears of a visit through anybody\'s link to its items', async () => {
  const owner = await repository.getUserById(shop.id);
  assert.equal(owner.sellerProfile.growth.opens.length, 1);
});

await check('a signed-in friend is one visitor across browsers', async () => {
  const friend = await newPerson('Friend Fran');
  await openShortLink(req({ headers: { ...friend.headers, 'user-agent': BROWSER }, params: { code: refCode } }), ctx);
  await openShortLink(req({ headers: { ...friend.headers, 'user-agent': 'Mozilla/5.0 (iPhone)' }, params: { code: refCode } }), ctx);
  assert.equal((await repository.getUserById(sharer.id)).shareOpens.length, 2);
});

/* ── Sends ─────────────────────────────────────────────────────────────── */
console.log('\nsends');

await check('a send pays the daily quest, and only a known kind and channel is accepted', async () => {
  const bad = await logShare(req({ headers: sharer.headers, body: { kind: 'spam', via: 'whatsapp' } }), ctx);
  assert.equal(bad.status, 400);
  const ok = await logShare(req({ headers: sharer.headers, body: { kind: 'booked', via: 'whatsapp', target: listing.id } }), ctx);
  assert.equal(ok.status, 200);
  const view = (await questMe(req({ headers: sharer.headers }), ctx)).jsonBody.view;
  const daily = view.tasks.find((task) => task.id === 'daily-share1');
  assert.equal(daily.claimable, true);
  const claimed = await questClaim(req({ headers: sharer.headers, body: { taskId: 'daily-share1' } }), ctx);
  assert.equal(claimed.status, 200);
  assert.ok(claimed.jsonBody.gained > 0);
});

await check('a post inside Figmark counts as a send', async () => {
  const before = (await repository.getUserById(sharer.id)).shareLog.length;
  const ok = await logShare(req({ headers: sharer.headers, body: { kind: 'item', via: 'post', target: listing.id } }), ctx);
  assert.equal(ok.status, 200);
  const log = (await repository.getUserById(sharer.id)).shareLog;
  assert.equal(log.length, before + 1);
  assert.equal(log.at(-1).via, 'post');
});

await check('a send for a shop counts for its growth only when the sender helps run it', async () => {
  await logShare(req({ headers: sharer.headers, body: { kind: 'shop', via: 'native', storeId: shop.id } }), ctx);
  assert.equal((await repository.getUserById(shop.id)).sellerProfile.growth.shares?.length ?? 0, 0);
  await logShare(req({ headers: shop.headers, body: { kind: 'shop', via: 'native', storeId: shop.id } }), ctx);
  assert.equal((await repository.getUserById(shop.id)).sellerProfile.growth.shares.length, 1);
});

/* ── Invites ───────────────────────────────────────────────────────────── */
console.log('\ninvites');

await check('an invite opened signed out files the new account under whoever sent it', async () => {
  const mine = (await myInvite(req({ headers: sharer.headers }), ctx)).jsonBody;
  assert.match(mine.path, /^\/i\/[A-Za-z0-9]{6}$/);
  assert.equal((await myInvite(req({ headers: sharer.headers }), ctx)).jsonBody.code, mine.code, 'the same code every time');

  const opened = await openInvite(req({ headers: { 'user-agent': BROWSER }, params: { code: mine.code }, query: { as: 'seller' } }), ctx);
  assert.equal(opened.status, 200);
  assert.equal(opened.jsonBody.inviter.name, 'Sharer Sam');
  assert.equal(opened.jsonBody.asSeller, true);
  const cookies = cookiesOf(opened);
  assert.equal(cookies.length, 1, 'one Set-Cookie per response');
  assert.ok(cookies[0].startsWith('fm_inv='), 'and it is the invite, not the visitor cookie');

  const joined = await newPerson('Invited Ivy', { cookie: cookieHeader(cookies) });
  const account = await repository.getUserById(joined.id);
  assert.equal(account.invitedBy.userId, sharer.id);
  assert.equal(account.invitedBy.asSeller, true);
  const after = (await myInvite(req({ headers: sharer.headers }), ctx)).jsonBody;
  assert.equal(after.joined, 1);
  assert.equal(after.recent[0].name, 'Invited Ivy');
});

await check('an existing member signing in on a friend\'s invite is not counted as brought in', async () => {
  const { code } = (await myInvite(req({ headers: sharer.headers }), ctx)).jsonBody;
  const cookies = cookiesOf(await openInvite(req({ headers: { 'user-agent': BROWSER }, params: { code } }), ctx));
  const back = await login(req({ headers: { cookie: cookieHeader(cookies) }, body: { identifier: 'demo@figmark.in', password: 'figmark123' } }), ctx);
  assert.equal(back.status, 200);
  assert.equal((await repository.getUserById(shop.id)).invitedBy ?? null, null);
});

await check('an invite that was never issued leads nowhere', async () => {
  assert.equal((await openInvite(req({ params: { code: 'zzzzzz' } }), ctx)).status, 404);
});

/* ── A shop's growth quests ────────────────────────────────────────────── */
console.log('\ngrowth quests');

const blankTotals = () => ({
  completedSales: 0, affiliateSales: 0, affiliateItems: 0, posts: 0, followers: 0, likes: 0,
  ratingAverage: null, ratingCount: 0, stars: [0, 0, 0, 0, 0], tradeGoodReviews: 0, listings: 0, soldOut: 0, trust: 0,
  preOrders: 0, disputesLost: 0, ageDays: 0,
});
const blankFacts = () => ({
  shares: [], opens: [], posts: [], affiliateSales: [], sales: [], delivered: [], goodReviews: [], hearts: [],
  listed: [], follows: [], preOrdersRun: [], affiliateItems: 0, bestFill: 0, totals: blankTotals(),
});

await check('reviews, popularity, sales and marketing pay full; upkeep pays a token and no bump point', async () => {
  const now = new Date().toISOString();
  const stamps = (n) => Array.from({ length: n }, () => ({ at: now }));
  const facts = { ...blankFacts(), goodReviews: stamps(2), hearts: stamps(15), sales: stamps(3), listed: stamps(3) };
  const tasks = growthView(facts, undefined).tasks;
  const weekly = (key) => tasks.find((task) => task.id === `weekly-${key}`);
  for (const key of ['good2', 'hearts15', 'sales3']) {
    assert.equal(weekly(key).claimable, true, key);
    assert.equal(weekly(key).focus, true, key);
    assert.equal(weekly(key).bumps, 1, key);
  }
  assert.equal(weekly('list3').area, 'upkeep');
  assert.ok(weekly('list3').xp < weekly('sales3').xp, 'upkeep pays less than a focus quest of the same size');
  assert.equal(weekly('list3').bumps, 0);
  assert.equal(tasks.find((task) => task.id === 'daily-sale1').bumps, 0, 'daily quests pay XP only');
});

await check('growth quests count only what the server saw, and pay once per period', async () => {
  const now = new Date().toISOString();
  const facts = { ...blankFacts(), shares: [{ at: now }, { at: now }] };
  const view = growthView(facts, undefined);
  assert.equal(view.tasks.find((task) => task.id === 'weekly-share2').claimable, true);
  assert.equal(view.tasks.find((task) => task.id === 'weekly-visits5').claimable, false);
  const first = claimRule(facts, undefined, 'weekly-share2');
  assert.equal(first.state.spotlights, 1);
  assert.ok('refusal' in claimRule(facts, first.state, 'weekly-share2'), 'twice in one week is refused');
  assert.ok('refusal' in claimRule(facts, undefined, 'weekly-visits5'), 'unfinished is refused');
});

await check('only the people running a shop see its growth quests', async () => {
  assert.equal((await growth(req({ headers: sharer.headers, params: { ownerId: shop.id } }), ctx)).status, 403);
  const mine = await growth(req({ headers: shop.headers, params: { ownerId: shop.id } }), ctx);
  assert.equal(mine.status, 200);
  assert.ok(mine.jsonBody.view.tasks.some((task) => task.id === 'weekly-affiliate3'));
});

await check('a finished quest pays a bump point, and Bump spends it to put an item back on top', async () => {
  // A second send this week finishes "Share your shop twice".
  await logShare(req({ headers: shop.headers, body: { kind: 'item', via: 'whatsapp', target: listing.id, storeId: shop.id } }), ctx);
  const none = await bump(req({ headers: shop.headers, params: { id: listing.id }, body: {} }), ctx);
  assert.equal(none.status, 409, 'no bump points yet');
  assert.equal(none.jsonBody.error, 'no_bumps', 'the app sends the seller to the quests on this code');

  const claimed = await claimGrowth(req({ headers: shop.headers, params: { ownerId: shop.id }, body: { taskId: 'weekly-share2' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  assert.equal(claimed.jsonBody.view.bumps, 1);
  const again = await claimGrowth(req({ headers: shop.headers, params: { ownerId: shop.id }, body: { taskId: 'weekly-share2' } }), ctx);
  assert.equal(again.status, 409);

  assert.ok(claimed.jsonBody.level.points >= claimed.jsonBody.gained.xp, 'a collected quest counts on the shop level');

  const all = await claimGrowth(req({ headers: shop.headers, params: { ownerId: shop.id }, body: { all: true } }), ctx);
  assert.equal(all.status, 200, JSON.stringify(all.jsonBody));
  assert.ok(all.jsonBody.gained.quests >= 1, 'the day\'s share is still waiting');
  assert.equal(all.jsonBody.view.tasks.some((task) => task.claimable), false, 'collect all leaves nothing ready');
  assert.equal((await repository.getUserById(shop.id)).sellerProfile.levelCache, all.jsonBody.level.level, 'the level every name wears');
  const nothing = await claimGrowth(req({ headers: shop.headers, params: { ownerId: shop.id }, body: { all: true } }), ctx);
  assert.equal(nothing.status, 409);

  const stranger = await bump(req({ headers: sharer.headers, params: { id: listing.id }, body: {} }), ctx);
  assert.equal(stranger.status, 403);
  const lit = await bump(req({ headers: shop.headers, params: { id: listing.id }, body: {} }), ctx);
  assert.equal(lit.status, 200, JSON.stringify(lit.jsonBody));
  assert.equal(lit.jsonBody.bumps, all.jsonBody.view.bumps - 1);
  assert.equal((await repository.getListing(listing.id)).bumpedAt, lit.jsonBody.bumpedAt);
  const soon = await bump(req({ headers: shop.headers, params: { id: listing.id }, body: {} }), ctx);
  if (lit.jsonBody.bumps > 0) {
    assert.equal(soon.status, 429, 'a second Bump within the hour is refused');
    assert.equal((await repository.getUserById(shop.id)).sellerProfile.growth.spotlights, lit.jsonBody.bumps, 'and costs nothing');
  }
});

await check('with the shop out of points, Bump spends those of whoever pressed it', async () => {
  const owner = await repository.getUserById(shop.id);
  owner.sellerProfile.growth = { ...owner.sellerProfile.growth, spotlights: 0 };
  owner.quest = { ...(owner.quest ?? emptyQuestState()), bumps: 1 };
  await repository.updateUser(owner);
  const fresh = await repository.getListing(listing.id);
  fresh.bumpedAt = null;
  await repository.updateListing(fresh);
  const done = await bump(req({ headers: shop.headers, params: { id: listing.id }, body: {} }), ctx);
  assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
  assert.equal(done.jsonBody.spent, 'own');
  assert.equal(done.jsonBody.bumps, 0);
  assert.equal((await repository.getUserById(shop.id)).quest.bumpLog.length, 1);
  fresh.bumpedAt = null;
  await repository.updateListing(fresh);
  const empty = await bump(req({ headers: shop.headers, params: { id: listing.id }, body: {} }), ctx);
  assert.equal(empty.jsonBody.error, 'no_bumps');
});

await check('a person\'s weekly and monthly quests pay bump points too', async () => {
  const tasks = (await questMe(req({ headers: sharer.headers }), ctx)).jsonBody.view.tasks;
  for (const task of tasks) {
    const want = task.kind === 'weekly' ? 1 : task.kind === 'monthly' ? 2 : 0;
    assert.equal(task.bumps, want, task.id);
  }
});

/* ── Link previews ─────────────────────────────────────────────────────── */
console.log('\nlink previews');

const shell = '<!doctype html><html><head><meta charset="UTF-8" /><title>Figmark</title><meta name="description" content="old" /><meta property="og:title" content="old" /></head><body><div id="root"></div></body></html>';
const preview = async (path) => {
  const response = await og(req({ headers: { 'x-ms-original-url': `https://figmark.example${path}` } }), ctx);
  assert.equal(response.status, 200);
  assert.match(response.headers['Content-Type'], /text\/html/);
  return response.body;
};
const tag = (html, property) => html.match(new RegExp(`<meta property="${property}" content="([^"]*)"`))?.[1]?.replace(/&amp;/g, '&') ?? null;
const cardAt = async (image) => {
  const url = new URL(image);
  const [, , , , kind, name] = url.pathname.split('/');
  const response = await ogCard(req({ query: Object.fromEntries(url.searchParams), params: { kind, name } }), ctx);
  assert.equal(response.status, 200, `card for ${image}`);
  assert.equal(response.headers['Content-Type'], 'image/jpeg');
  assert.ok(response.body[0] === 0xff && response.body[1] === 0xd8, 'a real JPEG');
  assert.ok(response.body.byteLength <= 90_000, `small enough for a chat preview: ${response.body.byteLength}`);
  return response.body;
};

await check('the app\'s own page gets the link\'s tags in place of its defaults', async () => {
  const html = injectMeta(shell, { title: 'A & "B"', description: 'd', image: 'https://x/y.jpg', large: true, fallback: '/' }, 'https://x/r/abc');
  assert.equal((html.match(/<title>/g) ?? []).length, 1);
  assert.ok(html.includes('<title>A &amp; &quot;B&quot;</title>'), 'escaped');
  assert.ok(!html.includes('content="old"'), 'the defaults are gone');
  assert.ok(html.includes('<div id="root"></div>'), 'and the app still boots');
});

await check('an affiliate link unfolds into the item, its price and who shared it - inside the app itself', async () => {
  const html = await preview(`/r/${refCode}?m=booked`);
  assert.equal(tag(html, 'og:title'), 'Sharer booked a spot: Shared Figure');
  assert.match(tag(html, 'og:description'), /₹300/);
  assert.match(tag(html, 'og:image'), /^https:\/\/figmark\.example\//, 'an absolute image');
  assert.ok(html.includes('<script type="module" src="/assets/main.js">'), 'a person gets the app, at the same address');
  assert.ok(!html.includes('content="old"'));
});

await check('without the app shell, a person is still sent on to the item', async () => {
  const saved = process.env.FIGMARK_SHELL_FILE;
  process.env.FIGMARK_SHELL_FILE = join(shellDir, 'missing.html');
  try {
    const html = await preview(`/r/${refCode}`);
    assert.ok(html.includes(`url=/item/${listing.id}`), 'the address the app opens itself, not one that answers here again');
    assert.ok(!(await preview(`/listing/${listing.id}`)).includes('url=/listing/'), 'and never round in a circle');
    assert.equal(tag(html, 'og:title'), 'Shared Figure · ₹300');
  } finally {
    process.env.FIGMARK_SHELL_FILE = saved;
  }
});

await check("an item's own address, copied from the browser, unfolds into the item", async () => {
  const at = (path, agent) => og(req({ headers: {
    'x-ms-original-url': `https://figmark.example${path}`, ...(agent ? { 'user-agent': agent } : {}),
  } }), ctx);
  const chat = await at(`/listing/${listing.id}`, 'WhatsApp/2.23.20.0');
  assert.equal(tag(chat.body, 'og:title'), 'Shared Figure · ₹300');
  assert.match(tag(chat.body, 'og:image'), new RegExp(`/api/og/card/l/${listing.id}\\.jpg`));
  assert.equal(chat.headers['Cache-Control'], 'no-cache');
  assert.equal(tag((await at('/listing/nope')).body, 'og:image'), 'https://figmark.example/og/figmark.jpg');

  // A person gets the page whether or not the item can be read in time.
  repository.getListing = () => new Promise((resolve) => setTimeout(() => resolve(null), 3000).unref());
  try {
    const from = Date.now();
    const person = await at(`/listing/${listing.id}`, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1');
    assert.ok(Date.now() - from < 1500, 'not kept waiting');
    assert.ok(person.body.includes('<div id="root">'));
  } finally {
    delete repository.getListing;
  }

  const stored = await repository.getListing(listing.id);
  await repository.updateListing({ ...stored, privateFor: sharer.id });
  assert.equal(tag((await at(`/listing/${listing.id}`)).body, 'og:image'), 'https://figmark.example/og/figmark.jpg', 'a private deal says nothing');
  await repository.updateListing({ ...(await repository.getListing(listing.id)), privateFor: stored.privateFor ?? null });
});

await check('an invite and a seller invite unfold into their own cards', async () => {
  const { code } = (await myInvite(req({ headers: sharer.headers }), ctx)).jsonBody;
  assert.equal(tag(await preview(`/i/${code}`), 'og:title'), 'Sharer Sam invited you to Figmark');
  const seller = await preview(`/i/${code}?as=seller`);
  assert.equal(tag(seller, 'og:title'), 'Sharer Sam invited you to sell on Figmark');
  assert.match(tag(seller, 'og:image'), new RegExp(`^https://figmark\\.example/api/og/card/i/${code}\\.jpg\\?v=\\w+&as=seller$`));
  await cardAt(tag(seller, 'og:image'));
  await cardAt(tag(await preview(`/i/${code}`), 'og:image'));
});

await check('a moment link names it, and an unknown link still gets the brand card', async () => {
  const { code } = (await myInvite(req({ headers: sharer.headers }), ctx)).jsonBody;
  assert.equal(tag(await preview(`/s/l/${listing.id}?m=delivered&i=${code}`), 'og:title'), 'Sharer\'s Shared Figure just arrived');
  assert.equal(tag(await preview(`/s/l/${listing.id}?m=delivered`), 'og:title'), 'Shared Figure · ₹300', 'nobody to name, so the item speaks');
  assert.equal(tag(await preview('/s/l/nope'), 'og:image'), 'https://figmark.example/og/figmark.jpg');
});

await check('a spoofed host never reaches a card when the site\'s origins are configured', async () => {
  const site = ['https://figmark.example', 'https://figmark-*.example'];
  assert.equal(trustedOrigin('https://evil.example', site), 'https://figmark.example', 'an unknown host gets the real one');
  assert.equal(trustedOrigin('https://FIGMARK.example', site), 'https://figmark.example');
  assert.equal(trustedOrigin('https://figmark-development.example', site), 'https://figmark-development.example', 'an environment keeps its own');
  assert.equal(trustedOrigin('https://figmark-a.b.example', site), 'https://figmark.example', 'a wildcard spans one label only');
  assert.equal(trustedOrigin('https://figmark-.example', site), 'https://figmark.example');
  assert.equal(trustedOrigin('http://figmark.example', site), 'https://figmark.example', 'the scheme counts too');
  assert.equal(trustedOrigin('https://figmark.example:8443', site), 'https://figmark.example', 'and the port');
  assert.equal(trustedOrigin('not a url', site), 'https://figmark.example');
  assert.equal(trustedOrigin('http://localhost:4280', null), 'http://localhost:4280', 'unconfigured, the request is believed');
});

/* ── A discount through a link ─────────────────────────────────────────── */
console.log('\nlink discount');

const deal = (await createListing(req({
  headers: shop.headers,
  body: { title: 'Deal Figure', priceMinor: 30_000, quantityAvailable: 5, affiliateMinor: 3_000, affiliateOffMinor: 5_000, category: 'Figures', tags: ['figure'] },
}), ctx)).jsonBody.listing;
const { code: dealCode } = (await affiliateLink(req({ headers: sharer.headers, params: { id: deal.id }, body: {} }), ctx)).jsonBody;

await check('a shop can give buyers money off through a link, never more than leaves it a rupee', async () => {
  assert.deepEqual(deal.affiliate, { amountMinor: 3_000, buyerOffMinor: 5_000 });
  const greedy = (await createListing(req({
    headers: shop.headers,
    body: { title: 'Greedy', priceMinor: 30_000, quantityAvailable: 1, affiliateMinor: 3_000, affiliateOffMinor: 29_000, category: 'Figures', tags: [] },
  }), ctx)).jsonBody.listing;
  assert.equal(greedy.affiliate.buyerOffMinor, 30_000 - 3_000 - 100);
  const plain = (await createListing(req({
    headers: shop.headers,
    body: { title: 'No commission', priceMinor: 30_000, quantityAvailable: 1, affiliateMinor: null, affiliateOffMinor: 5_000, category: 'Figures', tags: [] },
  }), ctx)).jsonBody.listing;
  assert.equal(plain.affiliate ?? null, null, 'no commission, no link, no link discount');
  const edited = (await editListing(req({ headers: shop.headers, params: { id: greedy.id }, body: { affiliateOffMinor: null } }), ctx)).jsonBody.listing;
  assert.deepEqual(edited.affiliate, { amountMinor: 3_000 }, 'turning the discount off keeps the commission');
});

await check('the link preview leads with the discount', async () => {
  const html = await preview(`/r/${dealCode}`);
  assert.equal(tag(html, 'og:title'), 'Get ₹50 off · Deal Figure · ₹300');
  assert.match(tag(html, 'og:description'), /₹50 off with Sharer's link: ₹250 instead of ₹300/);
  assert.match(tag(html, 'og:description'), /Level \d+/, 'the shop and its level');
  assert.equal(tag(await preview(`/s/l/${deal.id}`), 'og:title'), 'Deal Figure · ₹300', 'a plain link takes nothing off');
});


await check('an item with no photo gets its own drawn picture, not the Figmark banner', async () => {
  const plain = tag(await preview(`/s/l/${deal.id}`), 'og:image');
  assert.match(plain, new RegExp(`^https://figmark\\.example/api/og/card/l/${deal.id}\\.jpg\\?v=`));
  const viaLink = tag(await preview(`/r/${dealCode}`), 'og:image');
  assert.match(viaLink, new RegExp(`&r=${dealCode}$`), 'the link\'s picture carries its discount');
  assert.notEqual(Buffer.compare(await cardAt(plain), await cardAt(viaLink)), 0, 'and draws it');
  const forged = await ogCard(req({ query: { r: 'nope1234' }, params: { kind: 'l', name: `${deal.id}.jpg` } }), ctx);
  assert.equal(forged.status, 200, 'a made-up code just draws the plain card');
  assert.equal((await ogCard(req({ params: { kind: 'l', name: 'nope.jpg' } }), ctx)).status, 404);
});

await check('an item with a photo is drawn at the size WhatsApp shows, never sent as the raw upload', async () => {
  const photographed = await repository.updateListing({
    ...(await repository.getListing(deal.id)),
    photos: [{ url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', isPrimary: true }],
  });
  const html = await preview(`/s/l/${photographed.id}`);
  const image = tag(html, 'og:image');
  assert.match(image, new RegExp(`^https://figmark\\.example/api/og/card/l/${deal.id}\\.jpg\\?v=`));
  assert.equal(tag(html, 'og:image:width'), '1200');
  assert.equal(tag(html, 'og:image:height'), '630');
  assert.equal(tag(html, 'og:image:type'), 'image/jpeg');
  const bytes = await cardAt(image);
  // A JPEG's size sits in its start-of-frame marker.
  const sof = bytes.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(sof > 0, 'a baseline JPEG');
  assert.deepEqual([bytes.readUInt16BE(sof + 7), bytes.readUInt16BE(sof + 5)], [1200, 630]);
});

await check('a shop and a person without a photo get drawn pictures too', async () => {
  const owner = await repository.getUserById(shop.id);
  const shopImage = tag(await preview(`/s/p/${owner.sellerProfile.username}`), 'og:image');
  assert.match(shopImage, /\/api\/og\/card\/p\//);
  await cardAt(shopImage);
  const person = await repository.getUserById(sharer.id);
  if (person.username) await cardAt(tag(await preview(`/s/p/${person.username}`), 'og:image'));
});

await check('a WebP photo is drawn on its card, which the renderer cannot do by itself', async () => {
  const { getPhotoStore } = await import(new URL('../api/dist/api/src/storage/index.js', import.meta.url));
  const { encodeWebp, loadWebp } = await import(new URL('../api/dist/api/src/storage/webp.js', import.meta.url));
  const { decodeJpeg } = await import(new URL('../api/dist/api/src/storage/compress.js', import.meta.url));
  await loadWebp();
  // One plain colour nothing else on a card has.
  const data = new Uint8Array(600 * 600 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([230, 20, 200, 255], i);
  const stored = await (await getPhotoStore()).upload(encodeWebp({ data, width: 600, height: 600 }, 80), 'image/webp', shop.id);
  const before = await repository.getListing(deal.id);
  await repository.updateListing({ ...before, photos: [{ id: 'pho_webp', url: stored.url, blobName: stored.blobName, isPrimary: true }] });
  try {
    const card = decodeJpeg(new Uint8Array(await cardAt(tag(await preview(`/listing/${deal.id}`), 'og:image'))));
    let pink = 0;
    for (let i = 0; i < card.data.length; i += 4) if (card.data[i] > 200 && card.data[i + 1] < 60 && card.data[i + 2] > 170) pink += 1;
    assert.ok(pink > 20_000, `${pink} pixels of the photo`);
  } finally {
    await repository.updateListing({ ...(await repository.getListing(deal.id)), photos: before.photos });
  }
});

await check('a Figmark link posted inside the app reads as its card, with no picture stored for it', async () => {
  const ask = (u) => linkPreview(req({ headers: { host: 'figmark.example' }, query: { u } }), ctx);
  const item = await ask(`https://figmark.example/s/l/${deal.id}?m=fill`);
  assert.equal(item.status, 200);
  assert.equal(item.jsonBody.href, `/listing/${deal.id}`);
  assert.match(item.jsonBody.title, /Deal Figure/);
  assert.match(item.jsonBody.image, /^\/api\/og\/card\/l\//, 'a drawn card, as a path on this site');
  assert.equal((await ask(`/listing/${deal.id}`)).jsonBody.href, `/listing/${deal.id}`, 'an item\'s own page too');
  assert.match((await ask(`/r/${dealCode}`)).jsonBody.title, /off/, 'an affiliate link leads with its discount');
  const owner = await repository.getUserById(shop.id);
  assert.match((await ask(`/s/p/${owner.sellerProfile.username}`)).jsonBody.title, /on Figmark$/);
  assert.equal((await ask('/s/l/nope')).status, 404, 'nothing behind it, no card');
  assert.equal((await ask('/orders/abc')).status, 404, 'only share addresses are read');
  assert.equal((await ask('https://evil.example/s/l/x')).status, 404);
});

await check('a buyer through the link pays less; anybody else pays the price', async () => {
  const friend = await newPerson('Deal Friend');
  await openShortLink(req({ headers: { ...friend.headers, 'user-agent': BROWSER }, params: { code: dealCode } }), ctx);
  const viaLink = await createOrder(req({ headers: friend.headers, body: { listingId: deal.id } }), ctx);
  assert.equal(viaLink.status, 201, JSON.stringify(viaLink.jsonBody));
  assert.equal(viaLink.jsonBody.order.unitPriceMinor, 25_000);
  assert.equal(viaLink.jsonBody.order.affiliate.buyerOffMinor, 5_000);
  assert.equal(viaLink.jsonBody.order.affiliate.amountMinor, 3_000, 'the sharer still earns the full commission');
  const again = await createOrder(req({ headers: friend.headers, body: { listingId: deal.id, quantity: 2 } }), ctx);
  assert.equal(again.jsonBody.order.unitPriceMinor, 25_000, 'going back to the checkout does not take it off twice');
  const stranger = await newPerson('No Link');
  const full = await createOrder(req({ headers: stranger.headers, body: { listingId: deal.id } }), ctx);
  assert.equal(full.jsonBody.order.unitPriceMinor, 30_000);
});

await check('a typed ?u= picks the page, never the server the page comes from', async () => {
  const response = await og(req({ headers: { host: 'figmark.example' }, query: { u: 'https://evil.example/tokyo-line' } }), ctx);
  assert.equal(response.status, 200);
  assert.ok(!response.body.includes('evil.example'), 'nothing of the other origin is used');
  assert.match(tag(response.body, 'og:url'), /^https:\/\/figmark\.example\/tokyo-line$/);
});

await check('a name with $ in it is written as it is, not read as a replacement pattern', async () => {
  const html = injectMeta(shell, {
    title: "Shop $' and $& and $`", description: 'd', image: 'https://figmark.example/i.jpg', large: false, fallback: '/',
  }, 'https://figmark.example/x');
  assert.equal((html.match(/<div id="root">/g) ?? []).length, 1, 'the page is not pasted into itself');
  assert.match(html, /<title>Shop \$' and \$&amp; and \$`<\/title>/);
});

/* ── One cookie per response ───────────────────────────────────────────── */
console.log('\none cookie per response');

await check('without a visitor cookie, opening a link still keeps the referral', async () => {
  // Last, and on its own item: a guest without the cookie counts as somebody
  // new, which would throw off the tallies the checks above rely on.
  const other = (await createListing(req({
    headers: shop.headers,
    body: { title: 'Another Shared Figure', priceMinor: 20_000, quantityAvailable: 2, affiliateMinor: 2_000, category: 'Figures', tags: ['figure'] },
  }), ctx)).jsonBody.listing;
  const otherSharer = await newPerson('Sharer Sid');
  const { code } = (await affiliateLink(req({ headers: otherSharer.headers, params: { id: other.id }, body: {} }), ctx)).jsonBody;
  const sent = cookiesOf(await openShortLink(req({ headers: { 'user-agent': BROWSER }, params: { code } }), ctx));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith('fm_ref='), 'the referral pays someone; the visitor cookie can wait');
});

await check('Discover, a topic and a public post each have a card; a room message does not', async () => {
  const ask = (u) => linkPreview(req({ headers: { host: 'figmark.example' }, query: { u } }), ctx);
  const recent = await repository.listRecentPosts(200);
  const open = recent.find((post) => post.channel === 'seller' && (post.reach ?? 'feed') === 'feed' && post.body);
  const room = recent.find((post) => post.channel === 'seller' && post.reach === 'channel');
  assert.ok(open, 'a seeded broadcast to share');
  const card = await ask(`/s/x/${open.channelId}/${open.id}`);
  assert.equal(card.status, 200);
  assert.equal(card.jsonBody.href, `/social/p/${open.channelId}/${open.id}`);
  assert.match(card.jsonBody.title, new RegExp(open.authorName));
  if (room) assert.equal((await ask(`/s/x/${room.channelId}/${room.id}`)).status, 404, 'what was said in a room stays there');
  assert.equal((await ask('/s/d')).jsonBody.href, '/discover');
  const topic = await ask('/s/t/resin-kit');
  assert.equal(topic.jsonBody.href, '/tags/resin-kit');
  assert.match(topic.jsonBody.title, /#Resinkit/);
  const page = await og(req({ headers: { host: 'figmark.example' }, query: { u: `/s/x/${open.channelId}/${open.id}` } }), ctx);
  assert.match(tag(page.body, 'og:title'), new RegExp(open.authorName));
});

console.log(`\n${passed} checks passed`);
