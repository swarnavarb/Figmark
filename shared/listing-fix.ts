import type { ListingStatus } from './enums.js';

/**
 * An operator asking a shop to fix one of its listings - most often a photo
 * of several items listed as one: the seller marks the items, sold
 * individually or as a set. It shows under Needs attention in the shop coach
 * and as a notification; the operator decides whether the listing is paused
 * off sale until it is fixed.
 */
export interface ListingFix {
  id: string;
  /**
   * - `items`: mark the items in the photo (individually or as a set);
   *   fixed when the listing is sold that way.
   * - `details`: anything else the note says; fixed when the seller saves an edit.
   */
  kind: 'items' | 'details';
  note: string;
  requestedAt: string;
  requestedBy: string;
  /** Paused off sale until fixed: the status it goes back to. Null when it stayed on sale. */
  pausedFrom: ListingStatus | null;
  fixedAt: string | null;
  cancelledAt: string | null;
}

/** An operator looked at what Figmark made of a listing's photo: marked fine as it is, or corrected. */
export interface PhotoReview {
  verdict: 'fine' | 'corrected';
  /** How many items the photo shows, as the operator settled it. */
  items: number;
  at: string;
  by: string;
}

export const FIX_KIND_LABELS: Record<ListingFix['kind'], string> = {
  items: 'Mark the items in the photo',
  details: 'Fix the listing',
};

/** Whether a listing has a fix still waiting on its shop. */
export function fixOpen(listing: { fixRequest?: ListingFix | null }): boolean {
  return Boolean(listing.fixRequest && !listing.fixRequest.fixedAt && !listing.fixRequest.cancelledAt);
}

/** Whether a listing's edit settles its fix: `items` once sold individually or as a set; `details` on any save. */
export function fixSettledBy(listing: { fixRequest?: ListingFix | null; pieces?: readonly unknown[] | null; bundle?: boolean | null }): boolean {
  if (!fixOpen(listing)) return false;
  return listing.fixRequest!.kind === 'details' || Boolean(listing.pieces?.length) || Boolean(listing.bundle);
}
