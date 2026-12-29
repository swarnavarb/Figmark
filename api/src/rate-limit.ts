import { createHash } from 'node:crypto';
import type { HttpRequest } from '@azure/functions';
import { runningInAzure } from './config.js';
import { getRepository } from './data/index.js';
import { error } from './functions/http.js';

/**
 * How often one account, or one address, may do one thing.
 *
 * Counted twice. Each host instance keeps its own sliding window in memory,
 * which is free and stops one script hammering one worker. Behind it, when
 * the store can keep them, are fixed-window counters every instance shares,
 * so a limit holds across a scaled-out deployment and survives a restart -
 * it is not reset by landing on a different worker. If the store cannot be
 * reached the local count still applies: a limit that fails open is better
 * than an endpoint that fails closed.
 */
export type Action = 'post' | 'seen' | 'feedpref' | 'comment' | 'react' | 'share' | 'message' | 'want' | 'offer' | 'push_test' | 'chatphoto' | 'photosearch' | 'photopicture' | 'photosales'
  | 'verify_email' | 'verify_code' | 'verify_phone' | 'verify_aadhaar' | 'verify_review'
  | 'upload' | 'login' | 'signup' | 'login_fail' | 'login_fail_account' | 'handle_check'
  | 'reset' | 'reset_account' | 'reset_guess' | 'export' | 'clienterror' | 'billing' | 'voucher' | 'gift'
  | 'aiscan' | 'aicoach' | 'paylink' | 'rating' | 'rating_news' | 'moderate' | 'moderate_news'
  | 'staff_add' | 'dispute' | 'report' | 'waitlist' | 'waitlist_news' | 'price_news';

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = HOUR * 24;

