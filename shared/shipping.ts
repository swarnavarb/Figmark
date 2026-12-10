/**
 * Where a buyer wants their parcels sent.
 *
 * A buyer keeps up to five addresses, one of them the default. An order takes
 * a copy of one when it is placed (the default, unless the buyer picked
 * another for that order), so editing the book later never moves a parcel
 * already on its way. Locality, city, state and PIN are separate fields: the
 * seller's Insights and the operators' console count orders by them.
 */

export const MAX_ADDRESSES = 5;

export interface ShippingAddress {
  id: string;
  /** "Home", "Office" - the buyer's own word for it. */
  label: string;
  /** Who receives the parcel. */
  name: string;
  /** Starts as the registered number; the buyer may change it for deliveries. */
  phone: string;
  /** A second number the courier can try. */
  altPhone: string;
  /** House, building, street. */
  line1: string;
  /** Landmark, area - optional. */
  line2: string;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** The copy an order keeps of where it goes. */
export interface OrderShipTo {
  addressId: string;
  label: string;
  name: string;
  phone: string;
  altPhone: string;
  line1: string;
  line2: string;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  /** When this address was set on the order. */
  at: string;
}

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
] as const;

export type AddressInput = Partial<Pick<ShippingAddress,
  'label' | 'name' | 'phone' | 'altPhone' | 'line1' | 'line2' | 'locality' | 'city' | 'state' | 'pincode' | 'isDefault'>>;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Digits only, keeping a leading +, at most 15 digits. */
export function cleanPhone(value: unknown): string {
  if (typeof value !== 'string') return '';
  const plus = value.trim().startsWith('+');
  const digits = value.replace(/\D/g, '').slice(0, 15);
  return digits ? `${plus ? '+' : ''}${digits}` : '';
}

const phoneOk = (phone: string) => /^\+?\d{10,15}$/.test(phone);

/** One address as typed, cleaned - or what is wrong with it, in words for the form. */
export function cleanAddress(input: unknown): { address: Omit<ShippingAddress, 'id' | 'createdAt' | 'updatedAt'> } | { error: string } {
  const raw = (input ?? {}) as AddressInput;
  const address = {
    label: text(raw.label, 24) || 'Home',
    name: text(raw.name, 80),
    phone: cleanPhone(raw.phone),
    altPhone: cleanPhone(raw.altPhone),
    line1: text(raw.line1, 160),
    line2: text(raw.line2, 160),
    locality: text(raw.locality, 80),
    city: text(raw.city, 60),
    state: text(raw.state, 60),
    pincode: typeof raw.pincode === 'string' ? raw.pincode.replace(/\s/g, '').slice(0, 6) : '',
    isDefault: raw.isDefault === true,
  };
  if (!address.name) return { error: 'Add the name of whoever receives the parcel.' };
  if (!phoneOk(address.phone)) return { error: 'Add a phone number of at least 10 digits.' };
  if (address.altPhone && !phoneOk(address.altPhone)) return { error: 'The second phone number needs at least 10 digits.' };
  if (address.altPhone && address.altPhone === address.phone) address.altPhone = '';
  if (!address.line1) return { error: 'Add the house, building and street.' };
  if (!address.locality) return { error: 'Add the locality or area.' };
  if (!address.city) return { error: 'Add the city.' };
  if (!address.state) return { error: 'Choose the state.' };
  if (!/^[1-9]\d{5}$/.test(address.pincode)) return { error: 'The PIN code is six digits.' };
  return { address };
}

/** Exactly one default whenever there is any address: the one asked for, else the first. */
export function withOneDefault(book: readonly ShippingAddress[], preferId?: string | null): ShippingAddress[] {
  if (book.length === 0) return [];
  const pick = (preferId && book.find((entry) => entry.id === preferId)?.id)
    ?? book.find((entry) => entry.isDefault)?.id
    ?? book[0]!.id;
  return book.map((entry) => (entry.isDefault === (entry.id === pick) ? entry : { ...entry, isDefault: entry.id === pick }));
}

export const defaultAddress = (book: readonly ShippingAddress[] | null | undefined): ShippingAddress | null =>
  book?.find((entry) => entry.isDefault) ?? book?.[0] ?? null;

export function shipToFrom(address: ShippingAddress, at = new Date().toISOString()): OrderShipTo {
  return {
    addressId: address.id, label: address.label, name: address.name, phone: address.phone, altPhone: address.altPhone,
    line1: address.line1, line2: address.line2, locality: address.locality, city: address.city, state: address.state,
    pincode: address.pincode, at,
  };
}

