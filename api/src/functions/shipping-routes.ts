import { fullNameOf } from '../../../shared/names.js';
import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { Order, User } from '../../../shared/models.js';
import { isStopped } from '../../../shared/orders.js';
import { asBuyerSees } from '../../../shared/fulfilment.js';
import { GONE_STATUSES } from '../../../shared/customers.js';
import {
  ADDRESS_ASK_GAP_MS, MAX_ADDRESSES, TOGETHER_OFFER_KINDS, addressAskOpensAt, cleanAddress, defaultAddress, orderPlaces, shipToFrom, shortPlace,
  withOneDefault, INDIAN_STATES, stateForPin, type ShippingAddress,
} from '../../../shared/shipping.js';
import { messageFromShop, messageToShop } from './message-routes.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { error, handler, json } from './http.js';
import { shopFor } from './insight-routes.js';
import { notify } from './notify.js';
import { can } from '../../../shared/stores.js';
import { bodyFields as readBody } from './fields.js';
import { changeOrder } from '../change.js';
import { StaleWriteError } from '../data/concurrency.js';
import { logWarn } from '../log.js';
import { askOutside } from '../outside.js';

/**
 * Shipping details: the buyer's address book (up to five, one default), the
 * address on one order, and where orders come from - for a shop's Insights
 * and for the operators' console.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

function bookView(person: User) {
  return {
    addresses: withOneDefault(person.shippingAddresses ?? []),
    max: MAX_ADDRESSES,
    // What a new address starts with: the account's own name and registered number.
    registered: { name: fullNameOf(person), phone: person.phone ?? '', pincode: person.about?.pincode ?? '' },
  };
}

async function me(request: HttpRequest): Promise<{ repository: Repo; person: User }> {
  const user = await (await getAuthService()).requireAuth(request);
  const repository = await getRepository();
  const person = await repository.getUserById(user.id);
  if (!person) throw new Error('Signed in as an account that is not there.');
  return { repository, person };
}

async function save(repository: Repo, person: User, book: ShippingAddress[], preferDefault?: string | null) {
  const next: User = { ...person, shippingAddresses: withOneDefault(book, preferDefault), updatedAt: new Date().toISOString() };
  return repository.updateUser(next);
}

/**
 * Open orders with no address yet take the buyer's default the moment they
 * have one: placed, not closed, not dispatched. A shop that asked for the
 * address hears that it has arrived, once per shop.
 */
async function fillMissing(repository: Repo, person: User): Promise<number> {
  const fallback = defaultAddress(person.shippingAddresses ?? []);
  if (!fallback) return 0;
  const now = new Date().toISOString();
  const open = (await repository.listOrdersForBuyer(person.id)).filter((order) => !order.shipTo && stillToShip(order));
  const told = new Map<string, string[]>();
  for (const order of open) {
    const asked = Boolean(order.addressCheck?.askedAt && !order.addressCheck.confirmedAt);
    await repository.updateOrder({
      ...order,
      shipTo: shipToFrom(fallback, now),
      addressCheck: asked ? { ...order.addressCheck!, confirmedAt: now } : order.addressCheck ?? null,
      updatedAt: now,
    });
    if (asked) told.set(order.sellerId, [...(told.get(order.sellerId) ?? []), order.itemName]);
  }
  for (const [sellerId, items] of told) {
    await notify(repository, [sellerId], {
      kind: 'address_check',
      title: `${person.displayName} added a delivery address`,
      body: `${items.length === 1 ? items[0] : `${items.length} orders`} now ${items.length === 1 ? 'goes' : 'go'} to ${fallback.locality}, ${fallback.city} ${fallback.pincode}.`,
      link: '/shop',
    });
  }
  return open.length;
}

/** Placed, open, and not yet handed to a courier: its address can still change. */
function stillToShip(order: Order): boolean {
  return Boolean(order.placedAt) && !isStopped(order.status) && !GONE_STATUSES.has(order.status) && order.status !== 'delivered'
    && !order.checkpoints?.dispatched && !order.checkpoints?.delivered && !order.completedAt && !order.shipment?.awb;
}

