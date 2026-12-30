import { refundToAnswer, refundToSend, refundUnsent } from './studio-refund.js';
import { countryFlag } from './countries.js';
import { plainLetters } from './handles.js';
import type {
  ArtistJob, ArtistJobStatus, ArtistProfile, ForwarderProfile, FreightLane, InsurancePlan, Order, OrderAddOn,
  StoreCore, StoreMember, StoreRight, StoreStatus, User,
} from './models.js';

/**
 * Service stores: the shopfront a forwarder or an artist runs here.
 *
 * Until now a forwarder was a directory line anyone could write about
 * themselves. That was fine while the line was all there was. A store is more
 * than a line - it quotes rates a shop will plan a lot around, sells transit
 * cover to buyers, and takes other people's figures away to repaint them - so
 * it opens by application: somebody applies with their details, an
 * operator reads them, and the store goes live when it is approved.
 *
 * Both kinds share one core (name, links, contacts, team, review history) and
 * keep it on the owner's account, beside the profile the directory already
 * reads, because the database is at its container ceiling and a store is read
 * whole by the few people working it.
 *
 * Shared by the API and the app, so a button is never offered for a move the
 * server would refuse.
 */

export const STORE_KINDS = ['forwarder', 'artist'] as const;
export type StoreKind = (typeof STORE_KINDS)[number];

export const STORE_KIND_LABELS: Record<StoreKind, { one: string; store: string; many: string }> = {
  forwarder: { one: 'Freight forwarder', store: 'Forwarding company', many: 'Freight forwarders' },
  artist: { one: 'Artist', store: 'Artist studio', many: 'Artists' },
};

/* ── Status ──────────────────────────────────────────────────────────── */

export const STORE_STATUS_LABELS: Record<StoreStatus, string> = {
  pending: 'Under review',
  changes: 'Changes requested',
  approved: 'Live',
  rejected: 'Not approved',
  suspended: 'Suspended',
};

/**
 * A store's standing. Absent means approved: every forwarder entry written
 * before stores existed was already public, and quietly taking them off the
 * directory would break lots that name them.
 */
export function statusOf(store: Pick<StoreCore, 'status'> | null | undefined): StoreStatus | null {
  if (!store) return null;
  return store.status ?? 'approved';
}

/** Open for business: listed, bookable, and able to work lots. */
export function isLive(store: (Pick<StoreCore, 'status'> & { feeHold?: boolean }) | null | undefined): boolean {
  // A store whose owner owes platform fees past their due date is closed
  // until they pay: out of the directory, and taking no new work.
  return statusOf(store) === 'approved' && !store?.feeHold;
}


/** The store of one kind on an account, whatever its state. */
export function storeOf(user: Pick<User, 'forwarderProfile' | 'artistProfile'>, kind: StoreKind): StoreCore | null {
  return (kind === 'forwarder' ? user.forwarderProfile : user.artistProfile) ?? null;
}

/* ── The store's own voice in chat ─────────────────────────────────── */

/**
 * A forwarder's or studio's chat handle: the username it chose, or - for a
 * store from before usernames - its directory slug behind a prefix that says
 * which kind it is. Usernames cannot hold a hyphen, so the fallback never
 * collides with a person or a shop, and needs no reservation of its own.
 */
const CHAT_PREFIX: Record<StoreKind, string> = { forwarder: 'ff-', artist: 'art-' };

export function storeChatHandle(kind: StoreKind, store: Pick<StoreCore, 'directorySlug' | 'handle'>): string {
  // The username the store chose, once it has one; until then its slug, behind the prefix.
  return store.handle ? store.handle.toLowerCase() : `${CHAT_PREFIX[kind]}${store.directorySlug.toLowerCase()}`;
}

/** The store a chat handle names, or null when it is a person's or a shop's. */
export function parseStoreChatHandle(handle: string): { kind: StoreKind; slug: string } | null {
  const value = handle.trim().toLowerCase();
  for (const kind of STORE_KINDS) {
    const prefix = CHAT_PREFIX[kind];
    if (value.startsWith(prefix) && value.length > prefix.length) return { kind, slug: value.slice(prefix.length) };
  }
  return null;
}

/* ── The team ────────────────────────────────────────────────────────── */

