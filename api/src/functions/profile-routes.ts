import { clip } from '../../../shared/clip.js';
import { soldForMinor } from '../../../shared/service-stores.js';
import { tellStudiosDetailsReady } from '../studio-refunds.js';
import { ratingIsNews, ratingRefusal } from '../rating-guard.js';
import { tooFast } from '../rate-limit.js';
import { renameEverywhere } from '../public-name.js';
import { firstNameOf, fullNameOf, setName, showFirstNameOnly } from '../../../shared/names.js';
import { tipReviewer } from '../habits.js';
import { randomUUID } from 'node:crypto';
import { reviewTextProblem, cleanReviewText } from '../../../shared/review-text.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { GENDERS, REVIEW_PHOTO_MAX, type Order, type Review, type StoreReview, type User } from '../../../shared/models.js';
import { reviewRevealed, scoreFrom } from '../../../shared/orders.js';
import { personRef } from '../../../shared/parties.js';
import { actorName, gistOf, stars, toWhom, whose } from '../../../shared/notifications.js';
import { notify } from './notify.js';
import { messagesBlocked } from './message-routes.js';
import { getAuthService } from '../auth/index.js';
import { ordersAt } from '../data/batch.js';
import { getRepository } from '../data/index.js';
import { moderation } from '../moderation.js';
import { joinedAt, worksFor } from '../crew.js';
import { stableId } from '../stable-id.js';
import { error, handler, json } from './http.js';
import { confirmDetailsOn } from './order-routes.js';
import { reviewSide } from '../../../shared/storefront.js';
import { GONE_STATUSES } from '../../../shared/customers.js';
import { sellerTierOf, verifiedChecks } from '../../../shared/verification.js';
import { getPhotoStore, ownPhotoName, ownPhotos } from '../storage/index.js';
import { claimPhotos } from '../storage/release.js';
import { logError } from '../log.js';

/** The page a page-review request is about: `?side=store` or the person's own. */
function sideOf(request: HttpRequest): 'store' | 'person' {
  return request.query?.get('side') === 'store' ? 'store' : 'person';
}

/**
 * A page about somebody, and what other people have said about them.
 *
 * The trust numbers on it are two different claims and are kept apart
 * everywhere: how somebody behaves as a seller and how they behave as a buyer
 * genuinely diverge, and a long-standing reliable buyer can be brand new at
 * selling. Collapsing them into one figure would lend a first listing credit it
 * has not earned.
 *
 * There is a third kind here and it is fenced off hardest of all. A review of a
 * completed order is earned - money moved, and both sides wrote blind so
 * neither could answer the other. A review of somebody's page is an opinion
 * anybody may leave. Both are worth showing; averaging them together would let
 * a shop be talked up or shouted down by people who never bought anything, and
 * the earned number is only worth reading because nothing unearned can move it.
 */


/** Reviews of trades, counted per side. */
function summarise(reviews: readonly Review[], direction: string) {
  const ratings = reviews.filter((entry) => entry.direction === direction).map((entry) => entry.rating);
  return { average: scoreFrom(ratings), count: ratings.length };
}

/** Orders that have ended one way or the other. */
const FINISHED: ReadonlySet<string> = new Set(['delivered', ...GONE_STATUSES]);

/**
 * How an account reads to somebody deciding whether to deal with it.
 *
 * Counted from the rows rather than stored, because a stored total is a total
 * that can drift from what it claims to count.
 */