/** GET lists the book; POST adds one address. */
async function addresses(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  if (request.method === 'GET') return json(200, bookView(person));
  const book = person.shippingAddresses ?? [];
  if (book.length >= MAX_ADDRESSES) {
    return error(409, 'too_many', `You can keep ${MAX_ADDRESSES} addresses. Remove one to add another.`);
  }
  const cleaned = cleanAddress(await readBody(request));
  if ('error' in cleaned) return error(400, 'invalid_address', cleaned.error);
  const now = new Date().toISOString();
  const address: ShippingAddress = { ...cleaned.address, id: `adr_${randomUUID().slice(0, 10)}`, createdAt: now, updatedAt: now };
  const saved = await save(repository, person, [...book, address], address.isDefault || book.length === 0 ? address.id : null);
  const filled = await fillMissing(repository, saved);
  return json(201, { ...bookView(saved), address, filled });
}

/** PUT changes one address; DELETE removes it (the next one becomes default if it was). */
async function oneAddress(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const id = request.params.addressId;
  const book = person.shippingAddresses ?? [];
  const was = book.find((entry) => entry.id === id);
  if (!was) return error(404, 'not_found', 'No such address.');
  if (request.method === 'DELETE') {
    const saved = await save(repository, person, book.filter((entry) => entry.id !== id));
    return json(200, bookView(saved));
  }
  const cleaned = cleanAddress(await readBody(request));
  if ('error' in cleaned) return error(400, 'invalid_address', cleaned.error);
  const updated: ShippingAddress = { ...was, ...cleaned.address, isDefault: was.isDefault || cleaned.address.isDefault, updatedAt: new Date().toISOString() };
  const saved = await save(repository, person, book.map((entry) => (entry.id === id ? updated : entry)), updated.isDefault ? id : null);
  return json(200, { ...bookView(saved), filled: await fillMissing(repository, saved) });
}

/** POST makes one address the default. */
async function makeDefault(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const id = request.params.addressId;
  const book = person.shippingAddresses ?? [];
  if (!book.some((entry) => entry.id === id)) return error(404, 'not_found', 'No such address.');
  const saved = await save(repository, person, book, id);
  return json(200, { ...bookView(saved), filled: await fillMissing(repository, saved) });
}

/**
 * POST /orders/{id}/ship-to - the buyer sends this one order somewhere else.
 * Open until the parcel is dispatched; after that the courier already has it.
 */
async function orderShipTo(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const order = await repository.getOrder(request.params.id ?? '');
  if (!order) return error(404, 'not_found', 'No such order.');
  if (order.buyerId !== person.id) return error(403, 'forbidden', 'Only the buyer chooses where an order goes.');
  if (isStopped(order.status) || order.managerClosure) return error(409, 'closed', 'This order is closed.');
  if (order.checkpoints?.dispatched || order.checkpoints?.delivered || order.completedAt || order.shipment?.awb) {
    // A dispatch the shop can still undo is not one the buyer has been told of.
    return asBuyerSees(order).checkpoints?.dispatched || order.checkpoints?.delivered || order.completedAt
      ? error(409, 'dispatched', 'This order has already been dispatched, so its address cannot change. Message the shop.')
      : error(409, 'packing', 'The shop is getting this order ready to send, so its address cannot change now. Message the shop.');
  }
  const body = await readBody(request);
  const address = (person.shippingAddresses ?? []).find((entry) => entry.id === body.addressId);
  if (!address) return error(400, 'invalid_address', 'Choose one of your saved addresses.');
  // An offer that needs the items to ship together: splitting them is the shop's call.
  const tied = await tiedOffers(repository, order, address.id);
  if (tied) {
    return json(409, {
      error: 'offer_together',
      message: `${tied.offers.join(' and ')} on this order ${tied.offers.length === 1 ? 'depends' : 'depend'} on it shipping with your other items. Ask the shop if they can send it to ${address.label} on its own.`,
      offers: tied.offers,
      together: tied.siblings.map((row) => row.itemName),
      shop: tied.shopName,
      pending: order.addressChange?.status === 'pending' ? order.addressChange : null,
    });
  }
  const now = new Date().toISOString();
  // Choosing an address in answer to the shop's question is the answer.
  const addressCheck = order.addressCheck?.askedAt ? { ...order.addressCheck, confirmedAt: now } : order.addressCheck ?? null;
  // Choosing for itself also settles any request still waiting on the shop.
  const addressChange = order.addressChange?.status === 'pending' ? null : order.addressChange ?? null;
  const saved = await repository.updateOrder({ ...order, shipTo: shipToFrom(address, now), addressCheck, addressChange, updatedAt: now });
  const from = order.shipTo;
  const sameAddress = Boolean(from && saved.shipTo) && (['name', 'phone', 'line1', 'line2', 'locality', 'city', 'state', 'pincode'] as const)
    .every((key) => (from as unknown as Record<string, unknown>)[key] === (saved.shipTo as unknown as Record<string, unknown>)[key]);
  // The shop packs by this address, so it hears of every change to a placed order's - asked for or not.
  const answered = Boolean(order.addressCheck?.askedAt && !order.addressCheck.confirmedAt);
  if (order.placedAt !== null && (answered || !sameAddress)) {
    await notify(repository, [order.sellerId], {
      kind: 'address_check',
      title: `${person.displayName} ${from ? 'changed' : 'added'} the delivery address`,
      body: `${order.itemName} now goes to ${address.locality}, ${address.city} ${address.pincode}.`,
      link: `/order/${encodeURIComponent(order.id)}`,
      // One line per order, however often they change their mind before it goes.
      group: { key: `addr:${order.id}`, actor: person.displayName, title: () => `${person.displayName} changed the delivery address` },
    });
  }
  return json(200, { shipTo: saved.shipTo ?? null, addressCheck: saved.addressCheck ?? null });
}

