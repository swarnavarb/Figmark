import { clip } from './clip.js';
import { soldForMinor } from './service-stores.js';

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

const text = (value: unknown, max: number) => (typeof value === 'string' ? clip(value.replace(/\s+/g, ' ').trim(), max) : '');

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
  const problems = addressProblems(address);
  const first = ADDRESS_FIELDS.map((field) => problems[field]).find(Boolean);
  if (first) return { error: first };
  if (address.altPhone && address.altPhone === address.phone) address.altPhone = '';
  return { address };
}

/** The fields of an address form, in the order they are filled in. */
export const ADDRESS_FIELDS = ['name', 'phone', 'altPhone', 'line1', 'locality', 'city', 'pincode', 'state'] as const;
export type AddressField = (typeof ADDRESS_FIELDS)[number];

/**
 * Everything wrong with an address at once, by field, so a form can show
 * every problem together rather than one per press of Save.
 */
export function addressProblems(input: AddressInput): Partial<Record<AddressField, string>> {
  const out: Partial<Record<AddressField, string>> = {};
  const phone = cleanPhone(input.phone);
  const altPhone = cleanPhone(input.altPhone);
  const pincode = typeof input.pincode === 'string' ? input.pincode.replace(/\s/g, '') : '';
  if (!text(input.name, 80)) out.name = 'Add the name of whoever receives the parcel.';
  if (!phoneOk(phone)) out.phone = 'Add a phone number of at least 10 digits.';
  if (altPhone && !phoneOk(altPhone)) out.altPhone = 'The second phone number needs at least 10 digits.';
  if (!text(input.line1, 160)) out.line1 = 'Add the house, building and street.';
  if (!text(input.locality, 80)) out.locality = 'Add the locality or area.';
  if (!text(input.city, 60)) out.city = 'Add the city.';
  if (!/^[1-9]\d{5}$/.test(pincode)) out.pincode = 'The PIN code is six digits.';
  const state = text(input.state, 60);
  if (!state) out.state = 'Choose the state.';
  else if (!(INDIAN_STATES as readonly string[]).includes(state)) out.state = 'Choose the state from the list.';
  else if (!out.pincode) {
    const states = statesForPin(pincode);
    if (states.length > 0 && !(states as readonly string[]).includes(state)) {
      out.pincode = `This PIN code is in ${states.length > 3 ? 'another part of India' : orList(states)}, not ${state}. Check one or the other.`;
    }
  }
  return out;
}

