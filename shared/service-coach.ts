import type { StoreKind } from './service-stores.js';
import type { ServiceFacts, ServiceQuestAction, ServiceQuestView } from './service-growth.js';

/**
 * The coach for a forwarder or a studio: what the business should do next.
 *
 * The shop coach reads listings and orders; this one reads the store's own
 * work - requests waiting on it, payments to confirm, quotes nobody answered,
 * parcels to put in a lot, customers to rate back - and its record. Every tip
 * ends in a button that opens the console's own tab for it, like the shop
 * coach's, and costs nothing: rules, worked out on the server, no model.
 *
 * A person can run a shop, a forwarding company and a studio from one
 * account. Every tip carries the business it is for, so a list that mixes
 * them never leaves anybody guessing which one a tip is about.
 */

/** Which business a tip is for. */
export type BusinessKind = 'shop' | StoreKind;

export const BUSINESS_LABELS: Record<BusinessKind, string> = {
  shop: 'Shop', forwarder: 'Freight forwarder', artist: 'Artist studio',
};

/** One business an account runs or works in, as the coaches and the switcher list it. */
export interface BusinessRef {
  kind: BusinessKind;
  ownerId: string;
  name: string;
  isOwner: boolean;
  /** Whether this person may open its coach: always the owner; crew only when the owner shares it. */
  coach: boolean;
  /** Whether the owner shares the coach with the crew. */
  coachCrew: boolean;
  /** Where its console - and the coach in it - is. */
  link: string;
}

export type ServiceCoachArea = 'urgent' | 'work' | 'reviews' | 'marketing' | 'store';
export const SERVICE_COACH_AREAS: Record<ServiceCoachArea, string> = {
  urgent: 'Do now', work: 'Work', reviews: 'Reviews', marketing: 'Marketing', store: 'Store',
};

export interface ServiceCoachTip {
  id: string;
  area: ServiceCoachArea;
  priority: number;
  title: string;
  why: string;
  action: ServiceQuestAction;
  label: string;
  /** The business it is for: always set, so a mixed list can say so. */
  business: { kind: BusinessKind; ownerId: string; name: string };
}

/** What is waiting on the store right now, counted from its open requests. */
export interface ServiceQueue {
  /** Customers said they paid and nobody has confirmed it. */
  paymentsToConfirm: number;
  /** Orders the artist cancelled after they were paid for, with the money still to send back. */
  refundsToSend: number;
  /** New requests nobody has answered or quoted. */
  newRequests: number;
  /** Custom quotes asked for and not answered. */
  quotesWaiting: number;
  /** Paid work not started (artist) or received parcels not in a lot (forwarder). */
  toStart: number;
  /** Ready to ship with no tracking yet. */
  toShip: number;
  /** Finished jobs where the customer has not been rated back. */
  toRateBack: number;
  /** Open requests with nobody on the team assigned. */
  unassigned: number;
  /** Delivered jobs the customer has not rated yet. */
  awaitingReview: number;
  /** Ratings of two stars or less in the last 30 days. */
  lowRatings: number;
  /** Open disputes the store is in. */
  disputesOpen: number;
}

export const emptyQueue = (): ServiceQueue => ({
  paymentsToConfirm: 0, refundsToSend: 0, newRequests: 0, quotesWaiting: 0, toStart: 0, toShip: 0, toRateBack: 0,
  unassigned: 0, awaitingReview: 0, lowRatings: 0, disputesOpen: 0,
});

