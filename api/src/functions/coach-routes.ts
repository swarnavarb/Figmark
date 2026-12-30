import { clip } from '../../../shared/clip.js';
import { soldForMinor } from '../../../shared/service-stores.js';
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { primeRefusal, proRefusal } from '../billing.js';
import { notify } from './notify.js';
import type { StorePermission } from '../../../shared/enums.js';
import type { Listing, Order, User } from '../../../shared/models.js';
import { applyPrefsChange, cleanPrefsChange, istDay, notePrefs, prefsView } from '../../../shared/coach-prefs.js';
import { coachFeeds } from '../coach-feeds.js';
import { shopBench } from '../coach-bench.js';
import { awaitingLot } from '../../../shared/fulfilment.js';
import { actionsFor, countsAsSale, isCancelledLike, isPlaced } from '../../../shared/orders.js';
import { expiresSoon, isExpired, isLowStock } from '../../../shared/payments.js';
import { can } from '../../../shared/stores.js';
import { isProActive } from '../../../shared/billing.js';
import { dayKey, viewsBetween } from '../../../shared/seller-data.js';
import { GUIDES, coachBrief, coachPlan, hourName, isPrivateQuestion, orderTiming, type CoachItem, type CoachSignals } from '../../../shared/coach.js';
import {
  ANSWER_STATS_ID, addMiss, addRating, answerView, emptyAnswerLog, guideWeights, missWords, ruleNudges, shopFatigue,
  type AnswerStats,
} from '../../../shared/coach-learn.js';
import {
  COACH_STATS_ID, addToStats, emptyCoachLog, notePressed, noteSeen, ownResults, settle, statsView, tidyCoachLog,
  type CoachLog, type CoachStats, type Measure,
} from '../../../shared/coach-log.js';
import { growthView } from '../../../shared/store-growth.js';
import { shopQuestFacts } from '../store-facts.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { AiUnavailable, coachChat, type ChatMessage } from '../free-ai.js';
import { tooFast } from '../rate-limit.js';
import { error, handler, json } from './http.js';

/**
 * GET /api/me/coach - what the shop coach suggests, and the counts it read.
 *
 * Assembly only: the rules live in shared/coach.ts so the panel, the AI brief
 * and the tests read one set. Read-only, like the dashboard it sits beside,
 * and gated the same way - the order book only for those who may see it, the
 * money only for those who may see the numbers.
 */

const DAY_MS = 86_400_000;
/** Opened at least this often in 30 days with no sale: people want it and are not buying. */
const BROWSED_VIEWS = 15;
/** On sale at least this long before "nobody has opened it" means anything. */
const UNSEEN_AGE_DAYS = 7;
/** A description shorter than this cannot say condition, contents and shipping. */
const THIN_DESCRIPTION = 60;
const THIN_PHOTOS = 3;

/** The shop asked about, and what this person may see of it - or the refusal. */
async function shopAccess(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const storeId = request.query.get('store') ?? user.id;

  const owner = await repository.getUserById(storeId);
  if (!owner?.sellerProfile) return { refusal: error(404, 'not_found', 'No such store.') } as const;
  const may = (permission: StorePermission) => storeId === user.id || can(owner, user.id, permission);
  const seesOrders = may('admin');
  const seesMoney = may('analytics');
  // The shop's chats are read by whoever may speak as the shop.
  const seesMessages = may('posts');
  if (!may('listings') && !seesOrders && !seesMoney) {
    return { refusal: error(403, 'forbidden', 'You cannot see that store’s work.') } as const;
  }
  // The coach reads the whole business, so it is the owner's until they share it with the crew.
  if (storeId !== user.id && owner.sellerProfile.coachCrew !== true) {
    return { refusal: error(403, 'coach_owner_only', 'The shop coach is the owner’s. Ask them to share it with the crew.') } as const;
  }
  // The coach is Prime, earned with followers: shut on the server too, not only hidden in the app.
  const locked = await primeRefusal(repository, owner);
  if (locked) return { refusal: locked as HttpResponseInit } as const;
  return { repository, owner, profile: owner.sellerProfile, storeId, seesOrders, seesMoney, seesMessages } as const;
}

