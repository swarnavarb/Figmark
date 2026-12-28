import type { Lot, User } from '../../shared/models.js';
import { rightsIn } from '../../shared/service-stores.js';
import { supplierIdOf } from '../../shared/services.js';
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
  // Booked again after turning it down is a new booking, and news.
  if (was === is && !(before?.acceptance === 'declined' && lot.forwarder?.acceptance !== 'declined')) return;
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

/** The people an owner named on a lot, by the part they play. */
const namedOn = (lot: Lot | null) => ({
  supplier: lot ? supplierIdOf(lot) : null,
  handler: lot?.handler?.handlerUserId ?? null,
});

/**
 * Tells the supplier and the handler a lot names that they are on it now, or
 * no longer are. `before` is the lot as it was, null for one just opened.
 * Somebody moved from one part to the other hears only what they do now.
 */
export async function tellCrew(repository: Repo, before: Lot | null, lot: Lot, byUserId: string): Promise<void> {
  const was = namedOn(before);
  const is = namedOn(lot);
  if (was.supplier === is.supplier && was.handler === is.handler) return;
  const shop = (await repository.getUserById(lot.sellerId))?.sellerProfile?.storefrontName ?? 'A shop';
  const still = new Set([is.supplier, is.handler]);
  for (const role of ['supplier', 'handler'] as const) {
    if (was[role] === is[role]) continue;
    const part = role === 'supplier' ? 'supplier' : 'handler';
    if (was[role] && !still.has(was[role])) {
      await notify(repository, [was[role]], {
        kind: 'service_store',
        title: `${shop} took you off ${lotTag(lot.name)}`,
        body: 'You are no longer named on this lot, so there is nothing more to do on it.',
        link: '/services/mine',
      }, { except: byUserId });
    }
    if (is[role]) {
      await notify(repository, [is[role]], {
        kind: 'service_store',
        title: `${shop} made you the ${part} of ${lotTag(lot.name)}`,
        body: 'Open it to see what is in it and what is yours to do.',
        link: `/services/crew/${encodeURIComponent(lot.sellerId)}/${encodeURIComponent(lot.id)}?role=${role}`,
      }, { except: byUserId });
    }
  }
}