export const SERVICE_ACTION_LABELS: Record<Exclude<ServiceQuestAction, null>, string> = {
  requests: 'Open requests', quotes: 'Open quotes', lots: 'Open lots', channel: 'Open channel', share: 'Share your page',
  settings: 'Store settings', routes: 'Edit routes', services: 'Edit services', portfolio: 'Open portfolio', coach: 'Open coach',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The tips, highest first. `quests` is the store's board, so a quest that is
 * nearly done can be pointed at.
 */
export function serviceCoachTips(
  business: ServiceCoachTip['business'],
  facts: ServiceFacts,
  queue: ServiceQueue,
  quests: ServiceQuestView | null,
): ServiceCoachTip[] {
  const tips: ServiceCoachTip[] = [];
  const add = (tip: Omit<ServiceCoachTip, 'business' | 'label'> & { label?: string }) =>
    tips.push({ ...tip, label: tip.label ?? (tip.action ? SERVICE_ACTION_LABELS[tip.action] : 'Open'), business });
  const fwd = facts.kind === 'forwarder';
  const job = fwd ? 'parcel' : 'job';

  // Do now: money and people waiting.
  if (queue.paymentsToConfirm) add({ id: 'confirm-pay', area: 'urgent', priority: 100, action: 'requests',
    title: `Confirm ${plural(queue.paymentsToConfirm, 'payment')}`,
    why: 'Customers say they have paid. Check your UPI or bank and confirm, so the work can move - an unconfirmed payment is the commonest reason a customer opens a dispute.' });
  if (queue.refundsToSend) add({ id: 'refunds', area: 'urgent', priority: 99, action: 'requests',
    title: `Send back ${plural(queue.refundsToSend, 'refund')}`,
    why: 'You cancelled after the customer paid. Send the money back and attach the proof on the order - left too long, it counts as a warning on your account.' });
  if (queue.disputesOpen) add({ id: 'disputes', area: 'urgent', priority: 98, action: 'requests',
    title: `Answer ${plural(queue.disputesOpen, 'open dispute')}`,
    why: 'A dispute you do not take part in is decided on the other side\'s word, and a lost one takes 15 off your trust score and holds your rank back. Reply with photos and tracking.' });
  if (queue.newRequests) add({ id: 'new-requests', area: 'urgent', priority: 92, action: 'requests',
    title: `Reply to ${plural(queue.newRequests, 'new request')}`,
    why: fwd ? 'Customers book the forwarder who answers first. Accept, quote or ask a question today.' : 'Collectors commission the artist who answers first. Quote it or ask what they have in mind.' });
  if (queue.quotesWaiting) add({ id: 'quotes', area: 'urgent', priority: 90, action: 'quotes',
    title: `Send ${plural(queue.quotesWaiting, 'custom quote')}`,
    why: 'Somebody asked you for a rate. A quote answered the same day is the one that gets booked - and it counts toward your quote quests.' });
  if (queue.toShip) add({ id: 'ship', area: 'urgent', priority: 88, action: 'requests',
    title: `Ship ${plural(queue.toShip, job)} and add tracking`,
    why: 'Ready but not on its way. Adding the tracking number tells the customer and starts the clock that closes it.' });
  if (queue.toStart) add({ id: 'start', area: 'work', priority: 80, action: fwd ? 'lots' : 'requests',
    title: fwd ? `Put ${plural(queue.toStart, 'received parcel')} in a lot` : `Start ${plural(queue.toStart, 'paid job')}`,
    why: fwd ? 'Parcels waiting at your warehouse. Put them in this week\'s lot so their owners can follow it to India.' : 'They have paid. Mark it started so the customer knows it is on your bench.' });
  if (queue.unassigned >= 2) add({ id: 'assign', area: 'work', priority: 60, action: 'requests',
    title: `Assign ${plural(queue.unassigned, 'open request')}`,
    why: 'Nobody on the team owns these yet. Give each one a name so nothing waits because everybody thought somebody else had it.' });

  // Reviews and record.
  if (queue.lowRatings) add({ id: 'low', area: 'reviews', priority: 85, action: 'requests',
    title: `Answer ${plural(queue.lowRatings, 'low rating')}`,
    why: 'A one- or two-star rating takes XP away and pulls your trust down. Message the customer, put it right, and say what you changed in your channel.' });
  if (queue.toRateBack) add({ id: 'rate-back', area: 'reviews', priority: 55, action: 'requests',
    title: `Rate ${plural(queue.toRateBack, 'customer')} back`,
    why: 'Rating your customers opens their rating of you, earns the Fair both ways honour and counts toward this week\'s quest.' });
  if (queue.awaitingReview >= 2) add({ id: 'ask-review', area: 'reviews', priority: 45, action: 'requests',
    title: `Ask ${plural(queue.awaitingReview, 'customer')} for a rating`,
    why: 'Delivered, not rated. A short thank-you in chat with a line asking how it went is how a store gets past its first few ratings.' });
  if (facts.disputesLost > 0 && facts.trust < 80) add({ id: 'trust', area: 'reviews', priority: 40, action: 'channel',
    title: 'Win your trust back',
    why: `Your trust is ${facts.trust}/100 with ${plural(facts.disputesLost, 'dispute')} lost. Clean finished jobs and good ratings lift it; post photos of packing and weighing so customers see the care.` });

  // Store setup.
  if (!facts.setup.payment) add({ id: 'payment', area: 'store', priority: 70, action: 'settings',
    title: 'Add your payment details', why: 'Customers cannot pay you here until you add UPI or bank details.' });
  if (!facts.setup.offer) add({ id: 'offer', area: 'store', priority: 68, action: fwd ? 'routes' : 'services',
    title: fwd ? 'List a route with a rate' : 'List a service with a starting price',
    why: fwd ? 'A route with a rate per kg is what customers book without having to ask.' : 'A service with a starting price is what collectors can commission straight away.' });
  if (!facts.setup.logo || !facts.setup.cover) add({ id: 'look', area: 'store', priority: 35, action: 'settings',
    title: 'Finish your page', why: 'A logo and a cover photo make your page look like a business people can trust with their goods.' });
  if (!facts.setup.about) add({ id: 'about', area: 'store', priority: 33, action: 'settings',
    title: 'Write your About', why: 'Say where you work from, what you handle and how long you have done it - it is the first thing a new customer reads.' });
  if (fwd && facts.lanes > 0 && facts.coverPlans === 0) add({ id: 'cover', area: 'store', priority: 38, action: 'routes',
    title: 'Offer transit cover', why: 'Customers trust a forwarder that stands behind the parcel. Even a free cover plan sets you apart in search.' });
  if (!fwd && facts.portfolio < 3) add({ id: 'gallery', area: 'store', priority: 50, action: 'portfolio',
    title: 'Show more of your work', why: 'Collectors commission what they can see. Three or more finished pieces on your page make the first commission far likelier.' });

  // Marketing.
  if (facts.posts === 0) add({ id: 'first-post', area: 'marketing', priority: 42, action: 'channel',
    title: 'Post in your channel', why: fwd ? 'Your cut-off day, this week\'s rate, a lot that landed - followers come back for updates.' : 'A finished piece, a work-in-progress shot - followers come back for the work.' });
  if (facts.followers < 20) add({ id: 'share', area: 'marketing', priority: 30, action: 'share',
    title: 'Share your page', why: 'Send your page to the groups your customers are in. Every follower sees your channel posts.' });
  if (fwd && facts.parcelLots > 0 && facts.lotsLanded > 0 && facts.posts < facts.lotsLanded) add({ id: 'lot-post', area: 'marketing', priority: 28, action: 'channel',
    title: 'Post when a lot lands', why: 'A photo of a landed lot is the best advert a forwarder has: it shows the next customer you deliver.' });

  // A quest that is nearly done.
  const near = quests?.quests
    .filter((quest) => !quest.done && quest.kind !== 'milestone' && quest.goal > 1 && quest.progress / quest.goal >= 0.5)
    .sort((a, b) => b.progress / b.goal - a.progress / a.goal)[0];
  if (near) add({ id: `quest-${near.id}`, area: 'marketing', priority: 25, action: near.action,
    title: `Nearly there: ${near.title}`, why: `${near.progress} of ${near.goal} done. ${near.blurb}` });
  const ready = quests?.quests.filter((quest) => quest.claimable).length ?? 0;
  if (ready) add({ id: 'collect', area: 'marketing', priority: 52, action: null, label: 'Collect',
    title: `Collect ${plural(ready, 'finished quest')}`, why: 'Finished quests pay XP toward your level once collected, on the Quests tab.' });

  return tips.sort((a, b) => b.priority - a.priority);
}

/** How the store is doing at a glance, 0-100: what is waiting on it, against what it has set up and earned. */
export function serviceHealth(facts: ServiceFacts, queue: ServiceQueue): number {
  let score = 60;
  score -= Math.min(30, queue.paymentsToConfirm * 8 + queue.newRequests * 4 + queue.quotesWaiting * 4 + queue.disputesOpen * 10);
  score += facts.setup.payment ? 5 : -10;
  score += facts.setup.offer ? 5 : -10;
  if (facts.rating !== null) score += Math.round((facts.rating - 3.5) * 10);
  score += Math.min(10, facts.posts);
  score -= facts.disputesLost * 5;
  return Math.max(0, Math.min(100, score));
}

/** Who may open a business's coach: its owner always, its crew only when the owner shares it. */
export function mayOpenCoach(input: { isOwner: boolean; onCrew: boolean; coachCrew: boolean | undefined }): boolean {
  return input.isOwner || (input.onCrew && input.coachCrew === true);
}