/** The address as lines on a label: street, area, city and PIN, state. */
export function addressLines(a: Pick<ShippingAddress, 'line1' | 'line2' | 'locality' | 'city' | 'state' | 'pincode'>): string[] {
  return [
    a.line1,
    [a.line2, a.locality].filter(Boolean).join(', '),
    [a.city, a.pincode].filter(Boolean).join(' - '),
    a.state,
  ].filter(Boolean);
}

/* ── Where orders come from ─────────────────────────────────────────────── */

export interface PlaceRow {
  name: string;
  orders: number;
  revenueMinor: number;
  /** Of all orders that had an address. */
  share: number;
}

export interface OrderPlaces {
  /** Orders counted, with an address and without. */
  total: number;
  withAddress: number;
  states: PlaceRow[];
  cities: PlaceRow[];
  localities: PlaceRow[];
  pincodes: PlaceRow[];
}

type PlacedOrder = { shipTo?: OrderShipTo | null; quantity: number; unitPriceMinor: number };

const tidy = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Orders counted by state, city, locality and PIN, busiest first. */
export function orderPlaces(orders: readonly PlacedOrder[], top = 10): OrderPlaces {
  const groups = { states: new Map<string, PlaceRow>(), cities: new Map<string, PlaceRow>(), localities: new Map<string, PlaceRow>(), pincodes: new Map<string, PlaceRow>() };
  let withAddress = 0;
  for (const order of orders) {
    const to = order.shipTo;
    if (!to) continue;
    withAddress += 1;
    const value = order.quantity * order.unitPriceMinor;
    const add = (map: Map<string, PlaceRow>, name: string) => {
      if (!name) return;
      const row = map.get(name) ?? { name, orders: 0, revenueMinor: 0, share: 0 };
      row.orders += 1;
      row.revenueMinor += value;
      map.set(name, row);
    };
    add(groups.states, tidy(to.state));
    add(groups.cities, tidy(to.city) + (to.state ? `, ${tidy(to.state)}` : ''));
    add(groups.localities, tidy(to.locality) + (to.city ? `, ${tidy(to.city)}` : ''));
    add(groups.pincodes, to.pincode);
  }
  const rank = (map: Map<string, PlaceRow>) => [...map.values()]
    .map((row) => ({ ...row, share: withAddress ? row.orders / withAddress : 0 }))
    .sort((a, b) => b.orders - a.orders || b.revenueMinor - a.revenueMinor || a.name.localeCompare(b.name))
    .slice(0, top);
  return {
    total: orders.length, withAddress,
    states: rank(groups.states), cities: rank(groups.cities), localities: rank(groups.localities), pincodes: rank(groups.pincodes),
  };
}

/* ── Asking for an address, and changing one that an offer ties ───────────── */

/**
 * How long a shop waits before asking the same buyer about an address again.
 * One unanswered request at a time: the buyer is not sent the same message
 * twice in a row while they have not had a chance to act on the first.
 */
export const ADDRESS_ASK_GAP_MS = 24 * 3_600_000;

/** When the shop may ask about this address again, or null if it may now. */
export function addressAskOpensAt(check: { askedAt: string; confirmedAt: string | null } | null | undefined, now = Date.now()): string | null {
  if (!check?.askedAt || check.confirmedAt) return null;
  const opens = Date.parse(check.askedAt) + ADDRESS_ASK_GAP_MS;
  return opens > now ? new Date(opens).toISOString() : null;
}

/** "Koramangala, Bengaluru 560034" - an address in one short line. */
export const shortPlace = (to: Pick<OrderShipTo, 'locality' | 'city' | 'pincode'>): string =>
  `${[to.locality, to.city].filter(Boolean).join(', ')}${to.pincode ? ` ${to.pincode}` : ''}`;

/**
 * Offers a buyer gets only by buying several items that ship together: free
 * shipping on two or more, money off on several, a spend that unlocks free
 * shipping, a lot that fills up. Sending one of those orders somewhere else
 * splits the parcel, so it is the shop's call, not the buyer's alone.
 */
export const TOGETHER_OFFER_KINDS: ReadonlySet<string> = new Set([
  'free_shipping', 'discount', 'spend_free_shipping', 'group_fill', 'fill_tiers',
]);

/** A request from the buyer to send one order somewhere else, while an offer ties it to others. */
export interface AddressChangeRequest {
  addressId: string;
  shipTo: OrderShipTo;
  /** The offers that hang on the items shipping together, as the buyer was shown them. */
  offers: string[];
  requestedAt: string;
  status: 'pending' | 'accepted' | 'declined';
  decidedAt: string | null;
  /** The chat message that carries the shop's Yes and No. */
  messageId?: string | null;
}
