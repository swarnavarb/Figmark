import { changeUser } from './change.js';
import { proLocked } from '../../shared/billing.js';
import {
  REWARD_META, STAMPS, nextReward, offersToDrop, percentReward, replayCard, rewardOffMinor, rewardPerk, rewardWords,
  type CardProgress, type IssuedReward, type LoyaltyApplied, type LoyaltyCard, type LoyaltyReward,
} from '../../shared/loyalty.js';
import type { Order, User } from '../../shared/models.js';
import { appliedPerks, offerPerk, type Perk } from '../../shared/offers.js';
import { isStopped } from '../../shared/orders.js';
import { rupees } from '../../shared/payments.js';
import { soldForMinor } from '../../shared/service-stores.js';
import { priceKept } from '../../shared/stock-holds.js';
import { creditExpiry, type StoreCredit } from '../../shared/play.js';
import type { getRepository } from './data/index.js';
import { loadPricing } from './billing.js';
import { addChunked, changeChunked, readChunked, type ChunkedList } from './chunked.js';
import { notify } from './functions/notify.js';

/**
 * Loyalty cards, kept per shop:
 *
 * - `loyalty-cards-<shop>` - the shop's cards.
 * - `loyalty-issued-<shop>` - every reward a stamp has earned anybody there.
 *
 * Stamps are never written: they are the buyer's delivered orders that a card
 * covers, replayed whenever somebody looks (and the moment an order arrives)
 * by `replayCard`, which also keeps rewards and offers from colliding.
 * Rewards are written once each - one per buyer, card, round and stamp - so
 * counting again never pays twice, and one buyer's never stands for another's.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

const CARDS = 'loyalty-cards-';
const ISSUED = 'loyalty-issued-';

export const shopNameOf = (owner: User | null | undefined) => owner?.sellerProfile?.storefrontName || owner?.displayName || 'the shop';

export async function loadCards(repository: Repo, ownerId: string): Promise<LoyaltyCard[]> {
  const saved = await repository.getSiteContent(`${CARDS}${ownerId}`);
  const cards = (saved?.data as { cards?: LoyaltyCard[] } | undefined)?.cards;
  return Array.isArray(cards) ? cards : [];
}

export async function saveCards(repository: Repo, ownerId: string, change: (cards: LoyaltyCard[]) => LoyaltyCard[]): Promise<LoyaltyCard[]> {
  let next: LoyaltyCard[] = [];
  await repository.mutateSiteContent(`${CARDS}${ownerId}`, (current) => {
    const at = new Date().toISOString();
    next = change(((current?.data as { cards?: LoyaltyCard[] } | undefined)?.cards) ?? []);
    return { id: `${CARDS}${ownerId}`, data: { cards: next }, updatedBy: ownerId, createdAt: current?.createdAt ?? at, updatedAt: at };
  });
  return next;
}

const sameReward = (a: IssuedReward, b: IssuedReward) => a.buyerId === b.buyerId && a.cardId === b.cardId && a.round === b.round && a.stamp === b.stamp;

/** A busy shop gives thousands: kept over as many documents as they need (see `chunked.ts`). */
const REWARDS: ChunkedList<IssuedReward> = {
  read: (data) => (Array.isArray(data?.rewards) ? data.rewards as IssuedReward[] : []),
  write: (rewards) => ({ rewards }),
  same: sameReward,
};

export const loadIssued = (repository: Repo, ownerId: string): Promise<IssuedReward[]> =>
  readChunked(repository, `${ISSUED}${ownerId}`, REWARDS);

/** Changes rewards already given, and says which this call did. */
export const changeIssued = (repository: Repo, ownerId: string, change: (reward: IssuedReward) => IssuedReward): Promise<IssuedReward[]> =>
  changeChunked(repository, `${ISSUED}${ownerId}`, REWARDS, change);

/** Whether this shop's cards stamp right now: loyalty switched on, and the shop has Pro (when loyalty is a Pro tool). */
export async function cardsLive(repository: Repo, owner: User | null): Promise<boolean> {
  const pricing = await loadPricing(repository);
  return pricing.loyalty.enabled && !proLocked('loyalty', pricing.pro, owner?.pro ?? null);
}

/** Whether this is the reward this buyer earned at this stamp of this card. Older rows carry no buyer in their id. */
const isReward = (entry: IssuedReward, buyerId: string, cardId: string, round: number, stamp: number) =>
  entry.buyerId === buyerId && entry.cardId === cardId && entry.round === round && entry.stamp === stamp;

