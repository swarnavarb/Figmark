import {
  DIRECT_STAGES,
  DIRECT_STAGE_LABELS,
  LOT_STAGES,
  LOT_STAGE_LABELS,
  type DirectStage,
  type FulfilmentStage,
  type LotStage,
} from './enums.js';
import type { Lot, Order, StageEvent, StageEventKind } from './models.js';
import { currentStepOf, lotEndIndex, lotOffset, routeOf } from './routes.js';

/**
 * A lot that is finished: closed, or every item in it delivered. Nothing more
 * is filed into it or moved along it, and it lists under Completed.
 */
export function lotIsDone(lot: Pick<Lot, 'status' | 'stage'>): boolean {
  return lot.status === 'closed' || lot.status === 'cancelled' || lot.stage === 'delivered';
}

/**
 * Where a lot is, in the few words its buyers are shown.
 *
 * Coarser than the route on purpose: a buyer wants to know whether the box is
 * still being filled, has been shut and is getting ready to go, is on its
 * way, or has arrived - not which of the seller's eleven steps it is on.
 */
export type LotBuyerPhase = 'filling' | 'reopened' | 'closed' | 'in_transit' | 'received' | 'cancelled';

export const LOT_PHASE_LABELS: Record<LotBuyerPhase, string> = {
  filling: 'Filling',
  reopened: 'Reopened',
  closed: 'Closed',
  in_transit: 'In transit',
  received: 'Received',
  cancelled: 'Called off',
};

/**
 * The four a lot goes through, in order - the stops on a buyer's track.
 * Reopened is not a stop of its own: it is the first stop again.
 */
export const LOT_PHASES: readonly LotBuyerPhase[] = ['filling', 'closed', 'in_transit', 'received'];

/** What each one means, in a line a buyer reads under it. */
export const LOT_PHASE_HINTS: Record<LotBuyerPhase, string> = {
  filling: 'Still taking orders - the box is filling up.',
  reopened: 'The seller opened it again for a few more orders. It closes again before it ships.',
  closed: 'Sealed and taped - being prepped for dispatch.',
  in_transit: 'On its way across.',
  received: 'Landed - items are being sent out to their buyers.',
  cancelled: 'This lot was called off.',
};

export function lotPhase(
  lot: Pick<Lot, 'status' | 'stage' | 'route' | 'currentStep'> & { stageHistory?: readonly StageEvent[] },
  /** Read for a buyer: a close the seller can still take back has not happened yet for them. */
  options: { asBuyer?: boolean; now?: number } = {},
): LotBuyerPhase {
  if (lot.status === 'cancelled') return 'cancelled';
  if (lot.stage === 'delivered' || lot.status === 'closed') return 'received';
  const route = routeOf(lot);
  const at = currentStepOf(lot);
  const offset = lotOffset(route);
  // Not one of its own steps taken: still filling, unless the seller shut it.
  if (at < offset) {
    if (lot.status !== 'filled') {
      const history = lot.stageHistory ?? [];
      // A reopen the seller can still take back has not happened yet for a buyer: still closed.
      if (options.asBuyer && history.some((event) => event.reopenedLot && isPendingUndo(event, options.now))) return 'closed';
      return wasReopened(history) ? 'reopened' : 'filling';
    }
    const history = lot.stageHistory ?? [];
    const pending = (event: StageEvent) => Boolean(event.closedLot) && isPendingUndo(event, options.now);
    if (!options.asBuyer || !history.some(pending)) return 'closed';
    // Not closed yet for a buyer: as it stood before the close.
    return wasReopened(history.filter((event) => !pending(event))) ? 'reopened' : 'filling';
  }
  /* The steps are the seller's own words, so where the lot is is read from
     what the steps it has taken say: nothing about leaving yet is a box shut
     and waiting; anything about arriving is a box that has landed. Past the
     lot's last step its items are being worked one by one at the far end. */
  if (at > lotEndIndex(route)) return 'received';
  const taken = route.steps.slice(offset, at + 1).map((step) => step.name);
  if (taken.some((name) => ARRIVED.test(name))) return 'received';
  if (taken.some((name) => LEFT.test(name))) return 'in_transit';
  return 'closed';
}

/** Still taking orders: filling for the first time, or opened again after a close. */
export function lotTakesOrders(phase: LotBuyerPhase): boolean {
  return phase === 'filling' || phase === 'reopened';
}

/** The last close or reopen in a lot's history was a reopen. */
function wasReopened(history: readonly StageEvent[]): boolean {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const event = history[index]!;
    if (event.reopenedLot || event.note === 'Lot reopened for orders.') return true;
    if (event.closedLot || event.note === 'Lot closed – prepping for dispatch.') return false;
  }
  return false;
}

const LEFT = /dispatch|ship|transit|sail|flight|flown|fly|depart|forwards?\b|on (its|the) way|left/i;
const ARRIVED = /receiv|land|arriv|customs|clear|destination warehouse/i;

/** Said wherever something is added to a lot that is closed. */
export const LOT_CLOSED_MESSAGE = 'This lot is closed, so nothing can be added to it. Reopen the lot to add orders - its customers are told it reopened, and it shows on their tracking.';

/** How long a step forward can be taken back before it shows on the timeline. */
export const UNDO_WINDOW_MS = 3 * 60 * 1000;

/** Whether an event is still inside its undo window, and so not shown yet. */
export function isPendingUndo(event: Pick<StageEvent, 'undoUntil'>, now: number = Date.now()): boolean {
  return Boolean(event.undoUntil) && Date.parse(event.undoUntil!) > now;
}

