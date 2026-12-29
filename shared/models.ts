import type { StockMove } from './stock-moves.js';
import type { StudioRefund } from './studio-refund.js';
import type { DueTold } from './deadlines.js';
import type { ShopBan } from './shop-bans.js';
import type { ServiceGrowthState } from './service-growth.js';
import type { ShopOrderStatus } from './shop-status.js';
import type { StoredBoardScore } from './boards.js';
import type { CancelFlag, FeeTerms, ProState } from './billing.js';
import type { BehaviourWatch } from './behaviour.js';
import type { BundleCount, ListingPiece, OrderPiece } from './pieces.js';
import type { ListingFix, PhotoReview } from './listing-fix.js';
import type { CostStep, ItemCostSheet, ProfitTemplate, SavedCalc } from './profit.js';
import type { DealState } from './deals.js';
import type { DeliveryEta } from './delivery-eta.js';
import type { ViewLog } from './seller-data.js';
import type { AddressChangeRequest, OrderShipTo, ShippingAddress } from './shipping.js';
import type { CoachLog } from './coach-log.js';
import type { CoachPrefs } from './coach-prefs.js';
import type { NotificationCategory } from './notifications.js';
import type { PrimeState } from './prime.js';
import type { LotRoute } from './routes.js';
import type { ShopTag } from './shop-tags.js';
import type { AppliedOffer, ListingOffer, Perk } from './offers.js';
import type { LoyaltyApplied } from './loyalty.js';
import type { FeedPrefs } from './feed.js';
import type { Badge, GameStage, PostContest, PostGuess, StoreCredit } from './play.js';
import type { PostReferral } from './referral.js';
import type {
  PostBlur, PostCompare, PostDebate, PostFlex, PostQuestion, ReactionKind, RepostRef, StoredComment, StoredPoll, StoredReaction, Vibe,
} from './social.js';
import type {
  ConditionTag,
  FulfilmentStage,
  DisputeOutcome,
  DisputeReason,
  DisputeStatus,
  HoldState,
  ListingStatus,
  LotStage,
  LotStatus,
  OrderCheckpoint,
  OrderStatus,
  PaymentStatus,
  ReviewDirection,
  SellerTier,
  Sourcing,
  StorePermission,
  VerificationStatus,
} from './enums.js';

/** Fields every persisted document carries. `id` is the Cosmos item id. */
export interface BaseDocument {
  id: string;
  /** ISO-8601. Set on insert, never mutated. */
  createdAt: string;
  /** ISO-8601. Bumped on every write. */
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Users                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Verification state for a user. Every field exists from day one so the trust
 * tier and review-gating logic has a stable shape to read; nothing here is
 * populated or enforced until real auth replaces the mock provider.
 */
export interface VerificationState {
  phone: VerificationStatus;
  email: VerificationStatus;
  /** Government ID document review (admin queue). */
  governmentId: VerificationStatus;
  address: VerificationStatus;
  /** Buyer-side: a payment method is on file and has been charged successfully. */
  paymentMethod: VerificationStatus;
  /** Seller-side: payout bank/UPI account holder name matches the ID holder. */
  bankAccountMatch: VerificationStatus;
  /** Whether an operator has confirmed `business` below: the green tick. */
  businessRegistration: VerificationStatus;
  /** The registration the person sent to be checked, and what was decided. */
  business?: BusinessRegistration | null;
  /** ISO-8601 of the last admin decision, or null if never reviewed. */
  lastReviewedAt: string | null;
  /** Admin user id that last actioned this record. */
  lastReviewedBy: string | null;
  /**
   * How each of the three checks that unlock trading was actually passed.
   *
   * The status fields above say "verified"; these say how. A status without
   * its proof is not trusted: accounts made before real verification existed
   * were marked verified at sign-up without anything being checked, and this
   * is what tells them apart. See `verifiedChecks` in shared/verification.ts.
   */
  proofs?: VerificationProofs;
}

/** Registers anybody can look a number up in, which is how an operator checks one. */
export type BusinessIdKind = 'gstin' | 'udyam' | 'cin';

/** Never shown to buyers: they see the green tick alone. */
export interface BusinessRegistration {
  legalName: string;
  idKind: BusinessIdKind;
  idNumber: string;
  /** As registered. */
  address: string;
  askedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  /** Why it was turned down, as the person reads it. */
  note: string | null;
}

/** The few questions on the last welcome step. All optional. */
export interface SignupAbout {
  hereTo: ('buy' | 'sell' | 'ship' | 'create')[];
  interests: string[];
  /** Their first delivery address starts from it. */
  pincode: string | null;
  /**
   * YYYY-MM-DD. What they say about themselves until their Aadhaar is
   * verified; then the Aadhaar's own values, which they cannot change.
   */
  dob?: string | null;
  gender?: Gender | null;
  at: string;
}

export const GENDERS = ['female', 'male', 'transgender', 'other'] as const;
export type Gender = (typeof GENDERS)[number];

export interface VerificationProofs {
  /** A code sent to the address was typed back. */
  email?: { address: string; at: string } | null;
  /** The account's number messaged Figmark on WhatsApp with its code. */
  phone?: { number: string; via: 'whatsapp' | 'seed'; at: string } | null;
  aadhaar?: AadhaarProof | null;
}

/**
 * What an Aadhaar Secure QR proved, and the least of it worth keeping.
 *
 * Never the Aadhaar number, the address or the photo: the name, birth date
 * and gender UIDAI signed, the last four digits it prints anyway, and when.
 */
export interface AadhaarProof {
  name: string;
  /** As the QR carries it: DD-MM-YYYY, or a year alone. */
  dob: string;
  gender: string;
  last4: string;
  /** The verified phone the QR's mobile matched, E.164. */
  mobile: string;
  /**
   * How the QR's mobile was matched: `hash`, the whole number (legacy QRs),
   * or `last4`, its last four digits (2022+ QRs carry nothing more). Absent
   * on proofs made before newer QRs were accepted, which were all `hash`.
   */
  mobileMatch?: 'hash' | 'last4';
  /** The QR's layout: "V1" for legacy, else its marker ("V2", "V3", ...). */
  qrVersion?: string;
  via: 'secure_qr' | 'seed';
  at: string;
}

/**
 * An operator's decision about whether an account may buy or sell, over what
 * its verification says. `grant` lets an unverified account trade; `block`
 * stops a verified one. Absent or `auto` means verification decides.
 */
export type TradeRight = 'auto' | 'grant' | 'block';

/** Which check a manual-review request is about. */
export type ReviewStep = 'email' | 'whatsapp' | 'aadhaar';

export interface ReviewRequest {
  stuckOn: ReviewStep;
  /** What went wrong, in the person's words. */
  note: string;
  at: string;
}

export interface TradeOverride {
  buy: TradeRight;
  sell: TradeRight;
  /** Why, in the operator's words. Required for anything but auto. */
  reason: string;
  by: string;
  at: string;
}

/**
 * Codes waiting to be typed back or messaged in. Hashed, never sent to the
 * client, and cleared the moment they are used.
 */
export interface VerificationChallenges {
  email?: { hash: string; address: string; expiresAt: string; sentAt: string; attempts: number } | null;
  /** A code sent to a new address the account wants to move its email to. */
  emailChange?: { hash: string; address: string; expiresAt: string; attempts: number } | null;
  /** A password reset code emailed to the account's verified address. */
  reset?: { hash: string; address: string; expiresAt: string; attempts: number } | null;
  phone?: {
    hash: string;
    expiresAt: string;
    /** Why the last WhatsApp message did not verify, said back to the person. */
    error?: string | null;
  } | null;
}

/**
 * Weighted trust score, deliberately not a raw average.
 * `score` is the published 0-100 number; the components are kept so the
 * algorithm can be tuned without recomputing from scratch and so the fraud
 * checks can flag sudden drops or clustered new-account reviews.
 */
export interface TrustSignals {
  score: number;
  /** Completed, non-disputed transactions. Drives confidence weighting. */
  completedTransactions: number;
  /** Disputes resolved against this user. */
  disputesLost: number;
  /** Disputes whose final result went this user's way. Absent on older rows. */
  disputesWon?: number;
  /** Disputes the two parties settled between themselves: nobody won or lost. */
  disputesSettled?: number;
  /** ISO-8601 of last recompute, or null if never computed. */
  computedAt: string | null;
}

/**
 * Seller-side trust, kept separate from buyer-side because the two genuinely
 * diverge: a long-standing reliable buyer can be brand new at selling, and
 * collapsing them into one number would lend unearned credibility to a first
 * listing.
 */
export interface SellerTrustSignals extends TrustSignals {
  /**
   * Public stat: share of orders that reached the buyer within the delivery
   * time the listing promised (see shared/delivery-eta.ts), over the last 90
   * days. Worked out, never typed in; null below five measured orders.
   */
  onTimeDispatchRate: number | null;
  /** Orders behind `onTimeDispatchRate`: on time, late and overdue. Absent before the first count. */
  onTimeMeasured?: number;
  /** Every order ever delivered within its promised days - not only the last 90 - for the shop's XP. */
  onTimeDelivered?: number;
  /** Fraction of buyers who ordered more than once. */
  repeatCustomerRate: number | null;
  /**
   * Public stat: median hours the shop takes to answer a booking or confirm a
   * payment, from its last 90 days. Null below three answers.
   */
  confirmHours?: number | null;
}

/**
 * One account, both sides of the trade.
 *
 * There is no buyer account and no seller account: everyone can browse and buy,
 * and "seller" is simply what an account becomes the moment it lists something.
 * What an account may do is derived from its verification state by
 * `deriveCapabilities`, never read off a role field. `isAdmin` is the one
 * genuine assigned role.
 */
export interface User extends BaseDocument {
  /** Unique, lowercased. One of the two sign-in identifiers. */
  email: string;
  /** E.164, unique where present. The other sign-in identifier. */
  phone: string | null;
  /** The name other people see: the first name alone when `fullName` is set. */
  displayName: string;
  /** The whole name, kept only while "Show only my first name" is on. For them and operators; never public. */
  fullName?: string | null;
  /**
   * The handle this account is addressed by, at `/<username>`.
   *
   * Shares a namespace with storefront usernames, since both are addressable
   * the same way. Optional on the type only because accounts written before
   * handles existed do not carry one; the API backfills on read.
   */
  username?: string;
  /** Where this person's own chats are kept once they have changed username: the first one they had. Server only. */
  chatAddress?: string;
  /**
   * Accounts this one will not take messages from. By account rather than
   * handle, so a blocked person cannot come back as their shop.
   */
  messageBlocks?: string[];
  /** People this account's shop keeps out of buying, messaging or commenting: see shop-bans.ts. */
  shopBans?: ShopBan[];
  /** Conversations this account keeps but is not told about: no unread count. */
  mutedThreads?: string[];
  /** Who the feed should leave out, what was saved to read again, where the feed was read up to. */
  feedPrefs?: FeedPrefs;
  /**
   * Platform administration: verification queue, dispute console, payouts.
   * A real assigned role, not a capability derived from verification, so it is
   * stored rather than computed.
   */
  isAdmin: boolean;
  /**
   * scrypt hash of the mock password, `<saltHex>:<hashHex>`.
   * Only ever set by the mock auth provider - the real provider owns
   * credentials externally and leaves this null.
   */
  passwordHash: string | null;
  /**
   * Google's permanent id for the person, once they have signed in with
   * Google. An account made that way has no password until it sets one.
   */
  googleSub?: string | null;
  /** What they told us on the welcome steps: shapes Discover and fills in their first address. */
  about?: SignupAbout | null;
  verification: VerificationState;
  /** Trust as a buyer. Independent of the seller score below. */
  buyerTrust: TrustSignals;
  /** Trust as a seller. Independent of the buyer score above. */
  sellerTrust: SellerTrustSignals;
  /**
   * Populated the first time the account lists something. Its presence is what
   * makes an account a seller - not a role, not a separate signup.
   */
  sellerProfile: SellerProfile | null;
  /**
   * Pro, bought, redeemed or given: every store this account owns is Pro
   * while it lasts. On the row (small, and read with every store).
   */
  pro?: ProState | null;
  /**
   * Set while the account owes platform fees past their due date. Its
   * listings and stores are hidden and it cannot sell until it pays.
   */
  feeLock?: { since: string; overdueMinor: number } | null;
  /** Flagged for calling off too many orders: see `CancelFlag`. */
  cancelFlag?: CancelFlag | null;
  /** Warning signs standing at the last check: see behaviour.ts. */
  behaviour?: BehaviourWatch | null;
  /** Items set aside for them to pay the seller directly that ran out unpaid, newest last. Counted for warning signs. */
  unpaidHolds?: {
    orderId: string;
    at: string;
    /** The item, so buying it later - even through a new checkout or a deal sent again - can be matched to this. */
    listingId?: string;
    /** When they bought it after all: from then on this counts for nothing. */
    boughtAt?: string | null;
    /** When they were told so, so it is said once and never missed. */
    toldAt?: string | null;
    /** Whose item it was and its name, kept in case the listing is deleted and the deal sent again. */
    sellerId?: string;
    title?: string;
  }[];
  /**
   * The shop's profit-calculator cost sheets (Pro). Stored beside the account
   * in its `profit` part (see api/src/data/user-parts.ts): a shop has a handful
   * and reads them all at once. Never sent anywhere but the calculator's own route.
   */
  profitTemplates?: ProfitTemplate[];
  /** Calculations kept to list later (Pro). Kept beside the calculators, for the same reason. */
  savedCalcs?: SavedCalc[];
  /**
   * The browsers and installed copies of the site that asked to be woken when
   * something happens to this account. Stored in the account's `push` part: a
   * person has a handful, read all at once. Never sent to anyone - each one
   * is enough to put a message on that person's screen.
   */
  pushEndpoints?: PushEndpoint[];
  /** What reaches their phone; absent means everything, with sound. */
  notificationPrefs?: NotificationPrefs;
  /**
   * Where this account uses Figmark: one row per browser or home-screen copy,
   * as that copy reports itself. Kept for the operators' install figures and
   * nothing else; never sent to anyone but an admin, and only as totals.
   */
  clientDevices?: ClientDevice[];
  /**
   * Freight forwarders share the same account base rather than living in a
   * separate system; this extension is what puts one in the directory.
   */
  forwarderProfile: ForwarderProfile | null;
  /**
   * The India end of the same journey: whoever takes delivery of a lot and
   * gets the parcels to the buyers. Same account base as the forwarder, for
   * the same reason - one person is often a seller too.
   */
  handlerProfile?: HandlerProfile | null;
  /** An artist's studio, opened on application. */
  artistProfile?: ArtistProfile | null;
  /** Where this person wants parcels sent: up to five, one the default (shared/shipping.ts). */
  shippingAddresses?: ShippingAddress[];
  /**
   * Non-null once an operator has appointed this person a community manager.
   * Absent on every account that has not been, which is most.
   */
  managerRights?: ManagerRights | null;
  /**
   * What community managers' final decisions have put on this account: XP and
   * rating taken away, a time-boxed alert on their page, and flags. Absent on
   * every account no dispute has been lost by.
   */
  standing?: CommunityStanding | null;
  /**
   * Two-factor sign-in with an authenticator app. `secret` is the shared TOTP
   * key, `lastStep` the newest 30-second step already used (so no code works
   * twice), `recovery` the hashes of the unused one-time recovery codes.
   * `pending` is a key being set up, not yet confirmed with a code. Never
   * leaves the API (stripped from every response by name).
   */
  mfa?: {
    secret: string | null;
    enabledAt: string | null;
    lastStep: number | null;
    recovery: string[];
    pending: { secret: string; createdAt: string } | null;
  } | null;
  /** Which version of the Terms and Privacy Policy the account agreed to, and when. Absent on older accounts. */
  consent?: { terms: string; at: string } | null;
  /** Soft-disable without deleting history. */
  suspended: boolean;
  /**
   * "Sign out everywhere": any session issued before this instant is over.
   * Absent until the person first uses it. Never leaves the API.
   */
  sessionsValidAfter?: string | null;
  /** An operator's say over buying and selling; absent means verification decides. */
  tradeOverride?: TradeOverride | null;
  /**
   * The person asked an operator to look at their account because a check
   * cannot be finished (no WhatsApp, no mobile on their Aadhaar, a step this
   * server cannot run). Cleared when an operator saves a decision on it.
   */
  reviewRequest?: ReviewRequest | null;
  /** Verification codes in flight. Never leaves the API. */
  challenges?: VerificationChallenges | null;
  /**
   * The person's own page, as distinct from their shop's.
   *
   * A buyer is somebody a seller decides whether to trust, so they get a page
   * with the same shape - a picture, a banner, a line about themselves, and
   * tags - rather than a name and nothing. Absent on accounts that predate it.
   */
  bio?: string;
  photoUrl?: string | null;
  coverUrl?: string | null;
  tags?: string[];
  /** People following the person's page (a shop's count is on its profile). */
  followerCount?: number;
  /** Last seen, so a page can say whether anybody is home. */
  lastSeenAt?: string | null;
  /** Where to send this buyer's money back when an order they paid is cancelled. */
  reversalDetails?: BuyerReversalDetails | null;
  /**
   * The collector game: check-ins, claimed tasks and the cards pulled from
   * packs. Kept on the account for the same reason as the cost sheets - one
   * person reads their own all at once, and the database is at its container
   * ceiling. Everything else the game shows (XP from orders, reviews, saves)
   * is counted from the rows at read time, never stored here.
   */
  quest?: QuestState;
  /**
   * Hobby leaderboards this person competes on (at most BOARD_LIMIT), as board
   * ids: `cat:<board>` (see BOARD_CATEGORIES in shared/boards.ts). Accounts
   * from before the boards were broadened may still hold `tag:<hobby>` or
   * `cat:wear`; `currentBoards` reads those as the board they became.
   */
  boards?: string[];
  /**
   * This person's score on each board they are on, by season, counted from
   * their orders, collection, reviews and posts in the hobby. Kept here so a
   * board reads every member in one query instead of recounting each of them;
   * refreshed by the clock, when they open the board, and when they join it.
   */
  boardScores?: Record<string, StoredBoardScore>;
  /** Top-three finishes in hobby leaderboard seasons that have ended, recorded once each. */
  podiums?: {
    board: string; season: string; place: 1 | 2 | 3;
    /** When the winner was told, so the news goes out once. Absent on medals from before winners were told. */
    toldAt?: string;
  }[];
  /**
   * Delivered purchases the person chose to show off, as cards on their page.
   * Stored in the account's `collection` part, since it grows by a card per
   * delivered order: read whole, by the person or by whoever opens their page.
   */
  collection?: CollectionItem[];
  /** The shelves a collection is grouped into, in the order the owner likes. */
  collectionGroups?: CollectionGroup[];
  /**
   * Affiliate links this person arrived through, newest per item. Kept on the
   * account so the credit survives signing up, signing out and coming back
   * days later to buy: whoever sent them still gets it.
   */
  referrals?: ReferralRecord[];
  /** Orders this person earns a commission on, as the affiliate. */
  affiliateOrderIds?: string[];
  /** This person's short link code for each item, so sharing twice gives the same link. */
  affiliateLinks?: Record<string, string>;
  /**
   * Store credit won in competitions, debates and polls, spendable only at
   * the shop that gave it. Stored in the account's `rewards` part.
   */
  storeCredits?: StoreCredit[];
  /** What this person has won, for their page. In the `rewards` part too. */
  badges?: Badge[];
  /** Answers of theirs that the asker marked as the answer, all told: for the helpful badges. */
  helpfulAnswers?: number;
  /**
   * The shop coach's record of the tips this shop was shown and what followed
   * (shared/coach-log.ts). The shop's own: never read for anybody else.
   */
  coachLog?: CoachLog;
  /** What the shop chose for its coach: goal, daily brief, hidden tips, streak (shared/coach-prefs.ts). */
  coachPrefs?: CoachPrefs;
  /** This person's invite code, for `/i/<code>`: made the first time they invite anybody. */
  inviteCode?: string;
  /** Who brought this account to Figmark, if anybody did. Set once, at sign-up. */
  invitedBy?: { userId: string; at: string; asSeller?: boolean; drive?: { channelId: string; postId: string } | null } | null;
  /** Accounts that signed up through this person's invite, newest last. */
  invitees?: { userId: string; at: string }[];
  /**
   * Other people opening what this person shared - one row per visitor per
   * link, so a friend tapping the same link ten times is one open. Counted by
   * the quests, because a share that reaches nobody is not marketing.
   */
  shareOpens?: ShareOpen[];
  /** Times this person sent something out of the app (WhatsApp, a story, a copied link). */
  shareLog?: ShareEvent[];
}

/** Somebody else opening a link this person shared. */
export interface ShareOpen {
  at: string;
  /** What the link was for: an item, an invite, a shop or a person's page. */
  kind: 'item' | 'invite' | 'shop' | 'profile';
  /** The item id, shop owner id or handle it pointed at. */
  target: string;
  /** A short hash of who opened it, only to keep one visitor one open. */
  visitor: string;
}

/** Something this person sent out of the app. */
export interface ShareEvent {
  at: string;
  /** What the picture or link was about. */
  kind: ShareKind;
  /** Where it went: WhatsApp, the phone's share sheet, a saved picture, a copied link, a post in Figmark. */
  via: 'whatsapp' | 'native' | 'download' | 'copy' | 'post';
  target: string | null;
}

export type ShareKind =
  | 'item' | 'fill' | 'booked' | 'purchased' | 'delivered' | 'sold' | 'filled'
  | 'level' | 'shop' | 'invite' | 'invite_seller' | 'profile' | 'medal' | 'badge';

/**
 * A shop's growth quests: which it collected, and the bump points they paid.
 * Kept on the shop's profile because the shop - not whichever manager pressed
 * Claim - earned them.
 */
export interface StoreGrowthState {
  /** `taskId:period` -> when it was claimed. */
  claimed: Record<string, string>;
  /** Bump points earned and not yet spent. The name is from when they were called Spotlights. */
  spotlights: number;
  /** Bumps spent, newest last. */
  spotlightLog?: { listingId: string; at: string; by: string }[];
  /** Times somebody on the shop sent it out of the app. */
  shares?: { at: string; kind: ShareKind; by: string }[];
  /** Visitors who arrived through any shared link to the shop or its items. */
  opens?: { at: string; visitor: string; target: string }[];
}

/** One affiliate link somebody arrived through. */
export interface ReferralRecord {
  listingId: string;
  referrerId: string;
  at: string;
}

/**
 * One delivered purchase, kept as a card.
 *
 * The photos and the item's name are copied at the moment it is added, so the
 * card stays what was bought even if the seller later edits or expires the
 * listing. The name is the owner's to change; the photos are not.
 */
export interface CollectionItem {
  /** The order it came from - one card per order. */
  orderId: string;
  listingId: string;
  /** The item's name as it was sold. */
  name: string;
  /** The item's name as it was sold, kept so a rename can always be undone. */
  itemName: string;
  /** The first is the one the card leads with; the owner picks it. */
  photos: string[];
  /** Photos the owner keeps to themselves. Never the lead photo. */
  hiddenPhotos?: string[];
  /** The one photo the owner added themselves, if any. */
  ownPhoto?: string | null;
  groupId: string | null;
  /** When it was delivered: the day it could first be added. */
  deliveredAt: string;
  addedAt: string;
}

/**
 * A page the operators write, stored whole under a fixed id ("learn").
 * `data` is validated by whoever owns that page before it is saved.
 */
export interface SiteContent extends BaseDocument {
  data: unknown;
  /** The operator who last saved it. */
  updatedBy: string | null;
  /** Seconds after its last write before Cosmos removes it; absent keeps it. */
  ttl?: number;
}

export interface CollectionGroup {
  id: string;
  name: string;
}

/** What the collector game has to remember, because no other row records it. */
/** Wanted posts as counts: all of them, and those in the current week and month. */
export interface WantTally {
  total: number;
  /** The week `inWeek` counts, as its Monday's day key. */
  week: string;
  inWeek: number;
  /** The month `inMonth` counts, YYYY-MM. */
  month: string;
  inMonth: number;
}

export interface QuestState {
  /** Day keys (YYYY-MM-DD, India time) the person checked in on, oldest first. */
  checkIns: string[];
  /** `taskId:period` -> when it was claimed. */
  claimed: Record<string, string>;
  /** Day keys (India time) the daily reveal was flipped on. */
  reveals?: string[];
  /**
   * Bump points earned from weekly and monthly quests and not yet spent. Bump
   * on a shop's item spends the shop's points first, then these.
   */
  bumps?: number;
  /** Bumps spent, newest last. */
  bumpLog?: { listingId: string; at: string }[];
  /**
   * Missed days filled in by spending bump points to keep a streak alive.
   * They count for the streak only - never as check-ins that pay XP or count
   * toward a check-in quest.
   */
  repairs?: string[];
  /**
   * How many Wanted posts this person has made: in all, this week and this
   * month. Counted when each is posted, so a hunt deleted when its time is up
   * keeps what it earned. Counts only - nothing about any hunt is kept here.
   */
  wantTally?: WantTally;
  /** The last XP and level worked out, so a name can wear its level without a recount. */
  xpCache?: number;
  levelCache?: number;
  computedAt?: string | null;
}

export interface SellerProfile {
  /** URL slug for the public storefront. */
  storefrontSlug: string;
  /**
   * The storefront's own handle.
   *
   * A store is addressed and messaged as itself rather than as its owner -
   * which is the whole point of a storefront - so it takes a username out of
   * the same namespace instead of borrowing one.
   */
  username?: string;
  /** Where the shop's chats are kept once it has changed username: the first one it had. Server only. */
  chatAddress?: string;
  storefrontName: string;
  bio: string;
  /** As stored, always 'unverified': read `sellerTierOf` instead. */
  tier: SellerTier;
  /** Max simultaneous open lots allowed at the current tier. */
  openLotCap: number;
  /** Refundable deposit held for the Pro tier, in minor units (paise). */
  depositHeldMinor: number;
  dispatchRegion: string;
  followerCount: number;
  /**
   * Storefront picture, as a URL.
   *
   * A URL rather than an upload while blob storage is still unwired: the field
   * the storefront reads is the same either way, so uploads become a change to
   * how this is filled in rather than a change to the model.
   */
  photoUrl?: string | null;
  /**
   * People who may act in this store besides its owner.
   *
   * The owner is not in this list: ownership is not a grant that could be
   * revoked, and leaving them out means the store can never end up with nobody
   * able to administer it.
   */
  managers?: StoreManager[];
  /**
   * One outbound link - Instagram, a WhatsApp group, a price list.
   *
   * Deliberately one. A row of links is a link farm; a single one is a
   * storefront's front door, and keeps the card honest about what it is.
   */
  link?: string | null;
  /**
   * Where a buyer sends the money on a direct sale.
   *
   * Shown to a buyer only once they are on the checkout of an order with this
   * seller, never on the storefront: these are the details somebody needs to
   * pay, and a shop page is not a reason to publish them to everyone who walks
   * past. Absent means this seller has not set any up, and a direct sale
   * cannot be offered at all.
   */
  payment?: SellerPaymentDetails | null;
  /**
   * The banner behind the shop's name.
   *
   * A URL for the same reason the avatar is one - blob storage is not wired,
   * and the field the page reads does not change when it is.
   */
  coverUrl?: string | null;
  /**
   * Short facts the shop wants read before anything else: what they do, where
   * they ship from, how long they have been at it. Chips rather than prose
   * because they are scanned, not read, and a paragraph gets skipped.
   */
  tags?: string[];
  /**
   * Other catalog categories the shop carries beyond what its tags say it is
   * known for - "Also sells". Picked from the fixed category list, at most
   * four (see cleanAlsoSells in shared/shop-tags.ts). Folded into the
   * identity at a lower weight than tags, so search, similar shops and
   * suggestions read it, and the Data tab reports on each one.
   */
  alsoSells?: string[];
  /**
   * What the shop is about, folded from its own tags and every listing's
   * (see shared/shop-tags.ts). At most ten short entries; rewritten when a
   * listing or the tags change, and read by search and suggestions.
   */
  identity?: ShopTag[];
  /** The shop's level as last worked out, so names elsewhere can show it without a recount. */
  levelCache?: number;
  /** Growth quests and the bump points they earned. Absent until the shop first plays. */
  growth?: StoreGrowthState;
  /**
   * Whether the shop's crew may open the shop coach too. Off by default: the
   * coach reads the whole business, so it is the owner's until they share it.
   */
  coachCrew?: boolean;
  /** Open, paused or stopped for orders (shared/shop-status.ts). Absent means open. */
  orderStatus?: ShopOrderStatus | null;
  /** The shop coach's Prime windows, earned with followers (shared/prime.ts). */
  prime?: PrimeState | null;
}

/**
 * How to pay this seller directly, in their own words.
 *
 * Free text rather than a validated bank record on purpose: the platform is not
 * moving this money and must not pretend to have checked it. What it can do is
 * carry the details accurately and make the buyer's proof of sending it part of
 * the order, which is what the two of them will argue from if it goes wrong.
 */
export interface PaymentWay {
  /** What the seller calls this way to pay - "GPay", "HDFC current account". */
  label?: string | null;
  /** A UPI handle, which is how most of these are actually settled. */
  upiId?: string | null;
  accountName?: string | null;
  accountNumber?: string | null;
  ifsc?: string | null;
  /** Anything the buyer needs to do besides send it - a reference to quote. */
  instructions?: string | null;
  /** A UPI QR code to scan, uploaded here like the shop's photo. */
  qrUrl?: string | null;
}

/**
 * The first way to pay sits on the record itself, so everything that reads one
 * set of details keeps working; any others a store adds follow in `more`.
 */
export interface SellerPaymentDetails extends PaymentWay {
  more?: PaymentWay[] | null;
}

/**
 * Someone granted rights in a store they do not own.
 *
 * The display name is a snapshot so a member list renders without a lookup per
 * row; the id is what any permission check actually uses.
 */
/**
 * An operator's appointment of this person as a community manager. Managers
 * are assigned to purchases bought with buyer protection, decide disputes,
 * and release held payments once a result is agreed - but never hold money
 * themselves: every protected payment is held by Figmark.
 *
 * Held rather than derived, because it is a decision about a named person and
 * the marketplace has to be able to point at when it made it.
 */
export interface ManagerRights {
  grantedAt: string;
  grantedBy: string;
  /**
   * Whether they are taking new disputes. Off keeps them out of the raise
   * picker and out of the system's escalation assignment; cases they already
   * hold stay theirs. Absent means available.
   */
  available?: boolean;
}

export interface StoreManager {
  userId: string;
  displayName: string;
  permissions: StorePermission[];
  addedAt: string;
  addedBy: string;
}

/* -------------------------------------------------------------------------- */
/* Service stores                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Where a service store stands with the company. See `shared/service-stores.ts`
 * for the rules; absent on a store means approved, which is what every entry
 * written before review existed already was.
 */
export type StoreStatus = 'pending' | 'changes' | 'approved' | 'rejected' | 'suspended';

/** One decision on a store, oldest first: what was asked and what was decided. */
export interface StoreReviewEvent {
  at: string;
  by: string;
  status: StoreStatus;
  note: string;
}

export interface StoreApplication {
  submittedAt: string;
  history: StoreReviewEvent[];
}

export interface StoreLink {
  label: string;
  url: string;
}

/** What a team member may do in a service store, besides the owner. */
export type StoreRight = 'work' | 'store' | 'team' | 'voice';

export interface StoreMember {
  userId: string;
  displayName: string;
  rights: StoreRight[];
  addedAt: string;
  addedBy: string;
  /**
   * A label the owner gives them - "Admin", "Ops lead", "Painter" - shown
   * beside their name when they talk in the company channel as themselves.
   */
  tag?: string;
}

/**
 * The shopfront every service store shares, forwarder or artist.
 *
 * The first block is what the directory has always read. Everything after it
 * is optional so an entry written before stores existed still loads as one.
 */
export interface StoreCore {
  companyName: string;
  /**
   * The store's own username, from the same namespace as people and shops:
   * its page is at /<handle> and it is messaged as @<handle>. Optional so a
   * store opened before usernames still loads; it is then messaged by its
   * slug (see `storeChatHandle`).
   */
  handle?: string | null;
  /** Where the store's chats are kept once it has changed username: the first one it had. Server only. */
  chatAddress?: string;
  /** URL slug for the public store page. */
  directorySlug: string;
  description: string;
  contactEmail: string;
  contactPhone: string;
  trust: TrustSignals;
  /** Withdrawn entries keep their history but stop appearing in search. */
  listedInDirectory: boolean;
  /** Closed to customers: the owner owes platform fees past their due date. */
  feeHold?: boolean;

