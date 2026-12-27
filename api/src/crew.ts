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