export const STORE_RIGHTS = ['work', 'store', 'voice', 'team'] as const satisfies readonly StoreRight[];

export const STORE_RIGHT_LABELS: Record<StoreRight, { label: string; hint: string }> = {
  work: { label: 'Work the jobs', hint: 'See every request, quote, update and message customers about them.' },
  store: { label: 'Edit the store', hint: 'Routes, prices, insurance, menu, the request form and links.' },
  voice: { label: 'Speak as the company', hint: 'Post in the company channel under the store’s name.' },
  team: { label: 'Manage people', hint: 'Add and remove members, give them tags. Implies everything else.' },
};

/**
 * What this viewer may do in a store. The owner holds everything, always -
 * ownership is not a grant that could be withdrawn - and `team` implies the
 * rest, the same rule `admin` follows in a seller's store.
 */
export function rightsIn(
  owner: Pick<User, 'id' | 'forwarderProfile' | 'artistProfile'>,
  kind: StoreKind,
  viewerId: string,
): StoreRight[] {
  const store = storeOf(owner, kind);
  if (!store) return [];
  if (owner.id === viewerId) return [...STORE_RIGHTS];
  const member = (store.team ?? []).find((entry) => entry.userId === viewerId);
  if (!member) return [];
  return member.rights.includes('team') ? [...STORE_RIGHTS] : [...new Set(member.rights)];
}

export function hasRight(
  owner: Pick<User, 'id' | 'forwarderProfile' | 'artistProfile'>,
  kind: StoreKind,
  viewerId: string,
  right: StoreRight,
): boolean {
  return rightsIn(owner, kind, viewerId).includes(right);
}

export function memberEntry(userId: string, displayName: string, rights: readonly StoreRight[], addedBy: string): StoreMember {
  return {
    userId,
    displayName,
    rights: [...new Set(rights.filter((right) => (STORE_RIGHTS as readonly string[]).includes(right)))],
    addedAt: new Date().toISOString(),
    addedBy,
  };
}

/* ── Freight: lanes and cover ────────────────────────────────────────── */

export const FREIGHT_MODES = ['air', 'express', 'sea', 'rail', 'road'] as const;
export type FreightMode = (typeof FREIGHT_MODES)[number];

export const FREIGHT_MODE_LABELS: Record<FreightMode, { label: string; glyph: string }> = {
  air: { label: 'Air cargo', glyph: '✈' },
  express: { label: 'Air express', glyph: '⚡' },
  sea: { label: 'Sea freight', glyph: '⚓' },
  rail: { label: 'Rail', glyph: '🚆' },
  road: { label: 'Road', glyph: '🚚' },
};

/**
 * A route as customers read it: country to country, with flags. Cities stay
 * on older lanes but are not shown - the warehouse addresses say where.
 */
export function laneLabel(lane: Pick<FreightLane, 'originCountry' | 'destinationCountry'>): string {
  return `${countryFlag(lane.originCountry)} ${lane.originCountry || '?'} → ${countryFlag(lane.destinationCountry)} ${lane.destinationCountry || '?'}`;
}

export function transitLabel(lane: Pick<FreightLane, 'transitDaysMin' | 'transitDaysMax'>): string {
  const low = Math.max(0, lane.transitDaysMin || 0);
  const high = Math.max(low, lane.transitDaysMax || 0);
  if (!low && !high) return 'Transit on request';
  return low === high || !high ? `${low || high} days` : `${low}–${high} days`;
}

/** The least weight a route bills, in words: "Min 5 kg". */
export function minKgLabel(lane: Pick<FreightLane, 'minChargeKg'>): string {
  return lane.minChargeKg > 0 ? `Min ${lane.minChargeKg} kg` : 'Min kg not set';
}

/** What a lot of this weight would cost on this lane, before customs. */
export function laneQuoteMinor(lane: Pick<FreightLane, 'ratePerKgMinor' | 'minChargeKg'>, weightGrams: number): number {
  const kg = Math.max(weightGrams / 1000, lane.minChargeKg || 0);
  return Math.round(kg * lane.ratePerKgMinor);
}

/** The live lanes, which are the ones a shop can book and the directory shows. */
export function liveLanes(profile: Pick<ForwarderProfile, 'lanes'> | null | undefined): FreightLane[] {
  return (profile?.lanes ?? []).filter((lane) => lane.active !== false);
}