  status?: StoreStatus;
  application?: StoreApplication | null;
  /** One line under the name. */
  tagline?: string;
  logoUrl?: string | null;
  coverUrl?: string | null;
  /** One of the app's hues, for the store page's wash. */
  accent?: string;
  /**
   * The registered or operating address of the business - street and area.
   * City and country sit beside it and are what the public page shows; the
   * full line is read by reviewers.
   */
  address?: string;
  city?: string;
  country?: string;
  /** GST, company or studio registration - read by operators, shown as "registered". */
  businessId?: string | null;
  /** Trading since, as a year. */
  since?: number | null;
  links?: StoreLink[];
  team?: StoreMember[];
  /** Where a customer pays this store directly, for a request or a payment link. */
  payment?: SellerPaymentDetails | null;
  /**
   * The form a customer fills in to use the store, as the store arranged it.
   * Absent means the default form for its kind (see `defaultForm`).
   */
  requestForm?: ServiceFormField[] | null;
  /** Terms that apply to every route or service, shown under each one's own. */
  terms?: string;
  /**
   * Extras a customer can tick when they order - door-to-door delivery,
   * repacking, rush work - each with its price. Store-wide, so a company
   * writes them once.
   */
  serviceOptions?: ServiceAddon[];
  /**
   * The company's own order form - a Google Form, say - when they would
   * rather collect details there. The customer still tells the store here
   * that they filled it in, so the request is tracked all the same.
   */
  formUrl?: string | null;
  /** The store's quest board: which quests it collected, and when. */
  growth?: ServiceGrowthState | null;
  /** Coach tips somebody on the team pressed, for the "act on a tip" quest. */
  coachTips?: number;
  /** Whether the team may open the coach too; the owner always can. */
  coachCrew?: boolean;
}

/** An extra a customer can add to an order: "Door-to-door delivery ₹150". */
export interface ServiceAddon {
  id: string;
  name: string;
  /** Zero means free. */
  priceMinor: number;
  note: string;
}

/* ── What a store prices, beyond the headline rate ──────────────────── */

/** How a price option is charged. */
export type PriceBasis = 'kg' | 'piece' | 'flat';

/**
 * One product-specific price on a route or a service: "Boxed figures ₹780/kg",
 * "Battery items ₹950/kg", "1/6 scale ₹4,500 flat". The headline rate is the
 * "from" price; these are what a customer actually picks.
 */
export interface PriceOption {
  id: string;
  name: string;
  basis: PriceBasis;
  priceMinor: number;
  note: string;
}

/**
 * When a parcel is charged by its size rather than its weight.
 *
 * Volumetric kg = L × W × H (cm) ÷ divisor. `greater` charges whichever of the
 * actual and volumetric weight is more - the airline rule - and `over` only
 * switches to volumetric past a size the forwarder names.
 */
export interface VolumetricRule {
  divisor: number;
  mode: 'greater' | 'over';
  /** For `over`: volumetric applies once it exceeds the actual weight by this factor. */
  overFactor?: number;
  note: string;
}

/** A labelled line of whatever else a store wants a customer to know. */
export interface InfoRow {
  label: string;
  value: string;
}

/** A field on a store's request form. */
export type ServiceFieldType =
  | 'text' | 'longtext' | 'number' | 'choice' | 'yesno' | 'date'
  | 'items' | 'address' | 'dimensions';

/** The fields the app understands, so it can price and route a request. */
export type ServiceFieldKey =
  | 'awb' | 'origin_courier' | 'weight' | 'dimensions' | 'items' | 'battery' | 'declared_value' | 'delivery' | 'notes'
  | 'piece' | 'brief' | 'refs' | 'deadline' | 'return_delivery';

export interface ServiceFormField {
  id: string;
  label: string;
  type: ServiceFieldType;
  required: boolean;
  help?: string;
  /** For `choice`. */
  options?: string[];
  /** Set on the fields the app reads; absent on a store's own custom fields. */
  key?: ServiceFieldKey;
}

/** One lane a forwarder runs, priced. */
export interface FreightLane {
  id: string;
  originCity: string;
  originCountry: string;
  destinationCity: string;
  destinationCountry: string;
  mode: 'air' | 'express' | 'sea' | 'rail' | 'road';
  /** Indicative rate in minor units per kilogram. */
  ratePerKgMinor: number;
  /** The least weight billed, in kg. */
  minChargeKg: number;
  /** Optional domestic shipping within India, per kg, billed on request when the parcel is weighed. */
  domesticPerKgMinor?: number;
  transitDaysMin: number;
  transitDaysMax: number;
  /** Duty and clearance handled by the forwarder at destination. */
  customsIncluded: boolean;
  /** Cut-off day, consolidation window, anything a shop plans around. */
  note: string;
  active: boolean;
  /** Product-specific prices on this route. The lane rate stays the "from" price. */
  products?: PriceOption[];
  /** When size, not weight, sets the charge. Null means weight only. */
  volumetric?: VolumetricRule | null;
  /** Where customers send parcels for this route, when it is not the store's main warehouse. */
  warehouse?: StoreWarehouse | null;
  /**
   * Every origin address a customer may send to on this route. Read through
   * `warehousesOf`, which falls back to `warehouse` and then the store's own.
   */
  warehouses?: StoreWarehouse[];
  /** How to send and label a parcel, cut-offs, consolidation - what the customer does next. */
  orderInfo?: string;
  /** This route's own terms. */
  terms?: string;
  /** Anything else, as label and value. */
  extras?: InfoRow[];
  /** Older routes: whether items with batteries travel. Read through `batteryRuleOf`. */
  batteryAllowed?: boolean;
  /** Which batteries travel on this route. */
  batteries?: BatteryRule;
}

/**
 * Which batteries a route carries. `all` - loose batteries and power banks
 * too; `in_device` - only batteries fitted inside an item (an LED base, a
 * figure that lights up); `none` - nothing with a battery at all.
 */
export type BatteryRule = 'all' | 'in_device' | 'none';

/** What a customer's parcel holds, battery-wise. */
export type BatteryContent = 'none' | 'in_device' | 'loose';

/** Transit cover a forwarder sells, which a buyer can add to their item. */
export interface InsurancePlan {
  id: string;
  name: string;
  /** Share of the declared value paid out on a loss. */
  coverPercent: number;
  /** Premium, in basis points of the declared value. */
  premiumBasisPoints: number;
  minPremiumMinor: number;
  /** Ceiling on a payout, per item. Null means none. */
  maxCoverMinor: number | null;
  /** What is and is not covered, and how a claim is made. */
  terms: string;
  active: boolean;
}

/** Where goods go to be consolidated. */
export interface StoreWarehouse {
  /** "Guangzhou - Baiyun", when a store has more than one. */
  name?: string;
  address: string;
  contact: string;
  hours: string;
}

/** One thing an artist offers, priced from. */
export interface ArtistOffering {
  id: string;
  name: string;
  description: string;
  priceFromMinor: number;
  turnaroundDays: number;
  active: boolean;
  /** Prices by piece - "1/6 scale", "1/12 scale", "Bust" - when one price does not fit all. */
  products?: PriceOption[];
  /** What is and is not included. */
  includes?: string;
  /** How to send the piece, what to put in the box. */
  orderInfo?: string;
  terms?: string;
  extras?: InfoRow[];
}

/**
 * Whether a piece in an artist's portfolio can be had.
 *
 * `ready` - finished and for sale at its price, bought straight from the page.
 * `on_request` - the artist makes one like it to order: the customer asks in
 * chat and the artist sends a payment link. `unavailable` - shown for the work,
 * not for sale (kept, sold elsewhere, a one-off).
 */
export type PieceAvailability = 'ready' | 'on_request' | 'unavailable';

export interface PortfolioPiece {
  id: string;
  url: string;
  caption: string;
  /** The piece's name. Older pieces only have a caption, which stands in for it. */
  title?: string;
  /** Absent reads as `unavailable`: a picture of past work, not for sale. */
  availability?: PieceAvailability;
  /** `ready`: what it sells for. `on_request`: the "from" price, when the artist gives one. */
  priceMinor?: number;
  /** "Resin, hand-painted", "Acrylic on canvas". */
  medium?: string;
  /** "1/6 scale, 30 cm", "A3". */
  size?: string;
  /** More angles, after the lead picture. */
  photos?: string[];
  /** The order a ready piece is held for while its buyer pays. Never shown publicly. */
  heldFor?: string | null;
  /** Set when a ready piece's payment is confirmed: it is gone. */
  soldAt?: string | null;
  /** The order it sold on, so that order being cancelled can put it back. Never shown publicly. */
  soldTo?: string | null;
  /** The photo looks like one somebody else put on Figmark: when it was noticed, and when the artist said it is their own. */
  copyCheck?: { at: string; confirmedAt: string | null } | null;
}

/**
 * An artist's studio: repaints, customs, restoration, diorama work.
 *
 * Opened on application like a forwarder's store. Buyers commission one on an
 * item they bought here, so the work hangs off the order (see `ArtistJob`).
 */
export interface ArtistProfile extends StoreCore {
  specialties: string[];
  offerings: ArtistOffering[];
  portfolio: PortfolioPiece[];
  /** Off means the store stays up but takes no new commissions. */
  acceptingWork: boolean;
  /** Where an item is sent to be worked on. Shown to the shop once a commission is paid. */
  studioAddress: string;
}

/** One China-origin to India-destination lane a forwarder claims to serve. */
export interface ForwarderRoute {
  originCity: string;
  destinationCity: string;
  /** Door-to-door turnaround the forwarder claims. Unverified. */
  claimedTurnaroundDays: number;
  /** Indicative rate in minor units per kilogram. */
  ratePerKgMinor: number;
  currency: string;
}

/**
 * A freight forwarder's store. They apply with their details and lanes, an
 * operator approves it, and sellers book them on a lot from then on.
 */
export interface ForwarderProfile extends StoreCore {
  /**
   * The lanes as the directory has always read them. Kept in step with
   * `lanes` on every save, so older screens keep working.
   */
  routes: ForwarderRoute[];
  /** Monthly volume in kg the forwarder claims to handle. Unverified. */
  claimedMonthlyCapacityKg: number | null;
  /** Priced lanes, as the store sells them. */
  lanes?: FreightLane[];
  /** Transit cover buyers can add to an item travelling with this forwarder. */
  insurance?: InsurancePlan[];
  /** Where suppliers drop goods for consolidation. */
  warehouse?: StoreWarehouse | null;
  /**
   * Take every lot a shop sends without asking. Off, a lot arrives as a
   * request the team accepts or declines before it can work it.
   */
  autoAccept?: boolean;
  /**
   * When paid-for cover is paid: `upfront`, before the parcel is sent, or
   * `with_bill`, added to the bill when it lands at the destination warehouse.
   * Absent reads as `with_bill`.
   */
  coverPayment?: 'upfront' | 'with_bill';
}

/**
 * A domestic handler, as the directory and the shops that hire one see it.
 *
 * Deliberately the forwarder's shape rather than a clever one: the two jobs are
 * the same job at opposite ends of the water - take a crate, break it up, get
 * it where it is going - and a screen that reads one can read the other.
 *
 * The one real difference is `listedInDirectory` defaulting to the handler's
 * own choice rather than to yes. A lot of this work is done by somebody's
 * cousin with a scooter and a spare room, for two shops they already know, and
 * a public entry would bring them fifty enquiries they do not want.
 */
export interface HandlerProfile {
  companyName: string;
  /** URL slug for the public directory entry. */
  directorySlug: string;
  description: string;
  /** Where they take delivery and distribute from, e.g. "Mumbai". */
  cities: string[];
  contactEmail: string;
  contactPhone: string;
  /** What they charge per parcel handled, in minor units. Indicative. */
  perParcelFeeMinor: number | null;
  /**
   * Ratings from the shops whose lots they have actually distributed - the
   * same completed-work rule as everywhere else.
   */
  trust: TrustSignals;
  /** A private handler works for shops that already know them. */
  listedInDirectory: boolean;
}

/* -------------------------------------------------------------------------- */
/* Listings                                                                   */
/* -------------------------------------------------------------------------- */

export interface ListingPhoto {
  /** Blob name within the storage container; not a full URL. */
  blobName: string;
  /**
   * Where to fetch it.
   *
   * Uploads go to the photo store and come back with a path this app serves.
   * A shop that already has its pictures somewhere - a channel post, a supplier
   * page - pastes the link instead, and both kinds sit in the same list in the
   * same order. Absent on rows written before photos could be uploaded at all.
   */
  url?: string;
  /** A small copy for cards and grids; absent on photos stored before these were made, and on pasted links. */
  thumbUrl?: string;
  /** Perceptual hash of the whole picture, for reverse-image search. */
  imageHash: string | null;
  /**
   * One hash per item found in the picture, when it shows more than one - a
   * lot, a bundle, a shelf. A shopper's photo of one of those items then finds
   * this listing even though the listing's picture shows several. Absent on
   * photos fingerprinted before items were told apart, and on single-item photos
   * it is an empty list.
   */
  regions?: PhotoRegion[];
  isPrimary: boolean;
}

/** Where an item sits in a photo, as fractions of its width and height: left, top, width, height. */
export type RegionBox = [number, number, number, number];

/** One item in a photo, and its own fingerprint. */
export interface PhotoRegion {
  box: RegionBox;
  imageHash: string;
}

/** What a limited time deal becomes when it ends, when that is a new price rather than the item coming off sale. */
export interface AfterDeal {
  at: string;
  priceMinor: number;
}

/** Stock set aside for one checkout while its buyer pays the seller directly. */
export interface StockHold {
  orderId: string;
  buyerId: string;
  /** Units of a counted item; 0 when the hold is on pieces instead. */
  units: number;
  /** Pieces from one photo, when that is what is held. */
  pieceIds?: string[];
  /** When it stops counting. */
  until: string;
  /** Set once the people waiting were told it lapsed, so they are told once. */
  toldAt?: string | null;
}

/** An order's selling price (per unit, paise) and quantity as the profit book has them, where the seller changed them. */
export interface BookFigures {
  unitPriceMinor?: number;
  quantity?: number;
}

export interface Listing extends BaseDocument {
  /** Partition key. */
  sellerId: string;
  title: string;
  description: string;
  category: string;
  /**
   * The legacy four-grade condition (MISB, MIB, BIB, LOOSE).
   *
   * Derived from the category's own condition choice in `attributes` where
   * there is one, so a "Deadstock" shoe or a "New with tags" shirt still has a
   * grade the lot tracker and the packing estimate understand.
   */
  condition: ConditionTag;
  /**
   * The answers to the questions this category asks: kind, condition in the
   * category's own words, original-or-copy, size, scale and so on. Field keys
   * and options are defined in shared/category-specs. Optional because
   * listings written before categories had their own questions have none.
   */
  attributes?: Record<string, string>;
  status: ListingStatus;
  /** Price in minor units (paise) to avoid float drift. */
  priceMinor: number;
  currency: string;
  quantityAvailable: number;
  /**
   * 'multiple' when the seller cannot put a number on the shelf: the item stays
   * buyable and `quantityAvailable` is not counted down. Absent means 'fixed'.
   */
  quantityMode?: 'fixed' | 'multiple';
  /**
   * What the shop charges to ship one of this item inside India, in minor
   * units. 0 is free shipping. Absent on older listings, which say nothing
   * about it. Shown beside the price, never added to it.
   */
  shippingMinor?: number | null;
  /**
   * Shipping by how many are bought, when it is not simply `shippingMinor`
   * per piece: what the whole parcel costs for 1, 2, ... pieces, the last
   * figure covering that many and more. One figure is one charge whatever the
   * quantity. Absent or empty: `shippingMinor` for each piece. See
   * `shippingFor` in shared/shipping-bands.ts.
   */
  shippingBands?: number[] | null;
  /** What the shop offers on this item: see `shared/offers.ts`. */
  offers?: ListingOffer[];
  /** When it stops being buyable. Read against the clock; null or absent never expires. */
  expiresAt?: string | null;
  /** Buyers may pay this percentage up front instead of the full amount. Null or absent: full only. */
  advancePercent?: number | null;
  /**
   * Or a flat amount per item up front, in paise. Wins over `advancePercent`
   * when set. Null or absent: none.
   */
  advanceFlatMinor?: number | null;
  /**
   * Days from the order being placed to the buyer receiving it in hand - "45-50 days".
   * Asked on every new listing; absent only on listings from before it was.
   * Each order copies it, and the shop's on-time rate is measured against it.
   */
  deliveryEta?: DeliveryEta | null;
  /**
   * Demand pooling, opt-in per listing.
   *
   * Lives here rather than on the lot because a shipment lot can carry five
   * unrelated items, each with its own demand: "twenty people must want *this*
   * figure before I commit the cash" is a fact about the item, not the crate.
   * Null for an ordinary listing.
   */
  preOrder: PreOrder | null;
  /**
   * The shipment lot this item travels in. Seller-side bookkeeping: buyers
   * never see the lot itself, only the tracking it produces.
   */
  lotId: string | null;
  /**
   * In hand or imported - the only two states an item can be in.
   *
   * An import is in a lot or waiting to be filed into one; in hand ships from
   * the seller's shelf. It moves with the lot: filing an item into a lot makes
   * it an import, and taking it out puts it back in hand, so a listing with a
   * `lotId` is always an import.
   */
  sourcing: Sourcing;
  /**
   * `viewCount + likeCount * 10`, stored so the catalog can be ordered by it
   * in the database. Cosmos only: it is written with the listing and moved by
   * the same increments that move the two counts. See `popularity` in
   * shared/catalog for the definition.
   */
  popularity?: number;
  /**
   * Reachable, but not in the catalog.
   *
   * An item a scheduled sale has just dropped into a channel: it exists, it has
   * a page, and the people in that room can buy it - but it is not on the buy
   * page and not in the shop's own grid. That is the whole bargain of the
   * members' window. When the window closes the flag comes off and it becomes
   * an ordinary listing at the ordinary price, on the same id, so a bookmark
   * made during the sale still works.
   *
   * Optional because every listing written before scheduled sales existed is in
   * the catalog by definition.
   */
  unlisted?: boolean;
  /** Hidden from everybody but its shop: the shop owes platform fees past their due date. */
  feeHold?: boolean;
  /**
   * Written ahead, shown from this moment - a power sale item listed before
   * its drop so it lands on time between clock runs. Every read leaves it out
   * until then (see timed-view.ts).
   */
  visibleAt?: string;
  /**
   * A power sale item's members' window, kept on the listing so the price
   * goes up on time by the clock rather than when the runner next passes.
   * From `endsAt` every read of the listing sees the public price, checkout
   * included; the runner then writes the same thing down and clears this,
   * which is when the catalog's own query starts listing it (within one
   * clock run).
   */
  memberWindow?: { endsAt: string; publicPriceMinor: number; publicExpiresAt: string | null } | null;
  /** First dropped in the shop's channel by a power sale; public cards say so. */
  channelDrop?: boolean;
  /**
   * People to tell the moment it is back in stock - each asked on its page
   * while it was sold out. Emptied as they are told, so a second restock
   * tells only whoever asked since.
   */
  restockWatch?: string[];
  /**
   * Stock set aside for buyers who are paying the seller directly right now,
   * one entry per checkout. Each lapses on its own at `until`: a lapsed hold
   * simply stops counting, so nothing has to clear it for the item to be on
   * sale again (see shared/stock-holds.ts).
   */
  stockHolds?: StockHold[];
  /** The orders that last took stock off it or gave it back, so work cut short is never done twice (see shared/stock-moves.ts). Never sent out. */
  stockMoves?: StockMove[];
  /**
   * Stocked because a stock poll asked for it: until `until`, only the
   * people who voted for it may buy. Everybody else sees it and when they
   * can.
   */
  firstDibs?: FirstDibs | null;
  /**
   * Sold as one assorted lot rather than as a single item.
   *
   * A job lot - twelve blind-box figures, a shelf clearance, a box of loose
   * parts - is a different thing to buy from one named item, and buyers who
   * want one rarely want the other. Optional because listings written before
   * this existed are all single items.
   */
  bundle?: boolean;
  /**
   * How many things a lot sold all together holds: the seller's count,
   * Figmark's own from the photos, and the one the platform fee is charged
   * on (the larger). See shared/pieces.ts. Absent on single items and on
   * lots listed before it was asked.
   */
  bundleCount?: BundleCount | null;
  /** Figmark asked the shop to fix this listing; open until `fixedAt` or `cancelledAt` (shared/listing-fix.ts). */
  fixRequest?: ListingFix | null;
  /** An operator looked at what Figmark made of this listing's photo (Photo learning). */
  photoReview?: PhotoReview | null;
  /**
   * Sold piece by piece from one photo: each thing in the lead photo with its
   * own title, price and place in the picture. Absent, or empty, for an
   * ordinary listing. While present, `priceMinor` is the cheapest piece still
   * for sale and `quantityAvailable` the number of pieces left.
   */
  pieces?: ListingPiece[] | null;
  /**
   * What a set sold all together holds: each thing in the lead photo, with
   * its share of the set's price. For the seller and the fee; buyers buy the
   * set. Absent on single items and on sets listed before it was asked.
   */
  setItems?: ListingPiece[] | null;
  /**
   * Every place the seller's phone found a thing in the lead photo when it
   * was listed: part of what the fee is counted from, kept so an edit
   * cannot count lower than the photo shows.
   */
  foundBoxes?: RegionBox[] | null;
  /**
   * For one item whose lead photo shows several things: the one the seller
   * said they are selling, where it sits in the photo; null when they said
   * every thing in it is the same item (a figure and its box). Product DNA
   * then matches on that part of the photo alone. Absent until asked.
   */
  dnaFocus?: { box: RegionBox | null; at: string } | null;
  photos: ListingPhoto[];
  /**
   * The ladder a buyer reads before this item is in a lot.
   *
   * Set from the Quick Fill template it was listed with, and snapshotted onto
   * the order at purchase for the same reason a lot snapshots its route: the
   * template is a template, and editing it must not rewrite a timeline
   * somebody is already reading. Absent means the built-in two steps.
   */
  preLotRoute?: LotRoute | null;
  /**
   * The route template a lot made from this item should travel.
   *
   * A pointer rather than a copy, because nothing is travelling it yet - it is
   * a suggestion the "add to a lot" screen pre-selects when the seller opens
   * the run this item will go in.
   */
  lotRouteId?: string | null;
  /** Free-text search terms, denormalised for query simplicity. */
  tags: string[];
  /** Bookmark count. Cheap signal, feeds the relevance ranking later. */
  likeCount: number;
  /**
   * Units sold, moved with stock when an order is placed. Optional because
   * listings written before it existed never counted; they read as zero.
   * Feeds the rarity label a card wears.
   */
  soldCount?: number;
  viewCount: number;
  /**
   * Views per day, by where the viewer came from - counted, never named. The
   * last 90 days are kept. Never sent to a browser: the shop reads it summed
   * up on its Data screens.
   */
  viewLog?: ViewLog;
  /**
   * Last time the seller pushed this back up the feed. Rate-limited server-side
   * so bumping cannot be used to camp the top of the catalog.
   */
  bumpedAt: string | null;
  /**
   * What one unit really cost to bring in, step by step, as the seller saved
   * it from the profit calculator (Pro). Absent until they do.
   */
  costSheet?: ItemCostSheet | null;
  /**
   * Earlier versions of `costSheet`, oldest first. Removing an item's costs
   * steps back to the last of these rather than wiping them, so a change the
   * seller did not mean is one tap from undone.
   */
  costSheetPrevious?: ItemCostSheet[];
  /**
   * One order's own cost steps, per unit, by order id - typed into the profit
   * book when that order cost something different from the item's sheet.
   * Kept here rather than on the order because the order is the buyer's to
   * read, and this is the shop's.
   */
  orderCosts?: Record<string, CostStep[]>;
  /**
   * The profit book's own selling price and quantity for an order, by order
   * id - for the shop's sums only. The buyer's order, what they owe and what
   * they paid stay exactly as they are.
   */
  orderBook?: Record<string, BookFigures>;
  /**
   * Every price this item has been on sale at, oldest first, appended when the
   * seller edits the price. Absent for items never repriced.
   */
  priceHistory?: { priceMinor: number; at: string }[];
  /**
   * A limited time deal that ends in a price rise rather than the item coming
   * off sale: from `at`, the item sells at `priceMinor`. Read from the clock
   * (shared/deals.ts, settleDeal), never written by a job.
   */
  afterDeal?: AfterDeal | null;
  /** Last time it went from sold out back on sale. */
  restockedAt?: string | null;
  /**
   * A private deal: made in a chat for one buyer, and only they can see or
   * buy it. Always `unlisted` too, so it is never in the catalog, the shop's
   * grid, a channel or the feed - but once bought it is an ordinary order,
   * in the order book, lots and tracking like any other.
   */
  privateFor?: string | null;
  /**
   * The item a private deal was made from, and its price then - so the deal
   * can show what it took off. Only ever one of the same shop's items.
   */
  dealFrom?: { listingId: string; priceMinor: number } | null;
  /** How long a private deal's clock was last started for: an edit starts it again for as long. */
  dealMinutes?: number | null;
  /** When the shop last edited a private deal. A checkout opened before it cannot be paid. */
  dealEditedAt?: string | null;
  /**
   * Affiliate selling: the shop pays this much per unit sold to whoever
   * brought the buyer through their own link. Absent or null means off.
   * `percent` is only on items set up before the amount was in rupees.
   * `buyerOffMinor` is what the buyer saves per unit for coming through
   * somebody's link - the shop's way of making the link worth sending.
   */
  affiliate?: { amountMinor?: number; percent?: number; buyerOffMinor?: number | null } | null;
}

/**
 * A buyer-facing pre-order campaign attached to one listing.
 *
 * Buyers book a place by buying it. Once it has filled, a seller who keeps the
 * waitlist on queues newcomers instead, and accepts or rejects each of them;
 * somebody accepted holds a place - and counts as booked - while they pay.
 */
export interface PreOrder {
  /** Units that must be committed before the seller places the order. */
  fillThreshold: number;
  /** Units booked so far. Denormalised from orders for cheap list reads. */
  filledCount: number;
  /** ISO-8601 after which no further pre-bookings are accepted. */
  cutoffAt: string;
  /**
   * When the "nearly there" notice went out, so it goes out once.
   *
   * The one moment the app is allowed to ask everybody for something. Sending
   * it on a timer instead would be a countdown, and manufactured urgency would
   * cost more trust than the extra unit is worth.
   */
  nearlyNotifiedAt?: string | null;
  /** When the bookings first reached the threshold. */
  filledAt?: string | null;
  /**
   * When everybody in it was repriced for it going ahead, so a reward for
   * filling reaches orders placed before it did. Set once; also catches up
   * pre-orders that filled before this was recorded.
   */
  fillRepricedAt?: string | null;
  /**
   * The next moment the waitlist needs the clock: bookings closing (to tell the
   * seller to decide), then the end of the seller's window to decide (to turn
   * away whoever is still waiting). Denormalised so the clock can find it.
   */
  offerCheckAt?: string | null;
  /** When the seller was told bookings closed with people still on the waitlist. */
  waitlistNoticeAt?: string | null;
  /** When the campaign ended without going ahead: short at the cutoff, or called off. */
  closedAt?: string | null;
  /** The run calling its bookings off right now, and until when it has the campaign to itself. Gone once closed. */
  closing?: {
    by: string;
    until: string;
    /** What it was doing, and the numbers it closed on, for whoever finishes it if it was cut short. */
    how?: 'short' | 'called_off' | 'undecided' | 'emptied';
    why?: string;
    actorId?: string | null;
    filledCount?: number;
    committed?: number;
  } | null;
  /**
   * What happens if the cutoff comes and it is short, chosen by the seller.
   *
   * `cancel` closes it and refunds everyone; `proceed` goes ahead with whoever
   * is in; `ask` pauses it and asks the seller, who has DECISION_HOURS to say.
   * Absent on campaigns made before sellers could choose, which closed - so
   * absent reads as `cancel`.
   */
  whenShort?: PreOrderShortRule;
  /**
   * What happens to people who come after it fills.
   *
   * `waitlist` (the default for new campaigns) queues them for the seller to
   * accept or reject one by one; `keep_open` takes more bookings until the
   * cutoff; `close` stops taking anyone. Absent reads as `keep_open`, which is
   * what campaigns made before the waitlist did.
   */
  whenFull?: PreOrderFullRule;
  /**
   * Set when it came up short under `ask`: the seller has until then to go
   * ahead, extend or cancel, and it cancels itself if they say nothing.
   */
  decisionDueAt?: string | null;
  /** The seller went ahead with fewer than the threshold. */
  proceededShortAt?: string | null;
  /** When the one "last call" before the cutoff went out, so it goes out once. */
  lastCallAt?: string | null;
  /**
   * Units on the waitlist: queued, or accepted by the seller and not bought
   * yet. Denormalised like the other counts.
   */
  waitlistCount?: number;
  /**
   * When the seller expects the item to be released, tentatively. A date the
   * seller does not control (a launch, a factory run), so it is said as
   * "around", never promised. Absent when the seller gave none.
   */
  releaseAt?: string | null;
  /** The item is already out, so there is no release date to wait for. */
  released?: boolean;
  /**
   * When this run of bookings opened, on a campaign the seller reopened on the
   * same listing. Orders and waitlist entries from before it belong to earlier
   * runs: kept, shipped and refunded as they were, never counted in this one.
   * Absent on a campaign that was never reopened.
   */
  roundFrom?: string | null;
  /** Which run this is, from 1. Absent reads as 1. */
  round?: number;
  /** The runs before this one: when each ended, and how many it had booked. Their orders keep the price that count gave them. */
  pastRuns?: { until: string; filledCount: number }[];
  /**
   * How long somebody accepted off the waitlist has to pay, chosen by the
   * seller: null or 0 is until bookings close; a number is that many hours
   * after bookings close. Somebody accepted after that moment gets
   * WAITLIST_LATE_PAY_HOURS from being accepted. See `waitlistPayBy`.
   */
  waitlistPayHours?: number | null;
  /**
   * Whether buyers may take a refund instead when the release date moves
   * later, chosen by the seller. On, every buyer is told the new delivery date
   * with a one-tap "I'd like a refund instead" until the item ships.
   */
  slipRefund?: boolean;
  /** When the release last moved later, and the release it moved from. */
  releaseSlippedAt?: string | null;
  releaseWasAt?: string | null;
}


export type PreOrderShortRule = 'cancel' | 'proceed' | 'ask';
export type PreOrderFullRule = 'keep_open' | 'waitlist' | 'close';

/**
 * A place on a full pre-order's waitlist.
 *
 * One per person per pre-order (its id is made from both), reused if they
 * join again. It waits until the seller accepts it - it then holds a place,
 * and the buyer is asked to pay - or rejects it; once the payment arrives it
 * becomes the order.
 */
export interface WaitlistEntry extends BaseDocument {
  /** Partition key: a pre-order and its waitlist are read together. */
  listingId: string;
  userId: string;
  /** Denormalised so the shop can find its waitlists. */
  sellerId: string;
  units: number;
  /** When the seller accepted them: they hold a place until they pay or are rejected. */
  admittedAt: string | null;
  /** The order the place became, once it was paid for. */
  orderId: string | null;
  /** When the seller - or the end of the decision window - turned them away. */
  rejectedAt: string | null;
  /** When an accepted place must be paid for, or it goes to the next buyer. */
  payBy?: string | null;
  /** When the one "pay soon" reminder went out. */
  remindedAt?: string | null;
  /** Orders already counted against an acceptance for several places, bought one at a time. */
  paidOrderIds?: string[];
  /** Why it was turned away: by the seller, or the payment window ran out. */
  rejectedWhy?: 'seller' | 'auto' | 'lapsed' | null;
  /**
   * How many spots the buyer asked for when they joined. The seller can accept
   * them for fewer - never more - and change it again until they pay. Absent on
   * entries made before sellers could change it: `units` was what they asked for.
   */
  requestedUnits?: number | null;
  /** What `units` was before the seller last changed it, so both sides can be told. */
  unitsWas?: number | null;
  /** When the seller last changed how many spots, or how long they have to pay. */
  changedAt?: string | null;
  /** When the time to pay by `payBy` began: accepted, or the deadline last reset. */
  payFrom?: string | null;
  /** Where they stood in line when last told, so a move up is told once. */
  toldPosition?: number | null;
}

/** Public Q&A on a listing, visible to everyone - distinct from private chat. */
export interface ListingComment extends BaseDocument {
  /** Partition key. */
  listingId: string;
  authorId: string;
  authorName: string;
  body: string;
  /** Set on a reply, so replies can be grouped under the post they answer. */
  replyToId: string | null;
  /** Who reacted, and with what: one reaction per person. */
  reactions?: { userId: string; kind: ReactionKind }[];
}

/** A viewer's bookmark. Kept separate so listings stay cheap to write. */
export interface Like extends BaseDocument {
  /** Partition key: the user doing the liking. */
  userId: string;
  listingId: string;
}

/** A follow edge, powering the personalised feed. */
export interface Follow extends BaseDocument {
  /** Partition key: the follower. */
  followerId: string;
  sellerId: string;
}

/* -------------------------------------------------------------------------- */
/* Lots (group-buys)                                                          */
/* -------------------------------------------------------------------------- */

/**
 * What kind of thing happened.
 *
 * Joining a lot is not a step and never was. It can happen before the item is
 * even listed, the moment it is bought, halfway through the journey, or twice
 * when a shop re-files a piece into a later run - so it cannot be a rung on a
 * ladder, and writing it as one put "Added to lot" in the middle of routes
 * where the item had been in the lot from the start.
 *
 * It is an event instead, recorded where it actually happened, and the
 * timeline draws it between the rungs it fell between.
 */
export type StageEventKind = 'step' | 'note' | 'joined' | 'moved';

/** One recorded stage transition, powering the buyer-visible timeline. */
/** How an order was read against its lot. Transient: see `Order.lotView`. */
export interface OrderLotView {
  lotId: string;
  /** The position and status the order holds itself. */
  own: { stage: FulfilmentStage; currentStep?: number; status: OrderStatus };
  /** The position and status it was read as, with its lot applied. */
  shown: { stage: FulfilmentStage; currentStep?: number; status: OrderStatus };
  positionSeq?: number;
  /** True when the position shown is the lot's, the lot having moved since this item was placed. */
  follows: boolean;
  /** Which of the lot's news reaches it: all of it, notes only once delivered, none once stopped. */
  reach: 'all' | 'notes' | 'none';
}

/** A photo on one press of a step; see `StageEvent.photo`. */
export interface StepPhoto {
  url: string;
  /** The small copy the timeline draws, when one was made. */
  thumbUrl?: string;
  blobName: string;
  addedAt: string;
  addedBy: string;
}

export interface StageEvent {
  stage: FulfilmentStage;
  enteredAt: string;
  /**
   * Progress can be taken back for a few minutes after it is made. Until
   * `undoUntil` passes the event is in effect but not shown on any timeline
   * (and its buyers are not told), so a slip of the thumb that is undone in
   * time leaves no trace. `undoId` ties together every copy of one action -
   * the lot's and each of its items'.
   */
  undoId?: string;
  undoUntil?: string;
  /**
   * What the buyer saw before a dispatch that can still be undone. While the
   * window is open the buyer is shown this, not the dispatch, so taking it
   * back really does leave them none the wiser.
   */
  undoBefore?: { status: OrderStatus; dispatchedAt: string | null; shipment: OrderShipment | null };
  /**
   * The route position a move started from, kept on the server so taking the
   * move back returns there - never to a position the caller names, which
   * would let an "undo" jump a lot past checks an ordinary move must pass.
   */
  undoFrom?: number;
  note: string | null;
  /** User id that recorded the transition. */
  recordedBy: string;
  /**
   * The route step this was, in the seller's own words.
   *
   * `stage` is the coarse summary and stays, because everything written before
   * routes existed reads it. This is what actually happened - "Indian customs"
   * rather than "India received / customs" - and a history that has it shows
   * it. Absent on every event recorded before routes, which read the stage.
   */
  step?: string;
  /**
   * Absent on everything recorded before this existed, which is why nothing
   * reads it directly: `kindOf` answers for those too.
   */
  kind?: StageEventKind;
  /**
   * The lot this event put the item into, on a `joined` or a `moved`.
   *
   * Named rather than referenced, like the route a lot carries: the buyer read
   * "Lot 24" at the time and renaming the lot afterwards must not rewrite what
   * they were told. `from` is the lot it left, on a move.
   */
  lot?: { id: string; name: string; number: string } | null;
  from?: { id: string; name: string; number: string } | null;
  /**
   * Set when this event is a forward/shipment hand-over - a step the route
   * flagged `forward` (e.g. "Freight Forwarder Forwards to Destination").
   *
   * Per-event rather than per-lot or per-order: a lot forwarded twice, or
   * with a change of carrier partway, needs two different answers, not one
   * field everything after it silently inherits.
   */
  trackingId?: string;
  shipper?: string;
  /**
   * The lot's count when this event was written to it, on lot news its
   * buyers read (see `Lot.seq`). Absent on events the lot keeps to itself -
   * closing, reopening, "every item arrived" - and on everything written
   * before lot news stopped being copied onto each order.
   */
  seq?: number;
  /**
   * The button this event is the press of - a checkpoint like
   * `china_received`, or `custom:<step id>` - on presses recorded since step
   * photos existed. What a step's photo is found by, and taken away with
   * when the press is undone.
   */
  tick?: string;
  /**
   * A photo of the order being shown to the buyer (`added`), or one they had
   * been shown being taken down (`removed`): its own dated line, filed where
   * the tracking was when it happened. `photoId` names the `OrderPhoto`;
   * the photo itself is looked up when the timeline is read, so a photo no
   * longer shown to the buyer is no longer drawn.
   */
  photoId?: string;
  photoAction?: 'added' | 'removed';
  /**
   * On a timeline as read: the photo an `added` line shows, put there from
   * `photoId` when the order is read. Never stored on events written since
   * step photos became order photos.
   */
  photo?: Pick<StepPhoto, 'url' | 'thumbUrl'> | null;
  /** On lot news that moved the lot. An item delivered on its own has left the crate and hears only the rest. */
  movedLot?: boolean;
  /** The seller shut the lot to new orders here (POST /lots/{id}/close): undoable like a move. */
  closedLot?: boolean;
  /** The seller opened a closed lot to orders again: its buyers see it as Reopened until it closes. */
  reopenedLot?: boolean;
  /**
   * On an order as read: the lot whose news this event is. Put there by the
   * repository when it lays the lot's history over the item's own, and taken
   * off again before the order is written, so it is never stored.
   */
  fromLot?: string;
}

/**
 * A shipment lot: the items a seller is moving in one consignment.
 *
 * Purely seller-side bookkeeping. Buyers never see a lot, its name, or how many
 * other people's items share the crate - they see the tracking it produces,
 * attributed to their own order. A seller typically has several open at once
 * (one per consolidation window, or per forwarder), and tags items into
 * whichever one they will actually travel in.
 */
export interface Lot extends BaseDocument {
  /** Partition key. Keeps a seller's whole book in one partition. */
  sellerId: string;
  /** Seller's own label, e.g. "Guangzhou run - September". Never shown to buyers. */
  name: string;
  description: string;
  /** Where the lot is coming from, e.g. "Guangzhou, CN". Seller-facing. */
  origin: string;
  /**
   * The two countries this lot travels between, as plain names from
   * `COUNTRIES` (`shared/countries.ts`) - "China", "India".
   *
   * Optional on the type so a lot opened before these existed still loads;
   * the "new lot" form requires both. Route steps read them through
   * `renderStepText` rather than naming a country themselves, which is what
   * lets one route template read correctly for a shop running China -> India
   * and another running Vietnam -> UAE.
   */
  originCountry?: string;
  destinationCountry?: string;
  /** Who the lot is bought from. Null until the seller fills it in. */
  supplier: LotSupplier | null;
  status: LotStatus;
  stage: LotStage;
  stageHistory: StageEvent[];
  /** Promised dispatch date. The one lot fact buyers see, via their order. */
  estimatedDispatchAt: string | null;
  /** Per-lot cost model, feeding the landed-cost calculator. */
  costModel: LotCostModel;
  /** Null until the seller picks a forwarder or enters one manually. */
  forwarder: LotForwarder | null;
  /**
   * Who takes the lot in India and gets the parcels out. Null until named,
   * which is most lots: a shop dispatching its own is the common case.
   */
  handler?: LotHandler | null;
  /**
   * Where the supplier used to be named, before there was a supplier.
   *
   * The two were one person all along: whoever you buy the run from is who
   * checks and packs it before it leaves. `supplier.supplierUserId` is the
   * field now, and this stays only so lots that named an exporter before the
   * merge keep the person they named. Read both through `supplierIdOf`.
   *
   * @deprecated Use `supplier.supplierUserId`.
   */
  exporterUserId?: string | null;
  /**
   * The short number people actually use for this lot.
   *
   * Derived from the id, so it needs no counter and no lock, and stored rather
   * than recomputed so it cannot change under a buyer who wrote it down.
   * Absent on lots opened before it existed, which read it from their id.
   */
  lotNumber?: string;
  /**
   * The ladder this lot travels, snapshotted from the seller's template.
   *
   * A copy rather than a reference: a route is a template, and editing the
   * template must not rewrite the timeline a buyer has been reading for three
   * weeks. Absent means the built-in ladder, which is the seven stages this
   * app has always had.
   */
  route?: LotRoute | null;
  /** How far along that ladder, as an index. Absent reads from `stage`. */
  currentStep?: number;
  /** What the tagged supplier and handler may press and see. Absent is the defaults. */
  crew?: LotCrewSettings | null;
  /**
   * How many pieces of news the lot has told its buyers.
   *
   * The lot is the one record of where a consignment is. Moving it writes
   * the lot and nothing else - not each of its orders - and every item reads
   * its lot's news off the lot (`api/src/data/lot-view.ts`). Each event worth
   * an item's timeline takes the next number, so an order needs to remember
   * only the last number it has seen. A counter rather than a time, because
   * a join and a move can land in the same millisecond.
   */
  seq?: number;
  /** `seq` when the lot last changed position. Items placed on their own since then keep their place. */
  movedSeq?: number;
}

/**
 * The seller's say over the two people tagged on a lot.
 *
 * Tagging somebody hands them a screen; this decides what is on it. The
 * button lists are tick keys (`stepTickKey`), and only ever the ones on their
 * side of the lot: the supplier works items before they join it, the handler
 * works them once they have left it. A list that is absent means the role's
 * stock buttons, which is how every lot behaved before a seller could choose.
 */
export interface LotCrewSettings {
  supplierButtons?: string[];
  handlerButtons?: string[];
  /** Whether the handler sees what each buyer owes and has paid. */
  handlerSeesPayment?: boolean;
  /**
   * Retired: the seller now clears every customer for dispatch on every lot
   * (see `readyGated` in services.ts). Older lots may still carry it; it is
   * ignored either way.
   */
  readyGate?: boolean;
}

/** Who a photo on an order can be shown to, besides the seller who always sees it. */
export const PHOTO_AUDIENCES = ['buyer', 'supplier', 'handler'] as const;
export type PhotoAudience = (typeof PHOTO_AUDIENCES)[number];

/**
 * A photo taken of one order on its way - in hand at the supplier, unpacked
 * at the handler's. Never on the listing: it is this piece, not the product,
 * and the seller decides who else it is shown to.
 */
export interface OrderPhoto {
  id: string;
  url: string;
  blobName: string;
  addedAt: string;
  addedBy: string;
  addedAs: 'seller' | 'supplier' | 'handler';
  showTo: PhotoAudience[];
  /** The small copy, when one was made. */
  thumbUrl?: string;
  /**
   * The step it is a photo of: the button's tick key (`china_received`,
   * `custom:<id>`), on a photo taken from a step's button or dialog. Absent on
   * a photo of the order in general. Undoing that step deletes it.
   */
  step?: string;
  /** That step's name when the photo was taken, for its caption and the timeline. */
  stepName?: string;
}

export interface LotHandler {
  /** Set when chosen from the directory; null when typed in manually. */
  handlerUserId: string | null;
  /** Display name, whether it came from the directory or was entered by hand. */
  name: string;
  contact: string | null;
  /** Where they are taking delivery, when it is worth recording. */
  city: string | null;
}

/**
 * The overseas seller or agent a lot is bought from.
 *
 * Distinct from the forwarder, which moves the lot, and from the Figmark
 * account listing the items - this is the counterparty at the origin end, kept
 * so a lot can be reconciled against their invoice months later.
 */
export interface LotSupplier {
  name: string;
  contact: string | null;
  /** Their order or invoice reference. */
  reference: string | null;
  /**
   * Their account here, when they have one.
   *
   * Optional for the same reason the forwarder's is: a shop already buying
   * from someone off-platform types the name in and the lot behaves
   * identically. Tagging them is what turns a name into somebody who can see
   * the lot they are supplying.
   */
  supplierUserId?: string | null;
}

/**
 * The forwarder moving a lot.
 *
 * Picking from the directory is optional by design: a seller already working
 * with someone off-platform types their details in instead, and the lot behaves
 * identically. Directory adoption then grows because sellers find it useful,
 * not because the schema forces it.
 */
export interface LotForwarder {
  /** Set when chosen from the directory; null when typed in manually. */
  forwarderUserId: string | null;
  /** Display name, whether it came from the directory or was entered by hand. */
  name: string;
  contact: string | null;
  /**
   * Entered by the seller and shown on the buyer-facing stage timeline. There
   * is no live carrier API pull yet; this is the tracking reference as given.
   */
  trackingReference: string | null;
  /** The store lane this lot is booked on, when picked from a store. */
  laneId?: string | null;
  /** The lane in words as it was booked, so a later edit does not rewrite it. */
  laneLabel?: string | null;
  /**
   * Whether the forwarder has taken the lot. A store on auto-accept takes it
   * at once; otherwise it waits as a request. Absent on a typed-in forwarder.
   */
  acceptance?: 'pending' | 'accepted' | 'declined';
  respondedAt?: string | null;
  respondedBy?: string | null;
  /** Cover the shop offers its buyers on this lot, from the forwarder's plans. */
  insurancePlanIds?: string[];
}

/** Inputs to the landed-cost / profit calculator. All amounts in minor units. */
export interface LotCostModel {
  currency: string;
  /** Agent/supplier invoice total for the lot. */
  goodsCostMinor: number;
  /** China -> India freight. */
  freightMinor: number;
  customsDutyMinor: number;
  packagingMinor: number;
  /** Domestic last-mile, estimated across the whole lot. */
  localShippingMinor: number;
  /** Total shipment weight in grams, for the packing/box estimator. */
  totalWeightGrams: number;
  /** The forwarder's own fee for the run. Absent on lots costed before it was asked. */
  forwarderFeeMinor?: number;
  /** How the shared costs are split across the items: by weight, by price, or per unit. Absent means price. */
  splitBy?: 'weight' | 'value' | 'units';
  /** When the seller last filled the costs in; absent while they never have. */
  costedAt?: string;
}

/* -------------------------------------------------------------------------- */
/* Orders (manifest lines)                                                    */
/* -------------------------------------------------------------------------- */

/**
 * An order is one line of a lot's manifest: buyer, item, condition, quantity,
 * weight, payment status - the AxisTwelve manifest columns, promoted to a
 * first-class document.
 */
export interface Order extends BaseDocument {
  /**
   * Partition key. Null once meant "impossible"; a direct domestic sale has no
   * shipment lot, so it is stored under the sentinel below rather than left
   * unpartitioned.
   */
  lotId: string;
  sellerId: string;
  buyerId: string;
  listingId: string;
  /** Snapshot of the item name at order time; listings can be edited later. */
  itemName: string;
  condition: ConditionTag;
  quantity: number;
  unitWeightGrams: number;
  unitPriceMinor: number;
  currency: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  /** The protected payment Figmark is holding for this order, if any. */
  hold: PaymentHold;
  /**
   * What the buyer bought alongside the item.
   *
   * Null means they declined protection - and then Figmark holds nothing and
   * there is no protection claim for the company to settle. Recorded on the order rather than looked up later, because the fee
   * and the rate are terms of that transaction and must not move when the
   * seller's grant is changed afterwards.
   */
  protection?: OrderProtection | null;
  /**
   * The order's own fulfilment record, with its lot's news laid over it.
   *
   * Stored, it holds only what happened to this item: bought, paid, ticked
   * in at the warehouse, dispatched, delivered, moved on its own. Moving a
   * lot writes the lot alone, and the repository reads every order with the
   * lot's news since `lotSeenSeq` added in (see `api/src/data/lot-view.ts`),
   * so a handler reads the same timeline the buyer does. Re-tagging an item
   * into a later shipment still appends "moved to a later consignment"
   * rather than rewinding the buyer's timeline - what it was told on the old
   * lot goes with it - and one item can still diverge when it is held at
   * customs while the rest of the crate clears.
   */
  stage: FulfilmentStage;
  stageHistory: StageEvent[];
  /**
   * Where this one item has got to on its lot's route.
   *
   * Absent for almost every order, and that is the point: an item rides its
   * lot, and the lot's position is the answer. It is written only when the
   * seller moves this item on its own - the parcel held at customs while the
   * rest of the crate cleared, the piece that missed the flight - and from
   * then on this item's timeline is its own.
   */
  currentStep?: number;
  /**
   * The last of its lot's news (`Lot.seq`) this order already holds in its
   * own `stageHistory`. Later news is read off the lot. Absent on orders
   * written before lot news stopped being copied, which hold every copy up
   * to then, so it reads as zero.
   */
  lotSeenSeq?: number;
  /**
   * The lot's `seq` when this item's position was last set on its own - it
   * joined, or the seller moved this one item. The item follows its lot
   * again once the lot moves after that (`Lot.movedSeq`).
   */
  positionSeq?: number;
  /**
   * On an order as read, never stored: what the order holds itself and what
   * it was shown as once its lot's news was laid over it, so a write can
   * tell what the caller changed. See `api/src/data/lot-view.ts`.
   */
  lotView?: OrderLotView;
  /**
   * Who brought this buyer in, when they arrived through a share link.
   *
   * Credit for filling a group-buy, and the only thing that makes sharing one
   * worth a person's reputation: recruiting for a lot that never ships is
   * how you lose friends, so whoever did it is recorded next to whether it
   * shipped.
   */
  broughtBy?: string | null;
  /**
   * The social post the buyer pressed Buy on, when they did - so a post can
   * say how many it sold and trending can count sales, not only taps.
   */
  fromPost?: { channelId: string; postId: string } | null;
  /** The buyer's "it arrived" post in the shop's channel, once they shared one. */
  unboxingPostId?: string | null;
  /** Whose review of this order Figmark took down: they may not write another. */
  reviewsRemoved?: string[];
  /**
   * The affiliate who brought this buyer, with the rate the shop offered when
   * the checkout opened. Copied so editing the item cannot move a commission
   * somebody has already earned. The name is a snapshot for the same reason.
   */
  affiliate?: OrderAffiliate | null;
  /** Figmark's platform fee as agreed when the order was placed. Absent on orders from before fees. */
  feeTerms?: FeeTerms | null;
  /**
   * The fee taken out of a protected payment as it was released, until it is in
   * the ledger. Written with the release itself, so a ledger that could not be
   * written that moment is caught up by the clock.
   */
  releaseFee?: { totalMinor: number; gstMinor: number } | null;
  /**
   * Where the parcel goes: a copy of one of the buyer's addresses, taken when
   * the order is placed (their default unless they chose another) and
   * changeable by the buyer until it is dispatched.
   */
  shipTo?: OrderShipTo | null;
  /**
   * The shop asking the buyer whether the address on the order is right and
   * can be shipped to, and the buyer's answer. Asking again starts over.
   */
  addressCheck?: { askedAt: string; askedBy: string; confirmedAt: string | null } | null;
  /**
   * The buyer asking to send this order somewhere else while an offer on it
   * (free shipping, money off on several) depends on it shipping with their
   * other items. The shop says yes or no in the chat; yes moves the address.
   */
  addressChange?: AddressChangeRequest | null;
  /**
   * The pieces of a listing sold piece by piece that this order bought,
   * snapshotted with their prices. Quantity is then 1 and the unit price the
   * pieces' sum; the platform fee is charged on each piece's own price.
   */
  pieces?: OrderPiece[] | null;
  /**
   * How many things one unit of this order is, for the platform fee: a lot
   * sold all together counts every item in it. Absent means one.
   */
  feeUnits?: number | null;
  /** When the seller called this order off (cancelled, or turned it down after it was paid): counts towards their cancellation rate. */
  sellerCancelledAt?: string | null;
  /**
   * The ladder this item read before it joined a lot.
   *
   * Copied from the listing at purchase. Once the item is in a lot the
   * lot's route takes over and this stays as the first half of the journey,
   * which is what the buyer's timeline shows above the join.
   */
  preLotRoute?: LotRoute | null;
  /** Set once the order reaches `delivered`. Reviews also wait for it to be paid up or closed. */
  completedAt: string | null;
  /**
   * The seller closing a delivered order that was never paid in full.
   *
   * A delivered order stays open while money is owed on it; paying it up
   * closes it on its own. A seller who will not be paid can close it
   * instead, saying why, and that reason is shown to both sides.
   */
  closure?: { at: string; by: string; reason: string; owedMinor: number } | null;
  /**
   * The community manager closing the order after deciding its dispute.
   *
   * The decision is final until it is escalated, so a closed order is a
   * completed one: delivered, settled for the buyer, its lot free to complete,
   * and nothing more for either side to do. Escalating the dispute to the
   * next round reopens it automatically, back where it stood.
   */
  managerClosure?: {
    disputeId: string; round: number; at: string; by: string; byName: string;
    /** Where the order stood before it was closed as completed, so an escalation can put it back. */
    before?: { status: OrderStatus; stage: FulfilmentStage; completedAt: string | null; delivered: string | null } | null;
  } | null;
  /**
   * The dispute on this order that was decided for its buyer. The sale did not
   * come good, so it pays no commission and stamps no loyalty card, even once
   * the order is closed. Cleared if the decision is overturned.
   */
  buyerWonDispute?: string | null;
  /**
   * When this order was counted toward both sides' completed trades.
   *
   * An order can reach `delivered` more than once (a tick undone and redone)
   * and its money can be released after it was delivered, so the count needs
   * its own marker to be added exactly once. Absent on older orders, which
   * were counted when their payment released.
   */
  trustCountedAt?: string | null;
  /**
   * Whether this order's units are in its listing's `soldCount` ("N sold").
   * Taking the stock counts them; an "I paid" the shop has not confirmed takes
   * them back off until the shop says the money arrived, and a cancelled order
   * takes them off for good (see `syncSoldCount`). Absent on older orders,
   * which were counted as soon as they were placed.
   */
  soldCounted?: boolean;
  /**
   * When it began to be placed, until it is: between the two its stock and
   * credit are still being taken. Left set, the request was cut short, and it
   * goes back to being a checkout (see `undoPlacing`).
   */
  placing?: string | null;
  /** Which calling-off its steps - stock, credit, notices - belong to, for finishing one cut short (see order-finish.ts). */
  endId?: string;
  /**
   * What shipping this order costs the buyer now, after any offer, and what
   * the offers took off the goods. Both are worked out by `priceBasket` and
   * rewritten whenever the group this order belongs to changes. Absent on
   * orders from before shipping and offers, which owe neither.
   */
  shippingMinor?: number;
  /**
   * Shipping is charged when the item can be sent, not at checkout: until
   * `shippingDueAt` is set, `shippingMinor` is only what it will come to and is
   * no part of the total. Absent on orders bought when it was paid up front.
   */
  shippingLater?: boolean;
  /** When the shop had the item to send, and its shipping fell due. */
  shippingDueAt?: string | null;
  offerDiscountMinor?: number;
  /** The offers that are working on this order right now. */
  /**
   * Offers the buyer gave up at checkout to take a loyalty reward that clashed
   * with them: those kinds, or every offer. Missing: every offer applies.
   */
  offersDropped?: Perk[] | 'all';
  /**
   * Loyalty money off taken from this order's price at checkout ("15% off" on
   * the stamp it reaches) - set while it is a checkout, kept once placed.
   */
  loyaltyOffMinor?: number;
  loyaltyApplied?: LoyaltyApplied[];
  appliedOffers?: AppliedOffer[];
  /**
   * The shipping fee per item and the offers as they stood when the buyer
   * ordered, kept so a shop changing its listing later cannot reprice an order
   * already placed. A checkout that has not been placed follows the listing.
   */
  shipPerItemMinor?: number;
  /** The listing's shipping by quantity when ordered (see Listing.shippingBands). */
  shipBands?: number[] | null;
  offerRules?: ListingOffer[];
  /** The buyer chose to pay everything rather than an advance (see the pay-in-full offer). */
  paidInFull?: boolean;
  /** Offers earned by timing at the moment of ordering, and kept. */
  lockedOfferIds?: string[];
  /**
   * When the price moved after money had already been paid: what the shop
   * should send back, or what the buyer now owes. Informational - settling it
   * goes through the normal refund and pay-more flows.
   */
  offerRefundDueMinor?: number;
  offerBalanceDueMinor?: number;
  /**
   * When the buyer confirmed the item is in their hands.
   *
   * The same last step for every order, however it was paid: the seller says
   * it was delivered, the buyer says it arrived. Under buyer protection that
   * same confirmation also releases the held payment; paid directly there is
   * no money to release, and it simply closes the delivery.
   */
  receivedAt?: string | null;
  /**
   * Each time the buyer said "Not received yet": when, and how many days it
   * had been since dispatch. Each one pushes the auto-close back
   * (NOT_RECEIVED_EXTRA_DAYS) and tells the seller.
   */
  notReceived?: { at: string; daysSinceDispatch: number }[];
  /** Days "Not received yet" added to an order with nothing held: its auto-close after delivery moves back by these. */
  closeExtraDays?: number;
  /** The last "closes in N days" reminder sent to the buyer, so it goes once a day. */
  closeRemindedAt?: string | null;
  /** What was said about the date it was promised by: a reminder before, and once when late. */
  dueTold?: DueTold | null;
  /**
   * When each physical checkpoint was ticked for this one item.
   *
   * A timestamp rather than a boolean, so "is it in the China warehouse" and
   * "when did it get there" are the same field and ticking one keeps its own
   * history without a second structure to maintain. Absent or null means not
   * yet; orders written before checkpoints existed simply have none.
   */
  checkpoints?: Partial<Record<OrderCheckpoint, string | null>>;
  /**
   * Presses of the route's own custom buttons, by step id - "Photos sent",
   * "Gift wrapped" - kept apart from `checkpoints` because those seven have
   * meanings the rest of the app relies on and these have none.
   */
  customTicks?: Record<string, string | null>;
  /** Photos of this piece on its way; see `OrderPhoto`. */
  photos?: OrderPhoto[];
  /**
   * Where this item was received before it had a lot, in the seller's words
   * - "Received at freight forwarder's warehouse" - chosen when the warehouse
   * button was pressed. Only the label: the tick is still `china_received`,
   * and it means what it always meant. Cleared when that tick is undone.
   */
  receivedAs?: string | null;
  /**
   * The buyer's claim that they have paid, and what the seller made of it.
   *
   * A direct sale is settled outside this app, so nothing here observes the
   * money moving. What the order can hold is each side's account of it: the
   * buyer's reference and screenshot, then the seller's decision. Both are
   * kept even after a denial, because a denied claim is the beginning of an
   * argument and deleting the evidence would leave only one side of it.
   */
  paymentClaim?: PaymentClaim | null;
  /** The key its public tracking link ends in; `replaced` once an older link was turned off. */
  trackLink?: { key: string; at?: string; replaced?: boolean };
  /**
   * Earlier payment claims on this order, oldest first, each kept with its
   * reference and screenshot when a newer one replaced it - so every
   * "Buyer paid directly - reference …" on the timeline can still show its proof.
   */
  pastClaims?: PaymentClaim[];
  /** Each time the seller said a claimed payment never arrived. Counted for warning signs. */
  claimsDeniedAt?: string[];
  /** Full or advance, as the buyer chose at checkout. */
  paymentPlan?: 'full' | 'advance';
  /**
   * The idempotency key the paying request carried. A retry of that same
   * request - a double tap, a network retry after the answer was lost - is
   * answered with the order as it was saved, not charged a second time.
   */
  payKey?: string | null;
  /**
   * While this is a checkout: when the stock set aside for this buyer to pay
   * the seller directly stops being theirs. Null or past means nothing is held.
   */
  stockHold?: { until: string } | null;
  /**
   * While this is a checkout: until when the price stays what the buyer was
   * told to send, whatever the seller changes meanwhile. Set when they are
   * shown where to pay; see `priceHeld`.
   */
  priceHeldUntil?: string | null;
  /** When earlier holds on this checkout ran out unpaid: counted to stop one buyer blocking items. */
  lapsedHolds?: string[];
  /**
   * Set while this is still a checkout and the item's price has moved since
   * Buy was pressed: what it was then and what it is now. The checkout is
   * charged the price now, and says so before the buyer pays.
   */
  priceChange?: { fromMinor: number; toMinor: number; at: string } | null;
  /**
   * How the first payment was made. Every later payment on the order uses the
   * same one: switching quietly would move money outside what was agreed.
   */
  paymentMethod?: PaymentMethod;
  /** Copied from the listing at purchase, so editing the listing cannot move it. */
  advancePercent?: number | null;
  /** The flat advance per item, copied from the listing at purchase like the percentage. */
  advanceFlatMinor?: number | null;
  /**
   * The delivery time promised when the checkout opened, copied so editing the
   * listing cannot move it. The on-time rate measures the order against this.
   */
  deliveryEta?: DeliveryEta | null;
  /**
   * Where the delivery time starts counting, when not from placing the order:
   * a pre-order's days count from the end of its release window. Moves with
   * the release when the seller moves it.
   */
  etaFromAt?: string | null;
  /** Every payment as its own dated transaction; balances are summed from these. */
  payments?: PaymentRecord[];
  /** Money paid over the balance, held for the seller to refund. */
  credits?: CreditRecord[];
  /**
   * The seller asked the buyer to add or check their Payment Reversal Details
   * before refunding them. Open until the buyer confirms them or saves new ones.
   */
  detailsCheck?: { requestedAt: string; requestedBy: string; confirmedAt: string | null } | null;
  /** Every dispute raised on this order, of any topic; the records themselves live with the disputes. */
  disputeLinks?: DisputeLink[];
  /**
   * The seller said yes to this order before any money moved. Only orders
   * from before checkout always asked for payment carry it; it still decides
   * whether the X button reads `reject` or `cancel` on those.
   */
  accepted?: boolean;
  acceptedAt?: string | null;
  /** Why the seller called off an already-accepted order. */
  cancelReason?: string | null;
  /** The reversal of a paid, then cancelled, order - one record per order. */
  reversal?: OrderReversal | null;
  /**
   * When the buyer chose how to go ahead - pay, pay an advance, or book.
   * Null while they have only pressed Buy: the checkout exists so the next
   * screen can ask how to pay, but it is not an order the seller sees, holds
   * stock for, or is told about. Absent on orders from before this existed,
   * which were all placed.
   */
  placedAt?: string | null;
  /** Times the buyer pressed Buy on this item before going ahead (or not). */
  buyClicks?: number;
  /** Bought from a private deal made in a chat, not from the catalog. */
  privateDeal?: boolean;
  /** The private deal's `dealEditedAt` when this checkout opened: once the two differ, the buyer starts again. */
  dealEditedAt?: string | null;
  /**
   * The courier an item went out with, and its AWB, as the seller typed them
   * when they dispatched it. Mostly for in-hand items, which never ride a lot
   * and so have no lot tracking reference to borrow.
   */
  shipment?: OrderShipment | null;
  /**
   * The box this order was packed in with the same customer's other orders:
   * set by "Pack all", shared by every order in that box. The box goes out as
   * one parcel, so its orders are dispatched together on one AWB.
   */
  parcelId?: string | null;
  /**
   * Extras the buyer opted into on this item - transit cover so far. Their
   * premiums are part of what the order costs (`orderTotalMinor`), paid the
   * same way as the goods.
   */
  addOns?: OrderAddOn[];
  /** A commission on this item with an artist, when the buyer asked for one. */
  artistJob?: ArtistJob | null;
}

/** Who earns a commission on an order, and on what terms. */
export interface OrderAffiliate {
  referrerId: string;
  referrerName: string;
  referrerHandle: string | null;
  /** Per unit, in paise, as the shop offered it when the checkout opened. */
  amountMinor?: number;
  /** Pieces picked from one photo on this order: the amount is paid on each. */
  units?: number;
  /** Orders from before the amount was in rupees carry a percentage instead. */
  percent?: number;
  /** Per unit, in paise: what the buyer saved for coming through the link. Already off `unitPriceMinor`. */
  buyerOffMinor?: number | null;
  /** When the shop says it paid the commission out. */
  paidAt?: string | null;
  paidReference?: string | null;
  /** Whoever earned it closed their account and gave it up. */
  givenUpAt?: string | null;
}

/** Who is carrying a parcel, and the number to track it by. */
export interface OrderShipment {
  courier: string;
  awb: string;
  /** When these details were last saved. */
  at: string;
}

/**
 * A cancelled order's payment going back to the buyer.
 *
 * Kept as its own record rather than folded into `payments`, because a
 * reversal is a process with its own steps - waiting on the buyer's details,
 * waiting on the seller's proof, waiting on the buyer's confirmation - and
 * `payments` only ever wanted one fact (money moved) rather than several. The
 * refund itself is still written to `payments` too, via the same `record()`
 * every other payment goes through, so the ledger never disagrees with this.
 */
export interface OrderReversal {
  reasonForCancel: string;
  initiatedAt: string;
  /** What is being reversed - the order's total paid at the moment of cancellation. */
  amountMinor: number;
  /** Set once the buyer has said "I've updated my payment details". */
  buyerConfirmedDetailsAt: string | null;
  /** The seller's proof that the reversal went out. */
  reference: string | null;
  screenshot: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  /** The buyer's answer once the seller marks it reversed. */
  buyerResponse: 'received' | 'not_received' | null;
  buyerRespondedAt: string | null;
  /** Set once the buyer raises a dispute over a reversal they say never arrived. */
  disputeRaisedAt: string | null;
  /** The last "still owed" reminder sent to the seller, as days since it was called off. */
  remindedDay?: number | null;
  /** The buyer closed their account and gave the money up: it was never sent, and no longer has to be. */
  givenUpAt?: string | null;
  /** A settlement agreed the money goes again, so this return no longer stands: the dispute that agreed it. */
  redoneFor?: string | null;
}

/**
 * Where a buyer wants a cancelled order's payment sent back.
 *
 * Free text, like `SellerPaymentDetails` - the platform is not moving this
 * money and must not pretend to have validated an account it cannot see. One
 * record per buyer, kept in their own settings rather than typed fresh on
 * every cancellation.
 */
export interface BuyerReversalDetails {
  /** UPI, bank transfer, whatever they want to say - never hard-coded to one provider. */
  method: string;
  /** The UPI handle, account number, or other identifier that money goes to. */
  identifier: string;
  accountName: string;
  notes?: string | null;
  qrCodeUrl?: string | null;
  updatedAt: string;
}

/** An extra a buyer added to their order. */
export interface OrderAddOn {
  id: string;
  kind: 'insurance';
  /** The forwarder store selling it. */
  providerId: string;
  providerName: string;
  planId: string;
  planName: string;
  /** The value insured: the goods, at what the buyer paid. */
  valueMinor: number;
  coverMinor: number;
  premiumMinor: number;
  terms: string;
  addedAt: string;
  addedBy: string;
  /** Taken off before the goods left. Kept so the history still says it was there. */
  removedAt: string | null;
}

export type ArtistJobStatus =
  | 'requested' | 'quoted' | 'accepted' | 'paid' | 'working' | 'ready' | 'shipped' | 'completed'
  | 'declined' | 'cancelled';

export interface ArtistJobPayment {
  at: string;
  amountMinor: number;
  method: PaymentMethod;
  reference: string | null;
  /** Direct payments wait on the artist saying it arrived; held ones are confirmed at once. */
  confirmedAt: string | null;
  /** The gateway's reference for the protection fee paid with it. */
  gatewayRef?: string;
}

export interface ArtistJobEvent {
  at: string;
  by: string;
  status: ArtistJobStatus;
  note: string;
}

/**
 * A commission: a buyer asks an artist to work on something they bought.
 *
 * Paid on its own, to the artist, the same two ways an order is: held by
 * Figmark until the buyer has the finished piece, or sent direct with the
 * artist confirming it arrived.
 */
export interface ArtistJob {
  id: string;
  artistId: string;
  artistName: string;
  offeringId: string | null;
  offeringName: string;
  brief: string;
  /** Reference pictures the buyer linked. */
  refUrls: string[];
  status: ArtistJobStatus;
  quoteMinor: number | null;
  quoteNote: string;
  turnaroundDays: number | null;
  method: PaymentMethod | null;
  /** The community manager assigned to its protection; null when paid direct. */
  managerId?: string | null;
  managerName?: string | null;
  protectionFeeMinor: number;
  payments: ArtistJobPayment[];
  /** Held by Figmark, released when the buyer marks it complete. */
  heldMinor: number;
  releasedAt: string | null;
  /** Pictures of the finished work. */
  photos: string[];
  shipment: { courier: string; awb: string; at: string } | null;
  /** What the artist owes back after cancelling it once it was paid for. */
  refund?: StudioRefund | null;
  /** What was said about the finish date. */
  dueTold?: DueTold | null;
  history: ArtistJobEvent[];
  createdAt: string;
  updatedAt: string;
}

export type PaymentMethod = 'direct' | 'protected';

export interface PaymentRecord {
  id: string;
  at: string;
  /** `credit` is a buyer's extra payment on another order, moved onto this one. */
  kind: 'full' | 'advance' | 'additional' | 'refund' | 'credit';
  method: PaymentMethod;
  /** The part of the payment allocated to this order. */
  amountMinor: number;
  /** One buyer payment spread over several orders shares a batch. */
  batchId: string | null;
  /** The whole payment the buyer made, when it was split. */
  batchTotalMinor: number | null;
  reference: string | null;
  recordedBy: string;
}

export interface CreditRecord {
  id: string;
  createdAt: string;
  /** The original excess. */
  amountMinor: number;
  batchId: string | null;
  refundedMinor: number;
  refundedAt: string | null;
  refundedBy: string | null;
  /**
   * `open` - nobody has decided yet. `held` - the seller is keeping it for
   * the buyer's future orders. `refund_pending` - the seller says they sent it
   * back and the buyer has not answered. `refunded` / `applied` - nothing left.
   * `choosing` - an offer lowered the price after it was paid, and the buyer
   * has yet to choose money back or the store credit the shop offers instead.
   * `given_up` - the buyer closed their account and gave up what was left.
   */
  status: 'open' | 'held' | 'refund_pending' | 'refunded' | 'applied' | 'choosing' | 'given_up';
  /** What the buyer gave up when they closed their account: owed to nobody any more. */
  givenUpMinor?: number;
  /**
   * Money owed back because an offer lowered the price: the store credit the
   * shop offers instead of a refund - never less than what is owed, and only
   * ever raised - with every offer it made, and what the buyer chose.
   */
  storeCreditOfferMinor?: number;
  creditOffers?: { amountMinor: number; at: string }[];
  chosen?: 'refund' | 'store_credit' | null;
  chosenAt?: string | null;
  /** Moved onto the buyer's other orders from this seller. */
  appliedMinor?: number;
  applications?: { orderId: string; itemName: string; amountMinor: number; at: string }[];
  /** The return the seller says they made, waiting on the buyer's answer. */
  pendingRefund?: {
    amountMinor: number; reference: string | null; screenshotUrl?: string | null; sentAt: string; sentBy: string;
  } | null;
  /** Every time the buyer said a return did not arrive - kept, not overwritten. */
  refundDenials?: { at: string; amountMinor: number }[];
  /**
   * Why this money is owed back. Absent on records from before refunds had
   * more than one source, which were all overpayments.
   */
  origin?: RefundOrigin;
  /** The seller's reason, for a cancellation or a refund they started themselves. */
  reason?: string | null;
  /** Every return sent against this refund, and what the buyer said about it. */
  refundLog?: RefundLogEntry[];
}

export type RefundOrigin = 'overpaid' | 'cancelled' | 'manual' | 'offer';

/**
 * What a dispute is about. Every dispute on the marketplace is one `Dispute`
 * record with one of these topics:
 *
 * - `held_payment` - a protected order whose held money is in question. The
 *   only kind whose settlement moves money, because it is the only kind where
 *   Figmark holds any. Absent on records from before topics existed.
 * - `payment_rejected` / `refund_rejected` / `reversal_rejected` - one side
 *   says it paid, the other says the money never came.
 * - `general` - anything else either side wants settled.
 */
export type DisputeTopic = 'held_payment' | 'payment_rejected' | 'refund_rejected' | 'reversal_rejected' | 'general';

/** The order's own index of its disputes: enough to list them and never dispute one thing twice. */
export interface DisputeLink {
  id: string;
  topic: DisputeTopic;
  /** What was disputed - a particular rejected payment, or the dispute's own id. */
  subject: string;
  raisedBy: string;
  raisedSide: DisputeSide;
  raisedAt: string;
}

/** One return of money to a buyer: how much, when, and whether it arrived. */
export interface RefundLogEntry {
  id: string;
  amountMinor: number;
  reference: string | null;
  /** The seller's screenshot of the transfer, from the photo store. */
  screenshotUrl?: string | null;
  sentAt: string;
  sentBy: string;
  /** `awaiting` until the buyer answers. */
  status: 'awaiting' | 'received' | 'not_received';
  answeredAt: string | null;
  /** Settled as store credit at the shop rather than money: what was credited. */
  storeCreditMinor?: number;
}

/** One buyer's assertion that they sent the money, and the seller's answer. */
export interface PaymentClaim {
  claimedAt: string;
  /** The transaction reference the buyer typed - a UTR, or whatever their app gave them. */
  reference: string | null;
  /**
   * Their screenshot of it.
   *
   * Held on the order as a downscaled image rather than a link, because a link
   * to somebody's photo host is evidence that can be taken away later, and
   * this is the only proof the buyer has. It moves behind the photo store when
   * blob storage is wired; the field the order reads stays the same.
   */
  screenshot: string | null;
  /** Null while the seller has not answered yet. */
  decision: 'accepted' | 'denied' | null;
  decidedAt: string | null;
  /** Why they denied it. Read by the buyer, so it has to say something. */
  decidedReason: string | null;
  /**
   * What the claim is for: the full amount, the advance, or a further
   * instalment towards a balance already partly paid. Absent on older claims.
   */
  plan?: 'full' | 'advance' | 'additional';
  amountMinor?: number;
  /** Part of a payment spread over several items - carried through so the
   *  seller sees "this is part of a ₹X payment" while it is still pending. */
  batchId?: string | null;
  batchTotalMinor?: number | null;
  /**
   * Overpaid beyond this order's own balance, waiting to become a credit once
   * the seller confirms the payment arrived - the same overflow `pay_more`
   * already turns into a refundable credit, just not banked until it is real.
   */
  excessMinor?: number;
}

/**
 * Buyer protection, as bought. Figmark holds the payment; the community
 * manager assigned here hears any dispute over it and releases it once the
 * result is agreed. They are paid a share of the fee, and never hold money.
 */
export interface OrderProtection {
  /** The community manager assigned to this purchase. */
  managerId: string;
  /** Their name as it was at purchase, so a later rename cannot rewrite it. */
  managerName: string;
  /** The fee paid, on top of the item total - a flat amount set by Figmark. */
  feeMinor: number;
  /** Only on orders protected while the fee was a percentage of the total. */
  feeBasisPoints?: number;
  /** Figmark's commission out of that fee, at the rate when it was bought. */
  commissionMinor?: number;
  /** The gateway's reference for the fee payment. */
  gatewayRef?: string | null;
  boughtAt: string;
  /**
   * Set when the fee is handed back. The fee buys the service, so it is kept
   * whatever the outcome - except when the company finds fully for the buyer,
   * which means the service was needed and the seller was at fault.
   */
  refundedAt: string | null;
}

/** The payment Figmark holds on a protected order. */
export interface PaymentHold {
  state: HoldState;
  amountMinor: number;
  heldAt: string | null;
  releasedAt: string | null;
  /** Auto-release deadline when the buyer neither confirms nor disputes. */
  autoReleaseAt: string | null;
  disputeId: string | null;
}

/* -------------------------------------------------------------------------- */
/* Reviews                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Two-sided. A review is written against a completed order and is public the
 * moment it is written; neither side waits on the other, and its author can edit
 * it later. (`revealed`/`revealAt` remain for reviews written under the old
 * blind rule.)
 */
export interface Review extends BaseDocument {
  /** Partition key: the user being reviewed. */
  subjectId: string;
  authorId: string;
  /** The completed order that unlocked this review. Enforced, not advisory. */
  orderId: string;
  direction: ReviewDirection;
  rating: number;
  body: string;
  /** Legacy: reviews used to be blind. Every review now shows once written (see `reviewRevealed`). */
  revealed: boolean;
  revealAt: string;
  /**
   * What was bought, as it was when the review was written, so the small card
   * beside the review stays true if the listing is later changed or taken down.
   */
  item?: { listingId: string; name: string; photoUrl: string | null };
  /** The reviewer's own photos of what arrived, uploaded and compressed; at most `REVIEW_PHOTO_MAX`. */
  photoUrls?: string[];
  /** When its author last changed it; absent if never edited. */
  editedAt?: string;
  /** A dispute about it is open: hidden from everybody until it is sorted. */
  heldFor?: string | null;
}

/** How many photos one review can carry, verified or left on a page. */
export const REVIEW_PHOTO_MAX = 6;

/**
 * A review of somebody's page rather than of a trade with them.
 *
 * Deliberately a different record from `Review`, and never mixed into the same
 * average. A transaction review is earned - it exists because money changed
 * hands and both sides had to write blind. This one is an opinion anybody may
 * leave, which is worth having and is not the same claim, so it is counted,
 * shown and labelled separately. Folding the two together would let a shop be
 * talked up or shouted down by people who never bought anything, and the
 * verified number is the whole reason the verified number is worth reading.
 *
 * One per author per subject, enforced by a unique key on the container.
 */
export interface StoreReview extends BaseDocument {
  /** Partition key: whose page this is about. */
  subjectId: string;
  authorId: string;
  /** Their name as it was when they wrote it. */
  authorName: string;
  authorHandle: string | null;
  rating: number;
  body: string;
  /** Which of the account's two pages it was left on. Absent on older rows. */
  side?: 'store' | 'person';
  /** Photos with it, uploaded and compressed; at most `REVIEW_PHOTO_MAX`. */
  photoUrls?: string[];
  /** A product review's post on its writer's wall, so an edit can follow it. */
  postId?: string | null;
}

/* -------------------------------------------------------------------------- */
/* Disputes                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * A photograph, or whatever else backs up a claim.
 *
 * A link for now, the same way a storefront photo is a link: uploads fill
 * `blobName` when blob storage is wired, and the field a reader renders is the
 * same either way. In a dispute about a physical object this is most of the
 * argument, so it attaches to a message rather than sitting in a pile — who
 * said what, with what to show for it.
 */
export interface DisputeEvidence {
  url: string | null;
  blobName: string | null;
  caption: string;
  uploadedBy: string;
  uploadedAt: string;
}

/**
 * One turn in the argument.
 *
 * Both sides read the whole thread, and so does the mediator. A dispute settled
 * on evidence one party could not see is not settled, it is imposed - so
 * nothing here is private, and the screens say so before anyone writes.
 */
export interface DisputeMessage {
  id: string;
  authorId: string;
  /**
   * 'company' marks a message from Figmark; 'manager' from the community
   * manager deciding the current round; 'member' from a party to a dispute
   * that is not about an order.
   */
  authorRole: 'buyer' | 'seller' | 'company' | 'manager' | 'member';
  body: string;
  evidence: DisputeEvidence[];
  createdAt: string;
}

/**
 * A settlement one side proposes and the other accepts.
 *
 * Most disputes are not really contested: the seller knows the box was
 * damaged and would rather refund half than argue. An offer the other side can
 * accept in one tap resolves those without the company being involved at all,
 * which is the outcome a marketplace should want most.
 */
export interface DisputeOffer {
  /** Accepting names it, so an offer swapped a moment before cannot be accepted by mistake. */
  id?: string;
  fromUserId: string;
  /** What goes back to the buyer. Zero is "release it all to the seller", and always zero where no money is held. */
  refundMinor: number;
  note: string;
  /** The terms in words, for a settlement that moves no money. */
  terms?: string;
  /** What is proposed. Absent on offers from before there was a choice. */
  kind?: SettlementKind;
  /** How much, for a refund or store credit, whoever holds the money. */
  amountMinor?: number;
  /** The buyer sends the item back as part of it. */
  returnItem?: boolean;
  /**
   * A proposal from the community manager needs both parties: who has taken it
   * so far. A party's own offer needs only the other party, so this stays empty.
   */
  acceptedBy?: string[];
  createdAt: string;
}

/**
 * What a settlement does.
 *
 * - `refund` - money back the way it was paid: out of the payment Figmark
 *   holds, or sent by the shop when it was paid directly.
 * - `store_credit` - credit at the shop, in the buyer's wallet on acceptance.
 * - `replacement` - the shop sends a replacement or the missing part.
 * - `other` - no money back; whatever the terms say.
 */
export type SettlementKind = 'refund' | 'store_credit' | 'replacement' | 'other';

/** How a dispute ended, and what happened to the money. */
export interface DisputeResolution {
  outcome: DisputeOutcome;
  refundMinor: number;
  note: string;
  /** The account that decided: one of the parties, or the company. */
  decidedBy: string;
  byCompany: boolean;
  decidedAt: string;
}

export interface Dispute extends BaseDocument {
  /** Partition key. */
  orderId: string;
  /** What it is about. Absent means `held_payment`, the only kind there used to be. */
  topic?: DisputeTopic;
  /** What was disputed, for a rejected payment - so it cannot be disputed twice. */
  subject?: string | null;
  /** The money in question, where there is a particular amount. */
  amountMinor?: number | null;
  raisedBy: string;
  againstUserId: string;
  /** Which side opened it. Either may: a seller has grievances too. 'member' when it is not about an order. */
  raisedSide: DisputeSide;
  /** Structured, so the queue can be triaged and the form can ask the right thing. */
  reasonCode: DisputeReason;
  reason: string;
  status: DisputeStatus;
  messages: DisputeMessage[];
  /** The offer currently on the table, if either side has made one. */
  offer: DisputeOffer | null;
  /** The other side's SLA. Missing it escalates to the company, never auto-decides. */
  respondByAt: string | null;
  /** The reply deadline the other side was last reminded of, a day before it. */
  respondRemindedFor?: string | null;
  escalatedAt: string | null;
  resolution: DisputeResolution | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  /**
   * What it is about when that is not an order: a review, a comment, a post,
   * or a person. Absent on order disputes, whose `orderId` says it. A subject
   * dispute's `orderId` is a synthetic partition (`subject:<type>:<id>`) so it
   * lives in the same container without one.
   */
  subjectRef?: DisputeSubjectRef | null;
  /**
   * What happened to the disputed review, comment or post: hidden from the
   * public the moment the dispute was raised, then taken down by the
   * community manager's decision or put back up with a new date once it is
   * sorted. Absent on disputes about a person, and on older disputes.
   */
  subjectState?: 'hidden' | 'disputed' | 'taken_down' | 'republished' | 'kept' | null;
  /**
   * Up to three rounds, each decided by a different community manager. Round
   * one is the dispute as raised; two and three are paid escalations. Absent
   * on disputes from before rounds existed - read through `roundsOf`.
   */
  rounds?: DisputeRound[];
  /** Every manager who has held a round, for "my cases" without a scan of rounds. */
  managerIds?: string[];
  /** The last day the losing side of the latest decision may escalate. */
  escalateBy?: string | null;
  /** How it ended, once it has. */
  result?: DisputeResult | null;
  /**
   * The parties' agreement with the result on the table: the current
   * round's decision, or the settlement. Held money is released only when
   * both parties and the manager agree; a party who does not answer before
   * the window closes is taken to agree with the manager.
   */
  agreements?: DisputeAgreement[];
  /** Who must release the held money once the result is agreed, and by when. */
  releaseDuty?: ReleaseDuty | null;
  /** Held money released by the community manager after the result was agreed. */
  release?: DisputeRelease | null;
  /** Bumped on every write, so two people acting at once cannot both win. */
  version?: number;
}

export type DisputeSide = 'buyer' | 'seller' | 'member';

/** What a non-order dispute is about. */
export type DisputeSubjectType =
  | 'review' | 'store_review' | 'comment' | 'post_comment' | 'post' | 'forum_post' | 'user' | 'parcel';

export interface DisputeSubjectRef {
  type: DisputeSubjectType;
  id: string;
  /** Where it lives, as the report button names it: whose page, which listing, `channelId:postId`, the channel. */
  parentId: string;
  /** Whose words or account it is - the person the dispute is against. */
  ownerId: string;
  /** What it said when it was disputed, so the decision is about those words. */
  excerpt: string;
  /** Where to open it. */
  link: string | null;
}

/** A fee paid through the gateway, split between Figmark and the manager doing the work. */
export interface FeePayment {
  id: string;
  kind: 'dispute' | 'escalation' | 'protection' | 'platform' | 'pro' | 'appeal';
  payerId: string;
  amountMinor: number;
  currency: string;
  /** Figmark's cut, at the commission rate in force when it was paid. */
  commissionMinor: number;
  /** What the community manager on the round earns. */
  managerShareMinor: number;
  gatewayRef: string;
  paidAt: string;
  /** GST on it, when GST applies; part of `amountMinor` if inclusive, on top if not. */
  gstMinor?: number;
}

/**
 * What a community manager may do as part of a decision.
 *
 * Every one runs when the dispute is final, using the decision that set the
 * final result - never on a round's decision that a later round may overturn.
 * `alert_banner` and `xp_deduction` wait for an operator's approval too.
 */
export type DisputeSanctionKind =
  | 'remove_content' | 'warning_post' | 'flag' | 'rating_reduction' | 'alert_banner' | 'xp_deduction';

export interface DisputeSanction {
  kind: DisputeSanctionKind;
  /** Who it is against: always a party to the dispute. */
  targetUserId: string;
  /** Words shown with it: the warning post, the alert, the flag. */
  message: string;
  /** For an alert banner or a warning post: how many days it shows. */
  days?: number;
  /** For an XP deduction. */
  severity?: 'light' | 'severe';
  /** For a rating reduction, in points of the 0-100 average. */
  points?: number;
  /** For a warning post: the forum to post it in, or the feed when absent. */
  forumId?: string | null;
}

export interface DisputeDecision {
  /** In whose favour: the person who raised it, or the person it is against. */
  favour: 'raiser' | 'respondent';
  reasoning: string;
  /** On held money: what goes back to the buyer if this decision is the final one. */
  refundMinor: number | null;
  sanctions: DisputeSanction[];
  decidedAt: string;
}

export interface DisputeRound {
  /** 1 is the dispute as raised, 2 and 3 the escalations. */
  n: number;
  managerId: string;
  managerName: string;
  assignedAt: string;
  /** How the manager came to have it. */
  assignedBy: 'raiser' | 'protection' | 'system' | 'admin';
  /** When their decision is due. Past it, an operator is asked; the grace days later the system reassigns. */
  decideBy: string;
  /** Who paid for this round: the raiser, the escalating party, or nobody on a protected purchase's first round. */
  payment: FeePayment | null;
  /** Who escalated into this round; null for round one. */
  escalatedBy: string | null;
  decision: DisputeDecision | null;
  /** When the operators were told this round's manager missed their deadline. */
  adminNotifiedAt?: string | null;
  /** The deadline the manager was last reminded of, a day before it. */
  remindedFor?: string | null;
  /** Managers this round was taken from because they did not decide in time. */
  reassigned?: { fromId: string; fromName: string; at: string; by: 'admin' | 'system' }[];
}

export interface DisputeResult {
  /** `decided` by managers; `settled` between the parties; `withdrawn` by the raiser. */
  how: 'decided' | 'settled' | 'withdrawn';
  winnerId: string | null;
  loserId: string | null;
  favour: 'raiser' | 'respondent' | null;
  /** The round whose decision stands. */
  finalRound: number | null;
  /** The terms, for a settlement. */
  terms: string | null;
  at: string;
}

/** A party agreeing with a decision (by round) or with the settlement (round null). */
export interface DisputeAgreement {
  userId: string;
  round: number | null;
  at: string;
}

/**
 * The community manager's last step on held money: releasing it as agreed.
 * Missed, the operators are told at `dueBy`; the grace days later it moves to
 * another active manager - the same clock a round's decision runs on.
 */
export interface ReleaseDuty {
  managerId: string;
  managerName: string;
  assignedAt: string;
  dueBy: string;
  adminNotifiedAt: string | null;
  reassigned?: { fromId: string; fromName: string; at: string; by: 'admin' | 'system' }[];
}

export interface DisputeRelease {
  toBuyerMinor: number;
  toSellerMinor: number;
  requestedBy: string;
  requestedAt: string;
  gatewayRef: string;
}

/** What managers' final decisions have done to an account. */
export interface CommunityStanding {
  /** XP taken away by approved deductions, all told. */
  xpPenalty: number;
  /** Points off the 0-100 rating average, all told. */
  ratingPenalty: number;
  /** A banner on their page until `until`. */
  alert: { message: string; until: string; disputeId: string } | null;
  /** "Dispute lost" marks, newest first. */
  flags: { disputeId: string; message: string; at: string }[];
}

/* -------------------------------------------------------------------------- */
/* Social                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Where a post lives.
 *
 * A seller channel is one seller broadcasting to the people who follow them; a
 * forum is a shared room. Both are just an id to partition by, which is why one
 * container holds both: the reads are identical in shape, and the difference is
 * only who may write.
 */
export type PostChannel = 'seller' | 'forum' | 'service';

/**
 * The service store a post was made by, snapshotted on the post so a feed can
 * name and link it without reading the store. `channelId` is `kind:ownerId`.
 */
export interface PostService {
  kind: 'forwarder' | 'artist';
  ownerId: string;
  name: string;
  slug: string;
}

/** What a post is, which decides how it renders rather than where it lives. */
export type PostKind = 'update' | 'sale' | 'thread';

/** Who is speaking in a shop's channel: the shop, or somebody who follows it. */
export type PostVoice = 'store' | 'visitor';

/** Whether a post broadcasts to followers' feeds or stays in the channel. */
export type PostReach = 'feed' | 'channel';

/** One thing a settled game hands out: its prizes, or the news of how it came out. */
export type Payout = 'contest' | 'reveal' | 'guess' | 'debate' | 'best' | 'poll' | 'referral';

export interface Post extends BaseDocument {
  /**
   * Partition key: the seller id for a channel post, the forum id for a forum
   * post. Both a channel thread and a forum read one partition.
   */
  channelId: string;
  channel: PostChannel;
  kind: PostKind;
  authorId: string;
  /** Snapshot: a post keeps the name it was written under. */
  authorName: string;
  body: string;
  /** Set on a sale post, so the item can be shown and opened inline. */
  listingId: string | null;
  photoUrl: string | null;
  likeCount: number;
  replyCount: number;
  /**
   * Who is speaking in a shop's channel.
   *
   * A channel belongs to one shop and everybody else in it is a customer, so
   * the two read differently and are filtered apart. Stored rather than derived
   * from the author id, because a manager posting for the shop is the shop
   * speaking, and their own id would say otherwise. Absent on posts written
   * before channels had two voices - those were all the shop's.
   */
  voice?: PostVoice;
  /**
   * How far this goes.
   *
   * 'feed' reaches everyone who follows, on their feed. 'channel' stays in the
   * channel for whoever opens it. The distinction is the point of having a
   * channel at all: a shop needs somewhere to say "customs cleared, dispatching
   * Tuesday" without it being an announcement in the same breath as a new
   * listing. Absent means 'feed' - everything written before this existed was
   * a broadcast.
   */
  reach?: PostReach;
  /**
   * Marked by the shop as something its followers should not miss.
   *
   * Not every message from a shop is one. A shop answering a question in its
   * own room is talking, not announcing, and a filter that treated the two
   * alike would fill the announcement list with conversation and make it worth
   * nothing to open. So it is a choice made per message, and only by whoever
   * speaks for the shop.
   *
   * Absent on posts written before the distinction existed. Those were made in
   * the shop's voice when that was the only kind there was, so `isAnnouncement`
   * reads them as announcements rather than hiding them.
   */
  announcement?: boolean;
  /**
   * Every photo on the post, in the order the author put them.
   *
   * `photoUrl` stays as the first of these, so anything that only ever read
   * one picture keeps reading the right one.
   */
  photoUrls?: string[];
  /** Set on a power sale drop: the members' window and what comes after it. */
  drop?: PostDrop | null;
  /**
   * Written ahead, shown from this moment: a power sale writes what falls due
   * in the next few minutes on each pass, so it lands on time between clock
   * runs. Every read leaves it out until then (see timed-view.ts). Absent on
   * everything posted the moment it was written.
   */
  visibleAt?: string;
  /**
   * Set on a power sale's opening message: which sale, and when its first
   * item drops. The channel draws a countdown and a "Remind me" on it.
   */
  opening?: PostOpening | null;
  /** Written by a power sale run - its drops and its messages - and tagged as such. */
  powerSale?: boolean;
  /** Set on a post a freight forwarder or artist made as their company (channel 'service'). */
  service?: PostService;
  /**
   * Who reacted, and how. One per person.
   *
   * On the post rather than in a container of its own: a post and its
   * reactions are always read together, a shared-throughput database has a
   * ceiling on containers, and the count is then never out of step with the
   * list it counts. `likeCount` is kept equal to its length.
   */
  reactions?: StoredReaction[];
  /** The conversation under the post, flat, replies pointing at their parent. `replyCount` is its length. */
  comments?: StoredComment[];
  /** How many times it was passed on - reposted, or sent out as a link. */
  shareCount?: number;
  /**
   * Actor keys that have been counted for sharing it, so passing it on twice
   * counts once. Shares weigh most in trending; an uncapped tap would be a way
   * to put anything at the top.
   */
  sharedBy?: string[];
  /**
   * People this post is first tried on as Rising, beyond whoever the feed
   * would pick: the hunters of the ISO it answers, say.
   */
  audience?: string[];
  /** A buyer showing what arrived: the order it came from. */
  delivered?: { orderId: string; itemName: string } | null;
  /**
   * A product review, put on its writer's wall so the people who follow them
   * see it in Social and Discover. The review itself lives on the product's
   * DNA; this is the card that points at it, and it follows the review when
   * it is edited.
   */
  dnaReview?: { dnaId: string; reviewId: string; name: string; rating: number; cover: string | null } | null;
  /** The hunt this post answers, when a shop posted its answer to the feed. */
  answersWant?: { id: string; buyerId: string; title: string } | null;
  /** Orders placed from this post's Buy button. */
  buyCount?: number;
  /** Who bought from it, so one buyer's second order is not a second sale. */
  boughtBy?: string[];
  /** A question with a few answers to pick from. */
  poll?: StoredPoll | null;
  /** A collection flex: the photos are a shelf, and these are its pieces. */
  flex?: PostFlex | null;
  /** A two-sided debate: photo A against photo B, voted on by the poll. */
  debate?: PostDebate | null;
  /** A photo competition this post runs; its audience vote is the post's poll. */
  contest?: PostContest | null;
  /** A guess-the-price, sealed until it is revealed. */
  guess?: PostGuess | null;
  /** Spread the word: a shop paying credit for new buyers brought from outside, for a set time. */
  referral?: PostReferral | null;
  /**
   * How many days store credit won on this post lasts, as the shop set it;
   * absent or null for credit that never lapses. Counted from when it is won.
   */
  creditDays?: number | null;
  /**
   * The shop running this game, when a shop is: its followers and recent
   * buyers heard when it started, and hear again before it closes.
   */
  hostShopId?: string | null;
  /** When each "ending soon" reminder went out. Stamped first, so it goes out once. */
  lastCalls?: Partial<Record<GameStage, string>>;
  /** A pick the shop kept for itself: when it was reminded of it, and when it was told a day is left. */
  pickNudges?: { remindedAt?: string; warnedAt?: string };
  /** Set when this post is somebody else's, passed on to the reposter's followers. */
  repostOf?: RepostRef | null;
  /** A short line set on one of the brand gradients. */
  vibe?: Vibe | null;
  /**
   * Pinned to the top of its channel by whoever runs the shop.
   *
   * The thing a newcomer should read first - opening hours, how the lots work,
   * the current drop - kept above the conversation rather than buried in it.
   */
  pinned?: boolean;
  /**
   * The message this one answers, in a channel or a forum.
   *
   * A snapshot rather than a pointer alone, so the quote still reads after
   * the original is edited away or deleted - and so a room can render without
   * fetching every message it quotes.
   */
  replyTo?: { postId: string; authorName: string; body: string } | null;
  /**
   * Set on a wall entry: this post is somebody's forum post, put on their own
   * wall too. The forum post is the one people react to and comment on, so
   * the conversation is one conversation wherever it is read.
   */
  wallOf?: { forumId: string; forumName: string; postId: string } | null;
  /** Set on a forum post that was also put on its author's wall: that entry's id. */
  wallPostId?: string | null;
  /**
   * The same post, shared into other forums at the same time - up to two more.
   * Each is a post of its own there; this is so a card can say where else.
   */
  alsoIn?: { forumId: string; forumName: string; postId: string }[] | null;
  /**
   * How often it was on somebody's screen, opened, and for how long in all.
   *
   * Counted rather than kept per reader: what ranking needs is whether people
   * stop on it, not who did. A post shown a great deal that nobody touches is
   * weighed down; one people linger on is lifted before anybody reacts.
   */
  views?: number;
  opens?: number;
  dwellMs?: number;
  /** When the voters were told how a debate ended. Set once, so they are told once. */
  resultsSentAt?: string | null;
  /**
   * What a settled game still has to pay or tell, and since when. Written in
   * the same change that settles it and crossed off once everybody has it, so
   * a payout cut short is finished by the clock (`play.ts`). Gone when nothing is owed.
   */
  payoutsDue?: Partial<Record<Payout, string>>;
  /** Set when its author last changed the words; the card says "edited". */
  editedAt?: string | null;
  /** Blurred until tapped. */
  blur?: PostBlur | null;
  /** Two photos read as one, before and after. */
  compare?: PostCompare | null;
  /** A question, answered in its comments. */
  question?: PostQuestion | null;
}

/**
 * Somebody hunting for something nobody has listed.
 *
 * The other half of a marketplace, and the half that is usually silent. A
 * buyer who cannot find what they want leaves, and takes with them the one
 * piece of information a seller most needs: that there was demand. This turns
 * that into something a seller can read and answer - which is why it lives in
 * the social side rather than in search. Search tells you what exists; this
 * tells you what people wish existed.
 *
 * It expires on purpose. A board of hunts nobody is still hunting is a board
 * sellers stop opening.
 */
export interface Want extends BaseDocument {
  /** Partition key: their own hunts read as one partition. */
  buyerId: string;
  /** Their name and address as they were when they posted it. */
  buyerName: string;
  buyerHandle: string | null;
  title: string;
  details: string;
  category: string;
  /**
   * What they will pay, in minor units. Null means they have not said - which
   * is a real answer for a rare piece and not the same as zero.
   */
  budgetMinor: number | null;
  currency: string;
  /** Up to four photos of what they are in search of. */
  photoUrls?: string[];
  /** Null means any condition will do. */
  condition: ConditionTag | null;
  status: WantStatus;
  /** Denormalised so the board can say how much interest there is. */
  offerCount: number;
  /**
   * How many people have said they want the same thing, the poster included.
   *
   * Counted on the hunt so the board can sort and show it without reading
   * every row behind every card.
   */
  seekerCount?: number;
  /**
   * When the hunt ends: as long as its poster chose, up to three months. Past
   * it the hunt is deleted, with its answers, names and photos.
   */
  expiresAt: string;
  /** Set when the buyer says they are done, and why. */
  closedAt: string | null;
}

export type WantStatus = 'open' | 'closed';

/**
 * Somebody else looking for the same thing.
 *
 * A hunt with one name on it is a request; a hunt with nine is a reason to
 * fill a crate. On an import marketplace that difference is the whole
 * economics, so it is worth one tap to say "me too" - and worth counting where
 * a seller can see it.
 *
 * A row per person rather than a number on the hunt, because the count has to
 * be reversible, has to be exactly one per person, and because everybody who
 * put their name to it is who gets told when somebody answers.
 */
export interface WantSeeker extends BaseDocument {
  /** Partition key: a hunt and everyone waiting on it are read together. */
  wantId: string;
  userId: string;
}

/**
 * A seller's answer to a hunt.
 *
 * Either something they already have, or an offer to source it - the second is
 * the whole point on an import marketplace, where most of what is wanted has
 * not been bought yet by anybody.
 *
 * One per seller per hunt, replaced rather than added to. A board where a
 * seller can answer ten times is a board that describes whoever had the most
 * time.
 */
export interface WantOffer extends BaseDocument {
  /** Partition key: a hunt and its answers are read together. */
  wantId: string;
  sellerId: string;
  sellerName: string;
  sellerHandle: string | null;
  /** Something they already list, or null for "I can get this". */
  listingId: string | null;
  /** What they would charge. Null when they have only offered to look. */
  priceMinor: number | null;
  message: string;
  /**
   * Who answered: the person, or the shop they run. A shop and its owner are
   * the same account, so this is what tells the two answers apart. Absent on
   * older answers, which were all the shop.
   */
  voice?: 'person' | 'shop';
}

/**
 * Something that happened which somebody asked to hear about.
 *
 * Deliberately thin: a line of text and somewhere to go. A notification that
 * cannot be acted on is an interruption, so every one of these carries the
 * route that answers it - tapping the news about an answer opens the hunt it
 * answered.
 *
 * Written at the moment the thing happens rather than assembled by asking
 * "what is new since you last looked". The second needs a read cursor per
 * person per kind and gets slower as the app grows; this is a row.
 */
export interface Notification extends BaseDocument {
  /** Partition key: your notifications are read as one list, which is yours. */
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Where tapping it goes, as an in-app route. */
  link: string;
  readAt: string | null;
  /** Held back until then: the action it reports can still be undone. */
  notBefore?: string;
  /** The undoable action it reports, so undoing it can take the notice back. */
  undoId?: string;
  /**
   * When it went out to the person's devices. Set as it is written for an
   * ordinary notice; left off a held one until the clock sends it, which is
   * how the clock knows what is still owed.
   */
  pushedAt?: string;
  /**
   * Notices about the same thing collapse into one while unread: a third
   * message from Arjun is "Arjun sent you 3 messages", not a third row. This
   * is that thing - a conversation, a post's reactions - and the lock screen
   * replaces rather than stacks on it too.
   */
  group?: string;
  /** How many events this row stands for. Absent means one. */
  count?: number;
  /** Who did them, newest first and each once, for "Arjun and 3 others". */
  actors?: string[];
}

/** What reaches somebody's phone, set from the notifications card. */
export interface NotificationPrefs {
  /** Categories that stay in the bell and do not go to the lock screen. */
  pushOff: NotificationCategory[];
  /** Between 22:00 and 07:00 where they are, pushes arrive without sound. */
  quietHours: boolean;
  /** Their IANA time zone, as their device reported it. */
  timeZone: string | null;
  /** No group messages from shops - "new drop for our VIPs" and the like. Order news still comes. */
  shopMessagesOff?: boolean;
  /**
   * No shipment updates on WhatsApp. They go only to somebody who turned them
   * on themselves (whatsappUpdatesConsent below); absent with no consent means off.
   */
  whatsappUpdatesOff?: boolean;
  /**
   * When they turned WhatsApp updates on, and the words they were shown, kept
   * as the record that they asked for them. A verified number is proof of
   * who somebody is, not a yes to being messaged. Null once turned off.
   */
  whatsappUpdatesConsent?: { at: string; wording: string } | null;
}

/**
 * What somebody agrees to by turning on WhatsApp shipment updates. Shown
 * beside the switch and stored with the consent, so a change here is a new
 * agreement: people who agreed to the old words keep their record of them.
 */
export const WHATSAPP_UPDATES_CONSENT =
  'I agree to get shipment updates for my orders from Figmark on WhatsApp at my verified number. '
  + 'These are order updates only, never marketing. I can turn them off here at any time.';

export const CLIENT_PLATFORMS = ['ios', 'android', 'mac', 'windows', 'linux', 'other'] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];
export const CLIENT_BROWSERS = ['safari', 'chrome', 'samsung', 'edge', 'firefox', 'opera', 'other'] as const;
export type ClientBrowser = (typeof CLIENT_BROWSERS)[number];
export const CLIENT_PUSH_STATES = ['on', 'off', 'blocked', 'needs-install', 'unsupported', 'unavailable'] as const;
export type ClientPushState = (typeof CLIENT_PUSH_STATES)[number];

