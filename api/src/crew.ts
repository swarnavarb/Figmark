import type { User } from '../../shared/models.js';
import { STORE_KINDS, storeOf, type StoreKind } from '../../shared/service-stores.js';

type Employer = Pick<User, 'id' | 'sellerProfile' | 'forwarderProfile' | 'artistProfile'>;

/**
 * Whether somebody owns, or works for, a shop, forwarder or studio: any of
 * them on the account, or only the one named. Whatever they may do there -
 * this is about whose side they are on, not what they are allowed to press.
 */
export function worksFor(owner: Employer, userId: string, place?: 'shop' | StoreKind): boolean {
  if (owner.id === userId) return true;
  if ((!place || place === 'shop') && (owner.sellerProfile?.managers ?? []).some((entry) => entry.userId === userId)) return true;
  return STORE_KINDS.some((kind) => (!place || place === kind)
    && (storeOf(owner, kind)?.team ?? []).some((entry) => entry.userId === userId));
}

/** Whether somebody was on this team by `at`. An entry with no date was there all along. */
export function joinedBefore(team: readonly { userId: string; addedAt?: string }[] | null | undefined, userId: string | null, at: string): boolean {
  return (team ?? []).some((entry) => entry.userId === userId && !(entry.addedAt && entry.addedAt > at));
}

/**
 * Whether somebody was on this side when they bought: what decides if they may
 * rate it. A shop that hires an unhappy customer afterwards does not take
 * their say away.
 */
export function workedForWhen(owner: Employer, userId: string, place: 'shop' | StoreKind, at: string): boolean {
  return owner.id === userId || joinedBefore(place === 'shop' ? owner.sellerProfile?.managers : storeOf(owner, place)?.team, userId, at);
}

/** The day somebody joined the team, or null for its owner, anybody not on it, and an entry with no date. */
export function joinedAt(owner: Employer, userId: string, place: 'shop' | StoreKind): string | null {
  if (owner.id === userId) return null;
  const team = place === 'shop' ? owner.sellerProfile?.managers : storeOf(owner, place)?.team;
  return (team ?? []).find((entry) => entry.userId === userId)?.addedAt ?? null;
}
