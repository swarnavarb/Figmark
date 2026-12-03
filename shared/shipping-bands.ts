/**
 * Shipping by quantity.
 *
 * A seller says what shipping costs in one of three ways: the same for each
 * piece, one charge whatever the quantity, or a figure for 1, 2 and 3-or-more
 * (any number of steps). Stored as `shippingMinor` (per piece) and
 * `shippingBands` (the whole parcel for 1, 2, ... pieces, the last step
 * covering that many and more). One function works out the charge, so the
 * item page, the checkout and the server never disagree.
 */

export type ShippingMode = 'per_item' | 'flat' | 'by_quantity';

/** The most steps a seller can set. */
export const MAX_SHIPPING_BANDS = 5;

export const SHIPPING_MODE_LABELS: Record<ShippingMode, string> = {
  per_item: 'Same for each piece',
  flat: 'One charge, any quantity',
  by_quantity: 'Set by quantity',
};

export function shippingModeOf(bands: readonly number[] | null | undefined): ShippingMode {
  if (!bands || bands.length === 0) return 'per_item';
  return bands.length === 1 ? 'flat' : 'by_quantity';
}

/** What shipping `quantity` pieces costs before any offer, in minor units. */
export function shippingFor(perItemMinor: number | null | undefined, bands: readonly number[] | null | undefined, quantity: number): number {
  const q = Math.max(0, Math.floor(quantity));
  if (q === 0) return 0;
  if (bands && bands.length > 0) return Math.max(0, bands[Math.min(q, bands.length) - 1] ?? 0);
  return Math.max(0, perItemMinor ?? 0) * q;
}

/** Why these bands cannot be saved, or null when they can. */
export function shippingBandsProblem(bands: unknown): string | null {
  if (bands === undefined || bands === null) return null;
  if (!Array.isArray(bands)) return 'Shipping by quantity must be a list of amounts.';
  if (bands.length > MAX_SHIPPING_BANDS) return `Set shipping for at most ${MAX_SHIPPING_BANDS} quantities.`;
  for (const band of bands) {
    if (typeof band !== 'number' || !Number.isInteger(band) || band < 0) return 'Each shipping amount must be zero or more.';
    if (band > 10_000_00) return 'A shipping charge can be at most ₹10,000.';
  }
  return null;
}

/** "1 → ₹80 · 2 → ₹120 · 3+ → ₹150", or "₹80 for any quantity", or "₹80 each". */
export function shippingSummary(perItemMinor: number | null | undefined, bands: readonly number[] | null | undefined, money: (minor: number) => string): string | null {
  const mode = shippingModeOf(bands);
  const steps = bands ?? [];
  const first = steps[0] ?? 0;
  if (mode === 'flat') return first === 0 ? 'Free shipping' : `${money(first)} shipping for any quantity`;
  if (mode === 'by_quantity') {
    const last = steps.length - 1;
    return steps.map((step, i) => `${i + 1}${i === last ? '+' : ''} → ${step === 0 ? 'free' : money(step)}`).join(' · ');
  }
  if (perItemMinor === null || perItemMinor === undefined) return null;
  return perItemMinor === 0 ? 'Free shipping' : `${money(perItemMinor)} shipping each`;
}