/** The id a reward is kept under: the shop hands it over by this alone, so it names the buyer too. */
const issuedId = (id: string, buyerId: string) => `${id}:${buyerId}`;

const orderValue = (order: Pick<Order, 'quantity' | 'unitPriceMinor'>) => order.quantity * order.unitPriceMinor;

/**
 * Rewards already taken off a placed order's price at checkout, by id, with
 * the order that took each. A cancelled order gives its reward back. With
 * `paying`, those on a checkout whose buyer has been told what to send too.
 */
function claimsOf(orders: readonly Order[], paying = false): Map<string, { order: Order; applied: LoyaltyApplied }> {
  const out = new Map<string, { order: Order; applied: LoyaltyApplied }>();
  for (const order of orders) {
    if ((order.placedAt === null && !(paying && priceKept(order))) || isStopped(order.status)) continue;
    for (const applied of order.loyaltyApplied ?? []) out.set(applied.rewardId, { order, applied });
  }
  return out;
}

/**
 * Brings one buyer's cards at one shop up to date: pays any cashback a stamp
 * has reached, holds any other reward for them, and says where they stand.
 * `orders` may be passed when the caller already has the buyer's orders.
 */
export async function syncLoyalty(
  repository: Repo, buyerId: string, ownerId: string, given?: { orders?: Order[]; cards?: LoyaltyCard[] },
): Promise<CardProgress[]> {
  const cards = given?.cards ?? await loadCards(repository, ownerId);
  if (cards.length === 0) return [];
  const [owner, buyer, orders, issued] = await Promise.all([
    repository.getUserById(ownerId),
    repository.getUserById(buyerId),
    given?.orders ? Promise.resolve(given.orders) : repository.listOrdersForBuyer(buyerId),
    loadIssued(repository, ownerId),
  ]);
  if (!buyer) return [];
  const live = await cardsLive(repository, owner ?? null);
  const shopName = shopNameOf(owner);
  const theirs = orders.filter((order) => order.sellerId === ownerId);
  const fresh: IssuedReward[] = [];
  const progress: CardProgress[] = [];
  const claims = claimsOf(theirs);

  for (const card of cards) {
    const { total, payouts, waiting } = replayCard(card, theirs, new Set(claims.keys()));
    // Money off taken at checkout is written down once its order arrives.
    for (const [id, { order, applied }] of claims) {
      const round = Number(id.split(':')[1]) || 1;
      if (applied.cardId !== card.id || order.status !== 'delivered' || order.buyerWonDispute
        || issued.some((entry) => isReward(entry, buyerId, card.id, round, applied.stamp))) continue;
      fresh.push({
        id: issuedId(id, buyerId), cardId: card.id, cardName: card.name, ownerId, shopName, buyerId, buyerName: buyer.displayName,
        round, stamp: applied.stamp, reward: card.rewards[applied.stamp - 1] ?? { kind: 'percent_off' },
        orderId: order.id, itemName: order.itemName, at: new Date().toISOString(),
        valueMinor: applied.valueMinor, status: 'used', usedAt: order.placedAt ?? null,
      });
    }
    if (live && card.active) {
      for (const { id, round, stamp, reward, order } of payouts) {
        if (issued.some((entry) => isReward(entry, buyerId, card.id, round, stamp))) continue;
        const credit = REWARD_META[reward.kind].credit;
        const valueMinor = reward.kind === 'cashback_flat' ? reward.amountMinor ?? 0
          : reward.kind === 'cashback_percent' ? percentReward(reward, soldForMinor(order)) : 0;
        fresh.push({
          id: issuedId(id, buyerId), cardId: card.id, cardName: card.name, ownerId, shopName, buyerId, buyerName: buyer.displayName,
          round, stamp, reward, orderId: order.id, itemName: order.itemName, at: new Date().toISOString(),
          valueMinor, status: credit ? 'credited' : 'ready', usedAt: null,
        });
      }
    }
    const stamps = total % STAMPS;
    progress.push({
      card, shopName, stamps, round: Math.floor(total / STAMPS) + 1, total,
      next: nextReward(card, stamps),
      waiting: waiting.length,
      rewards: [],
    });
  }

  let all = issued;
  if (fresh.length) {
    // Into the wallet first, each under its own name so two looks at once pay
    // once. Written down as given before that, a payout cut short in between
    // was never looked at again.
    const cash = fresh.filter((entry) => entry.status === 'credited' && entry.valueMinor > 0);
    if (cash.length) {
      await changeUser(repository, buyerId, (person) => {
        const had = person.storeCredits ?? [];
        const credits: StoreCredit[] = cash.filter((entry) => !had.some((credit) => credit.id === `loyalty:${entry.id}`)).map((entry) => ({
          id: `loyalty:${entry.id}`, storeId: ownerId, storeName: shopName, amountMinor: entry.valueMinor, spentMinor: 0,
          reason: `Loyalty cashback · ${entry.cardName}, stamp ${entry.stamp}`, link: '/wallet?tab=loyalty',
          createdAt: entry.at, spends: [], kind: 'shop', given: true,
          // The card says how long its cashback lasts, from when it is credited.
          expiresAt: creditExpiry(cards.find((card) => card.id === entry.cardId)?.cashbackDays ?? null, Date.parse(entry.at)),
        }));
        return credits.length > 0 ? { ...person, storeCredits: [...had, ...credits] } : null;
      });
    }
    // Checked again inside the write, so each is told of once.
    const added = await addChunked(repository, `${ISSUED}${ownerId}`, REWARDS, fresh);
    all = await loadIssued(repository, ownerId);
    for (const entry of added.filter((row) => row.status !== 'used')) {
      await notify(repository, [buyerId], {
        kind: 'loyalty',
        title: entry.status === 'credited'
          ? `${rupees(entry.valueMinor)} cashback from ${shopName}`
          : `You earned ${rewardWords(entry.reward, rupees)} at ${shopName}`,
        body: `${entry.cardName} · stamp ${entry.stamp} of ${STAMPS}, for ${entry.itemName}.`,
        link: '/wallet?tab=loyalty',
      }).catch(() => null);
    }
  }
  for (const row of progress) row.rewards = all.filter((entry) => entry.cardId === row.card.id && entry.buyerId === buyerId);
  return progress;
}

