import { MAX_SHIPPING_BANDS, shippingModeOf, type ShippingMode } from '@shared/shipping-bands';
import { confirmSentence } from './Ask';
import { useState, type FormEvent, type CSSProperties } from 'react';
import type { CreditRecord, Listing, Order, PreOrder } from '@shared/models';
import { clockEndsAt } from '@shared/preorder';
import { affiliateUnitMinor, linkDiscountMinor } from '@shared/affiliate';
import { DEAL_DEFAULT_HOURS, DEAL_HOUR_CHOICES, DEAL_MAX_HOURS } from '@shared/deals';
import { ETA_MAX_DAYS, etaLabel, etaProblem, type DeliveryEta } from '@shared/delivery-eta';
import {
  PAYMENT_KIND_LABELS, PAYMENT_METHOD_LABELS, REFUND_ORIGIN_LABELS, availabilityLabel, creditIsLive, creditLeft, expiresSoon, isExpired, isOffSale,
  advanceLabel, hasAdvance, isMultiple, methodOf, orderMoney, timeLeft,
} from '@shared/payments';
import { Link } from 'react-router-dom';
import { ApiRequestError, api, type NewPost, type PhotoDraft } from '../api';
import { formatDate, formatMoney } from '../format';
import { Modal } from './LotFields';
import { PhotoManager } from './PhotoManager';
import { ErrorNotice } from './ui';
import { LBox, OptionTiles, Switch, ToggleRow, daysUntil, isoInDays } from './ListingForm';
import { OfferCenter } from './OfferCenter';
import { givesFreeShipping, shippingOfferClash, type ListingOffer } from '@shared/offers';
import type { TemplateTerms } from '@shared/templates';
import { useToast } from './Feedback';
import { InfoTip } from './InfoTip';
import '../styles/Buy.css';
import type { DayRange } from '@shared/step-days';
import type { Sourcing } from '@shared/enums';
import { isPieceSold } from '@shared/pieces';
import { FIX_KIND_LABELS, fixOpen } from '@shared/listing-fix';
import { mixedFields, optionsOf } from '@shared/catalog';
import { PieceList, groupProblems, type DraftPiece, type MixedFact } from './PieceEditor';
import { CategoryFields } from './CategoryFields';
import { TagInput } from './PageFields';
import { visibleFields, type Attributes } from '@shared/catalog';
import { LOCK_AFTER_SALE_NOTE, hasBeenBought } from '@shared/listing-lock';

/**
 * The small, loud pieces the Buy, Sell and Purchases screens share: stock and
 * expiry chips, the money bar, the payment history and the item terms form.
 * One place so a "3 left" means the same thing on every screen.
 */

type Terms = Pick<Listing, 'quantityMode' | 'quantityAvailable' | 'expiresAt' | 'afterDeal'>;

/** "10 available" or "Multiple available". */
export function StockChip({ listing }: { listing: Pick<Listing, 'quantityMode' | 'quantityAvailable'> }) {
  return (
    <span className={`stockchip${isMultiple(listing) ? ' stockchip--multi' : ''}`}>
      {isMultiple(listing) ? '∞ ' : '📦 '}{availabilityLabel(listing)}
    </span>
  );
}

/**
 * Time left, hot when it is nearly up, and plainly Expired once it is. A
 * pre-order counts down to its booking cutoff when that comes first, and
 * reads Bookings closed after it, though the listing itself runs on.
 */
export function ExpiryChip({ listing, big = false }: { listing: Pick<Listing, 'expiresAt'> & { preOrder?: PreOrder | null }; big?: boolean }) {
  if (!listing.expiresAt) return null;
  const closed = !isExpired(listing) && isOffSale(listing);
  const expired = closed || isExpired(listing);
  const endsAt = clockEndsAt(listing);
  const until = endsAt !== null ? new Date(endsAt).toISOString() : listing.expiresAt;
  const soon = !expired && expiresSoon({ expiresAt: until });
  return (
    <span className={`expchip${expired ? ' expchip--gone' : soon ? ' expchip--soon' : ''}${big ? ' expchip--big' : ''}`}
      title={closed && listing.preOrder ? `Bookings closed ${formatDate(listing.preOrder.cutoffAt)}` : `Expires ${formatDate(until)}`}>
      {closed ? '⛔ Bookings closed' : expired ? '⛔ Expired' : `⏳ ${timeLeft(until)}`}
    </span>
  );
}

/** On a public card's picture: this first dropped in the shop's channel. Overlaid, so the card stays its size. */
export function DropTag({ on }: { on: boolean | undefined }) {
  return on ? <span className="droptag">⚡ Exclusive channel drop</span> : null;
}

/** The highlighted line under a card's picture: this can be booked with part of the price. */
export function AdvanceStrip({ percent, flatMinor }: { percent: number | null | undefined; flatMinor?: number | null }) {
  const label = advanceLabel({ advancePercent: percent, advanceFlatMinor: flatMinor });
  if (!label) return null;
  return <span className="advstrip">💸 Booking Amt · {label}</span>;
}

/** Total, paid, balance and credit: the four numbers that must never be ambiguous. */
export function MoneyBar({ totalMinor, paidMinor, outstandingMinor, creditMinor = 0, currency = 'INR' }: {
  totalMinor: number; paidMinor: number; outstandingMinor: number; creditMinor?: number; currency?: string;
}) {
  const percent = totalMinor > 0 ? Math.min(100, Math.round((paidMinor / totalMinor) * 100)) : 0;
  return (
    <div className="moneybar">
      <div className="moneybar__nums">
        <span><small>Total</small><b>{formatMoney(totalMinor, currency)}</b></span>
        <span className="moneybar__paid"><small>Paid</small><b>{formatMoney(paidMinor, currency)}</b></span>
        {outstandingMinor > 0 ? (
          <span className="moneybar__due"><small>Balance</small><b>{formatMoney(outstandingMinor, currency)}</b></span>
        ) : (
          <span className="moneybar__done"><small>Balance</small><b>Paid in full 🎉</b></span>
        )}
        {creditMinor > 0 && (
          <span className="moneybar__credit"><small>Extra / credit</small><b>{formatMoney(creditMinor, currency)}</b></span>
        )}
      </div>
      <div className="moneybar__track" aria-hidden="true">
        <span style={{ '--p': `${percent}%` } as CSSProperties} />
      </div>
    </div>
  );
}