/** Each action's windows: at most `max` in any `ms`. */
const LIMITS: Record<Action, { max: number; ms: number }[]> = {
  post: [{ max: 10, ms: MINUTE }, { max: 60, ms: HOUR }],
  // Paying fees or buying Pro: a double tap is the only reason to come back so soon.
  billing: [{ max: 6, ms: MINUTE }],
  // Pro codes: few enough tries that guessing one is hopeless.
  // Checking a code and then applying it are two tries each.
  voucher: [{ max: 12, ms: 10 * MINUTE }, { max: 40, ms: DAY }],
  // A store paying or crediting people.
  gift: [{ max: 20, ms: 10 * MINUTE }, { max: 200, ms: DAY }],
  // Free-tier AI: the site's whole daily allowance is shared, so no one
  // account may spend much of it.
  aiscan: [{ max: 6, ms: MINUTE }, { max: 25, ms: DAY }],
  aicoach: [{ max: 10, ms: MINUTE }, { max: 60, ms: DAY }],
  // A batch of what was on screen, sent every few seconds while somebody scrolls.
  seen: [{ max: 30, ms: MINUTE }, { max: 600, ms: HOUR }],
  // Saving, hiding and muting: a tap each, but a tap that writes the account.
  feedpref: [{ max: 60, ms: MINUTE }],
  comment: [{ max: 20, ms: MINUTE }, { max: 200, ms: HOUR }],
  react: [{ max: 60, ms: MINUTE }],
  share: [{ max: 20, ms: MINUTE }],
  message: [{ max: 30, ms: MINUTE }, { max: 300, ms: HOUR }],
  // Rating a page, a store or a product, first time or changed.
  rating: [{ max: 10, ms: MINUTE }, { max: 60, ms: DAY }],
  // Telling a page's owner that one rating was changed: once a day each.
  rating_news: [{ max: 1, ms: DAY }],
  // A forum's moderators at work, and how often one forum may put its news about one person in front of them.
  moderate: [{ max: 30, ms: MINUTE }, { max: 200, ms: HOUR }],
  moderate_news: [{ max: 5, ms: DAY }],
  // Disputes about words or people: each takes up a community manager and may hide what somebody wrote.
  dispute: [{ max: 5, ms: HOUR }, { max: 10, ms: DAY }],
  // Reporting a review, a comment or a post: each one is an operator's to read.
  report: [{ max: 10, ms: MINUTE }, { max: 40, ms: DAY }],
  // Joining a pre-order's waitlist, and how often one person joining the same one is news to its shop.
  waitlist: [{ max: 10, ms: MINUTE }, { max: 60, ms: DAY }],
  waitlist_news: [{ max: 1, ms: DAY }],
  // Telling everybody who saved an item that it got cheaper: twice a day per item.
  price_news: [{ max: 2, ms: DAY }],
  // Naming somebody to join a shop's or store's team: each try says whether that email or phone has an account.
  staff_add: [{ max: 10, ms: 10 * MINUTE }, { max: 30, ms: DAY }],
  want: [{ max: 10, ms: HOUR }],
  offer: [{ max: 30, ms: HOUR }],
  // A studio's payment links and a forwarder's quotes: each one lands on somebody's phone.
  paylink: [{ max: 10, ms: MINUTE }, { max: 60, ms: HOUR }],
  push_test: [{ max: 5, ms: MINUTE }],
  chatphoto: [{ max: 20, ms: MINUTE }, { max: 150, ms: HOUR }],
  // Each one may be a call to Claude, which is paid for.
  photosearch: [{ max: 10, ms: MINUTE }, { max: 60, ms: HOUR }],
  // Matching by picture alone, with no call to Claude: a shopper moving and
  // stretching the box round one thing after another searches each time.
  photopicture: [{ max: 40, ms: MINUTE }, { max: 400, ms: HOUR }],
  // Only counted when a photo nobody has opened yet is read by Claude; scrolling
  // through a feed opens many, so it allows more than a search does.
  photosales: [{ max: 30, ms: MINUTE }, { max: 300, ms: HOUR }],
  // Each email sent counts against the free daily quota.
  verify_email: [{ max: 3, ms: 600_000 }, { max: 8, ms: DAY }],
  verify_code: [{ max: 10, ms: 600_000 }],
  verify_phone: [{ max: 10, ms: HOUR }],
  verify_aadhaar: [{ max: 10, ms: HOUR }],
  // Asking an operator to look: one is all it takes, a few allow for a corrected note.
  verify_review: [{ max: 3, ms: HOUR }, { max: 6, ms: DAY }],
  // Every photo is stored, and paid for, until someone deletes it. A busy
  // shop listing forty items with six photos each stays well inside these.
  upload: [{ max: 30, ms: MINUTE }, { max: 400, ms: HOUR }, { max: 1500, ms: DAY }],
  // Per address, across every account tried from it: what stops one machine
  // guessing passwords for many accounts, or opening accounts by the hundred.
  // Generous, because a mobile carrier puts thousands of people behind one
  // address and they must not be refused for each other.
  login: [{ max: 30, ms: MINUTE }, { max: 300, ms: HOUR }],
  signup: [{ max: 20, ms: HOUR }, { max: 100, ms: DAY }],
  // Password reset requests and code tries, per address: each request may
  // send an email, and each try is a guess at a six-digit code.
  reset: [{ max: 10, ms: 600_000 }, { max: 40, ms: DAY }],
  // Reset emails per account, wherever they are asked from: nobody can fill
  // somebody's inbox with codes.
  reset_account: [{ max: 3, ms: HOUR }, { max: 6, ms: DAY }],
  // Wrong reset codes, emailed or from an authenticator, per account.
  reset_guess: [{ max: 10, ms: HOUR }, { max: 30, ms: DAY }],
  // Downloading everything an account holds reads a lot of rows.
  export: [{ max: 3, ms: HOUR }, { max: 10, ms: DAY }],
  // Error reports from a browser: enough for a page that breaks, not a flood.
  clienterror: [{ max: 20, ms: MINUTE }, { max: 200, ms: HOUR }],
  // One per pause in typing a username on the sign-up form.
  handle_check: [{ max: 60, ms: MINUTE }, { max: 600, ms: HOUR }],
  // Wrong passwords for one account from one address. Keyed by both, so
  // nobody can lock somebody else out by typing their email badly on purpose.
  login_fail: [{ max: 8, ms: 600_000 }],
  // Wrong passwords for one account from anywhere, counted only for devices
  // that have never signed in to it - so guessing spread over many addresses
  // is still capped, and the owner's own browser is never held back by it.
  login_fail_account: [{ max: 20, ms: 900_000 }, { max: 100, ms: DAY }],
};