/**
 * What cards the shop has since deleted still owe this buyer. The card itself
 * is gone, so it is drawn from what its rewards remember of it.
 */
function endedCards(mine: readonly IssuedReward[], cards: readonly LoyaltyCard[]): CardProgress[] {
  const gone = new Map<string, IssuedReward[]>();
  for (const entry of mine) {
    if (cards.some((card) => card.id === entry.cardId)) continue;
    gone.set(entry.cardId, [...(gone.get(entry.cardId) ?? []), entry]);
  }
  return [...gone.values()].map((rewards) => {
    const last = rewards[rewards.length - 1]!;
    const slots: (LoyaltyReward | null)[] = Array.from({ length: STAMPS }, () => null);
    for (const entry of rewards) slots[entry.stamp - 1] = entry.reward;
    return {
      card: {
        id: last.cardId, ownerId: last.ownerId, name: last.cardName, theme: 'gold', listingIds: null,
        minOrderMinor: 0, rewards: slots, active: false, createdAt: rewards[0]!.at, updatedAt: last.at,
      },
      shopName: last.shopName, stamps: 0, round: last.round, total: 0, next: null, waiting: 0, rewards, ended: true,
    };
  });
}

/** Every card this buyer has a stamp or a reward on, across every shop they bought from. */
export async function walletLoyalty(repository: Repo, buyerId: string): Promise<CardProgress[]> {
  const orders = await repository.listOrdersForBuyer(buyerId);
  const shops = [...new Set(orders.filter((order) => order.status === 'delivered').map((order) => order.sellerId))];
  const rows = await Promise.all(shops.map(async (ownerId) => {
    const cards = await loadCards(repository, ownerId);
    const [running, issued] = await Promise.all([
      cards.length ? syncLoyalty(repository, buyerId, ownerId, { orders, cards }) : [],
      loadIssued(repository, ownerId),
    ]);
    return [...running, ...endedCards(issued.filter((entry) => entry.buyerId === buyerId), cards)];
  }));
  return rows.flat().filter((row) => row.total > 0 || row.rewards.length > 0);
}

/** A reward an order at checkout would bring, and whether it goes with the offers on it. */
export interface CheckoutReward {
  cardId: string;
  cardName: string;
  stamp: number;
  reward: LoyaltyReward;
  /** Paid with this order beside its offers. False: it clashes with them, and the buyer picks. */
  fits: boolean;
  /** The offers on this order it clashes with, in words. */
  clashWith: string[];
  /** What those offers take off this order. */
  clashMinor: number;
  /** The buyer gave up an offer for this one. */
  tookOverOffer: boolean;
  /** Money off this order for a money-off reward: now when it fits, or if picked over the offer. */
  offMinor: number;
}

/**
 * What loyalty rewards an order at checkout would bring, worked out as if the
 * buyer's other orders on their way arrive first and this one after them.
 * `gone` are rewards another order has just taken. Null when the shop runs no
 * live card.
 */