/**
 * An order as its buyer may see it: a dispatch still inside its undo window
 * has not happened yet for them. The seller was promised "buyers see it in
 * 3:00", so the status, the tick and the courier all wait with the timeline.
 */
export function asBuyerSees<T extends Pick<Order, 'status' | 'checkpoints' | 'shipment' | 'stageHistory'>>(
  order: T,
  now: number = Date.now(),
): T {
  /* Delivered since: that is not held back, and a dispatch can no longer be
     taken back once it is - rolling the order back to before its dispatch
     would show a parcel that has arrived as one still to be sent. */
  if (order.status === 'delivered') return order;
  const pending = order.stageHistory.find((event) => event.undoBefore && isPendingUndo(event, now));
  if (!pending?.undoBefore) return order;
  const before = pending.undoBefore;
  return {
    ...order,
    status: before.status,
    checkpoints: { ...(order.checkpoints ?? {}), dispatched: before.dispatchedAt },
    shipment: before.shipment,
  };
}

/** A history as a timeline shows it: everything except what can still be undone. */
export function settledHistory<T extends Pick<StageEvent, 'undoUntil'>>(events: readonly T[], now: number = Date.now()): T[] {
  return events.filter((event) => !isPendingUndo(event, now));
}

/**
 * Partition key for an order with no shipment lot behind it.
 *
 * `orders` is partitioned by `/lotId`, so a direct domestic sale still needs a
 * value. A single shared sentinel keeps those orders in one partition, which is
 * fine because nothing ever asks for "the manifest of all direct sales".
 */
export const DIRECT_LOT_ID = 'direct';

/**
 * An import that has been sold and has no lot behind it yet.
 *
 * Distinct from `direct`, and the distinction is the whole point: a direct sale
 * ships off a shelf and will never be in a lot, while this one is waiting for
 * the next run to be opened. Filed under `direct` - which is what happened
 * before this existed - the buyer was shown a three-step domestic timeline for
 * something crossing an ocean, and the item was invisible to the screen where
 * a shop fills a lot.
 */
export const AWAITING_LOT_ID = 'awaiting_lot';

export function isDirect(order: Pick<Order, 'lotId'>): boolean {
  return order.lotId === DIRECT_LOT_ID;
}

/** Sold, bound for a lot, not yet in one. */
export function awaitingLot(order: Pick<Order, 'lotId'>): boolean {
  return order.lotId === AWAITING_LOT_ID;
}

/** In a real lot, as opposed to either sentinel. */
export function inLot(order: Pick<Order, 'lotId'>): boolean {
  return !isDirect(order) && !awaitingLot(order);
}

/**
 * How far an item with no lot can honestly be tracked.
 *
 * Two steps, and then it stops. Everything after "received at the warehouse"
 * is a fact about a consignment, and this item is not in one - so the timeline
 * ends here and the screen says why, rather than drawing five hollow circles
 * that imply a journey nobody has booked.
 */
export const PRE_LOT_STAGES: readonly LotStage[] = ['ordering', 'china_wh_received'];

/** The stage vocabulary an order is tracked against. */
export function stagesFor(order: Pick<Order, 'lotId'>): readonly FulfilmentStage[] {
  if (isDirect(order)) return DIRECT_STAGES;
  return awaitingLot(order) ? PRE_LOT_STAGES : LOT_STAGES;
}

export function labelFor(stage: FulfilmentStage): string {
  return (
    (LOT_STAGE_LABELS as Record<string, string>)[stage] ??
    (DIRECT_STAGE_LABELS as Record<string, string>)[stage] ??
    stage
  );
}

/**
 * How far through its pipeline an order is, 0-1.
 *
 * Read from the order's own history rather than its current stage, so an item
 * moved into a later shipment does not appear to go backwards: progress is the
 * furthest stage it has ever reached.
 */
export function progressOf(order: Pick<Order, 'lotId' | 'stage' | 'stageHistory'>): number {
  const stages = stagesFor(order);
  const reached = [order.stage, ...order.stageHistory.map((event) => event.stage)]
    .map((stage) => stages.indexOf(stage))
    .filter((index) => index >= 0);
  if (reached.length === 0) return 0;
  return (Math.max(...reached) + 1) / stages.length;
}

/** The furthest stage the order has reached, for rendering the timeline. */
export function furthestStage(
  order: Pick<Order, 'lotId' | 'stage' | 'stageHistory'>,
): FulfilmentStage {
  const stages = stagesFor(order);
  const best = [order.stage, ...order.stageHistory.map((event) => event.stage)].reduce(
    (furthest, stage) => (stages.indexOf(stage) > stages.indexOf(furthest) ? stage : furthest),
    stages[0]!,
  );
  return best;
}

export type { DirectStage, FulfilmentStage, LotStage };

/**
 * What kind of event this is, for a history that may predate the field.
 *
 * Everything written before `kind` existed was either a step transition or a
 * step transition carrying a note, and both read correctly as what they were:
 * the lot events are the new thing, and they always carry the field.
 */
export function kindOf(event: Pick<StageEvent, 'kind' | 'note'>): StageEventKind {
  return event.kind ?? (event.note ? 'note' : 'step');
}

/** True for the events that say the item changed hands between lots. */
export function isLotEvent(event: Pick<StageEvent, 'kind' | 'note'>): boolean {
  const kind = kindOf(event);
  return kind === 'joined' || kind === 'moved';
}