export function livePlans(profile: Pick<ForwarderProfile, 'insurance'> | null | undefined): InsurancePlan[] {
  return (profile?.insurance ?? []).filter((plan) => plan.active !== false);
}

/**
 * What cover costs on an item of this value, and what it pays out.
 *
 * The premium is the plan's rate with its floor; the cover is the plan's
 * share of the value with its ceiling. Both are fixed onto the order when the
 * buyer opts in, so a plan repriced later does not move a premium already paid.
 */
export function insuranceQuote(plan: Pick<InsurancePlan, 'premiumBasisPoints' | 'minPremiumMinor' | 'coverPercent' | 'maxCoverMinor'>, valueMinor: number) {
  const value = Math.max(0, Math.round(valueMinor));
  const premiumMinor = Math.max(plan.minPremiumMinor || 0, Math.round((value * plan.premiumBasisPoints) / 10_000));
  const raw = Math.round((value * Math.min(100, Math.max(0, plan.coverPercent))) / 100);
  const coverMinor = plan.maxCoverMinor ? Math.min(plan.maxCoverMinor, raw) : raw;
  return { premiumMinor, coverMinor };
}

/* ── Money on an order, add-ons included ─────────────────────────────── */

/** Add-ons still on the order: one taken off is history, not money owed. */
export function liveAddOns(order: Pick<Order, 'addOns'>): OrderAddOn[] {
  return (order.addOns ?? []).filter((addOn) => !addOn.removedAt);
}

/** The goods alone, as the seller priced them. */
export function goodsMinor(order: Pick<Order, 'unitPriceMinor' | 'quantity'>): number {
  return order.unitPriceMinor * order.quantity;
}

/**
 * What the goods on this order were sold for: the price less what offers and
 * loyalty rewards took off. Shipping and cover are not sales. Every figure of
 * what a shop sold, or a buyer spent, adds up this.
 */
export function soldForMinor(
  order: Pick<Order, 'unitPriceMinor' | 'quantity'> & Partial<Pick<Order, 'offerDiscountMinor' | 'loyaltyOffMinor'>>,
): number {
  return Math.max(0, goodsMinor(order) - (order.offerDiscountMinor ?? 0) - (order.loyaltyOffMinor ?? 0));
}

/** Shipping this order will be charged once the shop can send it, and is not charged yet. */
export function shippingNotYetDueMinor(order: Partial<Pick<Order, 'shippingMinor' | 'shippingLater' | 'shippingDueAt'>>): number {
  return order.shippingLater && !order.shippingDueAt ? order.shippingMinor ?? 0 : 0;
}

/**
 * What the buyer owes on this order: the goods and any cover they opted into.
 *
 * Cover is collected with the order, through whichever way the order is paid -
 * held by Figmark or sent direct - so it rides every rule the order already
 * has (advance, balance, refund) instead of starting a second ledger. The shop
 * settles it with the forwarder alongside the freight bill. Shipping joins the
 * total only once it is due (see `shippingNotYetDueMinor`).
 */
export function orderTotalMinor(
  order: Pick<Order, 'unitPriceMinor' | 'quantity' | 'addOns'>
    & Partial<Pick<Order, 'shippingMinor' | 'shippingLater' | 'shippingDueAt' | 'offerDiscountMinor' | 'loyaltyOffMinor'>>,
): number {
  return Math.max(
    0,
    goodsMinor(order) - (order.offerDiscountMinor ?? 0) - (order.loyaltyOffMinor ?? 0) + (order.shippingMinor ?? 0) - shippingNotYetDueMinor(order)
      + liveAddOns(order).reduce((sum, addOn) => sum + addOn.premiumMinor, 0),
  );
}

/**
 * Whether cover can still be bought or dropped.
 *
 * Only before the goods have left the origin warehouse: insuring a crate once
 * it is already in the air is buying cover for a loss you may know about.
 */
export function coverIsOpen(order: Pick<Order, 'checkpoints' | 'status' | 'stage'>): boolean {
  if (!['pending_payment', 'confirmed', 'in_fulfilment'].includes(order.status)) return false;
  const ticks = order.checkpoints ?? {};
  if (ticks.china_packed || ticks.india_received || ticks.dispatched || ticks.delivered) return false;
  return order.stage === 'ordering' || order.stage === 'china_wh_received';
}