const LONGEST_MS = Math.max(...Object.values(LIMITS).flat().map((limit) => limit.ms));

/** When each subject last did each thing, newest last. */
const seen = new Map<string, number[]>();
let sweptAt = 0;

/** Off only where a test does a day's worth of posting in a second. */
const enabled = () => process.env.FIGMARK_RATE_LIMITS !== 'off';

function waitFor(ms: number): string {
  if (ms >= DAY) return 'tomorrow';
  if (ms >= HOUR) return 'an hour';
  if (ms > MINUTE) return `${Math.round(ms / MINUTE)} minutes`;
  return 'a minute';
}

/**
 * Count one `action` by `subject`, or say how long to wait.
 *
 * With `count: false` it only asks - nothing is recorded - which is how a
 * sign-in checks for a lockout before it knows whether the password was wrong.
 * A refused attempt is not counted, so waiting is all it takes.
 */
export async function limited(
  subject: string,
  action: Action,
  options: { count?: boolean; now?: number; force?: boolean } = {},
): Promise<string | null> {
  if (!enabled() && !options.force) return null;
  const count = options.count !== false;
  const now = options.now ?? Date.now();
  sweep(now);

  const key = `${action}:${subject}`;
  const times = (seen.get(key) ?? []).filter((at) => now - at < LONGEST_MS);
  for (const limit of LIMITS[action]) {
    if (times.filter((at) => now - at < limit.ms).length >= limit.max) {
      seen.set(key, times);
      return waitFor(limit.ms);
    }
  }
  if (count) times.push(now);
  seen.set(key, times);

  const shared = await sharedLimit(subject, action, count, now);
  if (shared && count) {
    times.pop();
    seen.set(key, times);
  }
  return shared;
}

/** Count one `action` by `userId`, or the refusal to send back. */
export async function tooFast(userId: string, action: Action, now = Date.now()): Promise<ReturnType<typeof error> | null> {
  const wait = await limited(userId, action, { now });
  // Loaded only when somebody is refused: habits.ts reaches most of the API, and this file is under all of it.
  if (wait) await import('./habits.js').then(async ({ noteTooFast }) => noteTooFast(await getRepository(), userId, action, now)).catch(() => undefined);
  return wait ? error(429, 'slow_down', `That is a lot in a short time. Try again in ${wait}.`) : null;
}

/**
 * The same windows, counted in the store so every instance sees them.
 *
 * Fixed windows rather than sliding ones: one counter per window per subject
 * is a single patch, where a sliding window would be a list to rewrite.
 * Subjects are hashed - an email address has no business in a counter.
 */
async function sharedLimit(subject: string, action: Action, count: boolean, now: number): Promise<string | null> {
  let repository;
  try {
    repository = await getRepository();
  } catch {
    return null;
  }
  const digest = createHash('sha256').update(subject).digest('base64url').slice(0, 22);
  // Every window is counted at once rather than one after another: an upload
  // has three, and each is a round trip to the store.
  const windows = LIMITS[action].map((limit) => ({
    limit,
    id: `rl:${action}:${digest}:${limit.ms}:${Math.floor(now / limit.ms)}`,
    ttl: Math.ceil(limit.ms / 1000) + 60,
  }));
  let totals: (number | null)[];
  try {
    totals = await Promise.all(windows.map(({ id, ttl }) => repository.bumpCounter(id, count ? 1 : 0, ttl)));
  } catch {
    // The store is unreachable or refusing; the local count still stands.
    return null;
  }
  if (totals.some((total) => total === null)) return null;
  const over = windows.find(({ limit }, index) => {
    const total = totals[index]!;
    return count ? total > limit.max : total >= limit.max;
  });
  if (!over) return null;
  // Refused attempts are not counted: take this one back off every window.
  if (count) {
    for (const { id, ttl } of windows) void repository.bumpCounter(id, -1, ttl).catch(() => undefined);
  }
  return waitFor(over.limit.ms);
}

