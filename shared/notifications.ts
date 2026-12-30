import { clip } from './clip.js';
import type { NotificationKind } from './models.js';

/**
 * How notices are sorted, said and grouped - shared so the bell, the phone
 * settings and the server agree on every one of them.
 */

/* ── Categories ─────────────────────────────────────────────────────────── */

/**
 * What a notice is about, for the bell's filter and for choosing what reaches
 * the phone. Six, because that is how people think about the noise: a chat
 * message and "your parcel moved" are different kinds of interruption, and
 * somebody who wants one on the lock screen may well not want the other.
 */
export const NOTIFICATION_CATEGORIES = ['messages', 'orders', 'payments', 'social', 'reviews', 'drops'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  messages: 'Messages & channels',
  orders: 'Orders & deliveries',
  payments: 'Payments & disputes',
  social: 'Likes, comments & follows',
  reviews: 'Reviews',
  drops: 'Drops, sales & wants',
};

/** A short word for each, for the bell's filter chips. */
export const CATEGORY_SHORT: Record<NotificationCategory, string> = {
  messages: 'Messages',
  orders: 'Orders',
  payments: 'Payments',
  social: 'Social',
  reviews: 'Reviews',
  drops: 'Drops',
};

/**
 * Every kind, filed once. A `Record` rather than a switch so a kind added to
 * the model without a home here is a type error, not a notice that falls into
 * no filter.
 */
const CATEGORY_OF: Record<NotificationKind, NotificationCategory> = {
  message: 'messages',
  message_reacted: 'messages',
  channel_message: 'messages',
  channel_announcement: 'messages',
  verification_review: 'messages',

  forum_moderation: 'social',
  post_reacted: 'social',
  mentioned: 'social',
  debate_result: 'social',
  poll_started: 'social',
  game_ending: 'social',
  contest_update: 'social',
  prize_won: 'social',
  answer_accepted: 'social',
  post_commented: 'social',
  comment_replied: 'social',
  comment_liked: 'social',
  post_shared: 'social',
  followed: 'social',

  review_received: 'reviews',
  friendly_tip: 'reviews',
  content_report_settled: 'reviews',

  want_answered: 'drops',
  want_listed: 'drops',
  want_matched: 'drops',
  dna_alert: 'drops',
  dna_report: 'drops',
  // A pre-order's nudges are drops; what someone in it has to act on, or what
  // happened to their booking, is an order - so muting drops never hides
  // "you were accepted, buy within a day" or "someone is waiting for you".
  preorder_nearly: 'drops',
  preorder_last_call: 'drops',
  preorder_filled: 'orders',
  preorder_closed: 'orders',
  preorder_lapsed: 'orders',
  preorder_offer: 'orders',
  preorder_waitlist: 'orders',
  preorder_decide: 'orders',
  preorder_changed: 'orders',
  sale_opened: 'drops',
  sale_item: 'drops',
  seller_nudge: 'drops',
  shop_message: 'drops',
  back_in_stock: 'drops',
  price_drop: 'drops',
  first_dibs: 'drops',
  drop_soon: 'drops',

  lot_moved: 'orders',
  ready_to_dispatch: 'orders',
  listing_fix: 'orders',
  offer_applied: 'orders',
  offer_changed: 'orders',
  order_delivered: 'orders',
  order_not_received: 'orders',
  order_closing: 'orders',
  order_due: 'orders',
  address_check: 'orders',
  order_received: 'orders',
  order_placed: 'orders',
  order_rejected: 'orders',
  order_closed: 'orders',
  order_cancelled: 'orders',
  service_store: 'orders',
  // The shop's sales badge is news about its orders, not about likes and follows.
  shop_badge: 'orders',
  commission: 'orders',
  coach_brief: 'orders',

  payment_reminder: 'payments',
  refund_due: 'payments',
  dispute_due: 'payments',
  payment_claimed: 'payments',
  payment_received: 'payments',
  payment_released: 'payments',
  credit_refunded: 'payments',
  credit_refund_sent: 'payments',
  credit_refund_answered: 'payments',
  credit_applied: 'payments',
  refund_started: 'payments',
  platform_fees: 'payments',
  pro_plan: 'payments',
  store_gift: 'payments',
  credit_lapsing: 'payments',
  cancel_flag: 'payments',
  behaviour_warning: 'payments',
  behaviour_review: 'payments',
  loyalty: 'payments',
  payment_dispute: 'payments',
  payment_settled: 'payments',
  dispute_opened: 'payments',
  dispute_replied: 'payments',
  dispute_settled: 'payments',
  dispute_decided: 'payments',
  dispute_escalated: 'payments',
  dispute_assigned: 'payments',
  dispute_overdue: 'payments',
  dispute_action: 'payments',
  payment_reversal_pending: 'payments',
  reversal_details_needed: 'payments',
  reversal_details_updated: 'payments',
  payment_reversed: 'payments',
  reversal_ack: 'payments',
  dispute_raised_reversal: 'payments',
};