/** The anonymous totals the coach learns from. A failed read only means nothing learned this time. */
async function learned(repository: Awaited<ReturnType<typeof getRepository>>) {
  const [tips, answers] = await Promise.all([
    repository.getSiteContent(COACH_STATS_ID).catch(() => null),
    repository.getSiteContent(ANSWER_STATS_ID).catch(() => null),
  ]);
  return {
    tips: (tips?.data as CoachStats | undefined) ?? null,
    answers: (answers?.data as AnswerStats | undefined) ?? null,
  };
}

/**
 * The last coach worked out for each shop and view, for a short while.
 *
 * Reading the coach touches listings, orders, reviews, disputes, requests,
 * shipments, follows and public prices. The panel's own follow-ups - "these
 * tips were on screen", "this one was pressed", a question for Figgy, a goal
 * saved - come seconds after a read and need the same plan, not a fresh one.
 * The account itself is always read fresh, so nothing is written from a stale
 * copy of it. Kept per server instance; a cold instance simply works it out.
 */
const REUSE_MS = 60_000;
const recent = new Map<string, { at: number; built: Omit<Awaited<ReturnType<typeof buildFor>>, 'owner' | 'repository'> }>();
const REUSE_MAX = 200;

/** Forget a shop's remembered coach: its settings or its shelf just changed. */
function forgetCoach(storeId: string): void {
  for (const key of recent.keys()) if (key.startsWith(`${storeId}|`)) recent.delete(key);
}

/**
 * The shop's signals and plan, and what the log needs to measure outcomes - or
 * the refusal. `reuse` takes the coach worked out in the last minute, when there is one.
 */
async function buildCoach(request: HttpRequest, reuse = false) {
  const access = await shopAccess(request);
  if (access.refusal) return { refusal: access.refusal } as const;
  const key = `${access.storeId}|${access.seesOrders ? 1 : 0}${access.seesMoney ? 1 : 0}${access.seesMessages ? 1 : 0}`;
  const kept = recent.get(key);
  if (reuse && kept && Date.now() - kept.at < REUSE_MS) {
    return { ...kept.built, owner: access.owner, repository: access.repository, refusal: undefined };
  }
  const built = await buildFor(access.repository, access.owner, access.storeId, access.seesOrders, access.seesMoney, access.seesMessages);
  const { owner: _owner, repository: _repository, ...rest } = built;
  recent.delete(key);
  recent.set(key, { at: Date.now(), built: rest });
  // Oldest first out, so a busy instance holds a bounded number.
  while (recent.size > REUSE_MAX) recent.delete(recent.keys().next().value!);
  return { ...built, refusal: undefined };
}

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * Everything the coach reads for one shop, as one person may see it. Also run
 * by the daily brief's clock, as the owner.
 */
