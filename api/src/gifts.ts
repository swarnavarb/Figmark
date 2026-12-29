import { type StoreGift } from '../../shared/billing.js';
import { storeCreditLeft, type StoreCredit } from '../../shared/play.js';
import type { User } from '../../shared/models.js';
import { changeUser } from './change.js';
import { mutateList } from './community.js';
import type { getRepository } from './data/index.js';
import { notify, type NoticeDraft } from './functions/notify.js';
import { everyStep } from './jobs.js';

/**
 * Money and credit a store sends somebody by hand: the credit in their wallet,
 * the store's list of what it sent, and the person's list of what they got.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export const GIFTS_PREFIX = 'store-gifts-';
export const GIFTS_IN_PREFIX = 'gifts-in-';

export async function loadGifts(repository: Repo, id: string): Promise<StoreGift[]> {
  const saved = await repository.getSiteContent(id);
  const list = (saved?.data as { gifts?: StoreGift[] } | undefined)?.gifts;
  return Array.isArray(list) ? list : [];
}
/** Everything this owner's stores have paid out or credited. */
export const giftsFrom = (repository: Repo, ownerId: string): Promise<StoreGift[]> => loadGifts(repository, `${GIFTS_PREFIX}${ownerId}`);

export const refundCreditAt = (user: Pick<User, 'storeCredits'> | null, storeId: string) => (user?.storeCredits ?? [])
  .filter((credit) => credit.refund && credit.storeId === storeId).reduce((sum, credit) => sum + storeCreditLeft(credit), 0);

/** Takes money paid back off somebody's refund credit, oldest first. False when they no longer have that much. */
export async function takeRefundCredit(repository: Repo, userId: string, storeId: string, gift: Pick<StoreGift, 'id' | 'amountMinor'>, at: string): Promise<boolean> {
  return Boolean(await changeUser(repository, userId, (person) => {
    if ((person.storeCredits ?? []).some((credit) => credit.spends.some((spend) => spend.orderId === gift.id))) return person;
    if (refundCreditAt(person, storeId) < gift.amountMinor) return null;
    let left = gift.amountMinor;
    return {
      ...person,
      storeCredits: [...person.storeCredits!].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((credit) => {
        const take = credit.refund && credit.storeId === storeId ? Math.min(left, storeCreditLeft(credit)) : 0;
        if (take <= 0) return credit;
        left -= take;
        return { ...credit, spentMinor: credit.spentMinor + take, spends: [...credit.spends, { orderId: gift.id, itemName: 'Paid back to you', amountMinor: take, at }] };
      }),
    };
  }));
}

export const mutateGifts = (repository: Repo, id: string, by: string, change: (list: StoreGift[]) => StoreGift[]) =>
  mutateList<StoreGift>(repository, id, 'gifts', 2_000, by, change);

/** A gift as it was sent: what it says in both logs, the credit it is if it is credit, and the words that tell of it. */
export interface GiftJob { gift: StoreGift; credit?: StoreCredit; notice: Pick<NoticeDraft, 'kind' | 'title' | 'body' | 'link'> }

export const logGift = (repository: Repo, id: string, gift: StoreGift) =>
  mutateGifts(repository, id, gift.by, (list) => (list.some((entry) => entry.id === gift.id) ? list : [...list, gift]));

/** Credit into a wallet, once however often it is given. */
export const giveCredit = (repository: Repo, userId: string, credit: StoreCredit) => changeUser(repository, userId, (person) =>
  ((person.storeCredits ?? []).some((entry) => entry.id === credit.id) ? person : { ...person, storeCredits: [...(person.storeCredits ?? []), credit] }));

/** What follows a gift that was sent: both sides' lists have it, and the person is told. */
export const afterGiving = (repository: Repo, { gift, notice }: GiftJob, again = false) => everyStep([
  () => logGift(repository, `${GIFTS_PREFIX}${gift.ownerId}`, gift),
  () => logGift(repository, `${GIFTS_IN_PREFIX}${gift.recipientId}`, gift),
  () => notify(repository, [gift.recipientId], notice, { key: `gift:${gift.id}`, once: again }),
]);

/**
 * The clock's half of sending a gift that was cut short: it was sent if the
 * credit moved, or the store's own list has it.
 */
export async function finishGift(repository: Repo, job: GiftJob): Promise<void> {
  const { gift, credit } = job;
  const person = credit || gift.fromCredit ? await repository.getUserById(gift.recipientId) : null;
  const sent = credit ? person?.storeCredits?.some((entry) => entry.id === gift.id)
    : gift.fromCredit ? person?.storeCredits?.some((entry) => entry.spends.some((spend) => spend.orderId === gift.id))
    : (await loadGifts(repository, `${GIFTS_PREFIX}${gift.ownerId}`)).some((entry) => entry.id === gift.id);
  if (sent) await afterGiving(repository, job, true);
}

/** Store credit a buyer chose in place of a refund: written on the order, then into their wallet. */
export interface ChosenCreditJob { orderId: string; creditId: string; gift: StoreCredit }

/** The clock's half: the order says store credit, so it has to be in their wallet. */
export async function finishChosenCredit(repository: Repo, { orderId, creditId, gift }: ChosenCreditJob): Promise<void> {
  const order = await repository.getOrder(orderId);
  if (order?.credits?.find((entry) => entry.id === creditId)?.chosen === 'store_credit') await giveCredit(repository, order.buyerId, gift);
}