const orList = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`);

const NORTH_EAST = ['Assam', 'Arunachal Pradesh', 'Meghalaya', 'Manipur', 'Mizoram', 'Nagaland', 'Tripura'] as const;

/**
 * Every state a PIN code's first two digits can be in. Circles were drawn for
 * the post, not for state borders, and new states kept their old numbers: 24
 * is Saharanpur in Uttar Pradesh and Haridwar in Uttarakhand, 39 is Vapi and
 * Daman. An address is only refused for a state that is not here at all.
 */
const CIRCLE_STATES: Record<string, readonly (typeof INDIAN_STATES)[number][]> = {
  '11': ['Delhi'], '12': ['Haryana'], '13': ['Haryana', 'Chandigarh'],
  '14': ['Punjab', 'Chandigarh'], '15': ['Punjab'], '16': ['Punjab', 'Chandigarh', 'Haryana'],
  '17': ['Himachal Pradesh'], '18': ['Jammu and Kashmir', 'Ladakh'], '19': ['Jammu and Kashmir', 'Ladakh'],
  '20': ['Uttar Pradesh'], '21': ['Uttar Pradesh'], '22': ['Uttar Pradesh'], '23': ['Uttar Pradesh'],
  '24': ['Uttar Pradesh', 'Uttarakhand'], '25': ['Uttar Pradesh'], '26': ['Uttar Pradesh', 'Uttarakhand'],
  '27': ['Uttar Pradesh'], '28': ['Uttar Pradesh'],
  '30': ['Rajasthan'], '31': ['Rajasthan'], '32': ['Rajasthan'], '33': ['Rajasthan'], '34': ['Rajasthan'],
  '36': ['Gujarat', 'Dadra and Nagar Haveli and Daman and Diu'], '37': ['Gujarat'], '38': ['Gujarat'],
  '39': ['Gujarat', 'Dadra and Nagar Haveli and Daman and Diu'],
  '40': ['Maharashtra', 'Goa'], '41': ['Maharashtra'], '42': ['Maharashtra'], '43': ['Maharashtra'], '44': ['Maharashtra'],
  '45': ['Madhya Pradesh'], '46': ['Madhya Pradesh'], '47': ['Madhya Pradesh'],
  '48': ['Madhya Pradesh', 'Chhattisgarh'], '49': ['Chhattisgarh', 'Madhya Pradesh'],
  '50': ['Telangana', 'Andhra Pradesh'], '51': ['Andhra Pradesh', 'Telangana'], '52': ['Andhra Pradesh', 'Telangana'],
  '53': ['Andhra Pradesh', 'Telangana', 'Puducherry'],
  '56': ['Karnataka'], '57': ['Karnataka'], '58': ['Karnataka'], '59': ['Karnataka'],
  '60': ['Tamil Nadu', 'Puducherry'], '61': ['Tamil Nadu', 'Puducherry'], '62': ['Tamil Nadu'], '63': ['Tamil Nadu'], '64': ['Tamil Nadu'],
  '67': ['Kerala', 'Puducherry'], '68': ['Kerala', 'Lakshadweep'], '69': ['Kerala'],
  '70': ['West Bengal'], '71': ['West Bengal'], '72': ['West Bengal'], '73': ['West Bengal', 'Sikkim'],
  '74': ['West Bengal', 'Andaman and Nicobar Islands'],
  '75': ['Odisha'], '76': ['Odisha'], '77': ['Odisha'], '78': NORTH_EAST, '79': NORTH_EAST,
  '80': ['Bihar'], '81': ['Bihar', 'Jharkhand'], '82': ['Jharkhand', 'Bihar'], '83': ['Jharkhand', 'Bihar'], '84': ['Bihar'], '85': ['Bihar'],
};

/** Every state a six-digit PIN code could be in; empty when the number says nothing. */
export function statesForPin(pin: string): readonly (typeof INDIAN_STATES)[number][] {
  return /^[1-9]\d{5}$/.test(pin) ? CIRCLE_STATES[pin.slice(0, 2)] ?? [] : [];
}

/**
 * The likeliest state for a PIN code by its first digits, to fill the form in
 * with. The longest matching prefix wins. A guess: near a border it can be the
 * neighbour's, so nothing is refused on it (see `CIRCLE_STATES`).
 */
const PIN_PREFIXES: Record<string, (typeof INDIAN_STATES)[number]> = {
  '11': 'Delhi',
  '12': 'Haryana', '13': 'Haryana',
  '14': 'Punjab', '15': 'Punjab', '160': 'Chandigarh', '16': 'Punjab',
  '17': 'Himachal Pradesh',
  '18': 'Jammu and Kashmir', '19': 'Jammu and Kashmir', '194': 'Ladakh',
  '20': 'Uttar Pradesh', '21': 'Uttar Pradesh', '22': 'Uttar Pradesh', '23': 'Uttar Pradesh', '24': 'Uttar Pradesh',
  '2447': 'Uttarakhand', '246': 'Uttarakhand', '2467': 'Uttar Pradesh', '2476': 'Uttarakhand', '248': 'Uttarakhand', '249': 'Uttarakhand',
  '25': 'Uttar Pradesh', '26': 'Uttar Pradesh', '2623': 'Uttarakhand', '2624': 'Uttarakhand', '2625': 'Uttarakhand', '263': 'Uttarakhand', '27': 'Uttar Pradesh', '28': 'Uttar Pradesh',
  '30': 'Rajasthan', '31': 'Rajasthan', '32': 'Rajasthan', '33': 'Rajasthan', '34': 'Rajasthan',
  '36': 'Gujarat', '37': 'Gujarat', '38': 'Gujarat', '39': 'Gujarat', '3962': 'Dadra and Nagar Haveli and Daman and Diu',
  '40': 'Maharashtra', '403': 'Goa', '41': 'Maharashtra', '42': 'Maharashtra', '43': 'Maharashtra', '44': 'Maharashtra',
  '45': 'Madhya Pradesh', '46': 'Madhya Pradesh', '47': 'Madhya Pradesh', '48': 'Madhya Pradesh', '49': 'Chhattisgarh',
  '50': 'Telangana', '51': 'Andhra Pradesh', '52': 'Andhra Pradesh', '53': 'Andhra Pradesh',
  '56': 'Karnataka', '57': 'Karnataka', '58': 'Karnataka', '59': 'Karnataka',
  '60': 'Tamil Nadu', '6050': 'Puducherry', '6096': 'Puducherry', '61': 'Tamil Nadu', '62': 'Tamil Nadu', '63': 'Tamil Nadu', '64': 'Tamil Nadu',
  '67': 'Kerala', '68': 'Kerala', '6825': 'Lakshadweep', '69': 'Kerala',
  '70': 'West Bengal', '71': 'West Bengal', '72': 'West Bengal', '73': 'West Bengal', '737': 'Sikkim', '74': 'West Bengal',
  '744': 'Andaman and Nicobar Islands',
  '75': 'Odisha', '76': 'Odisha', '77': 'Odisha', '78': 'Assam',
  '790': 'Arunachal Pradesh', '791': 'Arunachal Pradesh', '792': 'Arunachal Pradesh', '793': 'Meghalaya', '794': 'Meghalaya',
  '795': 'Manipur', '796': 'Mizoram', '797': 'Nagaland', '798': 'Nagaland', '799': 'Tripura',
  '80': 'Bihar', '81': 'Bihar', '814': 'Jharkhand', '815': 'Jharkhand', '816': 'Jharkhand',
  '82': 'Jharkhand', '821': 'Bihar', '823': 'Bihar', '824': 'Bihar', '83': 'Jharkhand', '84': 'Bihar', '85': 'Bihar',
};

/** The state a six-digit PIN code most likely belongs to, or null when it cannot be told from the number. */
export function stateForPin(pin: string): (typeof INDIAN_STATES)[number] | null {
  if (!/^[1-9]\d{5}$/.test(pin)) return null;
  for (let length = 4; length >= 2; length -= 1) {
    const hit = PIN_PREFIXES[pin.slice(0, length)];
    if (hit) return hit;
  }
  return null;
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

/**
 * Two orders going to the same door: one box can carry both. Only the place
 * counts - the label and when it was set do not.
 */
export function sameDoor(a: OrderShipTo | null | undefined, b: OrderShipTo | null | undefined): boolean {
  if (!a || !b) return true;
  const key = (x: OrderShipTo) => [x.name, x.line1, x.line2, x.locality, x.city, x.pincode]
    .map((part) => (part ?? '').toLowerCase().replace(/\s+/g, ' ').trim()).join('|');
  return key(a) === key(b);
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

type PlacedOrder = {
  shipTo?: OrderShipTo | null; quantity: number; unitPriceMinor: number; offerDiscountMinor?: number; loyaltyOffMinor?: number;
};

const tidy = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Orders counted by state, city, locality and PIN, busiest first. */
export function orderPlaces(orders: readonly PlacedOrder[], top = 10): OrderPlaces {
  const groups = { states: new Map<string, PlaceRow>(), cities: new Map<string, PlaceRow>(), localities: new Map<string, PlaceRow>(), pincodes: new Map<string, PlaceRow>() };
  let withAddress = 0;
  for (const order of orders) {
    const to = order.shipTo;
    if (!to) continue;
    withAddress += 1;
    const value = soldForMinor(order);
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
export const ADDRESS_ASK_GAP_MS = 5 * 3_600_000;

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