export async function buildFor(repository: Repo, owner: User, storeId: string, seesOrders: boolean, seesMoney: boolean, seesMessages = false) {
  const profile = owner.sellerProfile!;
  const [all, figures, drafts, posts, taught, questFacts] = await Promise.all([
    repository.listListings({ sellerId: storeId, limit: 10_000, includeHidden: true })
      .then((rows) => rows.filter((listing) => listing.status !== 'archived')),
    // The whole order when the order book is theirs to see: names and items for the message drafts.
    seesOrders ? repository.listOrdersForSeller(storeId) : repository.listOrderFiguresForSeller(storeId),
    repository.listListingDrafts(storeId),
    repository.listPosts(storeId, 50).catch(() => []),
    learned(repository),
    // The quest board, for the quest tips. A failed read only means no quest tips this time.
    shopQuestFacts(repository, owner).catch(() => null),
  ]);

  const nowDate = new Date();
  const now = nowDate.getTime();
  const iso = (ms: number) => new Date(ms).toISOString();
  const today = dayKey(nowDate);
  const monthAgo = iso(now - 30 * DAY_MS);
  const twoMonthsAgo = iso(now - 60 * DAY_MS);
  const quarterAgo = iso(now - 90 * DAY_MS);
  const weekAgo = iso(now - 7 * DAY_MS);

  const placed = figures.filter(isPlaced);
  const sold = placed.filter((order) => countsAsSale(order) && order.status !== 'cancelled_reversed');
  const recent = sold.filter((order) => order.createdAt >= monthAgo);
  const soldBy = new Map<string, number>();
  for (const order of recent) soldBy.set(order.listingId, (soldBy.get(order.listingId) ?? 0) + order.quantity);

  const item = (listing: Listing): CoachItem => {
    const pre = listing.preOrder && listing.preOrder.fillThreshold > 0 ? listing.preOrder : null;
    return {
      id: listing.id,
      title: listing.title,
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      photo: listing.photos[0]?.thumbUrl ?? listing.photos[0]?.url ?? null,
      views30: viewsBetween(listing.viewLog, dayKey(now - 29 * DAY_MS), today),
      saves: listing.likeCount,
      sold30: soldBy.get(listing.id) ?? 0,
      ageDays: Math.max(0, Math.floor((now - Date.parse(listing.createdAt)) / DAY_MS)),
      expiresAt: listing.expiresAt ?? null,
      quantityAvailable: listing.quantityAvailable,
      fill: pre ? Math.min(1, (pre.filledCount) / pre.fillThreshold) : null,
    };
  };

  const shelf = all.filter((listing) => !listing.unlisted);
  const onSale = all.filter((listing) => listing.status === 'active' && !listing.unlisted && !isExpired(listing, nowDate));
  const live = onSale.map((listing) => ({ listing, coach: item(listing) }));
  const byViews = (a: CoachItem, b: CoachItem) => b.views30 - a.views30;

  const bestEntry = [...soldBy.entries()].sort((a, b) => b[1] - a[1])[0];
  const bestListing = bestEntry ? all.find((listing) => listing.id === bestEntry[0]) : undefined;
  const listed = all.filter((listing) => listing.status !== 'draft').map((listing) => listing.createdAt).sort();

  const waiting = figures.filter((order) => !isDone(order) && (
    ((order.paymentStatus === 'claimed' || order.status === 'payment_reversal_pending') && !isCancelledLike(order.status))
    || actionsFor(order, storeId).includes('reject')));
  const active = placed.filter((order) => !isDone(order));
  const value = (order: (typeof figures)[number]) => soldForMinor(order);
  const shares = profile.growth?.shares ?? [];

  const signals: CoachSignals = {
    now: nowDate.toISOString(),
    shop: {
      name: profile.storefrontName,
      handle: profile.username ?? null,
      photoUrl: profile.photoUrl ?? null,
      followers: profile.followerCount ?? 0,
      pro: isProActive(owner.pro, now),
      setup: {
        photo: Boolean(profile.photoUrl),
        cover: Boolean(profile.coverUrl),
        bio: Boolean(profile.bio?.trim()),
        payment: Boolean(profile.payment?.upiId || profile.payment?.accountNumber),
      },
    },
    listings: {
      onSale: onSale.length,
      drafts: drafts.length + shelf.filter((listing) => listing.status === 'draft').length,
      soldOut: shelf.filter((listing) => listing.status === 'sold_out' && !isExpired(listing, nowDate)).length,
      expired: shelf.filter((listing) => listing.status !== 'draft' && isExpired(listing, nowDate)).length,
      endingSoon: live.filter(({ listing }) => expiresSoon(listing, nowDate)).map((entry) => entry.coach)
        .sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? '')),
      lowStock: live.filter(({ listing }) => isLowStock(listing)).map((entry) => entry.coach)
        .sort((a, b) => b.sold30 - a.sold30),
      // A listing from before view logs has no log to read: it is not called unseen on no evidence.
      unseen: live.filter(({ listing, coach: c }) => listing.viewLog && c.ageDays >= UNSEEN_AGE_DAYS
        && viewsBetween(listing.viewLog, dayKey(now - 13 * DAY_MS), today) === 0)
        .map((entry) => entry.coach).sort((a, b) => b.ageDays - a.ageDays),
      browsedNotBought: live.filter(({ coach: c }) => c.views30 >= BROWSED_VIEWS && c.sold30 === 0)
        .map((entry) => entry.coach).sort(byViews),
      thin: live.filter(({ listing }) => listing.photos.length < THIN_PHOTOS
        || (listing.description ?? '').trim().length < THIN_DESCRIPTION)
        .map((entry) => entry.coach).sort(byViews),
      noCommission: onSale.filter((listing) => !listing.affiliate?.amountMinor && !listing.affiliate?.percent).length,
      noOffer: onSale.filter((listing) => (listing.offers ?? []).length === 0).length,
      importsNoLot: onSale.filter((listing) => !listing.lotId && listing.sourcing === 'import').length,
      best: bestListing ? item(bestListing) : null,
      lastListedAt: listed[listed.length - 1] ?? null,
    },
    orders: seesOrders ? {
      toAnswer: waiting.length,
      unpaid: active.filter((order) => order.paymentStatus === 'unpaid' || order.paymentStatus === 'partially_paid').length,
      noLot: figures.filter((order) => !isDone(order) && awaitingLot(order)).length,
      inTransit: active.filter((order) => order.status === 'shipped' || Boolean(order.checkpoints?.dispatched)).length,
      delivered30: placed.filter((order) => (order.status === 'delivered' || Boolean(order.checkpoints?.delivered))
        && order.updatedAt >= monthAgo).length,
      cancelled30: placed.filter((order) => (isCancelledLike(order.status) || order.status === 'cancelled_reversed')
        && order.updatedAt >= monthAgo).length,
    } : null,
    money: seesMoney ? {
      currency: all[0]?.currency ?? 'INR',
      revenue30Minor: recent.reduce((sum, order) => sum + value(order), 0),
      revenuePrev30Minor: sold.filter((order) => order.createdAt >= twoMonthsAgo && order.createdAt < monthAgo)
        .reduce((sum, order) => sum + value(order), 0),
      orders30: recent.length,
    } : null,
    activity: {
      posts7: posts.filter((post) => post.createdAt >= weekAgo).length,
      shares7: shares.filter((share) => share.at >= weekAgo).length,
      lastPostAt: posts.map((post) => post.createdAt).sort().pop() ?? null,
    },
    timing: orderTiming(sold.map((order) => order.placedAt ?? order.createdAt).filter((at) => at >= quarterAgo)),
    quests: questFacts ? {
      ready: growthView(questFacts.facts, profile.growth, now).tasks.filter((task) => task.claimable).length,
      bumps: profile.growth?.spotlights ?? 0,
      collected7: Object.values(profile.growth?.claimed ?? {}).filter((at) => at >= weekAgo).length,
    } : null,
  };

  /* What an episode's week did, from the shop's own timestamped rows. */
  const soldAt = sold.map((order) => ({ at: Date.parse(order.placedAt ?? order.createdAt), listingId: order.listingId, quantity: order.quantity }));
  const byId = new Map(all.map((listing) => [listing.id, listing]));
  const measure: Measure = (episode, from, to) => {
    const inWindow = soldAt.filter((order) => order.at >= from && order.at < to);
    const listing = episode.itemId ? byId.get(episode.itemId) : undefined;
    return {
      sales: inWindow.length,
      itemViews: listing ? viewsBetween(listing.viewLog, dayKey(from), dayKey(to - 1)) : null,
      itemSold: listing ? inWindow.filter((order) => order.listingId === listing.id).reduce((sum, order) => sum + order.quantity, 0) : null,
    };
  };

  // The later feeds, each on its own: one that cannot be read is left out.
  Object.assign(signals, await coachFeeds({
    repository, owner, storeId, seesOrders, seesMoney, seesMessages, now: nowDate, all, onSale, drafts, posts,
    orders: seesOrders ? figures as Order[] : [],
    sold, item,
    slow: uniqueItems([...signals.listings.browsedNotBought, ...signals.listings.unseen]),
  }));
  signals.prefs = prefsView(owner.coachPrefs, now);

  const plan = coachPlan(signals, {
    nudges: ruleNudges(taught.tips),
    fatigue: shopFatigue(owner.coachLog, nowDate),
  });
  return { ok: true, repository, owner, signals, plan, measure, seesOrders, nowDate, guides: guideWeights(taught.answers) } as const;
}