function creditFrom(
  orders: { asSeller: Order[]; asBuyer: Order[] },
  reviews: readonly Review[],
  trust: { seller: { disputesLost: number; disputesWon?: number }; buyer: { disputesLost: number; disputesWon?: number } },
) {
  const done = (list: Order[]) => list.filter((order) => order.status === 'delivered').length;
  const praised = (direction: string) =>
    reviews.filter((entry) => entry.direction === direction && entry.rating >= 4).length;
  const rated = (direction: string) => reviews.filter((entry) => entry.direction === direction).length;

  const rate = (good: number, total: number) => (total === 0 ? null : Math.round((good / total) * 100));

  return {
    // A shop's side is shares, never counts: nobody is told how much a shop
    // has sold, so "delivered" is the share of its finished orders that arrived.
    asSeller: {
      goodRate: rate(praised('buyer_to_seller'), rated('buyer_to_seller')),
      deliveredRate: rate(done(orders.asSeller), orders.asSeller.filter((order) => FINISHED.has(order.status)).length),
      // Reviews buyers wrote after an order, counted: the same number the
      // "after orders" rating already shows beside it.
      reviewed: rated('buyer_to_seller'),
      disputes: trust.seller.disputesLost,
      disputesWon: trust.seller.disputesWon ?? 0,
    },
    asBuyer: {
      // Bought is an order placed and not called off: a checkout left open, or cancelled, is neither.
      bought: orders.asBuyer.filter((order) => order.placedAt !== null && !GONE_STATUSES.has(order.status)).length,
      completed: done(orders.asBuyer),
      praised: praised('seller_to_buyer'),
      rated: rated('seller_to_buyer'),
      goodRate: rate(praised('seller_to_buyer'), rated('seller_to_buyer')),
      disputes: trust.buyer.disputesLost,
      disputesWon: trust.buyer.disputesWon ?? 0,
    },
  };
}

/**
 * GET /api/users/{id}/credit - the whole record behind the two words on the page.
 *
 * "Excellent" on a card means nothing without what is behind it, so tapping it
 * opens this: how much they have bought (a shop's sales stay private), how much of it was praised,
 * how many arguments they lost, how long they have been here, and what has
 * actually been verified about them. Nothing here is a grade we invented - each
 * number names the rows it counted.
 */
async function credit(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');

  const [asSeller, asBuyer, reviews, storeReviews] = await Promise.all([
    repository.listOrdersForSeller(id),
    repository.listOrdersForBuyer(id),
    repository.listReviewsAbout(id),
    repository.listStoreReviews(id),
  ]);

  const visible = reviews.filter((entry) => reviewRevealed(entry, false));
  const checks = verifiedChecks(user);
  const record = creditFrom({ asSeller, asBuyer }, visible, { seller: user.sellerTrust, buyer: user.buyerTrust });

  // A page review an operator took down after a dispute no longer counts.
  const moderated = await moderation(repository);
  const side = sideOf(request);
  const opinions = storeReviews
    .filter((entry) => !moderated.isRemoved('store_review', entry.id))
    .filter((entry) => reviewSide(entry, Boolean(user.sellerProfile)) === side)
    .map((entry) => entry.rating);

  return json(200, {
    memberSince: user.createdAt,
    ...record,
    seller: summarise(visible, 'buyer_to_seller'),
    buyer: summarise(visible, 'seller_to_buyer'),
    /** Opinions on the page, kept apart from everything above it. */
    page: { average: scoreFrom(opinions), count: opinions.length },
    // From the proofs, not the bare statuses: an account marked verified
    // before real checks existed must not read as verified to a stranger.
    verification: {
      phone: checks.phone ? 'verified' : 'unverified',
      email: checks.email ? 'verified' : 'unverified',
      governmentId: checks.aadhaar ? 'verified' : 'unverified',
      paymentMethod: user.verification.paymentMethod,
    },
    tier: user.sellerProfile ? sellerTierOf(user) : null,
  });
}

/**
 * GET /api/users/{id}/page-reviews - what people said about the page itself.
 *
 * Separate endpoint from the transaction reviews so that no caller can
 * accidentally read one list and think it is the other.
 */
async function pageReviews(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  const side = sideOf(request);
  const [moderated, all, subject] = await Promise.all([
    moderation(repository), repository.listStoreReviews(id), repository.getUserById(id),
  ]);
  const reviews = all
    .filter((entry) => !moderated.isRemoved('store_review', entry.id))
    .filter((entry) => reviewSide(entry, Boolean(subject?.sellerProfile)) === side);
  const auth = await getAuthService();
  const viewer = await auth.getCurrentUser(request);

  return json(200, {
    reviews: reviews.map((entry) => ({
      id: entry.id,
      rating: entry.rating,
      body: entry.body,
      authorName: entry.authorName,
      authorHandle: entry.authorHandle,
      photoUrls: entry.photoUrls ?? [],
      createdAt: entry.createdAt,
      mine: viewer?.id === entry.authorId,
      /** Disputed, validated, or waiting on an operator - for the button under it. */
      moderation: moderated.mark('store_review', entry.id, viewer?.id),
    })),
    average: scoreFrom(reviews.map((entry) => entry.rating)),
    count: reviews.length,
    /** Whether this viewer has already written one, so the form knows its job. */
    yours: viewer ? (reviews.find((entry) => entry.authorId === viewer.id)?.rating ?? null) : null,
    /** They run or work for this shop, so there is no form to show them. */
    ownShop: Boolean(viewer && subject && side === 'store' && await onlyStaff(repository, subject, viewer.id)),
  });
}

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * Works for this shop and was never its customer first. Somebody who had
 * bought here, or rated it, before joining keeps their say: a shop cannot
 * take a review away by hiring whoever would write it.
 */