/* ── Artist commissions ─────────────────────────────────────────────── */

export const ARTIST_JOB_LABELS: Record<ArtistJobStatus, { label: string; tone: 'ok' | 'warn' | 'quiet' | 'accent' | 'danger' }> = {
  requested: { label: 'Waiting for a quote', tone: 'warn' },
  quoted: { label: 'Quote ready', tone: 'accent' },
  accepted: { label: 'Waiting for payment', tone: 'warn' },
  paid: { label: 'Paid — queued', tone: 'accent' },
  working: { label: 'In the studio', tone: 'accent' },
  ready: { label: 'Finished', tone: 'ok' },
  shipped: { label: 'On its way', tone: 'ok' },
  completed: { label: 'Complete', tone: 'ok' },
  declined: { label: 'Declined', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'quiet' },
};

/** The order a commission moves through, for the progress strip. */
export const ARTIST_JOB_FLOW: readonly ArtistJobStatus[] = ['requested', 'quoted', 'accepted', 'paid', 'working', 'ready', 'shipped', 'completed'];

export type ArtistJobAction =
  | 'quote' | 'decline' | 'confirm_payment' | 'reject_payment' | 'start' | 'ready' | 'ship'
  | 'accept' | 'pay' | 'cancel' | 'complete'
  | 'send_refund' | 'ask_details' | 'refund_answer';

/** Which side of a commission may press which move, and from where. */
export const ARTIST_JOB_MOVES: Record<ArtistJobAction, { by: 'artist' | 'buyer'; from: readonly ArtistJobStatus[] }> = {
  quote: { by: 'artist', from: ['requested', 'quoted'] },
  // Once the quote is accepted only the artist can call it off. Paid direct, they owe the money back.
  decline: { by: 'artist', from: ['requested', 'quoted', 'accepted', 'paid', 'working', 'ready'] },
  ask_details: { by: 'artist', from: ['cancelled'] },
  send_refund: { by: 'artist', from: ['cancelled'] },
  confirm_payment: { by: 'artist', from: ['accepted'] },
  // The money never came: the claim is taken back, and the buyer pays again.
  reject_payment: { by: 'artist', from: ['accepted'] },
  start: { by: 'artist', from: ['paid'] },
  ready: { by: 'artist', from: ['working'] },
  ship: { by: 'artist', from: ['ready'] },
  accept: { by: 'buyer', from: ['quoted'] },
  pay: { by: 'buyer', from: ['accepted'] },
  cancel: { by: 'buyer', from: ['requested', 'quoted'] },
  complete: { by: 'buyer', from: ['ready', 'shipped'] },
  refund_answer: { by: 'buyer', from: ['cancelled'] },
};

/** Whether cancelling now leaves the buyer's item at the studio, to be sent on to them first. */
export const jobHoldsTheirPiece = (job: Pick<ArtistJob, 'status'>): boolean => job.status === 'working' || job.status === 'ready';

/** Whether a commission is waiting on the artist. Being able to cancel one is not something to do. */
export const jobNeedsArtist = (actions: readonly ArtistJobAction[]): boolean =>
  actions.some((action) => action !== 'ask_details' && !(action === 'decline' && !actions.includes('quote')));

export function jobActionsFor(job: Pick<ArtistJob, 'status' | 'payments' | 'method'> & Partial<Pick<ArtistJob, 'refund'>>, side: 'artist' | 'buyer'): ArtistJobAction[] {
  const claimed = (job.payments ?? []).some((payment) => !payment.confirmedAt);
  return (Object.keys(ARTIST_JOB_MOVES) as ArtistJobAction[]).filter((action) => {
    const move = ARTIST_JOB_MOVES[action];
    if (move.by !== side || !move.from.includes(job.status)) return false;
    // A direct payment the buyer says they sent is the artist's to confirm;
    // until then the buyer has nothing more to press, and the artist has
    // nothing to confirm without one.
    if (action === 'pay') return !claimed;
    if (action === 'confirm_payment' || action === 'reject_payment') return claimed;
    // Not while the artist checks money the buyer says they sent.
    // Held by Figmark, the money never reached the artist, so it is not theirs to send back.
    if (action === 'decline' && ['paid', 'working', 'ready'].includes(job.status)) return !claimed && job.method !== 'protected';
    if (action === 'cancel' || action === 'decline') return (job.payments ?? []).length === 0;
    if (action === 'send_refund') return refundToSend(job.refund);
    if (action === 'ask_details') return refundUnsent(job.refund);
    if (action === 'refund_answer') return refundToAnswer(job.refund);
    return true;
  });
}