/** Drop subjects that have been quiet for longer than any window, now and then. */
function sweep(now: number) {
  if (now - sweptAt < MINUTE) return;
  sweptAt = now;
  for (const [key, times] of seen) {
    if (times.every((at) => now - at >= LONGEST_MS)) seen.delete(key);
  }
}

/** Forget a subject's record for one action - a correct password clears its failures. */
export async function forget(subject: string, action: Action): Promise<void> {
  seen.delete(`${action}:${subject}`);
  try {
    const repository = await getRepository();
    const digest = createHash('sha256').update(subject).digest('base64url').slice(0, 22);
    const now = Date.now();
    await Promise.all(LIMITS[action].map(async (limit) => {
      const id = `rl:${action}:${digest}:${limit.ms}:${Math.floor(now / limit.ms)}`;
      const total = await repository.bumpCounter(id, 0, 1);
      if (total) await repository.bumpCounter(id, -total, 1);
    }));
  } catch {
    // Best effort: the window expires on its own.
  }
}

/**
 * The address a request came from, as the platform reports it.
 *
 * Every per-address limit (sign-ups, sign-ins) rests on this, so on Azure it
 * believes only what the platform itself wrote. Static Web Apps adds two hops
 * to the end of `x-forwarded-for`: the connection it was called from, then its
 * own front end - so the visitor is the second from the end. (Read off the
 * deployed site, December 2026.) Everything before those two is whatever the
 * caller chose to send, and so are `x-azure-clientip`, `x-client-ip` and
 * `client-ip`: the platform neither sets the first two nor strips them, and
 * trusting them let one machine open accounts under a new address per request.
 * Nor is the last hop the visitor: it is shared by everybody the same front
 * end serves. Off Azure (the dev server, the tests) there is no proxy to
 * trust, and what is sent is taken as given. A port, if attached, is dropped.
 * 'unknown' when nothing says - every such request then shares one bucket,
 * which errs towards limiting.
 */
export function clientIp(request: HttpRequest): string {
  const forwarded = (request.headers.get('x-forwarded-for') ?? '').split(',').map((hop) => hop.trim()).filter(Boolean);
  const raw = (runningInAzure()
    ? forwarded.at(-2) ?? forwarded.at(-1)
    : request.headers.get('x-azure-clientip') ?? request.headers.get('x-client-ip') ?? forwarded[0])
    ?? '';
  const value = raw.trim();
  if (!value) return 'unknown';
  // IPv4 with a port; a bracketed IPv6 with a port; anything else as it came.
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(value);
  if (v4) return v4[1]!;
  const v6 = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (v6) return v6[1]!;
  return value;
}

/* ── Write backstop ─────────────────────────────────────────────────────── */

/**
 * A ceiling on writes of every kind, whatever the route.
 *
 * The limits above are per action, on the routes where abuse costs something
 * (sign-in, sign-up, uploads, messages, paid calls). Every other write had no
 * ceiling at all, so one script could call them as fast as a worker answers.
 * This is the floor under all of them: counted per worker in memory - no
 * store round trip on every write - so it is a backstop against floods, not
 * a quota. Two buckets, both must hold: the session (a person, however many
 * tabs) and the address (generous, because a mobile carrier puts thousands of
 * people behind one; and the only bucket for somebody inventing a new cookie
 * per request).
 *
 * On Azure only, where the platform reports the address. The dev server and
 * the tests have none to go by, and run far faster than any person;
 * FIGMARK_WRITE_BACKSTOP=on turns it on anywhere, for a test of this itself.
 */
const WRITE_BACKSTOP = { session: 120, address: 600, ms: MINUTE } as const;
const writeWindows = new Map<string, { start: number; count: number }>();
let writeSweptAt = 0;

const backstopOn = () => process.env.FIGMARK_WRITE_BACKSTOP
  ? process.env.FIGMARK_WRITE_BACKSTOP === 'on'
  : runningInAzure() && enabled();

function overWindow(key: string, max: number, now: number): boolean {
  const window = writeWindows.get(key);
  if (!window || now - window.start >= WRITE_BACKSTOP.ms) {
    writeWindows.set(key, { start: now, count: 1 });
    return false;
  }
  window.count += 1;
  return window.count > max;
}