/**
 * POST /orders/{id}/address-check - `ask`: the shop (or its staff) asks the
 * buyer to confirm the address can be shipped to; `confirm`: the buyer says it
 * is right. The chat message itself is sent by the app through the messages
 * route, so it lands in the conversation the two already have.
 */
async function addressCheck(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const order = await repository.getOrder(request.params.id ?? '');
  if (!order) return error(404, 'not_found', 'No such order.');
  const body = await readBody(request);
  const now = new Date().toISOString();
  if (body.action === 'ask') {
    const shop = order.sellerId === person.id ? person : await repository.getUserById(order.sellerId);
    if (order.sellerId !== person.id && !(shop && can(shop, person.id, 'lots'))) {
      return error(403, 'forbidden', 'Only the shop can ask about the address.');
    }
    if (order.placedAt === null || isStopped(order.status) || order.managerClosure) return error(409, 'closed', 'This order is not open.');
    const opensAt = addressAskOpensAt(order.addressCheck);
    if (opensAt) return askedAlready(order.addressCheck!.askedAt, opensAt);
    const saved = await repository.updateOrder({ ...order, addressCheck: { askedAt: now, askedBy: person.id, confirmedAt: null }, updatedAt: now });
    return json(200, { addressCheck: saved.addressCheck });
  }
  if (body.action === 'confirm') {
    if (order.buyerId !== person.id) return error(403, 'forbidden', 'Only the buyer confirms their address.');
    if (!order.addressCheck?.askedAt) return error(409, 'not_asked', 'The shop has not asked about the address.');
    if (!order.shipTo) return error(409, 'no_address', 'Add a delivery address to this order first.');
    const saved = await repository.updateOrder({ ...order, addressCheck: { ...order.addressCheck, confirmedAt: now }, updatedAt: now });
    await notify(repository, [order.sellerId], {
      kind: 'address_check',
      title: `${person.displayName} confirmed the delivery address`,
      body: `${order.itemName} · ${order.shipTo.locality}, ${order.shipTo.city} ${order.shipTo.pincode}`,
      link: `/order/${encodeURIComponent(order.id)}`,
    });
    return json(200, { addressCheck: saved.addressCheck });
  }
  return error(400, 'invalid_request', 'Say ask or confirm.');
}

/** The reporting window, in days. */
/** Refuses a second request about the address while the first is unanswered. */
function askedAlready(askedAt: string, opensAt: string) {
  return json(429, {
    error: 'asked_recently',
    message: 'You already asked about the address and they have not answered yet. You can remind them every 5 hours.',
    askedAt,
    opensAt,
  });
}

/**
 * The offers on this order that hang on it shipping with the buyer's other
 * open orders from the shop - when sending it to `addressId` would split
 * them. Null when nothing would be lost.
 */
