import { shippingModeOf, shippingSummary } from '@shared/shipping-bands';
import { useState } from 'react';
import {
  OFFER_KIND_INFO, OFFER_KINDS, MAX_OFFERS_PER_ITEM, MAX_WHOLESALE_TIERS, cleanOffers, nextStepFor, offerLabel,
  offerSummary, offerTerms, wholesaleHint,
  type AppliedOffer, type ListingOffer, type OfferKind, type OfferScope, type OfferValue, type WholesaleTier,
  FREE_SHIPPING_TAKEN, freeShipShort, starterOffer, offersInOrder, givesFreeShipping, shippingOfferClash,
  NOT_ON_PRE_ORDER, PRE_ORDER_REFUSES, STACKS_ON_WHOLESALE, preOrderOfferClash,
} from '@shared/offers';
import { formatMoney } from '../format';
import { InfoTip } from './InfoTip';
import { Modal } from './ui';
import '../styles/Offers.css';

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
    ? <span className="offr-chip offr-chip--free" title={`${way}. Shipping is extra on one item.`}>Free ship with offer</span>
    : <span className="offr-chip" title="Shipping is extra">+ship</span>;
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

/** Group offers in a short line: what it takes, and where the items have to be. */
function groupLine(offer: ListingOffer): string | null {
  const where = offer.scope === 'shop' ? 'from this shop' : 'in the same lot';
  if (offer.kind === 'free_shipping') return `Free shipping on ${offer.minItems ?? 2}+ items ${where}`;
  if (offer.kind === 'spend_free_shipping') return `Free shipping over ${formatMoney(offer.minSpendMinor ?? 0)}`;
  return null;
}

/**
 * Shipping, said plainly under the price on the item page: the fee per item,
 * and any way the shop makes it free. Never added to the price above it.
 */
export function ShippingLine({ shippingMinor, offers, currency, bands = null }: {
  shippingMinor?: number | null; offers?: ListingOffer[]; currency: string;
  /** Shipping by quantity, when the shop set it that way. */
  bands?: readonly number[] | null;
}) {
  if ((shippingMinor === null || shippingMinor === undefined) && !bands?.length) return null;
  const ways = offersInOrder(offers ?? []).map(groupLine).filter((line): line is string => Boolean(line));
  const byQty = shippingModeOf(bands) !== 'per_item';
  const free = byQty ? bands!.every((band) => band === 0) : shippingMinor === 0;
  const byQtyText = byQty ? shippingSummary(shippingMinor, bands, (minor) => formatMoney(minor, currency)) : null;
  return (
    <div className="offr-ship">
      <span className={`offr-ship__fee${free ? ' is-free' : ''}`}>
        {free ? 'Free shipping' : byQty ? `+ shipping: ${byQtyText}` : `+ ${formatMoney(shippingMinor!, currency)} shipping per item`}
      </span>
      {!free && ways.map((line) => <span key={line} className="offr-ship__way">{line}</span>)}
    </div>
  );
}