/**
 * Every payment on an order as its own dated line, with the totals summed from
 * them. The seller gets the refund button for any extra that is still held.
 */
export function PaymentHistory({ order, side }: {
  order: Order; side: 'buyer' | 'seller' | null;
}) {
  const money = orderMoney(order);
  const records = order.payments ?? [];
  const open = (order.credits ?? []).filter(creditIsLive);

  return (
    <div className="card card--pad stack payhist">
      <div className="row row--between">
        <h3>💸 Payments</h3>
        {records.length > 0 && <span className="badge badge--aqua">{PAYMENT_METHOD_LABELS[methodOf(order)]}</span>}
      </div>
      <MoneyBar {...money} currency={order.currency} />
      {records.length === 0 ? (
        <p className="faint">No payments yet.</p>
      ) : (
        <ul className="payhist__list">
          {records.map((record) => (
            <li key={record.id} className={`payhist__row payhist__row--${record.kind}`}>
              <span className="payhist__icon" aria-hidden="true">
                {record.kind === 'refund' ? '↩️' : record.kind === 'credit' ? '💰' : '💳'}
              </span>
              <span className="payhist__what">
                <b>{PAYMENT_KIND_LABELS[record.kind]}</b>
                <small>{formatDate(record.at)}{record.batchTotalMinor && record.batchTotalMinor !== record.amountMinor
                  ? ` · part of ${formatMoney(record.batchTotalMinor, order.currency)}` : ''}</small>
              </span>
              <b className="payhist__amt">
                {record.kind === 'refund' ? '−' : '+'}{formatMoney(record.amountMinor, order.currency)}
              </b>
            </li>
          ))}
        </ul>
      )}
      {(order.credits ?? []).map((credit) => (
        <div key={credit.id}
          className={`creditline${credit.status === 'refunded' || credit.status === 'applied' ? ' is-done' : ''}`}>
          <span>
            ↩️ {REFUND_ORIGIN_LABELS[credit.origin ?? 'overpaid']}: <b>{formatMoney(credit.amountMinor, order.currency)}</b>
          </span>
          <span className="faint">{creditStory(credit, order.currency)}</span>
        </div>
      ))}
      {side === 'seller' && open.length > 0 && (
        <Link to="/shop?tab=refunds" className="btn">
          ↩️ Refund {formatMoney(money.creditMinor, order.currency)} in Refunds
        </Link>
      )}
    </div>
  );
}

/** Where one extra payment has got to, in a sentence either side can read. */
function creditStory(credit: CreditRecord, currency: string): string {
  const parts: string[] = [];
  if (credit.refundedMinor > 0 && credit.refundedAt) {
    parts.push(`${formatMoney(credit.refundedMinor, currency)} returned on ${formatDate(credit.refundedAt)}`);
  }
  for (const moved of credit.applications ?? []) {
    parts.push(`${formatMoney(moved.amountMinor, currency)} put towards ${moved.itemName}`);
  }
  if (credit.status === 'refund_pending' && credit.pendingRefund) {
    parts.push(`${formatMoney(credit.pendingRefund.amountMinor, currency)} refunded — waiting for the buyer to confirm`);
  } else if (credit.status === 'held') {
    parts.push(`${formatMoney(creditLeft(credit), currency)} kept as credit for future orders`);
  } else if (credit.status === 'open') {
    parts.push(`${formatMoney(creditLeft(credit), currency)} still to refund`);
  }
  return parts.join(' · ');
}

export interface TermsDraft {
  quantityMode: 'fixed' | 'multiple';
  quantity: string;
  /** A limited time deal ends `days` from when it is saved. */
  limited: boolean;
  days: string;
  /** The expiry it came with, kept as is unless the days are changed. */
  was: { at: string; days: string } | null;
  /** When the deal ends: the item comes off sale, or goes up to `thenPrice`. */
  then?: 'end' | 'price';
  /** In rupees: the price once the deal is over. */
  thenPrice?: string;
  advance: boolean;
  /** A share of the price, or a flat amount per item. */
  advanceMode: 'percent' | 'flat';
  advancePercent: string;
  /** In rupees, per item. */
  advanceFlat: string;
  /** Pay a commission to whoever brings the buyer through their own link. */
  affiliate: boolean;
  /** In rupees, per unit sold. */
  affiliateAmount: string;
  /** Give buyers who come through a link a discount, so the link is worth sending. */
  affiliateOff: boolean;
  /** In rupees, per unit. */
  affiliateOffAmount: string;
  /** Days from order to delivery, as typed: the quickest and the longest. */
  etaMin: string;
  etaMax: string;
  /** Shipping per item inside India: free, a fee, or nothing said. */
  shipping: 'unset' | 'free' | 'paid';
  /** In rupees, per item. */
  shippingFee: string;
  /** How a paid shipping charge counts the quantity: each piece, one charge, or a figure for 1, 2, 3+. */
  shippingMode: ShippingMode;
  /** In rupees: the whole parcel for 1, 2, ... pieces, the last covering that many and more. */
  shippingBands: string[];
  /** What the shop offers on the item, in the units the API takes. */
  offers: ListingOffer[];
  /**
   * Loyalty cards picked for an item not yet published: once it is, the item
   * is added to each of them. An item that already exists changes its cards
   * straight away instead.
   */
  loyaltyCardIds?: string[];
  /** A Spread the word drive set up for an item not yet published: posted, about it, once it is. */
  spreadLater?: NewPost | null;
}