/** Each item once, first mention kept. */
function uniqueItems(items: CoachItem[]): CoachItem[] {
  const seen = new Set<string>();
  return items.filter((entry) => (seen.has(entry.id) ? false : (seen.add(entry.id), true)));
}

/** Notes a cleared day, this week's health and the brief's hour on the shop's prefs, when anything changed. */
async function notePrefsFor(built: Built): Promise<void> {
  const urgent = built.plan.tips.filter((tip) => tip.area === 'urgent').length;
  const next = notePrefs(built.owner.coachPrefs, {
    now: built.nowDate.getTime(), urgent, health: built.plan.health, postHour: built.plan.bestTime.postHour,
  });
  if (!next) return;
  const fresh = (await built.repository.getUserById(built.owner.id)) ?? built.owner;
  fresh.coachPrefs = next;
  await built.repository.updateUser(fresh);
  built.owner.coachPrefs = next;
  built.signals.prefs = prefsView(next, built.nowDate.getTime());
}

type Built = Extract<Awaited<ReturnType<typeof buildCoach>>, { ok: true }>;

/**
 * Settles every episode whose week is over, adds them to the staff totals
 * (sums only), and saves the shop's log when anything changed. A failure
 * here never costs the seller their coach: the log is a record, not the
 * screen.
 */
