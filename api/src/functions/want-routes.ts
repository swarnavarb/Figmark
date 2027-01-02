import { clip } from '../../../shared/clip.js';
import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { CONDITION_TAGS, type ConditionTag } from '../../../shared/enums.js';
import type { Listing, Want, WantOffer } from '../../../shared/models.js';
import { personRef, sellerRef } from '../../../shared/parties.js';
import { isExpired, isOffSale } from '../../../shared/payments.js';
import { can } from '../../../shared/stores.js';
import { getAuthService } from '../auth/index.js';
import { ownPhotos } from '../storage/index.js';
import { claimPhotos, releaseWantPhotos } from '../storage/release.js';
import { DEFAULT_TIMED_DAYS, timedDays, timedUntil } from '../../../shared/timed.js';
import { addWant, emptyQuestState, wantTallyFrom } from '../../../shared/quest.js';
import { dnasLinked, removeLink } from '../dna.js';
import { tooFast } from '../rate-limit.js';
import { moderation } from '../moderation.js';
import { getRepository } from '../data/index.js';
import { stableId } from '../stable-id.js';
import { error, handler, json } from './http.js';
import { messagesBlocked } from './message-routes.js';
import { notify } from './notify.js';
import { matchesSearch, popularity } from '../../../shared/catalog.js';
import { settleDeal } from '../../../shared/deals.js';
import { mapLimit } from '../data/lot-view.js';
import { notYet } from '../data/timed-view.js';
import { everyListing } from './catalog-routes.js';
import { foldText } from '../../../shared/fold.js';

/**
 * What people are looking for, and who says they can get it.
 *
 * The other half of a marketplace, and the half that is normally silent. A
 * buyer who cannot find what they want leaves, taking with them the one fact a
 * seller most needs: that there was demand at all. On an import marketplace
 * that fact is worth more than usual, because most of what gets wanted has not
 * been bought by anybody yet - a seller reading this board is deciding what to
 * put in the next consignment.
 *
 * So the answer to a hunt is not only "here is one". It is also "I can get
 * this", which is the offer that actually matters here.
 */

/** Longest a hunt can be, so the board stays scannable. */
const MAX_TITLE = 90;
const MAX_DETAILS = 600;
const MAX_CATEGORY = 40;

/** Something a buyer could go and buy now. */
const onSale = (listing: Listing): boolean => listing.status === 'active' && !listing.feeHold && !isExpired(listing);

/** One hunt, as a card on the board reads it. */
const MAX_PHOTOS = 4;

function card(want: Want, matchCount = 0) {
  return {
    id: want.id,
    buyerId: want.buyerId,
    buyer: { name: want.buyerName, handle: want.buyerHandle },
    title: want.title,
    details: want.details,
    category: want.category,
    budgetMinor: want.budgetMinor,
    currency: want.currency,
    photoUrls: want.photoUrls ?? [],
    condition: want.condition,
    status: want.status,
    offerCount: want.offerCount,
    seekerCount: want.seekerCount ?? 0,
    createdAt: want.createdAt,
    expiresAt: want.expiresAt,
    closedAt: want.closedAt,
    /** Items already listed that look like what is being hunted. */
    matchCount,
  };
}

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Words that say nothing about which item it is. */
const FILLER = new Set([
  'the', 'and', 'for', 'any', 'with', 'from', 'one', 'set', 'new', 'box', 'boxed', 'looking', 'iso', 'wtb',
  'want', 'wanted', 'need', 'please', 'version', 'colourway', 'colorway', 'scale', 'figure', 'item',
]);

/** Japanese and Chinese, written without spaces: a run of one script is as near to a word as can be told. */
const UNSPACED = /\p{Script=Han}+|[\p{Script=Katakana}ー]+|\p{Script=Hiragana}+|[^\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]+/gu;
const IS_UNSPACED = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u;