export function termsDraft(listing?: Partial<Terms & Pick<Listing, 'advancePercent' | 'advanceFlatMinor' | 'affiliate' | 'priceMinor' | 'shippingMinor' | 'shippingBands' | 'offers' | 'deliveryEta'>>): TermsDraft {
  const commission = affiliateUnitMinor(listing?.affiliate, listing?.priceMinor ?? 0);
  const off = commission > 0 ? linkDiscountMinor(listing?.affiliate) : 0;
  return {
    quantityMode: listing?.quantityMode === 'multiple' ? 'multiple' : 'fixed',
    quantity: String(listing?.quantityAvailable ?? 1),
    limited: listing ? Boolean(listing.expiresAt || listing.afterDeal) : false,
    days: String(daysUntil(listing?.afterDeal?.at ?? listing?.expiresAt)),
    was: listing?.afterDeal ? { at: listing.afterDeal.at, days: String(daysUntil(listing.afterDeal.at)) }
      : listing?.expiresAt ? { at: listing.expiresAt, days: String(daysUntil(listing.expiresAt)) } : null,
    then: listing?.afterDeal ? 'price' : 'end',
    thenPrice: listing?.afterDeal ? String(listing.afterDeal.priceMinor / 100) : '',
    advance: hasAdvance(listing),
    advanceMode: listing?.advanceFlatMinor ? 'flat' : 'percent',
    advancePercent: String(listing?.advancePercent ?? 20),
    advanceFlat: listing?.advanceFlatMinor ? String(listing.advanceFlatMinor / 100) : '',
    affiliate: commission > 0,
    affiliateAmount: commission > 0 ? String(commission / 100) : '50',
    affiliateOff: off > 0,
    affiliateOffAmount: off > 0 ? String(off / 100) : '50',
    etaMin: listing?.deliveryEta ? String(listing.deliveryEta.minDays) : '',
    etaMax: listing?.deliveryEta ? String(listing.deliveryEta.maxDays) : '',
    shipping: listing?.shippingMinor == null ? 'unset' : listing.shippingMinor === 0 ? 'free' : 'paid',
    shippingFee: listing?.shippingMinor ? String(listing.shippingMinor / 100) : '',
    shippingMode: shippingModeOf(listing?.shippingBands),
    shippingBands: listing?.shippingBands?.length && listing.shippingBands.length > 1
      ? listing.shippingBands.map((band) => String(band / 100))
      : bandStarter(listing?.shippingMinor),
    offers: listing?.offers ?? [],
  };
}

/** Three steps to start from: 1, 2, 3 or more - from a per-piece fee where there is one. */
function bandStarter(perPieceMinor: number | null | undefined): string[] {
  const one = perPieceMinor ? perPieceMinor / 100 : 0;
  return one ? [String(one), String(Math.round(one * 1.5)), String(Math.round(one * 2))] : ['', '', ''];
}

/** Shipping by quantity as the API takes it: null for per piece (or free, or nothing said). */
export function shippingBandsOf(draft: Pick<TermsDraft, 'shipping' | 'shippingFee' | 'shippingMode' | 'shippingBands'>): number[] | null {
  if (draft.shipping !== 'paid') return null;
  if (draft.shippingMode === 'flat') return [Math.max(0, Math.round((Number(draft.shippingFee) || 0) * 100))];
  if (draft.shippingMode === 'by_quantity') {
    const bands = draft.shippingBands.map((band) => Math.max(0, Math.round((Number(band) || 0) * 100)));
    return bands.length > 0 ? bands : null;
  }
  return null;
}

/** The shipping and offers of a draft, as the API takes them. */
export function shippingMinorOf(draft: Pick<TermsDraft, 'shipping' | 'shippingFee'> & Partial<Pick<TermsDraft, 'shippingMode' | 'shippingBands'>>): number | null {
  if (draft.shipping === 'unset') return null;
  if (draft.shipping === 'free') return 0;
  // By quantity: what one piece costs to ship is the first step.
  if (draft.shippingMode === 'by_quantity' && draft.shippingBands?.length) return Math.max(0, Math.round((Number(draft.shippingBands[0]) || 0) * 100));
  return Math.max(0, Math.round((Number(draft.shippingFee) || 0) * 100));
}

/** Everything a template holds about terms, from the form as it stands. */
export function termsToTemplate(draft: TermsDraft): TemplateTerms {
  const body = termsBody(draft);
  return {
    quantityMode: draft.quantityMode,
    quantity: Math.max(1, Number(draft.quantity) || 1),
    advancePercent: body.advancePercent,
    advanceFlatMinor: body.advanceFlatMinor,
    limitedDays: draft.limited ? Math.max(1, Number(draft.days) || 7) : null,
    allowMultiple: false,
    shippingMinor: shippingMinorOf(draft),
    offers: draft.offers,
    affiliateMinor: body.affiliateMinor,
    affiliateOffMinor: body.affiliateOffMinor,
    deliveryEta: body.deliveryEta,
  };
}

/** A form filled from a template's terms, leaving what the template does not say. */
export function termsFromTemplate(draft: TermsDraft, terms: TemplateTerms | null | undefined): TermsDraft {
  if (!terms) return draft;
  return {
    ...draft,
    quantityMode: terms.quantityMode,
    quantity: String(terms.quantity),
    advance: terms.advancePercent != null || Boolean(terms.advanceFlatMinor),
    advanceMode: terms.advanceFlatMinor ? 'flat' : 'percent',
    advancePercent: String(terms.advancePercent ?? 20),
    advanceFlat: terms.advanceFlatMinor ? String(terms.advanceFlatMinor / 100) : draft.advanceFlat,
    limited: terms.limitedDays != null,
    days: String(terms.limitedDays ?? 7),
    was: null,
    shipping: terms.shippingMinor == null ? 'unset' : terms.shippingMinor === 0 ? 'free' : 'paid',
    shippingFee: terms.shippingMinor ? String(terms.shippingMinor / 100) : '',
    shippingMode: 'per_item',
    offers: terms.offers ?? [],
    affiliate: terms.affiliateMinor != null,
    affiliateAmount: terms.affiliateMinor != null ? String(terms.affiliateMinor / 100) : draft.affiliateAmount,
    affiliateOff: terms.affiliateOffMinor != null,
    affiliateOffAmount: terms.affiliateOffMinor != null ? String(terms.affiliateOffMinor / 100) : draft.affiliateOffAmount,
    // A template that says how long its items take says it for this one; one that does not leaves what was typed.
    ...(terms.deliveryEta ? { etaMin: String(terms.deliveryEta.minDays), etaMax: String(terms.deliveryEta.maxDays) } : {}),
  };
}

/** The delivery time as typed, as the API takes it; null when either box is empty. */
export function etaOf(draft: Pick<TermsDraft, 'etaMin' | 'etaMax'>): DeliveryEta | null {
  if (!draft.etaMin.trim() || !draft.etaMax.trim()) return null;
  return { minDays: Number(draft.etaMin), maxDays: Number(draft.etaMax) };
}

/** What stops these terms being saved, said to the seller; null when nothing does. */
export function termsProblem(draft: TermsDraft, priceMinor?: number): string | null {
  return etaProblem(etaOf(draft)) ?? thenPriceProblem(draft, priceMinor);
}