async function tiedOffers(repository: Repo, order: Order, addressId: string) {
  const offers = [...new Set((order.appliedOffers ?? []).filter((row) => TOGETHER_OFFER_KINDS.has(row.kind)).map((row) => row.label))];
  if (offers.length === 0) return null;
  const siblings = (await repository.listOrdersForBuyer(order.buyerId)).filter((row) => row.id !== order.id
    && row.sellerId === order.sellerId && stillToShip(row)
    && (row.appliedOffers ?? []).some((applied) => TOGETHER_OFFER_KINDS.has(applied.kind)));
  // Joining the others where they already go keeps them together.
  if (siblings.length === 0 || siblings.every((row) => row.shipTo?.addressId === addressId)) return null;
  const shop = await repository.getUserById(order.sellerId);
  return { offers, siblings, shopName: shop?.sellerProfile?.storefrontName || shop?.displayName || 'The shop' };
}

/** The shop itself, or somebody who runs its orders. */
async function actsForShop(repository: Repo, person: User, shopId: string): Promise<User | null> {
  const shop = shopId === person.id ? person : await repository.getUserById(shopId);
  if (!shop?.sellerProfile) return null;
  return shop.id === person.id || can(shop, person.id, 'lots') ? shop : null;
}

/**
 * POST /me/customers/{buyerId}/address-ask - the shop asks a buyer for their
 * delivery address, once, about every order still to ship.
 *
 * Figmark writes the message: it lists every active order with the shop,
 * carries a button to the buyer's Shipping details (an address saved there
 * goes on each order that has none), and says that an order meant for a
 * different address is changed on that order's own page. Asking again waits
 * until the buyer has had five hours to answer.
 */
async function addressAsk(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const shop = await actsForShop(repository, person, request.query.get('store') ?? person.id);
  if (!shop) return error(403, 'forbidden', 'Only the shop can ask its customers for an address.');
  const buyerId = request.params.buyerId ?? '';
  const buyer = await repository.getUserById(buyerId);
  if (!buyer) return error(404, 'not_found', 'No such customer.');
  const active = (await repository.listOrdersForBuyer(buyerId))
    .filter((order) => order.sellerId === shop.id && stillToShip(order))
    .sort((a, b) => (a.placedAt ?? '').localeCompare(b.placedAt ?? ''));
  const missing = active.filter((order) => !order.shipTo);
  if (missing.length === 0) return error(409, 'nothing_to_ask', 'Every active order already has an address.');
  const latest = missing.map((order) => order.addressCheck).filter((check) => check?.askedAt && !check.confirmedAt)
    .sort((a, b) => b!.askedAt.localeCompare(a!.askedAt))[0];
  const opensAt = addressAskOpensAt(latest);
  if (latest && opensAt) return askedAlready(latest.askedAt, opensAt);

  const first = (buyer.displayName || 'there').split(' ')[0];
  // Where each one stands, only when some already have an address.
  const mixed = missing.length < active.length;
  const lines = active.map((order) => `• ${order.itemName}${order.quantity > 1 ? ` × ${order.quantity}` : ''}`
    + (mixed ? (order.shipTo ? ` - going to ${order.shipTo.label}` : ' - no address yet') : ''));
  const text = `Hi ${first}, I need your delivery address to ship your ${active.length === 1 ? 'order' : `${active.length} active orders`}:\n`
    + `${lines.join('\n')}\n\n`
    + 'Please update your shipping address in Shipping details. Your default address goes on every order above that has none.\n\n'
    + `If ${active.length === 1 ? 'it needs' : 'any one of them needs'} to go to a different address, open that order and change the address there.`;
  const now = new Date().toISOString();
  const ask = { askedAt: now, askedBy: person.id, confirmedAt: null };
  // Written down before the message goes, so of two pressed at once only one is sent.
  const [firstOrder, ...rest] = missing;
  const claimed = await changeOrder(repository, firstOrder!.id, (current) =>
    (current.shipTo || addressAskOpensAt(current.addressCheck) ? null : { ...current, addressCheck: ask, updatedAt: now }));
  if (!claimed) {
    const won = (await repository.getOrder(firstOrder!.id))?.addressCheck;
    const reopens = addressAskOpensAt(won);
    return won && reopens ? askedAlready(won.askedAt, reopens) : error(409, 'nothing_to_ask', 'They just added an address. Refresh to see it.');
  }
  const asking = [firstOrder!];
  const takeBack = () => Promise.all(asking.map((order) => changeOrder(repository, order.id, (current) =>
    (current.addressCheck?.askedAt === now ? { ...current, addressCheck: order.addressCheck ?? null } : null))));
  try {
    for (const order of rest) {
      await changeOrder(repository, order.id, (current) => (current.shipTo ? null : { ...current, addressCheck: ask, updatedAt: now }));
      asking.push(order);
    }
    const sent = await messageFromShop(repository, shop.id, buyerId, text, person.id, { href: '/shipping', label: 'Update shipping address' });
    if (!sent) {
      await takeBack();
      return error(409, 'cannot_message', 'This customer cannot be messaged yet.');
    }
  } catch (err) {
    await takeBack().catch((lost: unknown) => logWarn('An address request that was not sent stays on its orders', lost));
    throw err;
  }
  return json(200, { askedAt: now, opensAt: new Date(Date.parse(now) + ADDRESS_ASK_GAP_MS).toISOString(), orders: active.length, missing: missing.length });
}

