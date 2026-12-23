import { affiliateUnitMinor } from '@shared/affiliate';
import { formatMoney } from '../format';
import '../styles/EarnPill.css';

/* What sharing an item earns, on its card. */


/** What sharing a listing pays per sale, in paise; zero when it pays nothing. */
export function earnOf(listing: { affiliate?: { amountMinor?: number; percent?: number } | null; priceMinor: number }): number {
  return affiliateUnitMinor(listing.affiliate, listing.priceMinor);
}

/**
 * "Earn ₹50", beside the price on a thumbnail: buying through somebody's link
 * pays them, and sharing it pays you. Its border runs round it, so it reads
 * as an offer rather than another fact about the item.
 */
export function EarnPill({ amountMinor, currency = 'INR', bare }: { amountMinor: number; currency?: string; bare?: boolean }) {
  if (amountMinor <= 0) return null;
  return (
    <span className="earnpill" title={`Share it and earn ${formatMoney(amountMinor, currency)} per sale`}>
      <span className="earnpill__text">{bare ? '' : '💸 '}Earn {formatMoney(amountMinor, currency)}</span>
    </span>
  );
}
