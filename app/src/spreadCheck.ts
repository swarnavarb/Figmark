import type { LoyaltyCard } from '@shared/loyalty';
import type { Listing } from '@shared/models';
import {
  KEEP_WARN_SHARE, driveImpact, listingPlanInput, suggestDrive,
  type DriveTarget, type ItemImpact, type ItemPlan,
} from '@shared/offer-plan';
import type { ShopDrive } from './api';
import { formatMoney } from './format';

/**
 * Spread the word, checked against a shop's listed items: the sums behind
 * Engage → "Spread the word: check your items", kept here (no styles) so the
 * shop coach's Needs attention reads the very same verdict.
 */

const money = (minor: number) => formatMoney(minor, 'INR');

/** The items a drive can be checked on: on sale, and not a private deal. */
export const drivable = (listings: Listing[]) => listings.filter((listing) => listing.status === 'active' && !listing.privateFor);

/** What a running drive covers, as the check reads it: a drop is checked like the whole shop. */
export function targetOf(drive: ShopDrive): DriveTarget {
  const target = drive.referral.target;
  return target.kind === 'listing' ? { kind: 'listing', listingId: target.listingId } : { kind: 'shop' };
}

export function driveCheck(items: Listing[], drives: ShopDrive[], cards: LoyaltyCard[]) {
  const plans: ItemPlan[] = items.map((listing) => ({ id: listing.id, title: listing.title, input: listingPlanInput(listing, cards, money) }));
  const running = drives[0] ?? null;
  const suggestion = running ? null : suggestDrive(plans);
  const impact = running
    ? driveImpact({ rewardMinor: running.referral.rewardMinor, welcomeMinor: running.referral.welcomeMinor ?? 0 }, targetOf(running), plans)
    : suggestion
      ? driveImpact(suggestion, suggestion.target, plans)
      : driveImpact({ rewardMinor: 0, welcomeMinor: 0 }, { kind: 'shop' }, plans);
  const needs: ItemImpact[] = impact.rows.filter((row) => row.overlaps.length > 0 || row.worst.keptShare < KEEP_WARN_SHARE);
  return { running, suggestion, impact, needs };
}