async function saveLog(built: Built, log: CoachLog, changed: boolean): Promise<CoachLog> {
  const { repository, owner, measure, nowDate } = built;
  const { log: settledLog, settled } = settle(log, nowDate, measure);
  let next = settledLog;
  if (settled.length > 0) {
    let counted = next;
    await repository.mutateSiteContent(COACH_STATS_ID, (current) => {
      const added = addToStats((current?.data as CoachStats | undefined) ?? null, settled, next, nowDate);
      counted = added.log;
      const at = nowDate.toISOString();
      return { id: COACH_STATS_ID, data: added.stats, updatedBy: null, createdAt: current?.createdAt ?? at, updatedAt: at };
    });
    next = counted;
  }
  if (!changed && settled.length === 0) return next;
  owner.coachLog = tidyCoachLog(next, nowDate);
  await repository.updateUser(owner);
  return owner.coachLog;
}

/** The shop's own results, for those who may see its order book. */
function resultsFor(built: Built, log: CoachLog) {
  return built.seesOrders ? ownResults(log, built.nowDate) : null;
}

async function coach(request: HttpRequest, _context: InvocationContext) {
  const built = await buildCoach(request);
  if (built.refusal) return built.refusal;
  await notePrefsFor(built).catch(() => undefined);
  const log = await saveLog(built, built.owner.coachLog ?? emptyCoachLog(), false)
    .catch(() => built.owner.coachLog ?? emptyCoachLog());
  // `guides` lets Figgy, in the browser, prefer the guides sellers found helpful.
  return json(200, { signals: built.signals, plan: built.plan, results: resultsFor(built, log), learned: { guides: built.guides } });
}

/**
 * POST /api/me/coach/events - `{ seen: [tipId...] }` when tips were on the
 * screen, `{ pressed: tipId }` when somebody pressed one.
 *
 * Only tips the coach would show this shop right now are taken, so the log
 * (and the staff totals behind it) cannot be filled with made-up ones.
 */