/**
 * POST /orders/{id}/ship-to/request - the buyer asks the shop to send this
 * order to another address even though an offer ties it to their other items.
 * A message with Yes and No goes to the shop; nothing moves until it answers.
 */
async function shipToRequest(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const order = await repository.getOrder(request.params.id ?? '');
  if (!order) return error(404, 'not_found', 'No such order.');
  if (order.buyerId !== person.id) return error(403, 'forbidden', 'Only the buyer asks to change where an order goes.');
  if (!stillToShip(order)) return error(409, 'dispatched', 'This order can no longer change address.');
  const body = await readBody(request);
  const address = (person.shippingAddresses ?? []).find((entry) => entry.id === body.addressId);
  if (!address) return error(400, 'invalid_address', 'Choose one of your saved addresses.');
  if (order.addressChange?.status === 'pending') {
    return error(409, 'already_asked', 'You already asked the shop about this order. Wait for their answer in your messages.');
  }
  const tied = await tiedOffers(repository, order, address.id);
  const offers = tied?.offers ?? [];
  const now = new Date().toISOString();
  const place = shortPlace(address);
  const text = `Hi, could you send "${order.itemName}" to a different address, on its own?\n\n`
    + `${address.name}\n${[address.line1, address.line2, address.locality, address.city, address.state].filter(Boolean).join(', ')} ${address.pincode}\n\n`
    + (offers.length ? `I know ${offers.join(' and ')} came from buying these items together. Is that still possible?` : 'Is that possible?');
  const change = { addressId: address.id, shipTo: shipToFrom(address, now), offers, requestedAt: now, status: 'pending' as const, decidedAt: null };
  // Written down before the message goes, so of two pressed at once only one is sent.
  try {
    await repository.updateOrder({ ...order, addressChange: change, updatedAt: now });
  } catch (err) {
    const won = err instanceof StaleWriteError && (await repository.getOrder(order.id))?.addressChange?.status === 'pending';
    if (won) return error(409, 'already_asked', 'You already asked the shop about this order. Wait for their answer in your messages.');
    throw err;
  }
  const ours = (current: Order) => current.addressChange?.requestedAt === now && current.addressChange.status === 'pending';
  const takeBack = () => changeOrder(repository, order.id, (current) =>
    (ours(current) ? { ...current, addressChange: order.addressChange ?? null } : null));
  let sent: Awaited<ReturnType<typeof messageToShop>>;
  try {
    sent = await messageToShop(repository, order.sellerId, person.id, text, {
      addressChange: { orderId: order.id, itemName: order.itemName, place, offers },
    });
  } catch (err) {
    await takeBack().catch((lost: unknown) => logWarn('A change of address that was not sent stays on its order', lost));
    throw err;
  }
  if (!sent) {
    await takeBack();
    return error(409, 'cannot_message', 'The shop cannot be messaged right now.');
  }
  const { id: messageId, threadId } = sent;
  const saved = await changeOrder(repository, order.id, (current) =>
    (current.addressChange?.requestedAt === now ? { ...current, addressChange: { ...current.addressChange, messageId } } : null));
  return json(200, { addressChange: saved?.addressChange ?? { ...change, messageId }, thread: threadId });
}

/**
 * POST /orders/{id}/ship-to/decide - the shop answers the buyer's request:
 * yes moves the order to the new address, no keeps it where it was. Either
 * way the buyer hears it in the chat.
 */