async function onlyStaff(repository: Repo, shop: User, userId: string): Promise<boolean> {
  if (!worksFor(shop, userId, 'shop')) return false;
  const joined = joinedAt(shop, userId, 'shop');
  if (!joined) return true;
  const [bought, rated] = await Promise.all([repository.listOrdersForBuyer(userId), repository.listStoreReviews(shop.id)]);
  return !rated.some((entry) => entry.authorId === userId && entry.createdAt < joined)
    && !bought.some((order) => order.sellerId === shop.id && order.completedAt && (order.placedAt ?? order.createdAt) < joined);
}

/**
 * POST /api/users/{id}/page-reviews - leave one, or replace your own.
 *
 * One per person, replaced rather than appended: a page where somebody can
 * write ten is a page that says nothing about them and everything about who had
 * the most time. Nobody reviews themselves, for the obvious reason, and only
 * somebody whose email is confirmed can (rating-guard.ts).
 */
async function writePageReview(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');
  if (id === user.id) return error(400, 'self_review', 'You cannot review your own page.');
  const refused = await ratingRefusal(user);
  if (refused) return refused;

  const subject = await repository.getUserById(id);
  if (!subject) return error(404, 'not_found', 'No such account.');

  let body: { rating?: number; body?: string; side?: string; photoUrls?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return error(400, 'invalid_rating', 'A rating is one to five stars.');
  }
  const wrong = reviewTextProblem(body.body);
  if (wrong) return error(400, 'invalid_body', wrong);
  const text = cleanReviewText(body.body);
  const photoUrls = await ownPhotos(body.photoUrls, REVIEW_PHOTO_MAX);
  if (!photoUrls) return error(400, 'invalid_body', `Up to ${REVIEW_PHOTO_MAX} photos, uploaded here.`);

  const author = await repository.getUserById(user.id);
  // One per person per page: the shop and the person behind it are rated apart.
  const side = body.side === 'store' && subject.sellerProfile ? 'store' : 'person';
  if (side === 'store' && await onlyStaff(repository, subject, user.id)) {
    return error(400, 'own_store', 'You work for this shop, so you cannot review it.');
  }
  // Blocked, they may not speak on this page - unless they traded: nobody blocks their way out of an honest review.
  if (await messagesBlocked(id, user.id, repository)) {
    const traded = [...await repository.listOrdersForBuyer(user.id), ...await repository.listOrdersForSeller(user.id)]
      .some((order) => (order.sellerId === id || order.buyerId === id) && order.completedAt);
    if (!traded) return error(403, 'blocked', 'You cannot do this here: one of you has blocked the other.');
  }
  const existing = (await repository.listStoreReviews(id))
    .find((entry) => entry.authorId === user.id && reviewSide(entry, Boolean(subject.sellerProfile)) === side);
  const now = new Date().toISOString();

  const review: StoreReview = {
    id: existing?.id ?? stableId('srv', id, user.id, side),
    subjectId: id,
    authorId: user.id,
    authorName: author?.displayName ?? user.displayName,
    authorHandle: author?.username ?? null,
    rating,
    body: clip(text, 600),
    side,
    ...(photoUrls.length ? { photoUrls } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const saved = await repository.saveStoreReview(review);
  await claimPhotos(photoUrls, `store_review:${review.id}`);

  // News to the page it was left on - said as which page, since one account
  // can have both, and with the stars, since that is what they will ask first.
  const who = actorName(review.authorName, review.authorHandle);
  if (side === 'store') await tipReviewer(repository, user.id, rating);
  const store = side === 'store' ? subject.sellerProfile!.storefrontName : null;
  const handle = side === 'store' ? subject.sellerProfile!.username : subject.username;
  if (await ratingIsNews(review.id, Boolean(existing))) await notify(repository, [subject.id], {
    kind: 'review_received',
    title: existing
      ? `${who} updated ${whose(store)} review to ${stars(rating)}`
      : `${who} reviewed ${toWhom(store)} ${stars(rating)}`,
    body: gistOf(review.body),
    link: handle ? `/${encodeURIComponent(handle)}` : '/me',
  }, { except: user.id });

  return json(existing ? 200 : 201, { review: saved });
}

/**
 * GET /api/users/{id}/reviews - reviews earned by trades, with what they were about.
 *
 * A review with no item attached is an assertion; with the thing it was written
 * about next to it, it is evidence. So each one carries the order it came from
 * and what was bought, and the reader can tell a five-star on a ₹200 keyring
 * from one on a ₹40,000 consignment.
 */
async function tradeReviews(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  const [all, served] = await Promise.all([
    repository.listReviewsAbout(id),
    // Forwarders and artists rate the customers they served, too.
    repository.listServiceRequestsBy(id).catch(() => []),
  ]);
  const visible = all.filter((entry) => reviewRevealed(entry, false));
  const fromStores = served
    .filter((row) => row.customerId === id && row.customerReview)
    .map((row) => ({
      id: `svc_${row.id}`,
      kind: row.kind,
      storeName: row.storeName,
      storeSlug: row.storeSlug,
      rating: row.customerReview!.stars,
      body: row.customerReview!.text,
      createdAt: row.customerReview!.at,
      about: row.number,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [moderated, viewer] = await Promise.all([
    moderation(repository),
    getAuthService().then((auth) => auth.getCurrentUser(request)),
  ]);

  const [authors, orders] = await Promise.all([
    repository.listUsersByIds([...new Set(visible.map((entry) => entry.authorId))]),
    ordersAt(repository, visible.map((entry) => entry.orderId)),
  ]);
  // A review of a seller was written by a buyer, so their name opens their own
  // page - where their record as a buyer is - rather than any shop they run.
  const authorOf = new Map(authors.map((author: User) => [author.id, author]));
  const orderOf = new Map(
    orders.filter((order): order is Order => Boolean(order)).map((order) => [order.id, order]),
  );

  return json(200, {
    reviews: visible.map((entry) => {
      const order = orderOf.get(entry.orderId);
      return {
        id: entry.id,
        rating: entry.rating,
        body: entry.body,
        photoUrls: entry.photoUrls ?? [],
        direction: entry.direction,
        author: personRef(authorOf.get(entry.authorId)),
        createdAt: entry.createdAt,
        /** Whether this viewer wrote it: their button asks for validation, not a dispute. */
        mine: viewer?.id === entry.authorId,
        moderation: moderated.mark('review', entry.id, viewer?.id),
        // What it was about. Null only where the order has since been deleted.
        item: order
          ? {
              orderId: order.id,
              listingId: entry.item?.listingId ?? order.listingId,
              name: entry.item?.name ?? order.itemName,
              // The small card beside a verified review: the photo it was written about.
              photoUrl: entry.item?.photoUrl ?? null,
              totalMinor: soldForMinor(order),
              currency: order.currency,
            }
          : null,
      };
    }),
    fromStores,
    asSeller: summarise(visible, 'buyer_to_seller'),
    asBuyer: summarise(visible, 'seller_to_buyer'),
    count: visible.length,
    // Written but not yet visible, so a thin page reads as young rather than as
    // nobody having bothered.
    pending: all.length - visible.length,
  });
}

/**
 * POST /api/me/profile - a person's own page, as distinct from their shop's.
 *
 * A buyer is somebody a seller decides whether to deal with, so they get the
 * same page a shop gets and the same control over it. Kept off the storefront
 * save deliberately: an account can be both, and the two pages are two
 * different faces - editing one must never quietly rewrite the other.
 */
async function saveProfile(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');

  let body: { bio?: string; photoUrl?: string; coverUrl?: string; tags?: string[]; firstNameOnly?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  if (body.bio !== undefined) record.bio = clip((body.bio ?? '').trim(), 600);
  if (body.coverUrl !== undefined) {
    const cover = (body.coverUrl ?? '').trim();
    // Only a picture uploaded here: one from another server would show that
    // server every visitor to this page (and the browser would not load it).
    if (cover && !(await ownPhotoName(cover))) {
      return error(400, 'invalid_profile', 'Upload the banner here rather than linking to it.');
    }
    record.coverUrl = cover || null;
  }
  if (body.photoUrl !== undefined) {
    const photo = (body.photoUrl ?? '').trim();
    if (photo && !(await ownPhotoName(photo))) {
      return error(400, 'invalid_profile', 'Upload your photo here rather than linking to it.');
    }
    record.photoUrl = photo || null;
  }
  if (body.tags) {
    record.tags = [...new Set(body.tags.map((tag) => tag.trim()).filter(Boolean))]
      .map((tag) => clip(tag, 24))
      .slice(0, 6);
  }

  // Every name old posts may be under, so asking again finishes one that stopped halfway.
  const before = [record.displayName, fullNameOf(record), firstNameOf(fullNameOf(record))];
  const renaming = typeof body.firstNameOnly === 'boolean';
  if (renaming) {
    const slow = await tooFast(user.id, 'feedpref');
    if (slow) return slow;
    showFirstNameOnly(record, body.firstNameOnly === true);
  }

  record.updatedAt = new Date().toISOString();
  const saved = await repository.updateUser(record);
  if (renaming) await renameEverywhere(repository, saved, before);
  return json(200, {
    profile: { bio: saved.bio ?? '', photoUrl: saved.photoUrl ?? null, coverUrl: saved.coverUrl ?? null, tags: saved.tags ?? [] },
  });
}

const HERE_TO = ['buy', 'sell', 'ship', 'create'] as const;

/** YYYY-MM-DD, a day that exists, not in the future and not before 1900. */
function isBirthDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const day = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(raw) && raw >= '1900-01-01' && day.getTime() <= Date.now();
}

/**
 * POST /api/me/about - the last welcome step: what they came for, what they
 * like, their PIN code, name, date of birth and gender - the last three only
 * until an Aadhaar is verified, whose values then stand. All optional, and one left
 * out keeps what was saved; interests shape Discover, and the PIN fills in
 * most of their first delivery address.
 */
async function saveAbout(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');

  let body: { hereTo?: unknown; interests?: unknown; pincode?: unknown; name?: unknown; dob?: unknown; gender?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const words = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
  const pincode = typeof body.pincode === 'string' ? body.pincode.trim() : '';
  if (pincode && !/^[1-9]\d{5}$/.test(pincode)) return error(400, 'invalid_pincode', 'A PIN code is 6 digits.');
  const typed = body.name !== undefined || body.dob !== undefined || body.gender !== undefined;
  if (typed && verifiedChecks(record).aadhaar) {
    return error(409, 'from_aadhaar', 'Your name, date of birth and gender come from your Aadhaar and cannot be changed.');
  }
  const name = typeof body.name === 'string' ? clip(body.name.trim(), 80) : '';
  if (body.name !== undefined && name.length < 2) return error(400, 'invalid_name', 'Enter your name.');
  const dob = typeof body.dob === 'string' ? body.dob.trim() : '';
  if (dob && !isBirthDate(dob)) return error(400, 'invalid_dob', 'Enter a real date of birth.');
  const gender = GENDERS.find((entry) => entry === body.gender) ?? null;

  const before = [record.displayName, fullNameOf(record)];
  if (name) setName(record, name);
  const was = record.about;
  const now = new Date().toISOString();
  record.about = {
    hereTo: body.hereTo === undefined && was ? was.hereTo : HERE_TO.filter((role) => words(body.hereTo).includes(role)),
    interests: body.interests === undefined && was ? was.interests : [...new Set(words(body.interests).map((item) => clip(item.trim(), 40)).filter(Boolean))].slice(0, 12),
    pincode: body.pincode === undefined ? was?.pincode ?? null : pincode || null,
    dob: body.dob === undefined ? was?.dob ?? null : dob || null,
    gender: body.gender === undefined ? was?.gender ?? null : gender,
    at: now,
  };
  record.updatedAt = now;
  await repository.updateUser(record);
  if (name) await renameEverywhere(repository, record, before).catch((err: unknown) => logError('Renaming old posts failed', err));
  return json(200, { about: record.about });
}

/**
 * POST /api/me/reversal-details - Buyer Settings' "Payment Reversal Details".
 *
 * Where a cancelled, paid order's money comes back to. Free text throughout,
 * the same discipline as a seller's own payment details: this app is not
 * validating a bank account, only carrying what the buyer typed accurately.
 * No provider is hard-coded - UPI, bank transfer, whatever the buyer wants to
 * name in `method`.
 */
async function saveReversalDetails(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');

  let body: { method?: string; identifier?: string; accountName?: string; notes?: string; qrCodeUrl?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const method = (body.method ?? '').trim();
  const identifier = (body.identifier ?? '').trim();
  const accountName = (body.accountName ?? '').trim();
  if (!method || !identifier || !accountName) {
    return error(400, 'invalid_details', 'Add how you are paid, the account/UPI/identifier, and the name on it.');
  }

  // The QR is a picture uploaded here, like a shop's: a link would open wherever its writer likes.
  const qr = typeof body.qrCodeUrl === 'string' ? body.qrCodeUrl.trim() : '';
  const kept = Boolean(qr) && qr === record.reversalDetails?.qrCodeUrl;
  const qrName = qr && qr.length <= 500 ? await ownPhotoName(qr) : null;
  const qrOwner = qrName && !kept ? (await (await getPhotoStore()).publicInfo(qrName))?.uploadedBy : user.id;
  if (qr && (!qrName || qrOwner !== user.id)) {
    return error(400, 'invalid_photo', 'Upload the payment QR code here; links to images are not accepted.');
  }

  const now = new Date().toISOString();
  record.reversalDetails = {
    method: clip(method, 60),
    identifier: clip(identifier, 120),
    accountName: clip(accountName, 120),
    notes: clip(body.notes?.trim(), 300) || null,
    qrCodeUrl: qr || null,
    updatedAt: now,
  };
  record.updatedAt = now;
  const saved = await repository.updateUser(record);

  // Saving them answers every seller who asked: the details are now current,
  // which is all a confirmation says. Each is told they can refund.
  let answered = 0;
  const bought = await repository.listOrdersForBuyer(user.id);
  for (const order of bought) {
    if (!order.detailsCheck?.requestedAt || order.detailsCheck.confirmedAt) continue;
    await confirmDetailsOn(repository, order, saved, now);
    answered += 1;
  }
  answered += await tellStudiosDetailsReady(repository, saved, bought);
  return json(200, { reversalDetails: saved.reversalDetails ?? null, answeredRequests: answered });
}

/** GET /api/me/reversal-details - read back what is on file. */
async function reversalDetails(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');
  return json(200, { reversalDetails: record.reversalDetails ?? null });
}

export const creditRoute = handler(credit);
export const saveProfileRoute = handler(saveProfile);
export const saveAboutRoute = handler(saveAbout);
export const pageReviewsRoute = handler(pageReviews);
export const writePageReviewRoute = handler(writePageReview);
export const tradeReviewsRoute = handler(tradeReviews);
export const saveReversalDetailsRoute = handler(saveReversalDetails);
export const reversalDetailsRoute = handler(reversalDetails);

const anon = { authLevel: 'anonymous' } as const;

app.http('user-credit', { ...anon, methods: ['GET'], route: 'users/{id}/credit', handler: creditRoute });
app.http('page-reviews', { ...anon, methods: ['GET'], route: 'users/{id}/page-reviews', handler: pageReviewsRoute });
app.http('page-review-write', { ...anon, methods: ['POST'], route: 'users/{id}/page-reviews/new', handler: writePageReviewRoute });
app.http('user-reviews', { ...anon, methods: ['GET'], route: 'users/{id}/reviews', handler: tradeReviewsRoute });
app.http('me-about', { ...anon, methods: ['POST'], route: 'me/about', handler: saveAboutRoute });
app.http('me-profile-save', { ...anon, methods: ['POST'], route: 'me/profile', handler: saveProfileRoute });
app.http('me-reversal-details-get', { ...anon, methods: ['GET'], route: 'me/reversal-details', handler: reversalDetailsRoute });
app.http('me-reversal-details-save', { ...anon, methods: ['POST'], route: 'me/reversal-details/save', handler: saveReversalDetailsRoute });