async function events(request: HttpRequest, _context: InvocationContext) {
  let body: { seen?: unknown; pressed?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const built = await buildCoach(request, true);
  if (built.refusal) return built.refusal;
  const current = new Map(built.plan.tips.map((tip) => [tip.id, tip]));
  const seen = (Array.isArray(body.seen) ? body.seen : []).filter((id): id is string => typeof id === 'string')
    .slice(0, 40).map((id) => current.get(id)).filter((tip) => tip !== undefined);
  const pressed = typeof body.pressed === 'string' ? current.get(body.pressed) : undefined;
  if (seen.length === 0 && !pressed) return json(200, { ok: true, recorded: 0 });

  let log = built.owner.coachLog ?? emptyCoachLog();
  let changed = false;
  if (seen.length > 0) ({ log, changed } = noteSeen(log, seen, built.nowDate));
  if (pressed) {
    const result = notePressed(log, pressed, built.nowDate);
    log = result.log;
    changed = changed || result.changed;
  }
  await saveLog(built, log, changed);
  return json(200, { ok: true, recorded: seen.length + (pressed ? 1 : 0) });
}

/**
 * GET /api/ops/coach - how each kind of tip is doing across every shop, for
 * staff. Totals only, rounded, and a kind of tip is withheld until enough
 * shops stand behind it that no one shop can be read out of it.
 */
async function opsCoach(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  await auth.requireCapability(request, ['admin']);
  const repository = await getRepository();
  const saved = await repository.getSiteContent(COACH_STATS_ID);
  const answers = await repository.getSiteContent(ANSWER_STATS_ID);
  return json(200, {
    ...statsView((saved?.data as CoachStats | undefined) ?? null),
    answers: named(answerView((answers?.data as AnswerStats | undefined) ?? null)),
  });
}

/** Each kind of answer with the name staff know it by. */
const SOURCE_NAMES: Record<string, string> = {
  ...Object.fromEntries(GUIDES.map((guide) => [guide.id, guide.title])),
  today: 'What to do today', when: 'When to post', private: 'Declined (private)', menu: 'No answer found', topics: 'Topic list', puter: 'Puter AI',
};
const named = (view: ReturnType<typeof answerView>) => ({
  ...view, rows: view.rows.map((row) => ({ ...row, label: SOURCE_NAMES[row.source] ?? row.source })),
});

/** Kinds of answer a rating may be about. */
const ANSWER_SOURCES = new Set([...GUIDES.map((guide) => guide.id), 'today', 'when', 'private', 'menu', 'topics', 'puter']);

/**
 * POST /api/me/coach/answer - `{ source, helpful }` rates one of the coach's
 * answers; `{ missed: question }` says Figgy had nothing for a question.
 *
 * Only totals are kept: a rating adds one to its kind of answer, and a missed
 * question adds its words (never the question, never a number) to a tally
 * staff see only once enough shops used a word. Ratings are capped per shop
 * per day, so no one shop can steer which answers win.
 */
async function rateAnswer(request: HttpRequest, _context: InvocationContext) {
  let body: { source?: unknown; helpful?: unknown; missed?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const access = await shopAccess(request);
  if (access.refusal) return access.refusal;
  const { repository, owner } = access;
  const now = new Date();
  const log = owner.coachLog ?? emptyCoachLog();
  let answers = log.answers ?? emptyAnswerLog();

  if (typeof body.missed === 'string') {
    const words = missWords(clip(body.missed, 500));
    if (words.length === 0) return json(200, { ok: true, recorded: 0 });
    await repository.mutateSiteContent(ANSWER_STATS_ID, (current) => {
      const added = addMiss((current?.data as AnswerStats | undefined) ?? null, answers, words, now);
      answers = added.log;
      return { id: ANSWER_STATS_ID, data: added.stats, updatedBy: null, createdAt: current?.createdAt ?? now.toISOString(), updatedAt: now.toISOString() };
    });
  } else {
    if (typeof body.source !== 'string' || !ANSWER_SOURCES.has(body.source) || typeof body.helpful !== 'boolean') {
      return error(400, 'invalid_rating', 'Say which answer, and whether it helped.');
    }
    const source = body.source;
    const helpful = body.helpful;
    let capped = false;
    await repository.mutateSiteContent(ANSWER_STATS_ID, (current) => {
      const stats = (current?.data as AnswerStats | undefined) ?? null;
      const added = addRating(stats, answers, source, helpful, now);
      // Over today's cap: written back unchanged.
      if (!added) {
        capped = true;
        return current ?? { id: ANSWER_STATS_ID, data: { since: now.toISOString(), sources: {}, misses: {} }, updatedBy: null, createdAt: now.toISOString(), updatedAt: now.toISOString() };
      }
      answers = added.log;
      return { id: ANSWER_STATS_ID, data: added.stats, updatedBy: null, createdAt: current?.createdAt ?? now.toISOString(), updatedAt: now.toISOString() };
    });
    if (capped) return json(200, { ok: true, recorded: 0 });
  }
  owner.coachLog = { ...log, answers };
  await repository.updateUser(owner);
  return json(200, { ok: true, recorded: 1 });
}

/** Delivered, or called off for good: nothing left for the seller to do on it. */
function isDone(order: { status: string; checkpoints?: { delivered?: string | null } | null }): boolean {
  return order.status === 'rejected' || order.status === 'cancelled' || order.status === 'cancelled_reversed'
    || order.status === 'delivered' || Boolean(order.checkpoints?.delivered);
}

/** How many earlier turns go with each question, and how long each may be. */
const CHAT_TURNS = 8;
const CHAT_TURN_CHARS = 2000;

/**
 * POST /api/me/coach/chat?store= - the coach's AI chat on the site's free
 * keys (free-ai.ts): what the app asks once Puter cannot.
 *
 * Body: { turns: [{ role, content }] }, the last one the seller's question.
 * The brief is built here from the shop's own counts, never taken from the
 * app, so the keys answer this shop's coach and nothing else. 503
 * `ai_unavailable` when no service has budget left today.
 */
async function chat(request: HttpRequest, context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const slow = await tooFast(user.id, 'aicoach');
  if (slow) return slow;

  let body: { turns?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'bad_request', 'Send the conversation as JSON.');
  }
  const raw = Array.isArray(body?.turns) ? body.turns.slice(-CHAT_TURNS) : [];
  const turns: ChatMessage[] = [];
  for (const entry of raw) {
    const role = (entry as { role?: unknown })?.role;
    const content = (entry as { content?: unknown })?.content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || !content.trim()) continue;
    turns.push({ role, content: clip(content, CHAT_TURN_CHARS) });
  }
  while (turns.length > 0 && turns[0]!.role !== 'user') turns.shift();
  const last = turns.at(-1);
  if (!last || last.role !== 'user') return error(400, 'bad_request', 'Ask a question.');
  if (isPrivateQuestion(last.content)) return error(400, 'private_question', 'That is not something the coach can answer.');

  const built = await buildCoach(request, true);
  if (built.refusal) return built.refusal;
  // The coach is Prime; its AI chat is Pro on top of that.
  const proLock = await proRefusal(built.repository, built.owner.id, 'coach');
  if (proLock) return proLock as HttpResponseInit;
  try {
    return json(200, await coachChat(coachBrief(built.signals, built.plan), turns));
  } catch (cause) {
    if (!(cause instanceof AiUnavailable)) throw cause;
    context.log(`ai coach unavailable: ${cause.message}`);
    return error(503, 'ai_unavailable', 'The free AI is used up for today.');
  }
}

