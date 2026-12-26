import { wholesaleHint, type ListingOffer, freeShipShort } from '@shared/offers';
import { formatMoney } from '../format';
import '../styles/OfferChips.css';

/* What an offer says on a card, without the editor that writes it. */


/**
 * Shipping and offers, as a buyer reads them and a seller writes them.
 *
 * Every word on the buyer's side comes from `shared/offers.ts`, the same place
 * the server prices from, so what an offer says and what it does cannot drift.
 */

/* ── Buyer side ─────────────────────────────────────────────────────────── */

/**
 * "Free shipping" or "+ship" (shipping is extra): the small tag on a card,
 * short enough to share a line with the wholesale tag. When an offer
 * makes paid shipping free, that is said instead: "Free ship with offer",
 * with what it takes ("Free ship on 2+") on hover. Nothing when the shop said nothing.
 */
export function ShippingChip({ shippingMinor, offers }: { shippingMinor?: number | null; offers?: ListingOffer[] }) {
  if (shippingMinor === null || shippingMinor === undefined) return null;
  if (shippingMinor === 0) return <span className="offr-chip offr-chip--free">Free shipping</span>;
  const way = freeShipShort(offers);
  return way
    ? <span className="offr-chip offr-chip--free" title={`${way}. Shipping is extra on one item, and paid later.`}>Free ship with offer</span>
    : <span className="offr-chip" title="Shipping is extra, and paid once the shop can send it">+ship</span>;
}

/** The small "Wholesale ₹…" highlight on a card, with the best bulk price ("from" it, on hover). */
export function WholesaleChip({ offers, priceMinor, currency }: {
  offers?: ListingOffer[]; priceMinor: number; currency: string;
}) {
  const hint = wholesaleHint(offers, priceMinor);
  if (!hint) return null;
  return (
    <span className="offr-chip offr-chip--wholesale" title={`From ${formatMoney(hint.priceMinor, currency)} when you buy ${hint.minQty} or more`}>
      Wholesale {formatMoney(hint.priceMinor, currency)}
    </span>
  );
}