/** The words in a hunt's title that name the thing, in whatever script it was written. */
function keyWords(title: string): string[] {
  const words = foldText(title).split(/[^\p{L}\p{M}\p{N}ー]+/u).flatMap((word) => {
    if (!IS_UNSPACED.test(word)) return word.length >= 3 && !FILLER.has(word) ? [word] : [];
    // Two characters are a word in kanji or katakana; a shorter run of anything else is grammar or a number.
    return (word.match(UNSPACED) ?? []).filter((run) => run.length >= (/^[\p{Script=Han}\p{Script=Katakana}]/u.test(run) ? 2 : 3));
  });
  return [...new Set(words)];
}

/**
 * How many of a hunt's naming words a listing has - none, unless it looks like
 * what the hunt is after: most of the naming words
 * of its title are somewhere in the listing. Most rather than all, because a
 * buyer's "Furyu Rem 1/7" and a seller's "Rem Re:Zero 1/7 prize figure" are
 * the same box written by two people.
 */
function wordsHit(text: string, words: readonly string[]): number {
  if (words.length === 0) return 0;
  const hits = words.filter((word) => text.includes(word)).length;
  return hits >= Math.max(1, Math.ceil(words.length * 0.6)) ? hits : 0;
}

/**
 * What is already listed for each open hunt - the automated half of answering
 * one - the closest first, then the most looked-at. Every item on sale in the hunt's category is
 * held up against it, out of the copy of the catalogue this instance keeps, so
 * an exact match nobody has looked at yet is still found and a board of fifty
 * costs no reads of its own.
 */
async function inventoryFor(wants: readonly Want[], repository: Repo): Promise<Map<string, Listing[]>> {
  const found = new Map<string, Listing[]>();
  const open = wants.filter((want) => want.status === 'open');
  if (open.length === 0) return found;
  const wanted = new Set<string>(open.map((want) => want.category));
  // Each item's words are put together once, however many hunts are looking.
  const pools = new Map<string, { listing: Listing; text: string }[]>();
  for (const kept of await everyListing(repository)) {
    if (!wanted.has(kept.category) || kept.status !== 'active' || kept.unlisted || kept.feeHold || kept.privateFor || notYet(kept)) continue;
    const listing = settleDeal(kept);
    if (!onSale(listing) || isOffSale(listing)) continue;
    const text = foldText(`${listing.title} ${listing.description} ${listing.tags.join(' ')}`);
    const pool = pools.get(listing.category);
    if (pool) pool.push({ listing, text });
    else pools.set(listing.category, [{ listing, text }]);
  }
  for (const pool of pools.values()) pool.sort((a, b) => popularity(b.listing) - popularity(a.listing));
  for (const want of open) {
    const words = keyWords(want.title);
    found.set(want.id, (pools.get(want.category) ?? [])
      .filter(({ listing }) => listing.sellerId !== want.buyerId)
      .map(({ listing, text }) => ({ listing, hits: wordsHit(text, words) }))
      .filter(({ hits }) => hits > 0)
      // Steady sort: of two that match as well, the more looked-at stays first.
      .sort((a, b) => b.hits - a.hits)
      .map(({ listing }) => listing));
  }
  return found;
}

/** A matched item as the hunt shows it. */
function matchRow(listing: Listing) {
  const photos = listing.photos ?? [];
  return {
    id: listing.id,
    title: listing.title,
    priceMinor: listing.priceMinor,
    currency: listing.currency,
    condition: listing.condition,
    sellerId: listing.sellerId,
    photoUrl: (photos.find((photo) => photo.isPrimary) ?? photos[0])?.url ?? null,
  };
}

/** Hunts on the board before more are asked for, and the most one answer carries. */
const BOARD_PAGE = 50;
const BOARD_MAX = 2_000;

/**
 * GET /api/wants - the board.
 *
 * Open hunts only, newest first, optionally one category. `?limit=` asks for
 * more of it than the first page, and `?q=` looks through all of it. Closed and expired
 * ones are gone from it: a board of hunts nobody is still hunting is a board
 * sellers stop opening, and this only earns its place while sellers read it.
 */