/** The refusal for a write over the backstop, or null. Reads and preflights are never counted. */
export function writeBackstop(request: HttpRequest, now = Date.now()): ReturnType<typeof error> | null {
  const method = (request.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || !backstopOn()) return null;
  if (now - writeSweptAt >= WRITE_BACKSTOP.ms) {
    writeSweptAt = now;
    for (const [key, window] of writeWindows) if (now - window.start >= WRITE_BACKSTOP.ms) writeWindows.delete(key);
  }
  // The token's signature names the session without keeping the token itself.
  const session = /(?:^|;\s*)figmark_session=[^.;]+\.([A-Za-z0-9_-]{16,})/.exec(request.headers.get('cookie') ?? '')?.[1];
  const overAddress = overWindow(`ip:${clientIp(request)}`, WRITE_BACKSTOP.address, now);
  const overSession = session ? overWindow(`s:${session.slice(-22)}`, WRITE_BACKSTOP.session, now) : false;
  return overAddress || overSession
    ? error(429, 'slow_down', 'That is a lot in a short time. Try again in a minute.')
    : null;
}

/* ── Read backstop and scrapers ─────────────────────────────────────────── */

/**
 * A ceiling on reads, the bandwidth bill's floor.
 *
 * Reads were never counted, so a crawler, a scraper, or a screen of ours stuck
 * re-asking in a loop could call the catalogue as fast as a worker answers -
 * each call a Function run, Cosmos request units and outbound bytes, paid for
 * with nobody noticing until the invoice. A person reading the site makes a
 * few calls a screen; these limits sit far above that and only stop machines.
 * The address bucket is wide for the same reason as the write backstop's: a
 * mobile carrier puts thousands of people behind one address. Same switch as
 * the write backstop (Azure only; FIGMARK_WRITE_BACKSTOP=on anywhere).
 */
const READ_BACKSTOP = { session: 600, address: 3000, ms: MINUTE } as const;

/**
 * Crawlers that read for themselves - model training, SEO indexes, bulk
 * scrapers - and say so in their user agent. They get nothing from the API
 * (robots.txt asks them to stay away; this is for the ones that do not ask).
 * Link previews (WhatsApp, Facebook, Telegram, Slack, Twitter, LinkedIn) and
 * search engines are not on the list: a shared link must still unfurl.
 */
const SCRAPER = /GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|anthropic-ai|CCBot|Bytespider|Amazonbot|PerplexityBot|Google-Extended|meta-externalagent|Diffbot|ImagesiftBot|Omgili|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|DataForSeoBot|BLEXBot|serpstatbot|Scrapy|python-requests|aiohttp|Go-http-client|HeadlessChrome/i;

export function isScraper(request: HttpRequest): boolean {
  return SCRAPER.test(request.headers.get('user-agent') ?? '');
}

/**
 * The refusal for a read over the backstop, or by a declared scraper, or
 * null. Writes go through writeBackstop; preflights are never counted.
 */
export function readBackstop(request: HttpRequest, now = Date.now()): ReturnType<typeof error> | null {
  const method = (request.method ?? 'GET').toUpperCase();
  if ((method !== 'GET' && method !== 'HEAD') || !backstopOn()) return null;
  if (isScraper(request)) return error(403, 'automated_client', 'Automated reading of Figmark is not allowed.');
  if (now - writeSweptAt >= WRITE_BACKSTOP.ms) {
    writeSweptAt = now;
    for (const [key, window] of writeWindows) if (now - window.start >= WRITE_BACKSTOP.ms) writeWindows.delete(key);
  }
  const session = /(?:^|;\s*)figmark_session=[^.;]+\.([A-Za-z0-9_-]{16,})/.exec(request.headers.get('cookie') ?? '')?.[1];
  const overAddress = overWindow(`rip:${clientIp(request)}`, READ_BACKSTOP.address, now);
  const overSession = session ? overWindow(`rs:${session.slice(-22)}`, READ_BACKSTOP.session, now) : false;
  return overAddress || overSession
    ? error(429, 'slow_down', 'That is a lot in a short time. Try again in a minute.')
    : null;
}

/** Forget everything, for tests. */
export function resetRateLimits() {
  seen.clear();
  writeWindows.clear();
}
