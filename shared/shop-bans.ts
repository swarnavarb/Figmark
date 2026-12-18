/**
 * A shop keeping a person out.
 *
 * Stored on the shop owner's account, by account, so a banned person cannot
 * come back as their own shop. A full ban is every scope at once; a partial
 * ban is the scopes the seller picked:
 *
 * - buy:     no orders, bookings or offers, and no place in an item's waiting line.
 * - message: no messages either way, like a block.
 * - comment: no questions or comments on the shop's items.
 *
 * Orders already placed are left alone: the money and the parcel are already
 * moving, and stopping them halfway serves nobody.
 */
export type BanScope = 'buy' | 'message' | 'comment';

export const BAN_SCOPES: readonly BanScope[] = ['buy', 'message', 'comment'];

export const BAN_SCOPE_LABELS: Record<BanScope, string> = {
  buy: 'Buying',
  message: 'Messaging',
  comment: 'Comments & questions',
};

export interface ShopBan {
  userId: string;
  scopes: BanScope[];
  /** For the seller's own memory; never shown to the person banned. */
  reason?: string | null;
  at: string;
}

/** Most people one shop may keep out: a cap so one account document stays small. */
export const SHOP_BANS_MAX = 500;

/** The scopes this shop keeps this person out of, or an empty list. */
export function banScopesFor(shop: { shopBans?: ShopBan[] } | null | undefined, userId: string | null | undefined): BanScope[] {
  if (!shop || !userId) return [];
  return shop.shopBans?.find((ban) => ban.userId === userId)?.scopes ?? [];
}

export function isBanned(shop: { shopBans?: ShopBan[] } | null | undefined, userId: string | null | undefined, scope: BanScope): boolean {
  return banScopesFor(shop, userId).includes(scope);
}

export function isFullBan(scopes: readonly BanScope[]): boolean {
  return BAN_SCOPES.every((scope) => scopes.includes(scope));
}

/** What the person kept out is told: plain, and nothing about why. */
export const BANNED_FROM_BUYING = 'This shop is not taking orders from you.';
export const BANNED_FROM_MESSAGING = 'This shop is not taking messages from you.';
export const BANNED_FROM_COMMENTING = 'This shop is not taking comments from you.';