/**
 * One copy of the site somebody uses, as it describes itself.
 *
 * "Copy" because an iPhone's home-screen Figmark and its Safari are separate
 * as far as the site can tell - separate storage, separate sign-in - so each
 * gets its own row, and a person counts as having installed it on a platform
 * when any of their rows on that platform was opened from the home screen.
 */
export interface ClientDevice {
  /** Random, made by that copy and kept in its own storage. */
  id: string;
  platform: ClientPlatform;
  browser: ClientBrowser;
  /** Opened from the home screen (or as an installed app) when it last reported. */
  installed: boolean;
  /** The first time it reported from the home screen; null if it never has. */
  installedAt: string | null;
  push: ClientPushState;
  firstSeen: string;
  lastSeen: string;
}

/**
 * One device that agreed to be woken: a browser's Web Push subscription.
 *
 * The endpoint is the push service's address for that one browser, and the two
 * keys are what the message is encrypted to, so only that browser can read it.
 */
export interface PushEndpoint {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  /** A rough name for the device, so the list can be told apart. Not trusted for anything. */
  device: string;
  createdAt: string;
}

export type NotificationKind =
  /** A direct message, to you or a store you speak for. */
  | 'message'
  /** Somebody reacted to a message you or your store sent. */
  | 'message_reacted'
  /** A customer wrote in your store's channel. */
  | 'channel_message'
  /** A store you follow announced something in its channel. */
  | 'channel_announcement'
  /** Somebody liked a comment you or your store wrote. */
  | 'comment_liked'
  /** Somebody followed you, or your store. */
  | 'followed'
  /** A review was left for you, your store, or an order. */
  | 'review_received'
  /** A forum's founder or a moderator warned, removed or appointed you. */
  | 'forum_moderation'
  | 'want_answered'
  /** A shop listed something that answers your want, before anybody offered it to you. */
  | 'want_listed'
  /** A new ISO matches something this seller has listed. */
  | 'want_matched'
  /** A Product DNA you follow changed price, came back on sale, or gained a shop. */
  | 'dna_alert'
  /** Somebody said a listing is on the wrong Product DNA: its shop and the operators are asked to fix it. */
  | 'dna_report'
  | 'payment_claimed'
  | 'payment_received'
  | 'credit_refunded'
  | 'credit_refund_sent'
  | 'credit_refund_answered'
  | 'credit_applied'
  | 'refund_started'
  /** Platform fees: a month's statement, a reminder, a lock, or a payment. */
  | 'platform_fees'
  /** Pro started, renewed, or about to end. */
  | 'pro_plan'
  /** A store paid you or gave you credit. */
  | 'store_gift'
  /** Store credit or cashback you have is about to lapse. */
  | 'credit_lapsing'
  /** Flagged for cancelling too often, an appeal, or the flag cleared. */
  | 'cancel_flag'
  /** A warning sign, each time one happens, or an operator's decision on them: see behaviour.ts. */
  | 'behaviour_warning'
  /** To operators: someone crossed a warning-sign limit and needs a decision. */
  | 'behaviour_review'
  /** A loyalty stamp, or a reward it earned. */
  | 'loyalty'
  | 'payment_dispute'
  | 'payment_settled'
  | 'dispute_opened'
  | 'dispute_replied'
  | 'dispute_settled'
  | 'dispute_decided'
  | 'dispute_escalated'
  | 'dispute_assigned'
  /** A community manager missed a deadline: told to the operators. */
  | 'dispute_overdue'
  | 'dispute_action'
  | 'lot_moved'
  /** The price of an order dropped: an offer was unlocked. */
  | 'offer_applied'
  /** The price of an order went up: an offer no longer applies. */
  | 'offer_changed'

  /** One item reached its buyer - the step after a lot is unpacked. */
  | 'order_delivered'
  /** The buyer says the parcel has not reached them yet: told to the shop, with how long it has been. */
  | 'order_not_received'
  /** The order closes on its own in a few days: the buyer is asked whether it arrived. */
  | 'order_closing'
  /** The shop asked the buyer to confirm the delivery address, or the buyer confirmed it. */
  | 'address_check'
  /** A held payment went to the seller: confirmed by the buyer, or on its own. */
  | 'payment_released'
  /** The buyer confirmed an item reached them (paid directly, so no money moves). */
  | 'order_received'
  /** Somebody disputed a review or comment, or asked for one to be validated, and it was decided. */
  | 'content_report_settled'
  /** Figmark asked a shop to fix one of its listings (shared/listing-fix.ts). */
  | 'listing_fix'
  /** An operator answered the manual review of your verification you asked for. */
  | 'verification_review'
  | 'preorder_nearly'
  | 'preorder_filled'
  | 'preorder_closed'
  /** A place accepted off the waitlist was not bought in time, and was let go. */
  | 'preorder_lapsed'
  /** The seller accepted you off the waitlist. */
  | 'preorder_offer'
  /** Somebody joined the waitlist of your full pre-order. */
  | 'preorder_waitlist'
  /** A pre-order came up short and the seller has to decide what happens. */
  | 'preorder_decide'
  /** The seller changed the threshold, the cutoff or the outcome of a pre-order you are in. */
  | 'preorder_changed'
  /** One day left and still short: the one reminder before a cutoff. */
  | 'preorder_last_call'
  | 'sale_opened'
  | 'sale_item'
  | 'order_placed'
  | 'order_rejected'
  | 'order_closed'
  | 'order_cancelled'
  | 'payment_reversal_pending'
  | 'reversal_details_needed'
  | 'reversal_details_updated'
  | 'payment_reversed'
  | 'reversal_ack'
  | 'dispute_raised_reversal'
  /** A shop nudging a buyer: a checkout left open, a saved item back. */
  | 'seller_nudge'
  /** A shop asking a buyer to pay what is still due: filed under payments, unread until opened. */
  | 'payment_reminder'
  /** A shop telling its domestic handler a customer's parcel is cleared to dispatch. */
  | 'ready_to_dispatch'
  /** A shop's short message to a group of its customers - a drop, early access. Turned off with `shopMessagesOff`. */
  | 'shop_message'
  | 'post_reacted'
  | 'post_commented'
  | 'comment_replied'
  | 'post_shared'
  /** Somebody named you, or a store you speak for, with an @ in a post or a comment. */
  | 'mentioned'
  /** A debate you voted in closed: which side won. */
  | 'debate_result'
  /** A shop you follow started a poll, a debate, a competition or a guess. */
  | 'poll_started'
  /** A shop's game you have not played yet closes within hours. */
  | 'game_ending'
  /** A competition you entered or run moved: voting opened, winners named. */
  | 'contest_update'
  /** You won something: store credit, a badge, or both. */
  | 'prize_won'
  /** Your shop earned a sales badge: its first sale, its 10th, on up. Shop news, not social. */
  | 'shop_badge'
  /** A service store's application was decided, or a lot was booked with one. */
  | 'service_store'
  /** An artist commission moved: quoted, paid, finished, shipped. */
  /** The shop coach's daily brief: the day's top jobs, at the shop's best hour. */
  | 'coach_brief'
  | 'commission'
  /** The asker marked your comment as the answer to their question. */
  | 'answer_accepted'
  /** Something you asked to hear about is back in stock. */
  | 'back_in_stock'
  /** Something you saved got cheaper. */
  | 'price_drop'
  /** A shop stocked what you voted for, and you may buy it before anybody else. */
  | 'first_dibs'
  /** A live drop you set a reminder for starts within minutes. */
  | 'drop_soon'
  /** An order is close to the date it was promised by, or past it. */
  | 'order_due'
  /** A refund still not sent, before it counts against the seller. */
  | 'refund_due'
  /** A dispute deadline a day away: to whoever must reply or decide. */
  | 'dispute_due'
  /** A friendly word about reviews or reports. Never a warning. */
  | 'friendly_tip';