function OfferSheet({ offer, priceMinor, currency, quantity, onClose }: {
  offer: ListingOffer; priceMinor: number; currency: string; quantity: number; onClose: () => void;
}) {
  const next = nextStepFor(offer, { items: quantity, spendMinor: priceMinor * quantity });
  return (
    <Modal title={offerLabel(offer)} onClose={onClose}>
      <div className="offr-sheet">
        <p className="offr-sheet__summary">{offerSummary(offer)}</p>
        {(offer.kind === 'wholesale' || offer.kind === 'fill_tiers') && (
          <table className="offr-tiers">
            <thead><tr><th>{offer.kind === 'fill_tiers' ? 'Spots booked' : 'Buy'}</th><th>Each</th><th>You save</th></tr></thead>
            <tbody>
              {(offer.tiers ?? []).map((tier) => {
                const each = tier.type === 'price' ? tier.value : Math.round(priceMinor * (100 - tier.value) / 100);
                return (
                  <tr key={tier.minQty}>
                    <td>{tier.minQty}+</td>
                    <td>{formatMoney(each, currency)}</td>
                    <td>{formatMoney(Math.max(0, priceMinor - each), currency)} each</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {next && <p className="offr-sheet__next">{next}</p>}
        <h4 className="offr-sheet__h">Terms</h4>
        <ul className="offr-sheet__terms">
          {offerTerms(offer).map((line) => <li key={line}>{line}</li>)}
        </ul>
        <div className="offr-sheet__acts">
          <button type="button" className="btn" onClick={onClose}>Got it</button>
        </div>
      </div>
    </Modal>
  );
}

/** What is working on an order, and the terms it was bought under, for the checkout and order pages. */
export function OfferTermsNote({ offers, priceMinor, currency }: { offers: ListingOffer[]; priceMinor: number; currency: string }) {
  const [open, setOpen] = useState<ListingOffer | null>(null);
  if (offers.length === 0) return null;
  return (
    <div className="offr-note">
      <p className="offr-note__line">
        Price follows what is in your order.
        <InfoTip label="How offers follow your order">
          <p>Offers are worked out from what is in your order. If an item is cancelled or called off and the rest no longer qualify, the offer ends and the price goes back up.</p>
        </InfoTip>
      </p>
      <div className="offr-rail__row">
        {offers.map((offer) => (
          <button key={offer.id} type="button" className="offr-pill" onClick={() => setOpen(offer)}>
            <span className="offr-pill__label">{offerLabel(offer)}</span>
            <span className="offr-pill__more">Terms</span>
          </button>
        ))}
      </div>
      {open && <OfferSheet offer={open} priceMinor={priceMinor} currency={currency} quantity={1} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ── Seller side ────────────────────────────────────────────────────────── */

const rupeesIn = (minor: number | undefined): string => (minor ? String(minor / 100) : '');
const minorOf = (rupees: string): number => Math.max(0, Math.round((Number(rupees) || 0) * 100));
function ValueFields({ value, onChange, label }: {
  value: OfferValue | undefined;
  onChange: (next: OfferValue) => void;
  label: string;
}) {
  const current = value ?? { type: 'percent' as const, value: 5 };
  return (
    <div className="offr-edit__pair">
      <label className="field">
        <span>{label}</span>
        <select value={current.type}
          onChange={(e) => onChange({ type: e.target.value as 'fixed' | 'percent', value: e.target.value === 'percent' ? 5 : 5000 })}>
          <option value="percent">% off</option>
          <option value="fixed">₹ off</option>
        </select>
      </label>
      <label className="field">
        <span>{current.type === 'percent' ? 'Percent' : 'Rupees'}</span>
        <input type="number" inputMode="decimal" min="1" step="1"
          value={current.type === 'percent' ? current.value || '' : rupeesIn(current.value)}
          onChange={(e) => onChange({
            ...current,
            value: current.type === 'percent' ? Math.round(Number(e.target.value) || 0) : minorOf(e.target.value),
          })} />
      </label>
      {current.type === 'percent' && (
        <CapField capMinor={current.capMinor} onChange={(capMinor) => onChange({ ...current, capMinor })} />
      )}
    </div>
  );
}

/** "Up to ₹120", or no cap: a percentage that stops at an amount. */
export function CapField({ capMinor, onChange }: { capMinor?: number; onChange: (next: number | undefined) => void }) {
  return (
    <div className="field offr-cap">
      <span>Cap</span>
      <div className="offr-cap__row" role="radiogroup" aria-label="Cap">
        <button type="button" role="radio" aria-checked={!capMinor} className={`offr-cap__opt${capMinor ? '' : ' is-on'}`}
          onClick={() => onChange(undefined)}>No cap</button>
        <button type="button" role="radio" aria-checked={Boolean(capMinor)} className={`offr-cap__opt${capMinor ? ' is-on' : ''}`}
          onClick={() => onChange(capMinor || 10_000)}>Up to ₹</button>
        {Boolean(capMinor) && (
          <input type="number" inputMode="decimal" min="1" step="1" aria-label="Cap in rupees" value={rupeesIn(capMinor)}
            onChange={(e) => onChange(minorOf(e.target.value) || 100)} />
        )}
      </div>
    </div>
  );
}

const ScopeField = ({ value, onChange }: { value: OfferScope | undefined; onChange: (next: OfferScope) => void }) => (
  <label className="field">
    <span>Items count together when they are</span>
    <select value={value ?? 'lot'} onChange={(e) => onChange(e.target.value as OfferScope)}>
      <option value="lot">In the same lot</option>
      <option value="shop">Anywhere in one order from your shop (different lots, sent together)</option>
    </select>
  </label>
);

function OfferFields({ offer, onChange }: { offer: ListingOffer; onChange: (next: ListingOffer) => void }) {
  const set = (patch: Partial<ListingOffer>) => onChange({ ...offer, ...patch });
  const minItems = (label = 'How many items') => (
    <label className="field">
      <span>{label}</span>
      <input type="number" inputMode="decimal" min="1" step="1" value={offer.minItems ?? ''} onChange={(e) => set({ minItems: Math.round(Number(e.target.value) || 0) })} />
    </label>
  );
  switch (offer.kind) {
    case 'free_shipping':
      return <>{minItems('Free shipping when they buy this many items')}<ScopeField value={offer.scope} onChange={(scope) => set({ scope })} /></>;
    case 'discount':
      return <>{minItems('Discount when they buy this many items')}<ScopeField value={offer.scope} onChange={(scope) => set({ scope })} />
        <ValueFields label="Take off each item" value={offer.discount} onChange={(discount) => set({ discount })} /></>;
    case 'bundle':
      return <>{minItems('Bundle size')}
        <label className="field"><span>Bundle price (₹, for the whole bundle)</span>
          <input type="number" inputMode="decimal" min="1" step="1" value={rupeesIn(offer.bundlePriceMinor)} onChange={(e) => set({ bundlePriceMinor: minorOf(e.target.value) })} /></label></>;
    case 'wholesale':
      return <WholesaleFields tiers={offer.tiers ?? []} onChange={(tiers) => set({ tiers })} />;
    case 'fill_tiers':
      return <>
        <WholesaleFields tiers={offer.tiers ?? []} onChange={(tiers) => set({ tiers })} countLabel="Once this many spots are booked" addLabel="Add another step" />
        <p className="field__hint">Everyone in it pays the lower price once a step is reached - early buyers too. Anything they paid over comes back as a refund or store credit.</p>
      </>;
    case 'spend_free_shipping':
      return <label className="field"><span>Free shipping when the order from your shop reaches (₹)</span>
        <input type="number" inputMode="decimal" min="1" step="1" value={rupeesIn(offer.minSpendMinor)} onChange={(e) => set({ minSpendMinor: minorOf(e.target.value) })} /></label>;
    case 'early_bird':
      return <>
        <label className="field"><span>For the first this many buyers (leave empty for no limit)</span>
          <input type="number" inputMode="decimal" min="1" step="1" value={offer.limit ?? ''} onChange={(e) => set({ limit: e.target.value ? Math.round(Number(e.target.value)) : undefined })} /></label>
        <label className="field"><span>Or until this date (optional)</span>
          <input type="date" value={offer.until ? offer.until.slice(0, 10) : ''}
            onChange={(e) => set({ until: e.target.value ? new Date(`${e.target.value}T23:59:59`).toISOString() : null })} /></label>
        <ValueFields label="Take off" value={offer.discount} onChange={(discount) => set({ discount })} />
      </>;
    case 'group_fill':
      return <>
        <label className="field"><span>When the group buy fills, everyone gets</span>
          <select value={offer.freeShipping ? 'ship' : 'off'} onChange={(e) => set(e.target.value === 'ship' ? { freeShipping: true, discount: undefined } : { freeShipping: false, discount: { type: 'percent', value: 5 } })}>
            <option value="ship">Free shipping</option>
            <option value="off">Money off</option>
          </select></label>
        {!offer.freeShipping && <ValueFields label="Take off" value={offer.discount} onChange={(discount) => set({ discount })} />}
        <p className="field__hint">Works on pre-orders and group buys; it applies once the group goes ahead.</p>
      </>;
    case 'buy_x_get_y':
      return <>{minItems('Buy this many')}
        <label className="field"><span>Get this many free</span>
          <input type="number" inputMode="decimal" min="1" step="1" value={offer.freeQty ?? ''} onChange={(e) => set({ freeQty: Math.round(Number(e.target.value) || 0) })} /></label></>;
    case 'repeat_buyer':
    case 'first_order':
    case 'prepay':
      return <ValueFields label="Take off" value={offer.discount} onChange={(discount) => set({ discount })} />;
  }
}

function WholesaleFields({ tiers, onChange, countLabel = 'Buy at least', addLabel = 'Add a bigger-quantity step' }: {
  tiers: WholesaleTier[]; onChange: (next: WholesaleTier[]) => void; countLabel?: string; addLabel?: string;
}) {
  const update = (index: number, patch: Partial<WholesaleTier>) =>
    onChange(tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
  return (
    <div className="offr-edit__tiers">
      {tiers.map((tier, index) => (
        <div key={index} className="offr-edit__tier">
          <label className="field"><span>{countLabel}</span>
            <input type="number" inputMode="decimal" min="2" step="1" value={tier.minQty || ''} onChange={(e) => update(index, { minQty: Math.round(Number(e.target.value) || 0) })} /></label>
          <label className="field"><span>Price</span>
            <select value={tier.type} onChange={(e) => update(index, { type: e.target.value as 'percent' | 'price', value: e.target.value === 'percent' ? 10 : 0 })}>
              <option value="percent">% off</option>
              <option value="price">Dropped price (₹ each)</option>
            </select></label>
          <label className="field"><span>{tier.type === 'percent' ? 'Percent' : 'Rupees each'}</span>
            <input type="number" inputMode="decimal" min="1" step="1" value={tier.type === 'percent' ? tier.value || '' : rupeesIn(tier.value)}
              onChange={(e) => update(index, { value: tier.type === 'percent' ? Math.round(Number(e.target.value) || 0) : minorOf(e.target.value) })} /></label>
          {tiers.length > 1 && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange(tiers.filter((_, i) => i !== index))}>Remove step</button>
          )}
        </div>
      ))}
      {tiers.length < MAX_WHOLESALE_TIERS && (
        <button type="button" className="btn btn--ghost btn--sm"
          onClick={() => onChange([...tiers, { minQty: (tiers[tiers.length - 1]?.minQty ?? 5) * 2, type: 'percent', value: 15 }])}>
          {addLabel}
        </button>
      )}
    </div>
  );
}

/**
 * The seller's offer picker: add the offers that suit the item, set each one,
 * and see straight away if one cannot be priced. What is saved is exactly what
 * the buyer is shown.
 */
export function OfferEditor({ offers, onChange, priceMinor, shippingMinor, preOrder, onShowPreOrder }: {
  offers: ListingOffer[]; onChange: (next: ListingOffer[]) => void; priceMinor: number;
  /** The item's own shipping: 0 is free already, so free shipping cannot also be an offer. */
  shippingMinor?: number | null;
  /**
   * Whether the item is a pre-order. A group-buy reward only works on one, so
   * it is refused when this is false. Left out where it is not known yet (a template).
   */
  preOrder?: boolean;
  /** Takes the seller to the pre-order switch, when it is on the same form. */
  onShowPreOrder?: () => void;
}) {
  const shipsFree = shippingMinor === 0;
  const notPreOrder = preOrder === false;
  /** Said when an offer that a pre-order cannot carry was picked for one. */
  const [preOrderRefused, setPreOrderRefused] = useState(false);
  const hasWholesale = offers.some((offer) => offer.kind === 'wholesale');
  /** Said when a free-shipping offer was picked for an item that already ships free. */
  const [refused, setRefused] = useState(false);
  /** Said when a group-buy reward was picked for an item that is not a pre-order. */
  const [groupRefused, setGroupRefused] = useState(false);
  const preOrderOnly = (
    <p className="notice notice--warn" role="status">
      Group-buy rewards and prices that drop as it fills can only be used when listing a{' '}
      {onShowPreOrder
        ? <a href="#sell-preorder" onClick={(e) => { e.preventDefault(); onShowPreOrder(); }}>pre-order</a>
        : 'pre-order'}.
    </p>
  );
  const problem = (priceMinor > 0 ? cleanOffers(offers, priceMinor).error : cleanOffers(offers).error)
    ?? shippingOfferClash(offers, shippingMinor) ?? preOrderOfferClash(offers, preOrder === true);
  // One of each kind, except the two that are about different numbers of items.
  const available = OFFER_KINDS.filter((kind) =>
    kind === 'free_shipping' || kind === 'discount' || !offers.some((offer) => offer.kind === kind));
  return (
    <div className="offr-edit" data-offer-editor>
      {offers.map((offer, index) => (
        <div key={offer.id} className="offr-edit__card">
          <div className="offr-edit__head">
            <b>{OFFER_KIND_INFO[offer.kind].name}</b>
            <button type="button" className="btn btn--ghost btn--sm"
              onClick={() => onChange(offers.filter((_, i) => i !== index))}>Remove</button>
          </div>
          <OfferFields offer={offer} onChange={(next) => onChange(offers.map((entry, i) => (i === index ? next : entry)))} />
          <p className="offr-edit__preview">Buyers will see: <b>{offerSummary(offer)}</b></p>
          {shipsFree && givesFreeShipping(offer) && (
            <p className="notice notice--warn">{FREE_SHIPPING_TAKEN} Remove it, or choose &quot;Shipping extra&quot; above.</p>
          )}
          {notPreOrder && (offer.kind === 'group_fill' || offer.kind === 'fill_tiers') && preOrderOnly}
          {offer.kind === 'group_fill' && !offer.freeShipping && hasWholesale && (
            <p className="field__hint">{STACKS_ON_WHOLESALE}</p>
          )}
        </div>
      ))}
      {problem && problem !== FREE_SHIPPING_TAKEN && <p className="notice notice--error">{problem}</p>}
      {refused && shipsFree && <p className="notice notice--warn" role="status">{FREE_SHIPPING_TAKEN}</p>}
      {groupRefused && notPreOrder && !offers.some((offer) => offer.kind === 'group_fill') && preOrderOnly}
      {preOrderRefused && preOrder === true && <p className="notice notice--warn" role="status">{PRE_ORDER_REFUSES}</p>}
      {offers.length < MAX_OFFERS_PER_ITEM && available.length > 0 && (
        <label className="field">
          <span>Add an offer</span>
          <select value="" onChange={(e) => {
            if (!e.target.value) return;
            const picked = starterOffer(e.target.value as OfferKind, priceMinor);
            // A group-buy reward is paid when a pre-order fills: nothing to fill otherwise.
            if ((picked.kind === 'group_fill' || picked.kind === 'fill_tiers') && notPreOrder) { setGroupRefused(true); return; }
            setGroupRefused(false);
            // Bookings are one place each: a multi-item discount has nothing to count.
            if (preOrder === true && NOT_ON_PRE_ORDER.includes(picked.kind)) { setPreOrderRefused(true); return; }
            setPreOrderRefused(false);
            // A group buy on an item that already ships free rewards money off instead.
            const offer: ListingOffer = shipsFree && picked.kind === 'group_fill'
              ? { ...picked, freeShipping: false, discount: { type: 'percent', value: 5 } } : picked;
            // The item ships free already: say so rather than add an offer that gives nothing.
            if (shipsFree && givesFreeShipping(offer)) { setRefused(true); return; }
            setRefused(false);
            // Free shipping always first, as buyers will see it.
            onChange(givesFreeShipping(offer) ? [offer, ...offers] : [...offers, offer]);
          }}>
            <option value="">Choose an offer to add…</option>
            {available.map((kind) => <option key={kind} value={kind}>{OFFER_KIND_INFO[kind].name}</option>)}
          </select>
          <span className="field__hint">
            Buyers see these under Offers on the item. They get the best money-off, not every one added together - except a group-buy reward, which comes on top of a wholesale price.
          </span>
        </label>
      )}
    </div>
  );
}

/**
 * What an order costs, line by line: the seller's price for the goods, then
 * shipping, then what each offer took off. Shipping is never part of the
 * price above it, and an order with neither shipping nor an offer reads as a
 * single line, the way it always did.
 */
export function PriceBreakdown({ goodsMinor, shippingMinor = 0, discountMinor = 0, applied = [], rules = [], totalMinor, currency, prepaySavingMinor = 0, loyalty = [], onTerms, quantity = 1, ifFills = null, pieces = null }: {
  goodsMinor: number; shippingMinor?: number; discountMinor?: number; applied?: AppliedOffer[]; rules?: ListingOffer[];
  /** How many: the item line reads "₹1,000 × 2 = ₹2,000", and a money-off line the same way. */
  quantity?: number;
  /** Several items picked from one listing: each is listed with its own price in place of one item line. */
  pieces?: readonly { id: string; title: string; priceMinor: number }[] | null;
  /** A pre-order's saving still to come if it fills: what comes off, and the total then. */
  ifFills?: { savedMinor: number; totalMinor: number } | null;
  totalMinor: number; currency: string;
  /** Shown as a saving line when the buyer is paying everything. */
  prepaySavingMinor?: number;
  /** Loyalty money off, already inside the total. */
  loyalty?: { rewardId: string; label: string; valueMinor: number }[];
  /** Opens every offer's details and terms in one place, instead of the terms note. */
  onTerms?: () => void;
}) {
  const plain = shippingMinor === 0 && discountMinor === 0 && applied.length === 0 && rules.length === 0 && prepaySavingMinor === 0 && loyalty.length === 0 && !ifFills;
  const q = Math.max(1, quantity);
  const times = (minor: number) => (q > 1 && minor % q === 0 ? `${formatMoney(minor / q, currency)} × ${q} = ` : '');
  if (plain) return <div className="kv"><dt>{q > 1 ? `Item × ${q}` : 'Item'}</dt><dd>{times(totalMinor)}{formatMoney(totalMinor, currency)}</dd></div>;
  const shippingSaved = applied.filter((offer) => offer.savedMinor > 0 && shippingMinor === 0 && /shipping/i.test(offer.label));
  const listed = pieces && pieces.length > 1 && q === 1 ? pieces : null;
  return (
    <div className="offr-sum">
      {listed ? (
        <div className="offr-sum__items">
          <div className="offr-sum__row"><span>{listed.length} items</span><span>{formatMoney(goodsMinor, currency)}</span></div>
          {listed.map((piece) => (
            <div key={piece.id} className="offr-sum__row offr-sum__row--piece">
              <span>{piece.title}</span><span>{formatMoney(piece.priceMinor, currency)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="offr-sum__row"><span>{q > 1 ? `Items × ${q}` : 'Item'}</span><span>{times(goodsMinor)}{formatMoney(goodsMinor, currency)}</span></div>
      )}
      {/* An offer that made shipping free says so on its own line: no second "Shipping: Free" above it. */}
      {shippingSaved.length === 0 && (
        <div className="offr-sum__row">
          <span>Shipping</span>
          <span>{shippingMinor === 0 ? 'Free' : formatMoney(shippingMinor, currency)}</span>
        </div>
      )}
      {applied.map((offer) => (
        <div key={offer.offerId} className="offr-sum__row offr-sum__row--off">
          <span>{offer.label}</span>
          <span>{shippingSaved.includes(offer) ? 'Free' : `${times(offer.savedMinor)}−${formatMoney(offer.savedMinor, currency)}`}</span>
        </div>
      ))}
      {loyalty.map((row) => (
        <div key={row.rewardId} className="offr-sum__row offr-sum__row--off offr-sum__row--loyal">
          <span>★ {row.label}</span><span>−{formatMoney(row.valueMinor, currency)}</span>
        </div>
      ))}
      {prepaySavingMinor > 0 && (
        <div className="offr-sum__row offr-sum__row--off"><span>Pay-in-full offer</span><span>−{formatMoney(prepaySavingMinor, currency)}</span></div>
      )}
      <div className="offr-sum__row offr-sum__row--total"><span>Total</span><span>{formatMoney(totalMinor - prepaySavingMinor, currency)}</span></div>
      {ifFills && ifFills.savedMinor > 0 && (
        <div className="offr-sum__row offr-sum__row--fills">
          <span>If it fills: {times(ifFills.savedMinor)}−{formatMoney(ifFills.savedMinor, currency)}</span>
          <span>{formatMoney(ifFills.totalMinor - prepaySavingMinor, currency)}</span>
        </div>
      )}
      {onTerms ? null : <OfferTermsNote offers={rules} priceMinor={goodsMinor} currency={currency} />}
    </div>
  );
}