/** What is wrong with the price a deal goes up to, or null. */
export function thenPriceProblem(draft: TermsDraft, priceMinor?: number): string | null {
  if (!draft.limited || draft.then !== 'price') return null;
  const then = Math.round((Number(draft.thenPrice) || 0) * 100);
  if (then <= 0) return 'Say the price after the deal.';
  if (priceMinor && then <= priceMinor) return 'The price after the deal has to be higher than the deal price.';
  return null;
}

/** When the deal ends: the time it came with, unless the days were changed. */
function dealEndOf(draft: TermsDraft): string {
  return draft.was && draft.was.days === draft.days ? draft.was.at : isoInDays(draft.days);
}

/** The draft as the API takes it. */
export function termsBody(draft: TermsDraft) {
  return {
    quantityMode: draft.quantityMode,
    quantityAvailable: Math.max(draft.quantityMode === 'multiple' ? 1 : 0, Number(draft.quantity) || 0),
    expiresAt: !draft.limited || draft.then === 'price' ? null : dealEndOf(draft),
    afterDeal: draft.limited && draft.then === 'price'
      ? { at: dealEndOf(draft), priceMinor: Math.round((Number(draft.thenPrice) || 0) * 100) } : null,
    advancePercent: draft.advance && draft.advanceMode === 'percent' ? Math.min(99, Math.max(1, Number(draft.advancePercent) || 20)) : null,
    advanceFlatMinor: draft.advance && draft.advanceMode === 'flat' ? Math.max(100, Math.round((Number(draft.advanceFlat) || 0) * 100)) : null,
    affiliateMinor: draft.affiliate ? Math.max(100, Math.round((Number(draft.affiliateAmount) || 0) * 100)) : null,
    affiliateOffMinor: draft.affiliate && draft.affiliateOff
      ? Math.max(100, Math.round((Number(draft.affiliateOffAmount) || 0) * 100)) : null,
    deliveryEta: etaOf(draft),
    shippingMinor: shippingMinorOf(draft),
    shippingBands: shippingBandsOf(draft),
    offers: draft.offers,
  };
}

/**
 * Stock, advance and expiry - on every listing form, in the same boxes.
 *
 * A pre-order passes `preOrder`: it has no fixed stock and its bookings-close
 * date is its expiry, so both questions step aside rather than being asked
 * twice.
 */