/**
 * A run of channel posts that sells things, on a timer the shop sets.
 *
 * The shape a group-buy shop already works in: a message to the followers
 * saying the sale starts, then items posted one at a time so the channel has a
 * rhythm to it, then a message saying it is over. What it replaces is a person
 * sitting with a phone for two hours doing exactly that by hand.
 *
 * Each item opens at a members' price for a window the shop sets. When the
 * window closes the item is not gone - it is listed publicly at the ordinary
 * price, so the window is a reward for being in the channel rather than a
 * penalty for missing it. Nothing is destroyed by being late.
 */
export interface PowerSale extends BaseDocument {
  /** Partition key: a shop reads its own sales as a list. */
  sellerId: string;
  name: string;
  status: PowerSaleStatus;
  /** The message that opens it, posted to the channel. */
  openingBody: string;
  /** When that message goes out. In the past means "as soon as anyone looks". */
  openingAt: string;
  /**
   * Minutes between the opening message and the first item.
   *
   * Its own number rather than reusing the gap between items, because they are
   * different decisions: how long to let a room read "we are starting" is not
   * the same question as how fast to drop things once it has. Zero means the
   * first item goes out with the announcement.
   */
  leadMinutes: number;
  /** Minutes between one item and the next. */
  everyMinutes: number;
  /** Minutes each item stays at the members' price. */
  windowMinutes: number;
  /** Posted once the last item has gone out. Optional; empty means none. */
  closingBody: string;
  items: PowerSaleItem[];
  /** Set when the opening message actually went out. */
  openedAt: string | null;
  /** Set when the closing message went out, or when it was cancelled. */
  closedAt: string | null;
  /**
   * Where an item is announced when its members' window closes and it goes
   * public. Absent on older sales, which announced nothing at that point.
   */
  afterWindow?: { channel: boolean; feed: boolean };
  /** People who asked to be told when the first item drops. */
  reminders?: string[];
  /** When they were told, so nobody is told twice. */
  remindedAt?: string | null;
  /** When the "starts in 15 minutes" heads-up shows, once it has been written ahead. */
  headsUpAt?: string | null;
  /** When the closing message shows, once it has been written ahead. */
  closingAt?: string | null;
}