export function categoryOf(kind: NotificationKind | string): NotificationCategory {
  return CATEGORY_OF[kind as NotificationKind] ?? 'orders';
}

export const isCategory = (value: unknown): value is NotificationCategory =>
  typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);

/* ── Saying who ─────────────────────────────────────────────────────────── */

/**
 * The longest name a notice spells out. A lock screen shows about forty
 * characters of title, and "Kaiju Imports International Trading Co. sent a
 * message to Hobby Haven Collectibles & More" is neither.
 */
export const NAME_MAX = 22;

/** The name, or the fallback when the name will not fit. */
export function fits(name: string | null | undefined, fallback: string): string {
  const trimmed = (name ?? '').replace(/\s+/g, ' ').trim();
  return trimmed && trimmed.length <= NAME_MAX ? trimmed : fallback;
}

/**
 * Whoever did it, short enough for a title: the name; for a long one their
 * @handle; failing that the name cut down.
 */
export function actorName(name: string, handle?: string | null): string {
  const trimmed = name.replace(/\s+/g, ' ').trim() || (handle ? `@${handle}` : 'Somebody');
  if (trimmed.length <= NAME_MAX) return trimmed;
  if (handle && handle.length < NAME_MAX) return `@${handle}`;
  return `${clip(trimmed, NAME_MAX - 1).trimEnd()}…`;
}

/**
 * Who a notice is for, as its reader reads it: "you", or the store it came
 * to - by name, or "your store" when the name is too long to fit.
 *
 * The point of saying it: somebody who runs a shop gets notices for both, and
 * "Arjun messaged you" and "Arjun messaged Kaiju Imports" are different
 * conversations to open.
 */
export function toWhom(store: string | null | undefined): string {
  return store ? fits(store, 'your store') : 'you';
}

/** The same, possessive: "your", "Kaiju Imports'" or "your store's". */
export function whose(store: string | null | undefined): string {
  if (!store) return 'your';
  return possessive(fits(store, 'your store'));
}

export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}

/**
 * "Arjun", "Arjun and Sana", "Arjun and 3 others": the newest first, for a
 * notice that has collected several people doing the same thing.
 */
export function andOthers(actors: readonly string[]): string {
  const [first, second] = actors;
  if (!first) return 'Somebody';
  if (actors.length === 1) return first;
  if (actors.length === 2) return `${first} and ${second}`;
  const rest = actors.length - 1;
  return `${first} and ${rest} others`;
}

/** A rating as the stars it is: ★★★★☆. */
export function stars(rating: number): string {
  const whole = Math.max(0, Math.min(5, Math.round(rating)));
  return `${'★'.repeat(whole)}${'☆'.repeat(5 - whole)}`;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** A line of somebody's text, for a notice body: one line, cut short. */
export function gistOf(text: string | null | undefined, fallback = '', max = 90): string {
  const line = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!line) return fallback;
  return line.length > max ? `${clip(line, max - 1).trimEnd()}…` : line;
}

/* ── Quiet hours ─────────────────────────────────────────────────────────── */

/** Pushes still arrive between these hours, without a sound or buzz. */
export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 7;

/** Whether `at` falls in quiet hours where the person is. */
export function inQuietHours(at: Date, timeZone: string | null | undefined): boolean {
  let hour: number;
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric', hourCycle: 'h23', timeZone: timeZone || 'Asia/Kolkata',
    }).format(at));
  } catch {
    hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(at));
  }
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