/**
 * POST /api/me/coach/prefs?store= - the shop's own coach choices: a monthly
 * goal (`goalMinor`, null to clear) or the daily brief (`brief`). The
 * owner's to set.
 */
async function prefs(request: HttpRequest, _context: InvocationContext) {
  const change = cleanPrefsChange(await request.json().catch(() => null));
  if (typeof change === 'string') return error(400, 'invalid_prefs', change);
  const built = await buildCoach(request, true);
  if (built.refusal) return built.refusal;
  if (built.owner.id !== (await requester(request))) {
    return error(403, 'forbidden', 'Only the shop owner can change this.');
  }
  const fresh = (await built.repository.getUserById(built.owner.id)) ?? built.owner;
  fresh.coachPrefs = applyPrefsChange(fresh.coachPrefs, change, built.nowDate.getTime(), built.plan.bestTime.postHour);
  await built.repository.updateUser(fresh);
  // The goal changes the tips: the next read works them out again.
  forgetCoach(built.owner.id);
  return json(200, { prefs: prefsView(fresh.coachPrefs, built.nowDate.getTime()) });
}

/** The signed-in person's id. */
async function requester(request: HttpRequest): Promise<string> {
  const auth = await getAuthService();
  return (await auth.requireAuth(request)).id;
}

/**
 * GET /api/me/coach/bench?store= - the shop beside the middle of shops that
 * sell the same kind of thing. Medians only (coach-bench.ts). Pro.
 */