export type PowerSaleStatus = 'draft' | 'scheduled' | 'running' | 'done' | 'cancelled';

/** One item in a run, and what happened to it. */
export interface PowerSaleItem {
  id: string;
  title: string;
  description: string;
  category: string;
  condition: ConditionTag;
  /** What members pay while the window is open. */
  priceMinor: number;
  /**
   * What it costs once the window closes.
   *
   * Never below the members' price. The same number is allowed: there is no
   * discount then, and the item simply goes public when the window closes.
   */
  listPriceMinor: number;
  quantity: number;
  /** Whether one buyer may take more than one of it. */
  allowMultiple: boolean;
  /**
   * When it shows in the channel. Written up to a few minutes ahead, so this
   * can be in the future: read a sale through `asOf` to see it as people do.
   */
  postedAt: string | null;
  /** When the members' price stops. */
  windowEndsAt: string | null;
  /** Set when the window closed and the price went up. */
  liftedAt: string | null;
  /** When the "now open to everyone" post shows, once written ahead. */
  publicPostAt?: string | null;
  /** The listing this became, once posted. */
  listingId: string | null;
  /** What one unit cost (Pro), carried onto the listing when it posts. */
  costSheet?: ItemCostSheet | null;
  /* The same listing options the sell page offers, carried onto the listing
     when the item posts. All optional: sales scheduled before these existed
     post exactly as they did. */
  photos?: ListingPhoto[];
  tags?: string[];
  sourcing?: Sourcing;
  quantityMode?: 'fixed' | 'multiple';
  expiresAt?: string | null;
  advancePercent?: number | null;
  /** A flat advance per item, in paise, in place of the percentage. */
  advanceFlatMinor?: number | null;
  deliveryEta?: DeliveryEta | null;
  /** The lot it travels in, when the shop picked one. */
  lotId?: string | null;
  /**
   * A limited time deal, in days, counted from when the item goes public -
   * not from when it drops, because the members' window is not the deal.
   */
  limitedDays?: number | null;
  /** The category's own answers (kind, condition in its own words, size). */
  attributes?: Record<string, string>;
  /** Shipping per item: 0 is free; absent says nothing. */
  shippingMinor?: number | null;
  /** Shipping by quantity (shared/shipping-bands.ts); absent is per item. */
  shippingBands?: number[] | null;
  /** The shop's offers on the item. */
  offers?: ListingOffer[];
}