/** Which of a person's identities something is for: their own profile, their shop, or their freight forwarding or art business. */
export type ReviewKind = 'shop' | 'profile' | 'forwarder' | 'artist';

/** What tells a notice's identity apart, gathered once for a page of notices. */
export interface NoticeContext {
  /** The person's own handle and their shop's. */
  personHandle?: string | null;
  shopHandle?: string | null;
  /** The person's own id: their shop's channel is keyed by it. */
  userId: string;
  /** Orders and disputes on this page, with whether this person sold or bought. */
  orderSide: ReadonlyMap<string, 'buyer' | 'seller'>;
  disputeSide: ReadonlyMap<string, 'buyer' | 'seller'>;
}

/** Operators' own screens: a notice pointing there is their work, not one of their pages. */
const STAFF_LINK = /^(?:disputes|approvals|dna|users\/|\/admin\b)/;
/** Shop business, wherever its link points. */
const SHOP_KINDS = new Set(['want_matched', 'dna_report', 'platform_fees', 'pro_plan', 'credit_refund_sent']);

const pathSegment = (link: string, at: number) => {
  const part = link.split('?')[0]!.split('/')[at];
  try { return part ? decodeURIComponent(part) : ''; } catch { return part ?? ''; }
};

/**
 * Which of this person's identities a notice is for - the mark beside its
 * time. A review is marked by what it is about ("Axis Twelve reviewed you" is
 * about the profile; "Arnold reviewed Axis Twelve" about the shop). Read from
 * what every notice already carries, so notices written before this get it too.
 * Null for a notice about others' business: an operator's or community manager's work.
 */
export function noticeIdentity(row: { kind: string; title: string; link: string }, ctx: NoticeContext): ReviewKind | null {
  const { kind, title, link } = row;
  if (STAFF_LINK.test(link)) return null;
  const path = link.split('?')[0]!;
  const query = new URLSearchParams(link.includes('?') ? link.slice(link.indexOf('?') + 1) : '');
  const side = (s: 'buyer' | 'seller' | undefined) => (s === 'seller' ? 'shop' : s === 'buyer' ? 'profile' : null);

  // Forwarders and artists: their console is the business, a customer's request or quote is the person.
  const console = /^\/services\/(?:store|crew)\/(forwarder|artist)\b/.exec(path);
  if (console) return console[1] as ReviewKind;
  if (/^\/services\/(?:requests|quotes|mine)\b/.test(path)) return 'profile';
  const page = /^\/services\/(forwarder|artist)\//.exec(path);
  if (page) return kind === 'review_received' ? page[1] as ReviewKind : 'profile';

  if (kind === 'review_received' || kind === 'followed') {
    return /\b(?:you|your review)\b/.test(title.replace(/ ★+$/, '')) && !/\breviewed your\b/.test(title) ? 'profile' : 'shop';
  }
  if (SHOP_KINDS.has(kind)) return 'shop';

  // Bought or sold; neither means they handle it as a community manager or operator.
  if (path.startsWith('/order/')) return side(ctx.orderSide.get(pathSegment(path, 2)));
  if (path.startsWith('/dispute/')) return side(ctx.disputeSide.get(pathSegment(path, 2)));
  if (path.startsWith('/messages/')) return ctx.shopHandle && query.get('as') === ctx.shopHandle ? 'shop' : 'profile';
  if (/^\/social\/[cp]\//.test(path)) return pathSegment(path, 3) === ctx.userId ? 'shop' : 'profile';
  if (/^\/(?:shop|fees|pro|sell)\b/.test(path) || (path === '/wallet' && query.get('tab') === 'earnings')) return 'shop';
  // A page of theirs: their shop's handle, or their own.
  const handle = /^\/([^/]+)$/.exec(path)?.[1];
  if (handle && ctx.shopHandle && pathSegment(path, 1) === ctx.shopHandle) return 'shop';
  return 'profile';
}

/** Old wording from when ratings were blind, said as it is now. */
export function currentNoticeBody(body: string): string {
  return body === 'Rate them back and both ratings open.' ? 'Tap to see it.' : body;
}