async function shipToDecide(request: HttpRequest, _context: InvocationContext) {
  const { repository, person } = await me(request);
  const order = await repository.getOrder(request.params.id ?? '');
  if (!order) return error(404, 'not_found', 'No such order.');
  const shop = await actsForShop(repository, person, order.sellerId);
  if (!shop) return error(403, 'forbidden', 'Only the shop answers this.');
  const asked = order.addressChange;
  if (!asked || asked.status !== 'pending') return error(409, 'not_pending', 'There is no request waiting on this order.');
  const body = await readBody(request);
  if (typeof body.accept !== 'boolean') return error(400, 'invalid_request', 'Say yes or no.');
  const now = new Date().toISOString();
  const link = { href: `/order/${encodeURIComponent(order.id)}`, label: 'Open the order' };
  const place = shortPlace(asked.shipTo);
  if (body.accept) {
    if (!stillToShip(order)) return error(409, 'dispatched', 'This order has already been dispatched.');
    const addressCheck = order.addressCheck?.askedAt ? { ...order.addressCheck, confirmedAt: order.addressCheck.confirmedAt ?? now } : order.addressCheck ?? null;
    const saved = await repository.updateOrder({
      ...order, shipTo: { ...asked.shipTo, at: now }, addressCheck,
      addressChange: { ...asked, status: 'accepted', decidedAt: now }, updatedAt: now,
    });
    await messageFromShop(repository, shop.id, order.buyerId,
      `Yes, I can do that. "${order.itemName}" will ship on its own to ${asked.shipTo.label} (${place})${asked.offers.length ? `, and ${asked.offers.join(' and ')} stays on it` : ''}. The address on the order is updated.`,
      person.id, link);
    return json(200, { addressChange: saved.addressChange, shipTo: saved.shipTo });
  }
  const saved = await repository.updateOrder({ ...order, addressChange: { ...asked, status: 'declined', decidedAt: now }, updatedAt: now });
  const where = order.shipTo ? `${order.shipTo.label} (${shortPlace(order.shipTo)})` : 'the address on the order';
  await messageFromShop(repository, shop.id, order.buyerId,
    `Sorry, I can't send "${order.itemName}" separately${asked.offers.length ? ` - ${asked.offers.join(' and ')} needs it to ship with your other items` : ''}. It stays going to ${where}.`,
    person.id, link);
  return json(200, { addressChange: saved.addressChange, shipTo: saved.shipTo ?? null });
}

function windowOf(request: HttpRequest): { days: number; since: string } {
  const asked = Number(request.query.get('days'));
  const days = [7, 30, 90, 365].includes(asked) ? asked : 90;
  return { days, since: new Date(Date.now() - days * 86_400_000).toISOString() };
}

/** GET /me/insights/places - where this shop's orders come from. */
async function shopPlaces(request: HttpRequest, _context: InvocationContext) {
  const user = await (await getAuthService()).requireAuth(request);
  const repository = await getRepository();
  const shopId = await shopFor(request, repository, user);
  if (!shopId) return error(403, 'forbidden', 'You cannot read that shop.');
  const { days, since } = windowOf(request);
  const orders = (await repository.listOrderPlaces(shopId, since)).filter((order) => !GONE_STATUSES.has(order.status));
  return json(200, { days, ...orderPlaces(orders) });
}

/** GET /ops/places - where orders come from across the marketplace. */
async function opsPlaces(request: HttpRequest, _context: InvocationContext) {
  await (await getAuthService()).requireCapability(request, ['admin']);
  const repository = await getRepository();
  const { days, since } = windowOf(request);
  const orders = (await repository.listOrderPlaces(null, since)).filter((order) => !GONE_STATUSES.has(order.status));
  const shops = new Set(orders.filter((order) => order.shipTo).map((order) => order.sellerId)).size;
  return json(200, { days, shops, ...orderPlaces(orders, 15) });
}

/* ── What a PIN code says: state, city and the post offices in it ───────── */

export interface PinPlace {
  pincode: string;
  state: string | null;
  city: string | null;
  /** Delivery post offices under the PIN, a good list of localities to pick from. */
  localities: string[];
  /** 'post' when India Post answered; 'prefix' when only the first digits could be read. */
  source: 'post' | 'prefix';
}

const squash = (value: string) => value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
/** India Post's state, written the way the address form lists it. */
function stateNamed(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const want = squash(raw);
  return INDIAN_STATES.find((state) => squash(state) === want) ?? null;
}

