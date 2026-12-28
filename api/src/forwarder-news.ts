import type { Lot, User } from '../../shared/models.js';
import { rightsIn } from '../../shared/service-stores.js';
import { lotTag } from '../../shared/routes.js';
import type { getRepository } from './data/index.js';
import { notify } from './functions/notify.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** The forwarder's owner and every member who does its work. */
const crewOf = (owner: User): string[] => [
  owner.id,
  ...(owner.forwarderProfile?.team ?? []).filter((member) => rightsIn(owner, 'forwarder', member.userId).includes('work')).map((member) => member.userId),
];

/**
 * Tells the forwarders a change of booking on a lot concerns: whoever was on
 * it and no longer is, and whoever is on it now and was not. `before` is the
 * booking as it was, null for a lot just opened. One that had already turned
 * the lot down is not told it has lost it.
 */
export async function tellForwarders(
  repository: Repo, before: Lot['forwarder'] | null, lot: Lot, byUserId: string, lane = '',
): Promise<void> {
  const was = before?.forwarderUserId ?? null;
  const is = lot.forwarder?.forwarderUserId ?? null;
  if (was === is) return;
  const people = new Map((await repository.listUsersByIds([lot.sellerId, was, is].filter((id): id is string => Boolean(id))))
    .map((person) => [person.id, person]));
  const shop = people.get(lot.sellerId)?.sellerProfile?.storefrontName ?? 'A shop';
  const dropped = was && before?.acceptance !== 'declined' ? people.get(was) : null;
  if (dropped) {
    await notify(repository, crewOf(dropped), {
      kind: 'service_store',
      title: `${shop} took you off ${lotTag(lot.name)}`,
      body: 'You are no longer booked on this lot, so there is nothing more to do on it.',
      link: `/services/store/forwarder/${dropped.id}`,
    }, { except: byUserId });
  }
  const booked = is ? people.get(is) : null;
  if (booked) {
    await notify(repository, crewOf(booked), {
      kind: 'service_store',
      title: lot.forwarder?.acceptance === 'pending' ? `${shop} wants you on ${lotTag(lot.name)}` : `${shop} booked you on ${lotTag(lot.name)}`,
      body: lane || 'Open it to see the weight and pieces.',
      link: `/services/store/forwarder/${booked.id}`,
    }, { except: byUserId });
  }
}