/** What a channel drop post shows beside its item: the clock and the price after it. */
export interface PostOpening {
  saleId: string;
  sellerId: string;
  /** When the first item goes out. */
  startsAt: string;
  saleName: string;
  itemCount: number;
}

/** A stock poll's voters' head start on what it was asked for. */
export interface FirstDibs {
  until: string;
  voterIds: string[];
  /** The poll it answers. */
  channelId: string;
  postId: string;
  /** The answer it is, or the poll's question when it answers the whole poll. */
  label: string;
  /**
   * Not a poll's: the first person in an item's "tell me when it's back"
   * line, given a turn before everybody else when it comes back on sale.
   */
  line?: boolean;
}

/** A first-dibs window as a reader sees it: never who voted. */
export interface FirstDibsView {
  until: string;
  label: string;
  /** Whether this reader voted, and so may buy now. */
  mine: boolean;
  open: boolean;
  /** The first in the item's waiting line has it, not a poll's voters. */
  line?: boolean;
}

export interface PostDrop {
  endsAt: string;
  memberPriceMinor: number;
  publicPriceMinor: number;
  /** Its place in the run, 1-based, and how many the run carries. */
  index: number;
  total: number;
  saleName: string;
}

/**
 * A shared room.
 *
 * Capped for now - see FORUM_CAP. The cap is the feature being deliberately
 * small rather than a limit of the model: forums are a room with posts in it,
 * and the rest (moderation, membership, ranking) is later work.
 */