/** The commission's own total: the agreed price and, if held, the protection fee. */
export function jobDueMinor(job: Pick<ArtistJob, 'quoteMinor' | 'protectionFeeMinor'>): number {
  return (job.quoteMinor ?? 0) + (job.protectionFeeMinor ?? 0);
}

/** A live commission is one still moving - the order shows it, the item may be going to the studio. */
export function jobIsLive(job: Pick<ArtistJob, 'status'> | null | undefined): boolean {
  return Boolean(job && !['completed', 'declined', 'cancelled'].includes(job.status));
}

export function liveOfferings(profile: Pick<ArtistProfile, 'offerings'> | null | undefined) {
  return (profile?.offerings ?? []).filter((offering) => offering.active !== false);
}

/* ── Applying ────────────────────────────────────────────────────────── */

type StoreDraftLike = Partial<StoreCore> & Partial<ForwarderProfile> & Partial<ArtistProfile>;

/**
 * One thing an application is missing. `needed` blocks sending; `suggested`
 * does not, but makes the store easier to choose. `step` is the wizard step
 * that fixes it, so the review can jump straight there.
 */
export interface ApplicationCheck {
  level: 'needed' | 'suggested';
  step: 'basics' | 'business' | 'lanes' | 'cover' | 'menu' | 'portfolio';
  text: string;
}

/**
 * Everything an application still lacks, needed and suggested, by step.
 * Said once here so the wizard's "Send" lights up exactly when the server
 * would take it, and the hints while filling in match the review.
 */
