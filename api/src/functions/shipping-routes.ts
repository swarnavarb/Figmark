import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { User } from '../../../shared/models.js';
import { isStopped } from '../../../shared/orders.js';
import { GONE_STATUSES } from '../../../shared/customers.js';
import {
  MAX_ADDRESSES, cleanAddress, defaultAddress, orderPlaces, shipToFrom, withOneDefault, type ShippingAddress,
} from '../../../shared/shipping.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { error, handler, json } from './http.js';
import { shopFor } from './insight-routes.js';
import { notify } from './notify.js';
import { can } from '../../../shared/stores.js';

/**
 * Shipping details: the buyer's address book (up to five, one default), the
 * address on one order, and where orders come from - for a shop's Insights
 * and for the operators' console.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

async function readBody(request: HttpRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function bookView(person: User) {
  return {
    addresses: withOneDefault(person.shippingAddresses ?? []),
    max: MAX_ADDRESSES,
    // What a new address starts with: the account's own name and registered number.
    registered: { name: person.displayName, phone: person.phone ?? '' },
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
  const open = (await repository.listOrdersForBuyer(person.id)).filter((order) => order.placedAt && !order.shipTo
    && !isStopped(order.status) && !GONE_STATUSES.has(order.status) && order.status !== 'delivered'
    && !order.checkpoints?.dispatched && !order.checkpoints?.delivered && !order.completedAt && !order.shipment?.awb);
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
  if (isStopped(order.status)) return error(409, 'closed', 'This order is closed.');
  if (order.checkpoints?.dispatched || order.checkpoints?.delivered || order.completedAt || order.shipment?.awb) {
    return error(409, 'dispatched', 'This order has already been dispatched, so its address cannot change. Message the shop.');
  }
  const body = await readBody(request);
  const address = (person.shippingAddresses ?? []).find((entry) => entry.id === body.addressId);
  if (!address) return error(400, 'invalid_address', 'Choose one of your saved addresses.');
  const now = new Date().toISOString();
  // Choosing an address in answer to the shop's question is the answer.
  const addressCheck = order.addressCheck?.askedAt ? { ...order.addressCheck, confirmedAt: now } : order.addressCheck ?? null;
  const saved = await repository.updateOrder({ ...order, shipTo: shipToFrom(address, now), addressCheck, updatedAt: now });
  if (order.addressCheck?.askedAt && !order.addressCheck.confirmedAt) {
    await notify(repository, [order.sellerId], {
      kind: 'address_check',
      title: `${person.displayName} changed the delivery address`,
      body: `${order.itemName} now goes to ${address.locality}, ${address.city} ${address.pincode}.`,
      link: `/order/${encodeURIComponent(order.id)}`,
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
    if (order.placedAt === null || isStopped(order.status)) return error(409, 'closed', 'This order is not open.');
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

export const addressesRoute = handler(addresses);
export const oneAddressRoute = handler(oneAddress);
export const defaultAddressRoute = handler(makeDefault);
export const orderShipToRoute = handler(orderShipTo);
export const shopPlacesRoute = handler(shopPlaces);
export const addressCheckRoute = handler(addressCheck);
export const opsPlacesRoute = handler(opsPlaces);

const anon = { authLevel: 'anonymous' } as const;
app.http('me-addresses', { ...anon, methods: ['GET', 'POST'], route: 'me/addresses', handler: addressesRoute });
app.http('me-address', { ...anon, methods: ['PUT', 'DELETE'], route: 'me/addresses/{addressId}', handler: oneAddressRoute });
app.http('me-address-default', { ...anon, methods: ['POST'], route: 'me/addresses/{addressId}/default', handler: defaultAddressRoute });
app.http('order-ship-to', { ...anon, methods: ['POST'], route: 'orders/{id}/ship-to', handler: orderShipToRoute });
app.http('order-address-check', { ...anon, methods: ['POST'], route: 'orders/{id}/address-check', handler: addressCheckRoute });
app.http('me-insights-places', { ...anon, methods: ['GET'], route: 'me/insights/places', handler: shopPlacesRoute });
app.http('ops-places', { ...anon, methods: ['GET'], route: 'ops/places', handler: opsPlacesRoute });