export function TermsFields({ value, onChange, preOrder = false, onShowPreOrder, publicLater = false, privateDeal = false, priceMinor, forTemplate = false, withEta = true, withStock = true, listingId, cardsAfterPublish = false, itemTitle }: {
  value: TermsDraft;
  /** The item's title as typed, so Spread the word can name it. */
  itemTitle?: string;
  /** A new item: loyalty cards picked for it are joined once it is published. */
  cardsAfterPublish?: boolean;
  /** The item being edited, once it exists: a Spread the word or loyalty card may cover just it. */
  listingId?: string;
  /** Takes the seller to the pre-order switch, when the form has one. */
  onShowPreOrder?: () => void;
  /** Ask how many there are here; off where the form asks it beside the price. */
  withStock?: boolean;
  /** Ask the delivery time here too; off where the form asks it on its own, outside a fold. */
  withEta?: boolean;
  onChange: (next: TermsDraft) => void;
  preOrder?: boolean;
  /** The price as typed, so the link discount can say what the shop is left with. */
  priceMinor?: number;
  /** A power sale item: the deal clock starts when it goes public, after the member price. */
  publicLater?: boolean;
  /** A private deal: no commission to offer, and its own clock in hours instead of days. */
  privateDeal?: boolean;
  /** A template fills what is the same every time, so it never asks how many there are. */
  forTemplate?: boolean;
}) {
  const set = (patch: Partial<TermsDraft>) => onChange({ ...value, ...patch });
  return (
    <>
      {withEta && <EtaFields value={value} onChange={onChange} optional={forTemplate} />}

      <LBox icon={withStock ? '📦' : '💳'} title={withStock ? 'Stock & payment' : 'Payment'}>
        {!preOrder && !forTemplate && withStock && (
          <>
            <OptionTiles label="Quantity" value={value.quantityMode} onChange={(quantityMode) => set({ quantityMode })}
              options={[
                { id: 'fixed', icon: '🔢', title: 'Set number' },
                { id: 'multiple', icon: '∞', title: 'Multiple', note: 'No fixed count' },
              ]} />
            {value.quantityMode === 'fixed' && (
              <label className="field">
                <span>How many</span>
                <input type="number" inputMode="decimal" min="0" step="1" value={value.quantity}
                  onChange={(e) => set({ quantity: e.target.value })} />
              </label>
            )}
          </>
        )}
        <ToggleRow icon="💳" title="Accept an advance" hint="Buyers pay part now, the rest later."
          checked={value.advance} onChange={(advance) => set({ advance })} />
        {value.advance && (
          <div className="advpick">
            <div className="advpick__modes" role="radiogroup" aria-label="How the advance is set">
              <button type="button" role="radio" aria-checked={value.advanceMode === 'percent'}
                className={`advpick__mode${value.advanceMode === 'percent' ? ' is-on' : ''}`}
                onClick={() => set({ advanceMode: 'percent' })}>% of the price</button>
              <button type="button" role="radio" aria-checked={value.advanceMode === 'flat'}
                className={`advpick__mode${value.advanceMode === 'flat' ? ' is-on' : ''}`}
                onClick={() => set({ advanceMode: 'flat' })}>Flat amount</button>
            </div>
            {value.advanceMode === 'percent' ? (
              <label className="field">
                <span>Advance (% of the price)</span>
                <input type="number" inputMode="decimal" min="1" max="99" value={value.advancePercent}
                  onChange={(e) => set({ advancePercent: e.target.value })} />
              </label>
            ) : (
              <label className="field">
                <span>Advance (₹ per item)</span>
                <input type="number" inputMode="decimal" min="1" step="1" placeholder="500" value={value.advanceFlat}
                  onChange={(e) => set({ advanceFlat: e.target.value })} />
                {priceMinor ? (
                  Math.round((Number(value.advanceFlat) || 0) * 100) >= priceMinor
                    ? <small className="advpick__err">Keep it below the price, or buyers just pay in full.</small>
                    : <small className="faint">Buyers pay this per item now, the rest later.</small>
                ) : null}
              </label>
            )}
          </div>
        )}
      </LBox>

      <LBox icon="🚚" title="Shipping"
        hint={value.shipping === 'unset' ? (forTemplate
            ? 'Not picked: each item says its own. An item left unpicked charges buyers no shipping.'
            : 'Not picked yet, so buyers pay no shipping on this item - the same as free shipping. Pick one so it is clear.')
          : value.shipping === 'free' ? 'Free shipping.'
          : value.shippingMode === 'flat' ? `One charge of ₹${value.shippingFee || '—'}, however many they buy.`
          : value.shippingMode === 'by_quantity' ? `By quantity: ${value.shippingBands.map((band, i) => `${i + 1}${i === value.shippingBands.length - 1 ? '+' : ''} → ₹${band || '—'}`).join(' · ')}.`
          : `Shipping ₹${value.shippingFee || '—'} per item, shown beside the price - never added to it.`}>
        <OptionTiles label="Shipping inside India" value={value.shipping} onChange={(shipping) => set({ shipping })}
          options={[
            { id: 'free', icon: '🎁', title: 'Free shipping' },
            { id: 'paid', icon: '📮', title: 'Shipping extra', note: 'You choose how' },
          ]} />
        {value.shipping === 'paid' && (
          <>
            <OptionTiles label="When someone buys more than one" value={value.shippingMode} onChange={(shippingMode) => set({ shippingMode })}
              options={[
                { id: 'per_item', icon: '✖️', title: 'Charge for each', note: 'Same per piece' },
                { id: 'flat', icon: '📦', title: 'One charge', note: 'Any quantity' },
                { id: 'by_quantity', icon: '🪜', title: 'By quantity', note: '1, 2, 3 or more' },
              ]} />
            {value.shippingMode !== 'by_quantity' ? (
              <label className="field">
                <span>{value.shippingMode === 'flat' ? 'Shipping for the whole order (₹)' : 'Shipping per piece (₹)'}</span>
                <input type="number" inputMode="decimal" min="1" step="1" value={value.shippingFee} onChange={(e) => set({ shippingFee: e.target.value })} />
                <span className="field__hint">
                  {value.shippingMode === 'flat'
                    ? 'The same whether they buy 1 or 10.'
                    : 'Charged on each piece: 2 pieces cost twice this. An offer under Offers & rewards can make it free when buyers take more.'}
                </span>
              </label>
            ) : (
              <div className="shipbands">
                {value.shippingBands.map((band, index) => (
                  <label key={index} className="field shipbands__step">
                    <span>{index + 1}{index === value.shippingBands.length - 1 ? ' or more' : index === 0 ? ' piece' : ' pieces'} (₹ total)</span>
                    <input type="number" inputMode="decimal" min="0" step="1" value={band}
                      onChange={(e) => set({ shippingBands: value.shippingBands.map((entry, i) => (i === index ? e.target.value : entry)) })} />
                  </label>
                ))}
                <span className="row" style={{ gap: 8 }}>
                  {value.shippingBands.length < MAX_SHIPPING_BANDS && (
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => set({ shippingBands: [...value.shippingBands, value.shippingBands[value.shippingBands.length - 1] ?? ''] })}>Add a step</button>
                  )}
                  {value.shippingBands.length > 2 && (
                    <button type="button" className="btn btn--quiet btn--sm" onClick={() => set({ shippingBands: value.shippingBands.slice(0, -1) })}>Remove last</button>
                  )}
                </span>
                <span className="field__hint">The total shipping for the whole parcel. The last step covers that many and more.</span>
              </div>
            )}
          </>
        )}
        {/* Free shipping on the item and a free-shipping offer: the offer gives nothing, and it will not save. */}
        {shippingOfferClash(value.offers, shippingMinorOf(value)) && (
          <div className="notice notice--error shipclash" role="alert">
            <span>Free shipping is on, and an offer also gives free shipping - it can&apos;t be saved like this.</span>
            <span className="shipclash__fixes">
              <button type="button" className="btn btn--sm" onClick={() => set({ offers: value.offers.filter((offer) => !givesFreeShipping(offer)) })}>
                Remove the offer
              </button>
              <button type="button" className="btn btn--sm btn--quiet" onClick={() => set({ shipping: 'paid' })}>Charge shipping</button>
            </span>
          </div>
        )}
      </LBox>

      {/* Offers, affiliate commission, Spread the word and loyalty, added up in one popup.
          A power sale item or a private deal pays no commission: the sale sets its own terms. */}
      <OfferCenter value={value} onChange={onChange} priceMinor={priceMinor} shippingMinor={shippingMinorOf(value)}
        preOrder={forTemplate ? undefined : preOrder} onShowPreOrder={onShowPreOrder} noAffiliate={publicLater || privateDeal}
        forTemplate={forTemplate} listingId={listingId} cardsAfterPublish={cardsAfterPublish} itemTitle={itemTitle} />

      {!preOrder && !privateDeal && (
        <LBox icon="⏳" title="Limited time deal" hint={publicLater
            ? `For the public listing: starts when the member price ends${value.limited ? `, lasts ${value.days || '—'} days` : ''}.`
            : !value.limited ? 'Off: stays up until you take it down.'
              : value.then === 'price' && !publicLater
                ? `Deal price for ${value.days || '—'} days, then ${value.thenPrice ? `₹${Number(value.thenPrice).toLocaleString('en-IN')}` : 'the full price'}.`
                : `Comes off sale in ${value.days || '—'} days.`}
          right={<Switch checked={value.limited} onChange={(limited) => set({ limited })} label="Limited time deal" />}>
          {value.limited && (
            <label className="field">
              <span>Ends in (days)</span>
              <input type="number" inputMode="decimal" min="1" max="365" value={value.days} onChange={(e) => set({ days: e.target.value })} />
            </label>
          )}
          {/* What the deal ends in. Not for a power sale item, whose public price is the sale's own. */}
          {value.limited && !publicLater && (
            <>
              <OptionTiles label="When the deal ends" value={value.then ?? 'end'} onChange={(then) => set({ then })}
                options={[
                  { id: 'end', icon: '⏹️', title: 'Take it off sale', note: 'The item expires' },
                  { id: 'price', icon: '📈', title: 'Back to full price', note: 'Stays up at a higher price' },
                ]} />
              {value.then === 'price' && (
                <label className="field">
                  <span>Price after the deal (₹)</span>
                  <input type="number" inputMode="decimal" min="1" step="1" value={value.thenPrice ?? ''} placeholder={priceMinor ? String(Math.round(priceMinor * 1.2 / 100)) : '1800'}
                    aria-invalid={thenPriceProblem(value, priceMinor) && value.thenPrice ? true : undefined}
                    onChange={(e) => set({ thenPrice: e.target.value })} />
                  <span className="field__hint">
                    Buyers see the deal price{priceMinor ? ` (₹${(priceMinor / 100).toLocaleString('en-IN')})` : ''} with a countdown, then it goes up on its own.
                  </span>
                  {value.thenPrice && thenPriceProblem(value, priceMinor) && (
                    <span className="notice notice--error" role="alert">{thenPriceProblem(value, priceMinor)}</span>
                  )}
                </label>
              )}
            </>
          )}
        </LBox>
      )}
    </>
  );
}