export function applicationChecks(
  kind: StoreKind,
  draft: StoreDraftLike,
  /**
   * Applying, rather than saving a store that is already live. A forwarder's
   * registered address and per-route drop-off addresses became required after
   * stores were approved without them; those stores must still be able to
   * save, so they are asked of new applications (and re-sent ones) only.
   */
  { applying = false }: { applying?: boolean } = {},
): ApplicationCheck[] {
  const out: ApplicationCheck[] = [];
  const need = (step: ApplicationCheck['step'], text: string) => out.push({ level: 'needed', step, text });
  const hint = (step: ApplicationCheck['step'], text: string) => out.push({ level: 'suggested', step, text });
  const forwarder = kind === 'forwarder';
  const company = forwarder && applying;

  /* Your company / studio */
  if (!draft.companyName?.trim()) need('basics', 'A store name');
  if ((draft.description ?? '').trim().length < 30) need('basics', 'A few lines about what you do (30+ characters)');
  if (company && !draft.address?.trim()) need('basics', 'Your registered or operating address');
  if (!draft.city?.trim()) need('basics', company ? 'The city of that address' : 'Where you are based');
  if (company && !draft.country?.trim()) need('basics', 'The country of that address');
  if (!draft.tagline?.trim()) hint('basics', 'A tagline — the one line shown under your name in every list');
  if (!draft.logoUrl) hint('basics', 'A logo, so customers recognise you at a glance');
  if (!draft.coverUrl) hint('basics', 'A cover picture for the top of your page');

  /* Business details */
  if (!draft.contactPhone?.trim() && !draft.contactEmail?.trim()) need('business', 'A phone or an email');
  else if (!draft.contactPhone?.trim() || !draft.contactEmail?.trim()) hint('business', 'Both a phone and an email, so nobody is stuck waiting on one');
  if (!draft.businessId?.trim()) {
    hint('business', forwarder
      ? 'Your company registration or GST — reviewers check it, and your page shows “Registered”'
      : 'A registration (MSME, GST), if you have one — your page shows “Registered”');
  }
  if (!draft.since) hint('business', 'The year you started trading');
  if (!(draft.links ?? []).some((link) => link.url?.trim())) hint('business', 'A website or social link a reviewer can look at');

  if (forwarder) {
    /* Lanes & rates */
    const lanes = draft.lanes ?? [];
    const live = lanes.filter((lane) => lane.active !== false);
    if (!lanes.some((lane) => lane.originCountry && lane.destinationCountry && lane.ratePerKgMinor > 0)) {
      need('lanes', 'At least one lane with a rate');
    }
    // Every route says the least weight it bills, so a customer knows before they book.
    const unset = lanes.filter((lane) => !(lane.minChargeKg > 0));
    if (unset.length > 0) need('lanes', `A minimum kg on every route (${unset.map(laneLabel).join(', ')})`);
    const unpriced = live.filter((lane) => !(lane.ratePerKgMinor > 0));
    if (unpriced.length > 0 && unpriced.length < lanes.length) {
      (applying ? need : hint)('lanes', `A rate per kg on ${unpriced.map(laneLabel).join(', ')}`);
    }
    const dropOff = (lane: FreightLane) => (lane.warehouses?.length ? lane.warehouses : lane.warehouse ? [lane.warehouse] : []);
    // A live store may still lean on its old store-wide warehouse; an application has none.
    const fallback = !applying && Boolean(draft.warehouse?.address?.trim());
    const homeless = fallback ? [] : live.filter((lane) => !dropOff(lane).some((row) => row.address?.trim()));
    if (homeless.length > 0) {
      const text = `Where customers drop their parcels on ${homeless.map(laneLabel).join(', ')} — a warehouse address`;
      if (applying) need('lanes', text); else hint('lanes', text);
    }
    const noContact = live.filter((lane) => dropOff(lane).some((row) => row.address?.trim() && !row.contact?.trim()));
    if (noContact.length > 0) hint('lanes', `A warehouse contact (name and phone) on ${noContact.map(laneLabel).join(', ')}`);
    const noDays = live.filter((lane) => !(lane.transitDaysMax > 0));
    if (noDays.length > 0) hint('lanes', `How many days it takes on ${noDays.map(laneLabel).join(', ')}`);
    const noSteps = live.filter((lane) => !lane.orderInfo?.trim());
    if (noSteps.length > 0) hint('lanes', `How to send a parcel on ${noSteps.map(laneLabel).join(', ')} — what to write on the box, cut-offs`);

    /* Transit cover */
    const plans = (draft.insurance ?? []).filter((plan) => plan.active !== false);
    if (plans.length === 0) hint('cover', 'A transit cover plan — buyers can protect what they ship');
    const unexplained = plans.filter((plan) => !plan.terms?.trim());
    if (unexplained.length > 0) hint('cover', `What ${unexplained.map((plan) => `“${plan.name || 'your plan'}”`).join(', ')} covers, and how to claim`);
  } else {
    /* Menu */
    const offerings = (draft.offerings ?? []).filter((offering) => offering.name.trim());
    if (offerings.length === 0) need('menu', 'At least one service on your menu');
    const unpriced = offerings.filter((offering) => !(offering.priceFromMinor > 0));
    if (unpriced.length > 0) hint('menu', `A “from” price on ${unpriced.map((offering) => offering.name).join(', ')}`);
    /* Portfolio */
    const pieces = draft.portfolio ?? [];
    if (pieces.length < 3) hint('portfolio', pieces.length === 0 ? 'Some of your past work — buyers decide on it' : 'A few more pieces of past work (3 or more)');
    if (!draft.payment) hint('portfolio', 'How buyers can pay you directly');
  }
  return out;
}

/** Only what blocks an application: the server's answer to "can this be sent?". */
export function applicationGaps(kind: StoreKind, draft: StoreDraftLike, options: { applying?: boolean } = {}): string[] {
  return applicationChecks(kind, draft, options).filter((check) => check.level === 'needed').map((check) => check.text);
}

/** A readable slug that cannot collide with another account's. */
export function storeSlug(name: string, userId: string): string {
  const base = plainLetters(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'store';
  return `${base}-${userId.slice(-5).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

/** A short id for a lane, plan, offering or portfolio piece. */
export function partId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/** Accents a store can wear on its page, as the app's own hues. */
export const STORE_ACCENTS = ['violet', 'aqua', 'coral', 'lime', 'blue', 'pink'] as const;