export async function checkoutLoyalty(
  repository: Repo, order: Order, gone?: ReadonlySet<string>,
): Promise<(CheckoutReward & { id: string })[] | null> {
  const cards = (await loadCards(repository, order.sellerId)).filter((card) => card.active);
  if (cards.length === 0) return null;
  const owner = await repository.getUserById(order.sellerId);
  if (!(await cardsLive(repository, owner))) return null;
  const mine = (await repository.listOrdersForBuyer(order.buyerId)).filter((other) => other.sellerId === order.sellerId && other.id !== order.id);
  const claimed = new Set([...claimsOf(mine, true).keys(), ...(gone ?? [])]);
  const base = Date.now();
  const coming = mine
    .filter((other) => other.status !== 'delivered' && !isStopped(other.status) && other.placedAt !== null)
    .sort((a, b) => (a.placedAt ?? '').localeCompare(b.placedAt ?? ''))
    .map((other, index) => ({ ...other, status: 'delivered' as const, completedAt: new Date(base + index + 1).toISOString() }));
  const self = { ...order, status: 'delivered' as const, completedAt: new Date(base + coming.length + 1).toISOString() };
  const history = [...mine.filter((other) => other.status === 'delivered'), ...coming, self];
  const perks = appliedPerks(order.appliedOffers);
  const rows: (CheckoutReward & { id: string })[] = [];
  for (const card of cards) {
    const here = replayCard(card, history, claimed).at.get(order.id);
    if (!here) continue;
    const value = Math.max(0, orderValue(order) - (order.offerDiscountMinor ?? 0));
    const row = (entry: { id: string; stamp: number; reward: LoyaltyReward }, fits: boolean): CheckoutReward & { id: string } => {
      const drop = offersToDrop(entry.reward);
      const clashing = fits ? [] : (order.appliedOffers ?? []).filter((offer) => offer.savedMinor > 0
        && (drop === 'all' || drop.includes(offer.perk ?? offerPerk(offer))));
      return {
        id: entry.id, offMinor: rewardOffMinor(entry.reward, fits ? value : orderValue(order)),
        cardId: card.id, cardName: card.name, stamp: entry.stamp, reward: entry.reward, fits,
        clashWith: clashing.map((offer) => offer.label), clashMinor: clashing.reduce((sum, offer) => sum + offer.savedMinor, 0),
        tookOverOffer: fits && Boolean(order.offersDropped)
          && (order.offersDropped === 'all' || drop === 'all' || drop.some((perk) => (order.offersDropped as Perk[]).includes(perk))),
      };
    };
    for (const entry of here.paid) rows.push(row(entry, true));
    for (const entry of here.held) if (perks.length > 0) rows.push(row(entry, false));
  }
  return rows;
}

/** The offers to give up for every clashing reward this order would bring. */
export function dropFor(rows: readonly CheckoutReward[]): Perk[] | 'all' | null {
  const clashing = rows.filter((row) => !row.fits);
  if (clashing.length === 0) return null;
  if (clashing.some((row) => offersToDrop(row.reward) === 'all')) return 'all';
  return [...new Set(clashing.map((row) => rewardPerk(row.reward.kind)).filter((perk): perk is Perk => perk !== null))];
}

/**
 * Takes the money-off rewards this checkout brings off its price, and drops
 * any it brought before that it no longer does. True when the price moved.
 */
export function applyLoyaltyOff(order: Order, rows: readonly (CheckoutReward & { id: string })[] | null): boolean {
  if (order.placedAt !== null) return false;
  const applied: LoyaltyApplied[] = (rows ?? []).filter((row) => row.fits && row.offMinor > 0).map((row) => ({
    rewardId: row.id, cardId: row.cardId, cardName: row.cardName, stamp: row.stamp,
    label: `${rewardWords(row.reward, rupees)} · ${row.cardName}`, valueMinor: row.offMinor,
  }));
  const off = Math.min(orderValue(order), applied.reduce((sum, row) => sum + row.valueMinor, 0));
  const moved = off !== (order.loyaltyOffMinor ?? 0);
  if (applied.length) { order.loyaltyApplied = applied; order.loyaltyOffMinor = off; } else { delete order.loyaltyApplied; delete order.loyaltyOffMinor; }
  return moved;
}

/** Works out a checkout's loyalty money off again, as it stands now. */
export async function refreshLoyaltyOff(repository: Repo, order: Order, gone?: ReadonlySet<string>): Promise<boolean> {
  return applyLoyaltyOff(order, await checkoutLoyalty(repository, order, gone).catch(() => null));
}