/** India Post's answer read into a place, or null when it found nothing. */
export function placeFromPost(pincode: string, answer: unknown): PinPlace | null {
  const first = Array.isArray(answer) ? answer[0] as { Status?: string; PostOffice?: unknown } | undefined : undefined;
  if (!first || first.Status !== 'Success' || !Array.isArray(first.PostOffice) || first.PostOffice.length === 0) return null;
  const offices = first.PostOffice as { Name?: unknown; District?: unknown; State?: unknown; DeliveryStatus?: unknown; BranchType?: unknown }[];
  const named = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
  const delivering = offices.filter((office) => named(office.DeliveryStatus) !== 'Non-Delivery');
  const localities = [...new Set((delivering.length ? delivering : offices).map((office) => named(office.Name)).filter(Boolean))].slice(0, 40);
  // A head post office is named for its town (Serampore, not the Hooghly district); otherwise the district is the city (Mumbai, Kolkata).
  const head = offices.find((office) => named(office.BranchType) === 'Head Post Office');
  const city = named(head?.Name) || named(offices[0]?.District) || null;
  return { pincode, state: stateNamed(offices[0]?.State) ?? stateForPin(pincode), city, localities, source: 'post' };
}

const pinCache = new Map<string, PinPlace>();
const PIN_CACHE_MAX = 5000;

async function pinPlace(request: HttpRequest, _context: InvocationContext) {
  await (await getAuthService()).requireAuth(request);
  const pincode = String(request.params.pin ?? '');
  if (!/^[1-9]\d{5}$/.test(pincode)) return error(400, 'bad_pin', 'A PIN code is six digits.');
  const known = pinCache.get(pincode);
  if (known) return json(200, known);
  const guess: PinPlace = { pincode, state: stateForPin(pincode), city: null, localities: [], source: 'prefix' };
  try {
    const response = await askOutside('postalpincode', `https://api.postalpincode.in/pincode/${pincode}`, {}, 4000);
    if (!response.ok) return json(200, guess);
    const place = placeFromPost(pincode, await response.json());
    if (!place) return json(200, guess);
    if (pinCache.size >= PIN_CACHE_MAX) pinCache.delete(pinCache.keys().next().value!);
    pinCache.set(pincode, place);
    return json(200, place);
  } catch {
    // India Post slow or down: the state still comes from the PIN's first digits.
    return json(200, guess);
  }
}

export const pinPlaceRoute = handler(pinPlace);
export const addressesRoute = handler(addresses);
export const oneAddressRoute = handler(oneAddress);
export const defaultAddressRoute = handler(makeDefault);
export const orderShipToRoute = handler(orderShipTo);
export const shopPlacesRoute = handler(shopPlaces);
export const addressCheckRoute = handler(addressCheck);
export const addressAskRoute = handler(addressAsk);
export const shipToRequestRoute = handler(shipToRequest);
export const shipToDecideRoute = handler(shipToDecide);
export const opsPlacesRoute = handler(opsPlaces);

const anon = { authLevel: 'anonymous' } as const;
app.http('pin-place', { ...anon, methods: ['GET'], route: 'places/pin/{pin}', handler: pinPlaceRoute });
app.http('me-addresses', { ...anon, methods: ['GET', 'POST'], route: 'me/addresses', handler: addressesRoute });
app.http('me-address', { ...anon, methods: ['PUT', 'DELETE'], route: 'me/addresses/{addressId}', handler: oneAddressRoute });
app.http('me-address-default', { ...anon, methods: ['POST'], route: 'me/addresses/{addressId}/default', handler: defaultAddressRoute });
app.http('order-ship-to', { ...anon, methods: ['POST'], route: 'orders/{id}/ship-to', handler: orderShipToRoute });
app.http('order-ship-to-request', { ...anon, methods: ['POST'], route: 'orders/{id}/ship-to/request', handler: shipToRequestRoute });
app.http('order-ship-to-decide', { ...anon, methods: ['POST'], route: 'orders/{id}/ship-to/decide', handler: shipToDecideRoute });
app.http('me-customer-address-ask', { ...anon, methods: ['POST'], route: 'me/customers/{buyerId}/address-ask', handler: addressAskRoute });
app.http('order-address-check', { ...anon, methods: ['POST'], route: 'orders/{id}/address-check', handler: addressCheckRoute });
app.http('me-insights-places', { ...anon, methods: ['GET'], route: 'me/insights/places', handler: shopPlacesRoute });
app.http('ops-places', { ...anon, methods: ['GET'], route: 'ops/places', handler: opsPlacesRoute });