async function bench(request: HttpRequest, _context: InvocationContext) {
  const access = await shopAccess(request);
  if (access.refusal) return access.refusal;
  const proLock = await proRefusal(access.repository, access.owner.id, 'coach');
  if (proLock) return proLock as HttpResponseInit;
  return json(200, await shopBench(access.repository, access.storeId, access.profile.followerCount ?? 0));
}

/**
 * The daily brief: at each shop's best hour, its top three jobs and
 * yesterday's sales, as a notification - for shops that switched it on.
 * Run by the clock at the top of each hour. Returns how many went.
 */
export async function sendCoachBriefs(repository: Repo, at = new Date()): Promise<number> {
  const hour = new Date(at.getTime() + 330 * 60_000).getUTCHours();
  const today = istDay(at);
  const due = (await repository.listStoreOwners()).filter((owner) => owner.coachPrefs?.brief
    && (owner.coachPrefs.briefHour ?? 19) === hour && owner.coachPrefs.briefSentDay !== today);
  let sent = 0;
  for (const owner of due) {
    try {
      // Locked shops get no brief: the coach is theirs only while Prime is open.
      if (await primeRefusal(repository, owner)) continue;
      const built = await buildFor(repository, owner, owner.id, true, true, true);
      const yesterday = istDay(at.getTime() - 86_400_000);
      const sales = built.signals.money ? built.measure({ id: '', kind: '', shownAt: '' } as never,
        Date.parse(`${yesterday}T00:00:00+05:30`), Date.parse(`${today}T00:00:00+05:30`)).sales : null;
      const top = built.plan.tips.slice(0, 3).map((tip, index) => `${index + 1}. ${tip.title}`);
      await notify(repository, [owner.id], {
        kind: 'coach_brief',
        title: `Your shop today${sales !== null ? ` · ${sales} ${sales === 1 ? 'order' : 'orders'} yesterday` : ''}`,
        body: top.length > 0 ? `${top.join('\n')}\nBest time to post: ${hourName(built.plan.bestTime.postHour)}.`
          : `Nothing urgent. Best time to post today: ${hourName(built.plan.bestTime.postHour)}.`,
        link: '/shop?coach=1',
      }, { key: `brief_${today}` });
      const fresh = (await repository.getUserById(owner.id)) ?? owner;
      fresh.coachPrefs = { ...(fresh.coachPrefs ?? {}), briefSentDay: today };
      await repository.updateUser(fresh);
      sent += 1;
    } catch {
      // One shop's brief failing never stops the next.
    }
  }
  return sent;
}

export const coachRoute = handler(coach);
export const coachPrefsRoute = handler(prefs);
export const coachBenchRoute = handler(bench);
export const coachChatRoute = handler(chat);
export const coachEventsRoute = handler(events);
export const opsCoachRoute = handler(opsCoach);
export const coachAnswerRoute = handler(rateAnswer);

app.http('me-coach', {
  authLevel: 'anonymous',
  methods: ['GET'],
  route: 'me/coach',
  handler: coachRoute,
});

app.http('me-coach-events', {
  authLevel: 'anonymous',
  methods: ['POST'],
  route: 'me/coach/events',
  handler: coachEventsRoute,
});

app.http('me-coach-chat', {
  authLevel: 'anonymous',
  methods: ['POST'],
  route: 'me/coach/chat',
  handler: coachChatRoute,
});

app.http('me-coach-answer', {
  authLevel: 'anonymous',
  methods: ['POST'],
  route: 'me/coach/answer',
  handler: coachAnswerRoute,
});

app.http('me-coach-prefs', {
  authLevel: 'anonymous',
  methods: ['POST'],
  route: 'me/coach/prefs',
  handler: coachPrefsRoute,
});

app.http('me-coach-bench', {
  authLevel: 'anonymous',
  methods: ['GET'],
  route: 'me/coach/bench',
  handler: coachBenchRoute,
});

app.http('ops-coach', {
  authLevel: 'anonymous',
  methods: ['GET'],
  route: 'ops/coach',
  handler: opsCoachRoute,
});