export interface Forum extends BaseDocument {
  name: string;
  description: string;
  createdBy: string;
  postCount: number;
  /**
   * Who has joined. People only: a shop is a storefront, and a forum is
   * somewhere people talk as themselves. Absent on forums made before
   * membership existed, which read as empty.
   */
  memberIds?: string[];
  /** Up to two people the founder appointed to keep the room in order. */
  moderatorIds?: string[];
  /** Removed and kept out: they cannot join again until let back in. */
  bannedIds?: string[];
  /** House rules, shown at the top of the room. */
  rules?: string;
  /** Warnings handed out, newest last. */
  warnings?: { userId: string; byId: string; note: string; at: string }[];
}

/* -------------------------------------------------------------------------- */
/* Messages                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Who is speaking.
 *
 * A person and a storefront are separate voices even when one person is behind
 * both: an owner writing as their shop is not the same as writing as
 * themselves, and the person reading needs to be able to tell. So a party is
 * always a handle plus the account that actually typed it.
 */
export interface MessageParty {
  /** Username, without the `@`. In a stored message, the address the chat is kept under (see `voices.ts`). */
  handle: string;
  /** Their username now, when it is not the address. Never stored or sent out. */
  username?: string;
  /** The account this handle resolves to; a store's is its owner. */
  userId: string;
  /** True when the handle is a storefront rather than a person. */
  isStore: boolean;
  /** Snapshot of the name shown, so a thread renders without a lookup. */
  displayName: string;
  /** Their level beside the name, read fresh when the party is looked up. */
  level?: { level: number; title: string; shop?: boolean };
  /**
   * Set when the store is a freight forwarder or an art studio rather than a
   * shop: the store itself is who you are talking to, and its crew answer.
   */
  service?: { kind: 'forwarder' | 'artist'; ownerId: string; slug: string } | null;
}