async function board(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const viewer = await auth.getCurrentUser(request);
  const repository = await getRepository();

  const category = request.query.get('category')?.trim() || undefined;
  sweepSoon(repository);
  const asked = Number(request.query.get('limit'));
  const limit = Number.isInteger(asked) && asked > BOARD_PAGE ? Math.min(asked, BOARD_MAX) : BOARD_PAGE;
  const search = foldText((request.query.get('q') ?? '').trim());
  const [open, moderated] = await Promise.all([
    // One over, to know whether there is more behind it.
    repository.listOpenWants({ category, limit: search ? BOARD_MAX : limit + 1 }), moderation(repository),
  ]);
  const found = search
    ? open.filter((want) => foldText(`${want.title} ${want.details} ${want.category}`).includes(search))
    : open;
  const matching = found.slice(0, limit).filter((want) => !moderated.isSuspended(want.buyerId));

  // Which of these the reader is already on, in one query rather than one per
  // card — the button under each has to know, and fifty reads to draw a list
  // is fifty too many.
  const joined = viewer ? new Set(await repository.listWantIdsSeekingBy(viewer.id)) : new Set<string>();
  const mine = viewer ? await repository.listWantsBy(viewer.id) : [];
  const inventory = await inventoryFor([...matching, ...mine], repository);
  const withJoined = (want: Want) => ({
    ...card(want, inventory.get(want.id)?.length ?? 0),
    joined: joined.has(want.id),
  });

  return json(200, {
    wants: matching.map(withJoined),
    more: found.length > limit && limit < BOARD_MAX,
    // Their own, so the board can say what they are already asking for
    // rather than making them go and look somewhere else.
    mine: mine.map(withJoined),
  });
}

/**
 * POST /api/wants - say what you are looking for.
 *
 * A budget is optional and that is deliberate: for a rare piece "what will you
 * take" is a real answer, and forcing a number would either invent one or stop
 * the post being made.
 */