/**
 * Days from order to delivery - asked on every listing, never folded away:
 * it is the first thing a buyer asks, and the shop's on-time rate is
 * measured against it.
 */
/** The example each field shows while empty: a shop's own shelf ships in days, an import in weeks. */
const ETA_EXAMPLE: Record<Sourcing, { min: string; max: string }> = {
  in_hand: { min: '3', max: '5' },
  import: { min: '41', max: '48' },
};

export function EtaFields({ value, onChange, optional = false, suggest = null, sourcing = 'import', inPreOrder = false }: {
  value: TermsDraft;
  onChange: (next: TermsDraft) => void;
  /** A quick fill may leave it for each item to say. */
  optional?: boolean;
  /**
   * What the system would say, from how long this shop's orders really took
   * to arrive (leaving out the odd delay) - or the market's where it has none.
   */
  suggest?: Pick<DayRange, 'low' | 'high' | 'source'> | null;
  /** How the item is sourced, for the example in the empty fields. */
  sourcing?: Sourcing;
  /** Drawn inside the pre-order box rather than as a box of its own. */
  inPreOrder?: boolean;
}) {
  const set = (patch: Partial<TermsDraft>) => onChange({ ...value, ...patch });
  const suggested = suggest && !(Number(value.etaMin) === suggest.low && Number(value.etaMax) === suggest.high) ? suggest : null;
  const etaIssue = value.etaMin || value.etaMax ? etaProblem(etaOf(value)) : null;
  const hint = etaOf(value) && !etaIssue
    ? <>Buyers see &ldquo;Arrives in {etaLabel(etaOf(value))}&rdquo;. <DeliveryInfo /></>
    : optional ? 'Optional here: left blank, each item says its own. Days from order to the buyer having it.'
      : <>Required. Days from order to the buyer having it. <DeliveryInfo /></>;
  const fields = (
    <>
      <div className="etafields">
        <label className="field">
          <span>Quickest (days)</span>
          <input type="number" inputMode="numeric" min="1" max={ETA_MAX_DAYS} step="1" placeholder={ETA_EXAMPLE[sourcing].min}
            value={value.etaMin} required={!optional} aria-required={!optional}
            onChange={(e) => set({ etaMin: e.target.value, ...(value.etaMax === '' || Number(value.etaMax) < Number(e.target.value) ? { etaMax: e.target.value } : {}) })} />
        </label>
        <span className="etafields__to" aria-hidden="true">to</span>
        <label className="field">
          <span>Longest (days)</span>
          <input type="number" inputMode="numeric" min={value.etaMin || 1} max={ETA_MAX_DAYS} step="1" placeholder={ETA_EXAMPLE[sourcing].max}
            value={value.etaMax} required={!optional} aria-required={!optional}
            onChange={(e) => set({ etaMax: e.target.value })} />
        </label>
      </div>
      {suggested && (
        <span className={`etasuggest${suggested.source === 'market' ? ' etasuggest--market' : ''}`}>
          <span className="etasuggest__text">
            <span aria-hidden="true">💡</span> Suggested: <b>{suggested.low}–{suggested.high} days</b>
            <span className="etasuggest__src">{suggested.source === 'market' ? 'Market trend' : 'From your past orders'}</span>
          </span>
          <button type="button" className="btn btn--sm btn--ghost"
            onClick={() => set({ etaMin: String(suggested.low), etaMax: String(suggested.high) })}>Use</button>
        </span>
      )}
      {etaIssue && <span className="notice notice--error">{etaIssue}</span>}
    </>
  );
  // Inside the pre-order box: one row; what the numbers mean is behind the ⓘ.
  if (inPreOrder) {
    return (
      <div className="pob__row">
        <span className="pob__label">Delivery <DeliveryInfo preOrder /></span>
        <div className="pob__ctl">
          <span className="pob__inline">
            <input className="pob__num" type="number" inputMode="numeric" min="1" max={ETA_MAX_DAYS} step="1" aria-label="Quickest (days)"
              placeholder={ETA_EXAMPLE[sourcing].min} value={value.etaMin} required aria-required
              onChange={(e) => set({ etaMin: e.target.value, ...(value.etaMax === '' || Number(value.etaMax) < Number(e.target.value) ? { etaMax: e.target.value } : {}) })} />
            <span className="pob__dim">–</span>
            <input className="pob__num" type="number" inputMode="numeric" min={value.etaMin || 1} max={ETA_MAX_DAYS} step="1" aria-label="Longest (days)"
              placeholder={ETA_EXAMPLE[sourcing].max} value={value.etaMax} required aria-required
              onChange={(e) => set({ etaMax: e.target.value })} />
            <span className="pob__dim">days</span>
          </span>
          {suggested && (
            <button type="button" className="pob__chip"
              title={suggested.source === 'market' ? 'Market trend' : 'From your past orders'}
              onClick={() => set({ etaMin: String(suggested.low), etaMax: String(suggested.high) })}>
              💡 Use {suggested.low}–{suggested.high} days · {suggested.source === 'market' ? 'market trend' : 'your past orders'}
            </button>
          )}
          {etaIssue && <span className="pob__error">{etaIssue}</span>}
        </div>
      </div>
    );
  }
  return <LBox icon="🚚" title="Delivery time" hint={hint}>{fields}</LBox>;
}

/**
 * What the delivery days mean, in plain words, behind a small ⓘ: when the
 * counting starts, and what happens if a parcel is later than the longest day.
 */
function DeliveryInfo({ preOrder = false }: { preOrder?: boolean }) {
  return (
    <InfoTip label="How delivery time works">
      <p><b>How many days until the buyer has it in hand.</b></p>
      {preOrder ? (
        <ul>
          <li>Not out yet? The days start <b>after the release month</b>.</li>
          <li>Already released? The days start <b>the day they book</b>.</li>
        </ul>
      ) : <p>The days start the day they order.</p>}
      <p>If it arrives <b>after the longest day</b>, it counts as late. Too many late parcels lower your shop&rsquo;s on-time score, which buyers can see.</p>
    </InfoTip>
  );
}