export interface Message extends BaseDocument {
  /**
   * Partition key: the two handles, lowercased and sorted, joined by `|`.
   *
   * Deterministic from the pair, so either side computes the same thread id
   * without one having to be created first, and a whole conversation is a
   * single-partition read.
   */
  threadId: string;
  from: MessageParty;
  to: MessageParty;
  body: string;
  readAt: string | null;
  /**
   * Photos sent with the message, as names in the private chat-photos store.
   * Never URLs: they have no public address, and are read only through the
   * thread by the two handles in it.
   */
  photos?: string[];
  /** A private deal card, when the message carries one. */
  deal?: MessageDeal | null;
  /**
   * A payment link an artist (or forwarder) sent in the chat, as a card with
   * its price and a button to it. Written by Figmark when the store makes the
   * link for this person, never typed by the sender.
   */
  payLink?: MessagePayLink | null;
  /** A forwarder's custom quote, sent in the chat. Figmark-written, like `link`. */
  quote?: MessageQuote | null;
  /** An item this message is about, so both sides know which one. */
  item?: MessageItem | null;
  /** The message this one answers, as a snapshot so the quote survives. */
  replyTo?: { id: string; name: string; body: string } | null;
  /** One reaction per handle; reacting again changes it. */
  reactions?: { handle: string; kind: ReactionKind }[];
  /**
   * A button under the words, on a message Figmark wrote for a shop - a
   * payment reminder's "View order & pay". Only ever a path inside the app:
   * people cannot set it, so it cannot be used to send anyone elsewhere.
   */
  link?: MessageLink | null;
  /**
   * A buyer asking the shop to send one order to another address, with Yes
   * and No for the shop. Written by Figmark, never by the sender; `state` is
   * read from the order when the thread is read.
   */
  addressChange?: MessageAddressChange | null;
}

export interface MessageAddressChange {
  orderId: string;
  itemName: string;
  /** The new address in one line. */
  place: string;
  /** The offers that depend on the items shipping together. */
  offers: string[];
  state?: 'pending' | 'accepted' | 'declined' | 'gone';
}

/** A forwarder's per-kg custom quote, as its card in a chat. The live status is read from the quote. */
export interface MessageQuote {
  ownerId: string;
  quoteId: string;
  number: string;
  storeName: string;
  route: string;
  ratePerKgMinor: number;
  minChargeKg: number;
  volumetricDivisor: number | null;
  transitDaysMin: number;
  transitDaysMax: number;
  note: string;
  expiresAt: string;
}

export interface MessagePayLink {
  kind: 'forwarder' | 'artist';
  ownerId: string;
  requestId: string;
  number: string;
  storeName: string;
  title: string;
  description: string;
  amountMinor: number;
  days: number | null;
  /** The portfolio piece it is modelled on, when it is one. */
  pieceUrl?: string | null;
}

export interface MessageLink {
  /** A path inside Figmark, starting with `/`. */
  href: string;
  label: string;
}

/**
 * A private deal in a chat, either way round.
 *
 * `offer`: the shop made an item for this buyer alone - `listingId` is it, and
 * the buyer buys it like any other item. `request`: the buyer asked for one -
 * what, at what price - and the shop answers by making the offer.
 */
export interface MessageDeal {
  kind: 'offer' | 'request';
  listingId: string | null;
  title: string;
  priceMinor: number;
  quantity: number;
  photo: string | null;
  /** When the deal stops being buyable. Read live from the item on the way out. */
  expiresAt?: string | null;
  /** What the item it was made from cost, when it was made from one. */
  wasMinor?: number | null;
  /** Sent because the shop edited the deal: what changed, in a few words each. */
  edited?: string[] | null;
  /** Filled in when the thread is read: where the deal stands now. */
  state?: DealState;
}

/**
 * An item a message is about: a snapshot, so the card still reads after the
 * item changes, with where it stands now filled in when the thread is read.
 */
export interface MessageItem {
  listingId: string;
  title: string;
  photo: string | null;
  priceMinor: number;
  currency: string;
  condition: string;
  /** Filled in when the thread is read. */
  state?: DealState;
  /** The price now, when it has changed since. */
  nowMinor?: number;
}
