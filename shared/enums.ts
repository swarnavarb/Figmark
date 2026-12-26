/**
 * Canonical enumerations for the Figmark domain.
 *
 * These are plain `const` objects rather than TS `enum`s so the same values are
 * usable from the API (compiled by tsc) and the browser app (bundled by Vite)
 * without duplicating literals or pulling in a runtime shim.
 */

/**
 * What an account may do.
 *
 * Deliberately not a role enum. Every account is both buyer and seller - a
 * seller is just someone who has listed something - so a single mutually
 * exclusive role cannot describe a real user. Capabilities are derived from
 * verification state (see `deriveCapabilities`), except `admin`, which is a
 * genuine assigned role stored on the record.
 */
export const CAPABILITIES = ['buy', 'sell', 'forward', 'admin'] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * Status of a single verification artefact (ID document, bank/UPI match, phone,
 * email, payment method). Designed now, enforced once real auth lands.
 */
export const VERIFICATION_STATUSES = ['unverified', 'pending', 'verified', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/**
 * What has been checked about a shop, worked out from its owner's checks by
 * `sellerTierOf` (shared/verification.ts), never stored.
 *  - unverified: not all checks passed
 *  - verified:   Aadhaar and mobile number checked - the blue tick
 *  - pro:        a registered business as well, checked by an operator - the
 *                green tick. Not the Pro subscription.
 */
export const SELLER_TIERS = ['unverified', 'verified', 'pro'] as const;
export type SellerTier = (typeof SELLER_TIERS)[number];

/** Each tier as people read it. */
export const SELLER_TIER_LABELS: Record<SellerTier, string> = {
  unverified: 'Not verified', verified: 'Verified', pro: 'Verified business',
};

/** Condition grading, carried over from the AxisTwelve manifest model. */
export const CONDITION_TAGS = ['MISB', 'MIB', 'BIB', 'LOOSE'] as const;
export type ConditionTag = (typeof CONDITION_TAGS)[number];

/** What each grade means, for whoever handles the piece: kept as sold, never "improved" on the way. */
export const CONDITION_MEANINGS: Record<ConditionTag, string> = {
  MISB: 'Mint in sealed box - factory seal intact, do not open',
  MIB: 'Mint in box - opened, complete, box in mint shape',
  BIB: 'Box in box - opened, back in its box',
  LOOSE: 'Loose - no box',
};

/** The grade in plain words, for a card read by anyone - not only collectors who know the codes. */
export const CONDITION_WORDS: Record<ConditionTag, string> = {
  MISB: 'Sealed',
  MIB: 'Mint in box',
  BIB: 'Opened, boxed',
  LOOSE: 'Loose',
};

/** A condition as words, and its full meaning for a tooltip; anything unknown is kept as it was given. */
export function conditionWords(condition: string | null | undefined): { words: string; meaning: string } | null {
  if (!condition) return null;
  const tag = condition as ConditionTag;
  return CONDITION_WORDS[tag]
    ? { words: CONDITION_WORDS[tag], meaning: CONDITION_MEANINGS[tag] }
    : { words: condition, meaning: condition };
}

/**
 * Where the item comes from, chosen when it is listed.
 *
 * The two differ in what a buyer is waiting for, not in what the item is: an
 * in-hand item ships from the seller's shelf, an imported one has to arrive
 * first. An item travelling in an import lot is always `import`; a single item
 * can be either.
 */
export const SOURCING = ['in_hand', 'import'] as const;
export type Sourcing = (typeof SOURCING)[number];

export const SOURCING_LABELS: Record<Sourcing, string> = {
  in_hand: 'In hand',
  import: 'Import',
};

/**
 * Fulfilment stages for a lot. Order is significant: this array *is* the
 * pipeline, and progress is computed from the index. Buyers see the same
 * timeline the seller works, which is the point of the whole feature.
 */
export const LOT_STAGES = [
  'ordering',
  'china_wh_received',
  'dispatched_from_china',
  'india_received',
  'qc_repack',
  'local_dispatch',
  'delivered',
] as const;
export type LotStage = (typeof LOT_STAGES)[number];

/**
 * Tracking for an item the seller ships themselves - no China leg, no
 * consolidation. Most domestic resales take this path, and showing them the
 * seven-stage import pipeline would be nonsense.
 */
export const DIRECT_STAGES = ['preparing', 'dispatched', 'delivered'] as const;
export type DirectStage = (typeof DIRECT_STAGES)[number];

export const DIRECT_STAGE_LABELS: Record<DirectStage, string> = {
  preparing: 'Preparing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

/** Either vocabulary, as stored on an order's stage history. */
export type FulfilmentStage = LotStage | DirectStage;

export const LOT_STAGE_LABELS: Record<LotStage, string> = {
  ordering: 'Ordering',
  china_wh_received: 'Origin WH received',
  dispatched_from_china: 'Dispatched from origin',
  india_received: 'Destination received / customs',
  qc_repack: 'QC & repack',
  local_dispatch: 'Local dispatch',
  delivered: 'Delivered',
};

/** Lifecycle of the group-buy itself, independent of physical fulfilment stage. */
export const LOT_STATUSES = ['draft', 'open', 'filled', 'closed', 'cancelled'] as const;
export type LotStatus = (typeof LOT_STATUSES)[number];

export const LISTING_STATUSES = ['draft', 'active', 'sold_out', 'archived'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const ORDER_STATUSES = [
  'pending_payment',
  'confirmed',
  'in_fulfilment',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
  /** Seller turned it down before it was accepted or placed. Never used once accepted. */
  'rejected',
  /**
   * Accepted or placed, then called off by the seller with nothing paid.
   * Distinct from `rejected`: this order had already been accepted.
   */
  'payment_reversal_pending',
  /** A paid, accepted order that was cancelled and the reversal has been recorded. */
  'cancelled_reversed',
  /** The buyer says a marked reversal never arrived. */
  'dispute_raised',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * 'claimed' is the buyer saying they have paid, which is not the same as having
 * been paid. A direct sale settles outside this app - a UPI transfer between two
 * strangers - so the money arriving is a fact only the seller can confirm, and
 * the order waits in this state until they do.
 */
export const PAYMENT_STATUSES = ['unpaid', 'claimed', 'partially_paid', 'paid', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * Where a protected payment stands. Figmark holds it and releases it on buyer
 * confirmation, or automatically after `autoReleaseAt` when no dispute exists.
 */
export const HOLD_STATES = ['none', 'held', 'released', 'refunded', 'disputed'] as const;
export type HoldState = (typeof HOLD_STATES)[number];

export const DISPUTE_STATUSES = [
  'awaiting_response',
  'in_discussion',
  'under_mediation',
  'decided',
  'resolved',
  'withdrawn',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_STATUS_LABELS: Record<DisputeStatus, string> = {
  awaiting_response: 'Waiting on the other side',
  in_discussion: 'Being discussed',
  under_mediation: 'With Figmark',
  decided: 'Decision given',
  resolved: 'Closed',
  withdrawn: 'Withdrawn',
};

/**
 * How a dispute ended.
 *
 * `split` exists because it is the commonest honest answer to "it arrived
 * damaged but I can still use it", and a system that can only find wholly for
 * one side pushes every one of those into a lie.
 */
export const DISPUTE_OUTCOMES = ['refund_buyer', 'release_seller', 'split', 'withdrawn'] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];


/**
 * Why a dispute was opened, from each side.
 *
 * Structured rather than free text alone: it decides what the form asks next,
 * lets the mediation queue be triaged, and makes "sellers keep getting hit with
 * X" a question the company can actually answer. The free-text reason stays,
 * because a code never captures the specific thing that went wrong.
 */
export const BUYER_DISPUTE_REASONS = [
  'payment_not_accepted',
  'not_received',
  'not_as_described',
  'damaged',
  'wrong_item',
  'counterfeit',
  'refund_not_received',
] as const;

export const SELLER_DISPUTE_REASONS = [
  'buyer_unresponsive',
  'false_claim',
  'returned_damaged',
  'delivery_refused',
] as const;

/**
 * Every reason a dispute record can carry. `other` is for disputes that come
 * from a rejected payment or a free-form complaint rather than the protection
 * claim form, whose topic already says what they are about.
 */
/** A parcel with a freight forwarder can also be billed wrongly or stall. */
export const PARCEL_ONLY_DISPUTE_REASONS = ['overcharged', 'delayed'] as const;

export const DISPUTE_REASONS = [...BUYER_DISPUTE_REASONS, ...SELLER_DISPUTE_REASONS, ...PARCEL_ONLY_DISPUTE_REASONS, 'other'] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  payment_not_accepted: 'Payment dispute - the seller says my payment did not arrive',
  not_received: 'Never arrived',
  not_as_described: 'Not what was described',
  damaged: 'Arrived damaged',
  wrong_item: 'Wrong item sent',
  counterfeit: 'Not genuine',
  refund_not_received: 'My refund never arrived',
  buyer_unresponsive: 'Buyer will not confirm or reply',
  false_claim: 'The claim against me is untrue',
  returned_damaged: 'Came back damaged',
  delivery_refused: 'Buyer refused the delivery',
  overcharged: 'Charged too much - the weight or the bill is wrong',
  delayed: 'Taking too long, or no update',
  other: 'Something else',
};

/**
 * Review directions, all gated on a completed transaction.
 *
 * Buyer and seller rate each other on an order; a seller rates a forwarder on a
 * lot that forwarder actually shipped. Same rule throughout: no completed
 * transaction, no review.
 */
export const REVIEW_DIRECTIONS = [
  'buyer_to_seller',
  'seller_to_buyer',
  'seller_to_forwarder',
] as const;
export type ReviewDirection = (typeof REVIEW_DIRECTIONS)[number];

/**
 * How many forums may exist at once.
 *
 * Small on purpose: a forum nobody is in reads as a dead room, so the feature
 * starts scarce and grows once there is traffic to justify it.
 */
export const FORUM_CAP = 6;

/**
 * The levels at which a person may open another forum: their first at 5, then
 * one more at each of 7, 8, 9 and 10 - five in all.
 */
export const FORUM_UNLOCK_LEVELS = [5, 7, 8, 9, 10] as const;
/** Moderators a forum's founder may appoint besides themselves. */
export const FORUM_MODERATORS_MAX = 2;

/** How many forums somebody at this level may have opened. */
export function forumSlotsAt(level: number): number {
  return FORUM_UNLOCK_LEVELS.filter((at) => level >= at).length;
}

/** Said when somebody asks for a forum they have not unlocked yet. */
export function forumLockedMessage(level: number, opened: number): string {
  const ladder = 'You can open your first forum at level 5, then one more at levels 7, 8, 9 and 10 (five in all).';
  const next = FORUM_UNLOCK_LEVELS.find((at) => at > level);
  if (opened === 0) return `You will be eligible to create your first forum when you reach level 5. You are level ${level}. ${ladder}`;
  if (next === undefined) return `You have opened all ${FORUM_UNLOCK_LEVELS.length} of your forums.`;
  return `You have used your ${opened} forum slot${opened === 1 ? '' : 's'}. Your next one unlocks at level ${next}; you are level ${level}. ${ladder}`;
}

/**
 * What someone may do in a store they do not own.
 *
 * Separate rights rather than one "manager" flag, because the jobs are
 * genuinely different: the person who lists items is often not the person who
 * should see the revenue, and neither of them should be able to hand out
 * access. `admin` implies the rest.
 */
export const STORE_PERMISSIONS = ['listings', 'lots', 'posts', 'analytics', 'export', 'admin'] as const;
export type StorePermission = (typeof STORE_PERMISSIONS)[number];

export const STORE_PERMISSION_LABELS: Record<StorePermission, string> = {
  listings: 'List and edit items',
  lots: 'Open and move lots',
  posts: 'Post as the store',
  analytics: 'See the numbers',
  export: 'Pack the lots (supplier)',
  admin: 'Manage the store and its people',
};

/* -------------------------------------------------------------------------- */
/* Per-order checkpoints                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Where one item has physically got to, ticked off one order at a time.
 *
 * Distinct from `LOT_STAGES`, which is the consignment as a whole. A crate does
 * not arrive all at once: thirty-three of thirty-four pieces reach the China
 * warehouse and one is still with the supplier, and the seller needs to see
 * exactly that. So the checkpoints live on the order and the lot's headline
 * numbers are counts of them, not a state of its own.
 *
 * Order matters: it is the sequence a piece travels, and progress is read from
 * the index.
 */
export const ORDER_CHECKPOINTS = [
  'china_received',
  'china_packed',
  'india_received',
  'ready_to_dispatch',
  'packed',
  'dispatched',
  /**
   * The last one: the piece is in the buyer's hands. Seller-only (see
   * `CREW_CHECKPOINTS` in shared/services.ts, which does not list it for
   * either crew role) and gated behind a confirmation on the screen that
   * ticks it - the one checkpoint serious enough to ask twice.
   */
  'delivered',
] as const;
export type OrderCheckpoint = (typeof ORDER_CHECKPOINTS)[number];

/** Short forms, as they appear on an order row. */
export const CHECKPOINT_LABELS: Record<OrderCheckpoint, string> = {
  china_received: 'Origin WH',
  china_packed: 'Packed at origin',
  india_received: 'Destination WH',
  ready_to_dispatch: 'Ready',
  packed: 'Packed',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

/** Long forms, for the counts on a lot card. */
export const CHECKPOINT_COUNT_LABELS: Record<OrderCheckpoint, string> = {
  china_received: 'Origin WH rcvd',
  china_packed: 'Packed at origin',
  india_received: 'Destination received',
  ready_to_dispatch: 'Ready to dispatch',
  packed: 'Packed',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

/** Which side of the water a checkpoint sits on, for the two status bands. */
export const CHECKPOINT_SIDE: Record<OrderCheckpoint, 'china' | 'india'> = {
  china_received: 'china',
  china_packed: 'china',
  india_received: 'india',
  ready_to_dispatch: 'india',
  packed: 'india',
  dispatched: 'india',
  delivered: 'india',
};

/**
 * The three the lot card charts.
 *
 * Not all six: the card is a glance, and these are the ones that move while a
 * lot is being filled and shipped. The rest are counted as tiles instead.
 */
export const LOT_PROGRESS_CHECKPOINTS: OrderCheckpoint[] = [
  'china_received',
  'china_packed',
  'india_received',
];

/** How a lot's own stage reads on its card, in the seller's words. */
export const LOT_CARD_LABELS: Record<LotStage, string> = {
  ordering: 'Lot getting filled',
  china_wh_received: 'Arriving at origin WH',
  dispatched_from_china: 'Dispatched from origin',
  india_received: 'Received at destination',
  qc_repack: 'QC and repack',
  local_dispatch: 'Out for local dispatch',
  delivered: 'Delivered',
};