/**
 * How long a private deal stays open: a row of hour choices, two hours unless
 * the shop picks another, never more than a day.
 *
 * `hours` null means leave the clock as it is - only an edit has one already.
 */
export function DealClock({ hours, onChange, endsAt = null }: {
  hours: number | null;
  onChange: (hours: number) => void;
  /** The clock the deal already has, when editing one. */
  endsAt?: string | null;
}) {
  const ending = hours != null ? new Date(Date.now() + hours * 3_600_000).toISOString() : endsAt;
  const past = Boolean(ending && Date.parse(ending) <= Date.now());
  return (
    <LBox icon="⏱️" title="Deal clock"
      hint={ending && !past
        ? `Open until ${formatClock(ending)}. After that the buyer can no longer buy it.`
        : 'Ran out. Pick a new clock to open it again.'}>
      <div className="dealclock" role="radiogroup" aria-label="How long the deal is open">
        {DEAL_HOUR_CHOICES.map((choice) => (
          <button key={choice} type="button" role="radio" aria-checked={hours === choice}
            className={`dealclock__pick${hours === choice ? ' is-on' : ''}`} onClick={() => onChange(choice)}>
            {choice < 1 ? `${choice * 60}m` : `${choice}h`}
          </button>
        ))}
      </div>
      <span className="lbox__hint">Up to {DEAL_MAX_HOURS} hours. Commission links never apply to a private deal.</span>
    </LBox>
  );
}

/** "6:40 pm", or "tomorrow 9:10 am" past midnight. */
export function formatClock(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return at.toDateString() === new Date().toDateString() ? time : `tomorrow ${time}`;
}

/**
 * Edit an item, or bring an expired one back.
 *
 * "Make available again" is the same edit with the expiry cleared or pushed
 * out, so it is offered here rather than as a second screen.
 */