async function post(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  let body: {
    title?: string; details?: string; category?: string;
    budgetMinor?: number | null; condition?: string | null; photoUrls?: unknown; days?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const photoUrls = await ownPhotos(body.photoUrls, MAX_PHOTOS);
  if (!photoUrls) return error(400, 'invalid_want', `Up to ${MAX_PHOTOS} photos, uploaded here.`);
  const made = await createWant(repository, user, { ...body, photoUrls, shownPhotos: [] });
  if (typeof made === 'string') return error(400, 'invalid_want', made);
  if ('refusal' in made) return made.refusal;
  return json(201, { want: card(made.want, made.matches) });
}

/**
 * Post a hunt: checked, saved, its photos claimed, and the shops that already
 * list something like it told. Shared by the Wanted form and a Product DNA's
 * "I want this". `photoUrls` are the poster's own uploads, already checked;
 * `shownPhotos` are photos it shows without owning, such as a DNA's cover.
 * Answers a sentence saying what is wrong, or the hunt.
 */
export async function createWant(
  repository: Repo,
  user: { id: string; displayName: string; username?: string | null },
  body: {
    title?: string; details?: string; category?: string; budgetMinor?: number | null;
    condition?: string | null; photoUrls: string[]; shownPhotos: string[]; days?: unknown;
    /** Names the hunt by what it is for, so two taps make one. */
    id?: string;
  },
): Promise<string | { refusal: ReturnType<typeof error> } | { want: Want; matches: number; existing?: true }> {
  const title = (body.title ?? '').trim();
  if (title.length < 3) return 'Say what you are looking for.';
  if (title.length > MAX_TITLE) return `Keep the title under ${MAX_TITLE} characters.`;

  const category = (body.category ?? '').trim();
  if (!category) return 'Pick a category, so sellers can find it.';
  if (category.length > MAX_CATEGORY) return `Keep the category under ${MAX_CATEGORY} characters.`;

  const budget = body.budgetMinor;
  if (budget !== undefined && budget !== null && (!Number.isSafeInteger(budget) || budget <= 0)) {
    return 'A budget is a number above zero, or leave it out.';
  }

  const condition = body.condition ?? null;
  if (condition !== null && !CONDITION_TAGS.includes(condition as ConditionTag)) {
    return 'That is not a condition we recognise.';
  }

  // How long it runs is the poster's choice, up to three months; then it is deleted.
  const days = body.days === undefined || body.days === null ? DEFAULT_TIMED_DAYS : timedDays(body.days);
  if (days === null) return 'Pick how long to keep it up: from a day to three months.';

  const slow = await tooFast(user.id, 'want');
  if (slow) return { refusal: slow };

  const record = await repository.getUserById(user.id);
  const who = personRef(record ?? user);
  const now = new Date().toISOString();
  const photoUrls = [...body.photoUrls, ...body.shownPhotos].slice(0, MAX_PHOTOS);

  const want: Want = {
    id: body.id ?? `wnt_${randomUUID().slice(0, 12)}`,
    buyerId: user.id,
    buyerName: who.name,
    buyerHandle: who.handle,
    title,
    details: clip((body.details ?? '').trim(), MAX_DETAILS),
    category,
    budgetMinor: budget ?? null,
    currency: 'INR',
    ...(photoUrls.length ? { photoUrls } : {}),
    condition: condition as ConditionTag | null,
    status: 'open',
    offerCount: 0,
    expiresAt: timedUntil(days),
    closedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  const savedWant = await repository.createWant(want);
  // The other tap got there first: its hunt is this one.
  if (!savedWant) return { want, matches: 0, existing: true };
  await claimPhotos(body.photoUrls, `want:${savedWant.id}`);
  // Counted for the collector game now, so deleting it later takes nothing away.
  await countWants(repository, user.id, true).catch(() => undefined);

  // Matching starts the moment it is posted: whoever already lists something
  // like it hears so, and can answer with the item rather than a promise.
  // Not a shop kept out of writing to them, or keeping them out: it could not answer.
  const matches = (await inventoryFor([savedWant], repository)).get(savedWant.id) ?? [];
  const shops = [...new Set(matches.map((listing) => listing.sellerId))];
  const walled = await Promise.all(shops.map((shop) => messagesBlocked(user.id, shop, repository)));
  await notify(repository, shops.filter((_, at) => !walled[at]), {
    kind: 'want_matched',
    title: 'Somebody is hunting for something you list',
    body: savedWant.title,
    link: `/social?view=wanted&want=${savedWant.id}&buyer=${savedWant.buyerId}`,
  }, { except: user.id });

  return { want: savedWant, matches: matches.length };
}

/**
 * Keep the poster's hunt count (see WantTally): add one for a hunt just posted,
 * and for anybody who posted before hunts were counted, start the count from
 * the hunts they still have - which already include the new one. Run before a
 * hunt is deleted too, so a person's first count is never taken after a
 * deletion.
 */
export async function countWants(repository: Repo, userId: string, posted: boolean): Promise<void> {
  const user = await repository.getUserById(userId);
  if (!user) return;
  const state = user.quest ?? emptyQuestState();
  let tally = state.wantTally;
  if (!tally) tally = wantTallyFrom((await repository.listWantsBy(userId)).map((want) => want.createdAt));
  else if (posted) tally = addWant(tally);
  else return;
  await repository.updateUser({ ...user, quest: { ...state, wantTally: tally } });
}

/** Most ended hunts one run deletes, so one run stays short. */
const SWEEP_BATCH = 25;

/**
 * Delete hunts whose time is up - open or closed - with everything hanging off
 * them: the answers, the names put to them, the photos they uploaded, and their
 * place on a Product DNA. Run by the clock, and on a board read at most every
 * ten minutes per instance for hosts without timers.
 */
export async function sweepEndedWants(repository: Repo, now = new Date()): Promise<number> {
  const ended = await repository.listWantsEndedBefore(now.toISOString(), SWEEP_BATCH);
  let deleted = 0;
  for (const want of ended) {
    try {
      // What posting it earned in the collector game stays: counted before it goes.
      await countWants(repository, want.buyerId, false);
      for (const answer of await repository.listWantOffers(want.id)) await repository.deleteWantOffer(answer.id, want.id);
      for (const seeker of await repository.listWantSeekers(want.id)) await repository.deleteWantSeeker(seeker.id, want.id);
      await releaseWantPhotos(want);
      for (const dna of await dnasLinked(repository, 'want', want.id)) {
        await removeLink(repository, dna.id, 'want', want.id, false).catch(() => null);
      }
      await repository.deleteWant(want.id, want.buyerId);
      deleted += 1;
    } catch {
      // Left for the next run.
    }
  }
  return deleted;
}

let sweptAt = 0;
/** The sweep, on a read: at most every ten minutes per instance, never waited on. */
function sweepSoon(repository: Repo): void {
  if (Date.now() - sweptAt < 10 * 60_000) return;
  sweptAt = Date.now();
  void sweepEndedWants(repository).catch(() => 0);
}

/** The hunt, or the refusal. Reading one needs its partition, which is its buyer. */
async function findWant(
  request: HttpRequest,
  repository: Awaited<ReturnType<typeof getRepository>>,
): Promise<{ want: Want } | { refusal: ReturnType<typeof error> }> {
  const id = request.params.id;
  if (!id) return { refusal: error(400, 'invalid_request', 'A want id is required.') };
  // The buyer is on the path for the same reason the partition key is: a hunt
  // is stored under whoever posted it.
  const buyerId = request.query.get('buyer') ?? '';
  const want = await repository.getWant(id, buyerId);
  // A suspended account's hunt is off the board, and not there by its address either.
  if (!want || (await moderation(repository)).isSuspended(want.buyerId)) return { refusal: error(404, 'not_found', 'No such want.') };
  return { want };
}

/** GET /api/wants/{id} - one hunt and every answer to it. */
async function readWant(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const found = await findWant(request, repository);
  if ('refusal' in found) return found.refusal;

  // Answers from suspended accounts are not shown until that is lifted.
  const { isSuspended } = await moderation(repository);
  const offers = (await repository.listWantOffers(found.want.id)).filter((offer) => !isSuspended(offer.sellerId));
  const auth = await getAuthService();
  const viewer = await auth.getCurrentUser(request);

  // The items offered, so a card can be rendered without a call per offer.
  const listings = await Promise.all(
    offers.map((offer) => (offer.listingId ? repository.getListing(offer.listingId) : null)),
  );

  const seekers = await repository.listWantSeekers(found.want.id);
  const matches = (await inventoryFor([found.want], repository)).get(found.want.id) ?? [];

  return json(200, {
    want: { ...card(found.want, matches.length), offerCount: offers.length },
    /** What is already listed that looks like it, best-known first. */
    matches: matches.slice(0, 6).map(matchRow),
    mine: viewer?.id === found.want.buyerId,
    /** Whether this viewer has put their name to it, so the button knows. */
    joined: Boolean(viewer && seekers.some((seeker) => seeker.userId === viewer.id)),
    seekerCount: found.want.seekerCount ?? seekers.length,
    /** Whether this viewer has already answered, so the form knows its job. */
    yours: viewer ? (offers.find((offer) => offer.sellerId === viewer.id) ?? null) : null,
    /** Each of this viewer's answers by voice, so the form knows its job whichever voice is picked. */
    yoursBy: viewer
      ? Object.fromEntries(offers.filter((offer) => offer.sellerId === viewer.id).map((offer) => [offer.voice ?? 'shop', offer]))
      : {},
    offers: offers.map((offer, index) => {
      const listing = listings[index];
      return {
        id: offer.id,
        seller: { name: offer.sellerName, handle: offer.sellerHandle },
        voice: offer.voice ?? 'shop',
        message: offer.message,
        priceMinor: offer.priceMinor,
        createdAt: offer.createdAt,
        // Taken down since, or named before private deals and drafts were refused here.
        listing: listing && !listing.privateFor && !listing.feeHold && (listing.status === 'active' || listing.status === 'sold_out')
          ? {
              id: listing.id,
              title: listing.title,
              priceMinor: listing.priceMinor,
              currency: listing.currency,
              condition: listing.condition,
            }
          : null,
      };
    }),
  });
}

/**
 * POST /api/wants/{id}/offers - answer a hunt.
 *
 * With something already listed, or with nothing but a promise to look. The
 * second is the one that matters on an import marketplace: the answer to "can
 * anybody get me this" is usually not a link.
 *
 * One answer per seller, replaced rather than added to. A board where somebody
 * can reply ten times is a board that describes whoever had the most time.
 */
async function offer(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  // Answering a want is offering to sell.
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  const found = await findWant(request, repository);
  if ('refusal' in found) return found.refusal;
  const want = found.want;

  if (want.buyerId === user.id) {
    return error(400, 'own_want', 'You cannot answer your own want.');
  }
  if (want.status !== 'open' || want.expiresAt <= new Date().toISOString()) {
    return error(409, 'want_closed', 'That hunt is over.');
  }

  let body: { message?: string; listingId?: string | null; priceMinor?: number | null; storeId?: string | null };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const message = (body.message ?? '').trim();
  if (message.length < 4) {
    return error(400, 'invalid_offer', 'Say what you have or what you can get.');
  }
  const slow = await tooFast(user.id, 'offer');
  if (slow) return slow;

  // Anybody may answer - a collector who knows where one is, or a shop that
  // stocks it. Answering as a shop needs the right to speak for it.
  const record = await repository.getUserById(user.id);
  let answerer = user.id;
  let voice: 'person' | 'shop' = 'person';
  let who = personRef(record ?? user);
  if (body.storeId) {
    const shop = body.storeId === user.id ? record : await repository.getUserById(body.storeId);
    if (!shop?.sellerProfile || !can(shop, user.id, 'posts')) {
      return error(403, 'forbidden', 'You cannot answer as that shop.');
    }
    answerer = shop.id;
    voice = 'shop';
    who = sellerRef(shop);
  }
  if (answerer === want.buyerId) return error(400, 'own_want', 'You cannot answer your own want.');
  // Whoever is typing and the shop they speak for: a block on either is a block.
  for (const voiceId of new Set([user.id, answerer])) {
    if (await messagesBlocked(voiceId, want.buyerId, repository)) return error(403, 'blocked', 'They are not taking messages from you.');
  }

  // An offered item has to be one this shop actually sells, or the board
  // becomes a place to advertise other people's stock. A person has no stock.
  let listingId: string | null = null;
  if (body.listingId) {
    const listing = voice === 'shop' ? await repository.getListing(body.listingId) : null;
    if (!listing || listing.sellerId !== answerer) {
      return error(404, 'not_found', 'No such listing of yours.');
    }
    // The board is public and the answer is posted to the feed: a price made for one buyer goes on neither.
    if (listing.privateFor) return error(409, 'private_deal', 'A private deal cannot be shared. Answer with an item anybody can buy.');
    // Drafts and items taken down are the shop's own business until they are on sale.
    if (!onSale(listing)) return error(409, 'not_on_sale', 'That item is not on sale. Put it on sale first, or answer without it.');
    listingId = listing.id;
  }

  const price = body.priceMinor;
  if (price !== undefined && price !== null && (!Number.isSafeInteger(price) || price <= 0)) {
    return error(400, 'invalid_offer', 'A price is a number above zero, or leave it out.');
  }

  const existing = (await repository.listWantOffers(want.id)).find(
    (entry) => entry.sellerId === answerer && (entry.voice ?? 'shop') === voice,
  );
  const now = new Date().toISOString();

  const answer: WantOffer = {
    id: existing?.id ?? stableId('wof', want.id, answerer, voice),
    wantId: want.id,
    sellerId: answerer,
    sellerName: who.name,
    sellerHandle: who.handle,
    voice,
    listingId,
    priceMinor: price ?? null,
    message: clip(message, MAX_DETAILS),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  // One answer per voice, however many times it is sent at once: only the one
  // that got there first is news, and any other is an edit of it.
  const made = existing ? null : await repository.createWantOffer(answer);
  const saved = made ?? await repository.saveWantOffer(answer);

  // Counted on the hunt so the board can say how much interest there is
  // without reading every answer to every row.
  let offerCount = want.offerCount;
  if (made) {
    const counted = await repository.mutateWant(want.id, want.buyerId, (fresh) => ({ ...fresh, offerCount: fresh.offerCount + 1, updatedAt: now }));
    offerCount = counted?.offerCount ?? offerCount;
  }

  // Everybody who put their name to this hears about it: the person who asked,
  // and everyone who pressed +Me. That is what pressing it was for - a board
  // you have to keep going back to check is a board you stop checking.
  //
  // Only on a new answer. Somebody editing their own wording is not news, and
  // a notification for it would teach people to ignore the rest.
  if (made) {
    await notifySeekers(repository, want, who.name, user.id);
  }

  // A shop answering with an item it sells says so on its feed too, and the
  // post is shown first to everybody hunting for it - the people most likely
  // to buy it - before it has to earn a wider audience like any new post.
  if (made && voice === 'shop' && listingId) {
    const seekers = await repository.listWantSeekers(want.id);
    await repository.createPost({
      id: `pst_${randomUUID().slice(0, 12)}`,
      channelId: answerer,
      channel: 'seller',
      kind: 'sale',
      authorId: user.id,
      authorName: who.name,
      body: `Found one for a hunt: ${want.title}\n\n${clip(message, 400)}`,
      listingId,
      photoUrl: null,
      likeCount: 0,
      replyCount: 0,
      voice: 'store',
      reach: 'feed',
      announcement: false,
      photoUrls: [],
      reactions: [],
      comments: [],
      shareCount: 0,
      poll: null,
      vibe: null,
      audience: [...new Set([want.buyerId, ...seekers.map((seeker) => seeker.userId)])].slice(0, 500),
      answersWant: { id: want.id, buyerId: want.buyerId, title: want.title },
      createdAt: now,
      updatedAt: now,
    });
  }

  return json(made ? 201 : 200, { offer: saved, offerCount });
}

/**
 * Tell the person who asked, and everybody who said they wanted it too.
 *
 * Whoever answered is left out: they know. `notify` puts it in the bell and on
 * the phone, and swallows a failure for one person: a notice that could not be
 * written must not undo the answer that was.
 */
async function notifySeekers(
  repository: Awaited<ReturnType<typeof getRepository>>,
  want: Want,
  sellerName: string,
  answererId: string,
): Promise<void> {
  const seekers = await repository.listWantSeekers(want.id);
  await notify(repository, [want.buyerId, ...seekers.map((seeker) => seeker.userId)], {
    kind: 'want_answered',
    title: `${sellerName} answered a want`,
    body: want.title,
    // Straight to the hunt it answered. A notification that only says
    // something happened makes the reader go and find it.
    link: `/social?view=wanted&want=${want.id}&buyer=${want.buyerId}`,
  }, { except: answererId, pushLater: seekers.length > 0 });
}

/** The most open wants a new listing is compared with, and the most it alerts. */
const LISTED_LOOKS = BOARD_MAX;
const LISTED_ALERTS_MAX = 200;

/**
 * Tell the people hunting for something that a shop has just listed it.
 *
 * A want was answered only when a shop thought to offer on it; a shop that
 * simply listed the thing left the hunter none the wiser. Now a new listing is
 * held up against the open wants in its category: every word of the want's
 * title in the listing (the catalogue search's own rule), within the budget
 * when one was given, in the condition asked for when one was. The hunter and
 * everyone who said "me too" hear of it once, and never about their own shop.
 */
export async function alertWantsListed(repository: Repo, listing: Listing, shopName: string): Promise<number> {
  const wants = await repository.listOpenWants({ category: listing.category, limit: LISTED_LOOKS });
  const matched = wants.filter((want) => want.buyerId !== listing.sellerId
    && matchesSearch(listing, want.title)
    && (want.budgetMinor === null || listing.priceMinor <= want.budgetMinor)
    && (want.condition === null || listing.condition === want.condition)).slice(0, LISTED_ALERTS_MAX);
  await mapLimit(matched, 10, async (want) => {
    const seekers = await repository.listWantSeekers(want.id).catch(() => []);
    await notify(repository, [want.buyerId, ...seekers.map((seeker) => seeker.userId)], {
      kind: 'want_listed',
      title: `${shopName} just listed something you want`,
      body: `${listing.title} - for your want "${want.title}"`,
      link: `/listing/${listing.id}`,
    }, { except: listing.sellerId, pushLater: true });
  });
  return matched.length;
}

/**
 * POST /api/wants/{id}/me - somebody else is looking for the same thing.
 *
 * A hunt with one name on it is a request; a hunt with nine is a reason to
 * fill a crate, which on an import marketplace is the whole economics. So it
 * is one tap, it toggles, and it puts you on the list of people who get told
 * when somebody answers - which is the actual reason to press it.
 */
async function alsoMe(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await findWant(request, repository);
  if ('refusal' in found) return found.refusal;
  const want = found.want;

  if (want.buyerId === user.id) {
    // They are already on it, by having written it.
    return error(400, 'own_want', 'You posted this one.');
  }
  if (want.status !== 'open' || want.expiresAt <= new Date().toISOString()) return error(409, 'want_closed', 'That hunt is over.');

  const seekers = await repository.listWantSeekers(want.id);
  const existing = seekers.find((seeker) => seeker.userId === user.id);
  const now = new Date().toISOString();

  // Counted only when this tap is the one that changed it: a second one at
  // the same moment finds it done.
  let moved = 0;
  if (existing) {
    if (await repository.deleteWantSeeker(existing.id, want.id)) moved = -1;
  } else {
    const made = await repository.createWantSeeker({
      id: stableId('wsk', want.id, user.id),
      wantId: want.id,
      userId: user.id,
      createdAt: now,
      updatedAt: now,
    });
    if (made) moved = 1;
  }

  const saved = await repository.mutateWant(want.id, want.buyerId, (fresh) => (moved === 0 ? null : {
    ...fresh, seekerCount: Math.max(0, (fresh.seekerCount ?? seekers.length) + moved), updatedAt: now,
  }));
  return json(200, { joined: !existing, seekerCount: saved?.seekerCount ?? 0 });
}

/**
 * POST /api/wants/{id}/close - the buyer is done looking.
 *
 * Theirs alone. Somebody else deciding a hunt is over is somebody else deciding
 * what you still want.
 */
async function close(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await findWant(request, repository);
  if ('refusal' in found) return found.refusal;
  const want = found.want;

  if (want.buyerId !== user.id) {
    return error(403, 'not_yours', 'Only whoever posted a want can close it.');
  }

  const now = new Date().toISOString();
  const saved = await repository.mutateWant(want.id, want.buyerId, (fresh) => ({ ...fresh, status: 'closed', closedAt: now, updatedAt: now }));
  if (!saved) return error(404, 'not_found', 'That hunt is gone.');
  return json(200, { want: card(saved) });
}

export const wantsBoardRoute = handler(board);
export const wantPostRoute = handler(post);
export const wantReadRoute = handler(readWant);
export const wantOfferRoute = handler(offer);
export const wantCloseRoute = handler(close);
export const wantAlsoMeRoute = handler(alsoMe);

const anon = { authLevel: 'anonymous' } as const;

app.http('wants-board', { ...anon, methods: ['GET'], route: 'wants', handler: wantsBoardRoute });
app.http('want-post', { ...anon, methods: ['POST'], route: 'wants/new', handler: wantPostRoute });
app.http('want-read', { ...anon, methods: ['GET'], route: 'wants/{id}', handler: wantReadRoute });
app.http('want-offer', { ...anon, methods: ['POST'], route: 'wants/{id}/offers', handler: wantOfferRoute });
app.http('want-close', { ...anon, methods: ['POST'], route: 'wants/{id}/close', handler: wantCloseRoute });
app.http('want-also-me', { ...anon, methods: ['POST'], route: 'wants/{id}/me', handler: wantAlsoMeRoute });