export function EditListingDialog({ listing, onClose, onSaved }: {
  listing: Listing; onClose: () => void; onSaved: (listing: Listing | null) => void;
}) {
  const [title, setTitle] = useState(listing.title);
  const [description, setDescription] = useState(listing.description ?? '');
  const [attributes, setAttributes] = useState<Attributes>(() => ({ ...(listing.attributes ?? {}) }));
  const [tags, setTags] = useState<string[]>(listing.tags ?? []);
  // Bought once, it stays the item that was bought: the answers already given are fixed, photos can't go.
  const bought = hasBeenBought(listing);
  const fixed = bought ? Object.keys(listing.attributes ?? {}) : [];
  const several = Boolean(listing.pieces?.length || listing.bundle);
  const [price, setPrice] = useState(String(listing.priceMinor / 100));
  const [terms, setTerms] = useState(() => {
    const draft = termsDraft({ ...listing, expiresAt: isExpired(listing) ? null : listing.expiresAt });
    // A published item with no shipping picked charges buyers none: that is free shipping, so it shows picked.
    return draft.shipping === 'unset' ? { ...draft, shipping: 'free' as const } : draft;
  });
  const [photos, setPhotos] = useState<PhotoDraft[]>(() => listing.photos.map((photo) => ({
    blobName: photo.blobName ?? '', url: photo.url ?? '', isPrimary: photo.isPrimary,
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const expired = isExpired(listing);
  /* Several things from one photo: each piece sold individually, or what a
     set holds. Edited here like in the sell form; sold pieces stay as they sold. */
  const fix = fixOpen(listing) ? listing.fixRequest! : null;
  /* Sent back by Figmark to mark the items in its photo: a 1-item listing
     becomes one sold individually or as a set, starting from what the scan found. */
  const converting = fix?.kind === 'items' && !listing.pieces?.length && !listing.bundle;
  const [convertMode, setConvertMode] = useState<'each' | 'set'>('each');
  const pieceMode: 'each' | 'set' | null = listing.pieces?.length ? 'each' : listing.setItems?.length ? 'set' : converting ? convertMode : null;
  const [items, setItems] = useState<DraftPiece[]>(() => (converting
    ? (listing.foundBoxes ?? []).map((box, index) => ({ key: `found${index}`, title: '', price: '', boxes: [box] }))
    : (listing.pieces?.length ? listing.pieces : listing.setItems ?? []).map((piece) => ({
      key: piece.id, id: piece.id, title: piece.title, price: String(piece.priceMinor / 100), boxes: piece.boxes, sold: isPieceSold(piece),
      condition: piece.condition, authenticity: piece.authenticity,
    }))));
  // Condition or original-or-copy answered "Mixed": each item keeps its own, changeable here.
  const mixed: MixedFact[] = mixedFields(listing.category, listing.attributes ?? {}).map((field) => ({
    key: field.key as MixedFact['key'], label: field.label, options: optionsOf(field, listing.attributes ?? {}),
  }));
  const pieceFacts = (piece: DraftPiece) => ({
    ...(piece.condition ? { condition: piece.condition } : {}), ...(piece.authenticity ? { authenticity: piece.authenticity } : {}),
  });
  const leadUrl = (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.url ?? null;
  const privateDeal = Boolean(listing.privateFor);
  /** A private deal's new clock; null keeps the one it has, unless that ran out. */
  const [dealHours, setDealHours] = useState<number | null>(privateDeal && expired ? DEAL_DEFAULT_HOURS : null);

  async function run(fn: () => Promise<Listing | null>, done: string) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await fn());
      toast(done);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    // The free-shipping clash too: said here, before the server refuses it.
    const problem = termsProblem(terms, Math.round(Number(price) * 100)) ?? shippingOfferClash(terms.offers, shippingMinorOf(terms));
    if (problem) { setError(problem); return; }
    if (pieceMode) {
      const issue = groupProblems({ mode: pieceMode === 'each' ? 'pieces' : 'lot', pieces: items, setPrice: price, confirmed: true, photoUrl: null, reading: false, found: 0 });
      if (issue.length) { setError(`Still needs ${issue.join(', ')}.`); return; }
    }
    void run(async () => (await api.editListing(listing.id, {
      title: title.trim(), description: description.trim(), tags,
      // Only when the category asks anything; an older listing with no answers keeps none.
      ...(visibleFields(listing.category, attributes).length > 0 ? { attributes } : {}),
      ...(pieceMode === 'each' ? {} : { priceMinor: Math.round(Number(price) * 100) }), photos, ...termsBody(terms),
      ...(pieceMode === 'each' ? { pieces: items.map((piece) => ({ ...(piece.id ? { id: piece.id } : {}), title: piece.title.trim(), priceMinor: Math.round(Number(piece.price) * 100), boxes: piece.boxes, ...pieceFacts(piece) })) } : {}),
      ...(pieceMode === 'set' ? { setItems: items.map((piece) => ({ title: piece.title.trim(), boxes: piece.boxes, ...pieceFacts(piece) })) } : {}),
      // Sales made while this was open have already taken their units; only the change here is applied.
      quantityWas: listing.quantityAvailable,
      // A deal keeps its clock unless a new one was picked.
      ...(privateDeal ? {
        affiliateMinor: null, affiliateOffMinor: null,
        expiresAt: dealHours != null ? new Date(Date.now() + dealHours * 3_600_000).toISOString() : listing.expiresAt ?? null,
      } : {}),
    })).listing, expired ? 'Back on sale ✨' : 'Saved.');
  }

  return (
    <Modal title={expired ? 'Expired item' : 'Edit item'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        {fix && (
          <div className="notice notice--warn">
            <b>Figmark asked you to fix this: {FIX_KIND_LABELS[fix.kind].toLowerCase()}.</b>
            <p style={{ margin: '4px 0 0' }}>“{fix.note}”</p>
            {fix.pausedFrom && <p style={{ margin: '4px 0 0' }}>It is off sale until you save the fix.</p>}
          </div>
        )}
        {expired && (
          <p className="notice notice--warn">
            {privateDeal
              ? 'This deal ran out, so the buyer cannot buy it. Pick a new clock to open it again.'
              : 'This expired, so buyers cannot purchase it. Clear the expiry or set a new one to put it back on sale.'}
          </p>
        )}
        {bought && <p className="notice notice--warn editlock">🔒 {LOCK_AFTER_SALE_NOTE}</p>}
        <LBox icon="🏷️" title="The item">
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required />
            {bought && <span className="field__hint">Fix a typo or add a detail - it can&apos;t become a different item.</span>}
          </label>
          <label className="field">
            <span>Description</span>
            <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="What it is, what's in the box, any marks or wear." />
          </label>
          {pieceMode !== 'each' && (
            <label className="field">
              <span>{pieceMode === 'set' ? 'Price for the whole set (₹)' : 'Price (₹)'}</span>
              <input type="number" inputMode="decimal" min="1" value={price} onChange={(e) => setPrice(e.target.value)} required />
            </label>
          )}
          <PhotoManager photos={photos} onChange={setPhotos} keep={bought ? listing.photos.map((photo) => photo.url ?? '') : []} />
        </LBox>
        {/* Condition, original or copy, and the rest of what the category asks. Once
            bought, the answers already given are shown, fixed; blanks can be filled. */}
        {visibleFields(listing.category, attributes).length > 0 && (
          <LBox icon="📋" title="Condition & details" hint={bought ? 'Already answered when it sold - these stay as they are.' : undefined}>
            {fixed.length > 0 && (
              <dl className="editlock__facts">
                {visibleFields(listing.category, attributes).filter((field) => fixed.includes(field.key)).map((field) => (
                  <div key={field.key}><dt>{field.label}</dt><dd>🔒 {optionsOf(field, attributes).find((option) => option.value === attributes[field.key])?.label ?? attributes[field.key]}</dd></div>
                ))}
              </dl>
            )}
            <CategoryFields category={listing.category} value={attributes} allowMixed={several}
              hide={fixed} onChange={(next) => setAttributes({ ...next, ...Object.fromEntries(fixed.map((key) => [key, listing.attributes![key]!])) })} />
          </LBox>
        )}
        <LBox icon="#️⃣" title="Tags">
          <TagInput value={tags} onChange={setTags} hint="Words buyers search for: resin, sealed, 1/7 scale." fullHint="Six tags is the most a listing carries." />
        </LBox>
        {pieceMode && leadUrl && (
          <LBox icon={pieceMode === 'each' ? '🏷️' : '📦'} title={converting ? 'Mark the items in this photo' : pieceMode === 'each' ? 'Items in this photo' : 'What the set holds'}
            hint={converting ? 'Tag each item in the photo, then sell them individually or as a set.' : pieceMode === 'each' ? 'Rename, reprice, add or take off items. Sold items stay as they sold.' : 'The set price is shared out over these items.'}>
            {converting && (
              <div className="pcs-switch" role="radiogroup" aria-label="How these are sold">
                <button type="button" role="radio" aria-checked={convertMode === 'each'} className={convertMode === 'each' ? 'is-on' : ''}
                  onClick={() => setConvertMode('each')}>Individually</button>
                <button type="button" role="radio" aria-checked={convertMode === 'set'} className={convertMode === 'set' ? 'is-on' : ''}
                  onClick={() => setConvertMode('set')}>As a set</button>
              </div>
            )}
            <PieceList photoUrl={leadUrl} mode={pieceMode} pieces={items} onPieces={(update) => setItems(update)}
              setPriceMinor={Math.round(Number(price) * 100)} mixed={mixed} />
          </LBox>
        )}
        <TermsFields value={terms} onChange={setTerms} preOrder={Boolean(listing.preOrder)} privateDeal={privateDeal}
          priceMinor={Math.round(Number(price) * 100)} listingId={listing.id} itemTitle={listing.title} />
        {privateDeal && <DealClock hours={dealHours} onChange={setDealHours} endsAt={listing.expiresAt} />}
        {error && <ErrorNotice message={error} />}
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn--lg" disabled={busy}>
            {expired ? '✨ Make available again' : 'Save'}
          </button>
          <button type="button" className="btn btn--danger" disabled={busy || expired}
            onClick={async () => {
              if (await confirmSentence('Expire this item? It comes off sale immediately - you can put it back on with a new expiry any time.')) {
                void run(async () => { await api.expireListing(listing.id); return null; }, 'Expired. It is off sale now.');
              }
            }}>
            Expire
          </button>
          <button type="button" className="btn btn--quiet" disabled={busy}
            onClick={async () => {
              if (await confirmSentence('Remove this item? It leaves your shop and your lists for good. Orders that already have it keep it.')) {
                void run(async () => { await api.removeListing(listing.id); return null; }, 'Removed.');
              }
            }}>
            🗑️ Remove
          </button>
        </div>
      </form>
    </Modal>
  );
}
