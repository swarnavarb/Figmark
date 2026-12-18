import { LOT_STAGES, LOT_STAGE_LABELS, ORDER_CHECKPOINTS, type LotStage, type OrderCheckpoint } from './enums.js';
import type { BaseDocument, Lot } from './models.js';
import { COUNTRIES, countryFlag } from './countries.js';
import { placeWarehouse, renderButtonText, tagOldWarehouse } from './route-words.js';

/**
 * A route is the list of steps a lot travels through.
 *
 * Until now the ladder was a fixed seven-word enum, which is right for the
 * shape of the trade and wrong for the words: one seller runs air freight
 * through Guangzhou and another sends sea freight out of Yiwu with a customs
 * broker in between, and both were made to describe it as "QC & repack". A
 * route lets the seller write their own ladder once and reuse it on every
 * lot, and the buyer reads the same words the seller works.
 *
 * The lot is the tracking engine. An item in a lot has no timeline of its
 * own - it inherits the lot's, which is what makes moving thirty-four items
 * one click instead of thirty-four.
 *
 * Two rules keep this from becoming a second parallel system:
 *
 * 1. Every lot has a route. A lot with none uses `BUILT_IN_ROUTE`, which is
 *    `LOT_STAGES` spelled out - same length, same order, same labels - so every
 *    lot written before routes existed keeps exactly the timeline it has.
 * 2. `lot.stage` survives as the coarse summary the older screens read, and is
 *    computed from the route position rather than tracked separately. For the
 *    built-in route that mapping is the identity.
 */

/**
 * Which half of the journey a step belongs to.
 *
 * `pre` is everything that happens to one item on its own, before it joins a
 * lot. `post` is everything that happens to the whole lot once it has.
 *
 * This replaces the separate pre-lot template. One route now describes the
 * whole journey and says where it changes hands, which is what stopped the
 * two ladders overlapping: there is only one list, so no event can appear in
 * it twice.
 */
export type StepSide = 'pre' | 'post';

/**
 * The button that moves a step, when a button moves it.
 *
 * A route is a list of words until something advances it, and what actually
 * advances it is a person pressing a button: the piece lands at the warehouse,
 * the shop taps "China WH", and the buyer's timeline says "Received at
 * international warehouse" without anybody editing a timeline.
 *
 * The six are the physical checkpoints a shop already ticks per item. Binding
 * one to a step is what turns a tick into tracking; a step with no trigger is
 * moved by hand, from the ladder itself, which is right for the steps nobody
 * can mark from a warehouse floor ("customs cleared" is a phone call).
 *
 * `lot_move` is the seventh: the whole lot moving, which advances every item
 * in it at once. It is bound implicitly - every step in the lot's half of the
 * route is reached that way - so it is offered for reading rather than set.
 */
export type StepTrigger = OrderCheckpoint;

/**
 * Which kind of leg a stage box represents, for the icon on it.
 *
 * Purely cosmetic - it groups the same steps a route always had, it does not
 * add a second thing to track. A step with no stage renders as a stage of
 * one, which is how every route written before stages existed still opens.
 */
export const STAGE_ICONS = ['supplier', 'warehouse', 'transit', 'customs', 'delivery'] as const;
export type StageIcon = (typeof STAGE_ICONS)[number];


/** What each trigger button says, and what pressing it means. */
export const TRIGGER_LABELS: Record<StepTrigger, { button: string; means: string }> = {
  china_received: { button: '{origin} warehouse', means: 'the piece arrived at the overseas warehouse' },
  china_packed: { button: 'Packed at {origin}', means: 'it was boxed up before the lot left' },
  india_received: { button: '{dest} warehouse', means: 'it landed and you have it' },
  ready_to_dispatch: { button: 'Ready', means: 'it is checked and ready to go out' },
  packed: { button: 'Packed', means: 'it is boxed for the domestic courier' },
  dispatched: { button: 'Dispatched', means: 'it is on its way to the buyer' },
  delivered: { button: 'Delivered', means: 'it has reached the buyer' },
};

/** How many opening steps count as `pre` on a route written before sides. */
const LEGACY_PRE_STEPS = 2;

export interface RouteStep {
  id: string;
  name: string;
  /**
   * What actually happens at this step, in a sentence.
   *
   * Written for the buyer, who reads it on their timeline, and shown to the
   * seller while they are arranging the route so they can tell two similar
   * steps apart.
   */
  description: string;
  /** Index in the ladder. Stored so a reorder is a write, not a re-sort. */
  position: number;
  /**
   * Optional so every route stored before this existed still loads. Read it
   * through `sideOf`, never directly.
   */
  side?: StepSide;
  /**
   * The button that advances an item to this step.
   *
   * Absent means nobody can press this one into place: it is reached by hand
   * from the ladder, or by the whole lot moving. Set it and the shop's
   * existing tick becomes the thing that writes the buyer's tracking.
   */
  trigger?: StepTrigger;
  /**
   * The stage box this step is drawn inside, on the visual builder.
   *
   * Consecutive steps sharing a `stageId` render as one box; a step with none
   * is its own box. Grouping only - it changes nothing about `side`,
   * `trigger` or how the step is tracked, so a route saved before stages
   * existed opens exactly as it always did.
   */
  stageId?: string;
  /** The stage's name, carried on every step in it. */
  stageName?: string;
  stageIcon?: StageIcon;
  /**
   * Always present, never renamed or removed - "Order Placed" on every
   * template. The builder disables editing on a step carrying this.
   */
  locked?: boolean;
  /**
   * A hand-over to a carrier: the step where the seller enters the tracking
   * ID and shipper a `stepLot` call against it is stored with. Not every
   * "Dispatched" step is one - only where a route names an actual hand-off.
   */
  forward?: boolean;
  /**
   * What the buyer reads in the gap after this step, while it is the one
   * reached and the next has not happened yet.
   *
   * Optional: unset falls back to `DEFAULT_WAIT_MESSAGES` for this step's
   * trigger, which is blank for a trigger with no default and for a step
   * with no trigger at all - the ordinary case, where the gap is just the
   * line to the next rung and nothing is said in it.
   */
  waitMessage?: string;
  /**
   * True once the lot has broken back apart and this step is reached one
   * item at a time again - "Items leave the lot here" and everything from
   * it on, in the builder that draws that line. Only meaningful on a `post`
   * step; a `pre` step is already individual, and never needs it.
   *
   * Nothing downstream of tracking reads this - an item can already outrun
   * its lot's own position the moment one of its own checkpoints is ticked
   * (see `itemStepOn`), whether or not this flag is set. It exists only so
   * the line the seller drew while writing the route is still where they
   * left it the next time they open it.
   */
  lastMile?: boolean;
  /**
   * The words on the button that reaches this step, when the seller wants
   * their own - "Forwarder got it" rather than "China WH". Only read with a
   * `trigger`; unset falls back to the trigger's stock label everywhere the
   * button is drawn (see `stepButtonLabel`).
   */
  button?: string;
  /**
   * A button of the seller's own, beyond the seven checkpoints: "Photos sent
   * to buyer", "Gift wrapped". Pressed per item like any other and recorded
   * on the order under `custom:<step id>` (see `stepTickKey`). Only on a step
   * an item reaches on its own - never inside a lot, which moves its items
   * together - and dropped by `assignButtons` anywhere else.
   */
  custom?: boolean;
  /**
   * Who else may press this step's button besides the seller: the supplier
   * overseas, or the handler at the destination. The seller always can.
   */
  assignee?: StepAssignee;
  /**
   * How many days this step usually takes, from reaching it to reaching the
   * next - "Customs: usually 3". Optional, and only the seller's own guide:
   * it lets the board say a lot is running late, and lets a buyer read a
   * rough arrival instead of "In transit" with no end.
   */
  typicalDays?: number;
}

/** The longest a step may say it usually takes. */
export const TYPICAL_DAYS_MAX = 180;

/** A typical-days value as stored: a whole number of days, 1 to the max, or none. */
export function cleanTypicalDays(value: unknown): number | undefined {
  const days = Math.round(Number(value));
  return Number.isFinite(days) && days >= 1 ? Math.min(TYPICAL_DAYS_MAX, days) : undefined;
}

/** A step's name as two lots would both write it: case and spacing do not make it another step. */
export function stepNameKey(name: string): string {
  /* Events stored under the old built-in name still belong to its rung. */
  return tagOldWarehouse(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * How long each step has really taken on a shop's own lots, by step name.
 *
 * Read from each lot's history: the time from a move onto a step to the next
 * move off it. The middle value rather than the average, because one lot
 * stuck a month at customs should not make every lot's estimate a week late.
 * Rounded up, since an estimate a day early is the one buyers complain about.
 * A move still inside its undo window is not history yet, and a note is not a move.
 */
export function learnedStepDays(
  lots: readonly { stageHistory?: readonly { enteredAt: string; step?: string; kind?: string; undoUntil?: string }[] }[],
  now = Date.now(),
): Record<string, { days: number; lots: number }> {
  const spans = new Map<string, number[]>();
  for (const lot of lots) {
    const moves = (lot.stageHistory ?? [])
      .filter((event) => event.step && (event.kind ?? 'step') === 'step'
        && !(event.undoUntil && Date.parse(event.undoUntil) > now))
      .sort((a, b) => Date.parse(a.enteredAt) - Date.parse(b.enteredAt));
    for (let index = 0; index + 1 < moves.length; index += 1) {
      const ms = Date.parse(moves[index + 1]!.enteredAt) - Date.parse(moves[index]!.enteredAt);
      if (!Number.isFinite(ms) || ms < 0) continue;
      const key = stepNameKey(moves[index]!.step!);
      spans.set(key, [...(spans.get(key) ?? []), ms / 86_400_000]);
    }
  }
  const out: Record<string, { days: number; lots: number }> = {};
  for (const [key, list] of spans) {
    const sorted = [...list].sort((a, b) => a - b);
    const middle = sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
    out[key] = { days: Math.min(TYPICAL_DAYS_MAX, Math.max(1, Math.ceil(middle))), lots: sorted.length };
  }
  return out;
}

/**
 * Roughly how many days are left once a lot is at `at`: what is left of the
 * step it is on, plus every later step's usual time. Null when any step
 * still to come has no time given, since a total that silently skips one
 * would promise an arrival too early.
 */
export function daysLeftOn(route: HasSteps, at: number, daysIntoStep = 0): number | null {
  let total = 0;
  for (let index = Math.max(0, at); index < route.steps.length - 1; index += 1) {
    const days = route.steps[index]!.typicalDays;
    if (!days) return null;
    total += index === at ? Math.max(0, days - daysIntoStep) : days;
  }
  return total;
}

/**
 * The crew a button can be handed to. A forwarder can also be handed a step
 * inside the lot - the whole crate moving - since moving the crate is their job.
 */
export type StepAssignee = 'supplier' | 'handler' | 'forwarder';

/**
 * The key a step's button is recorded under on an order: the checkpoint it
 * is bound to, or `custom:<step id>` for a button of the seller's own. Null
 * for a step no button reaches.
 */
export function stepTickKey(step: Pick<RouteStep, 'id' | 'trigger' | 'custom'>): string | null {
  if (step.trigger) return step.trigger;
  return step.custom ? `custom:${step.id}` : null;
}

/** Every press an order has had, checkpoints and custom buttons together, keyed as `stepTickKey` keys them. */
export function ticksOf(order: {
  checkpoints?: Partial<Record<OrderCheckpoint, string | null>>;
  customTicks?: Record<string, string | null>;
} | null | undefined): Record<string, string | null> {
  const out: Record<string, string | null> = { ...(order?.checkpoints ?? {}) };
  for (const [id, at] of Object.entries(order?.customTicks ?? {})) out[`custom:${id}`] = at;
  return out;
}

/**
 * The label on the button that moves an item to this step.
 *
 * The seller's own words when they gave some, and otherwise the step's name:
 * the button says what happened, in the words the buyer reads for it, so it
 * can never say one thing and do another. The stock checkpoint word is only
 * the last resort, for a step with no name.
 */
export function stepButtonLabel(
  step: Pick<RouteStep, 'trigger' | 'button' | 'name' | 'custom'>,
  vars?: { origin?: string | null; destination?: string | null },
): string {
  const own = step.button?.trim();
  // Routes saved before the button was renamed still say it the long way.
  if (own) return own === 'Packed for the buyer' ? 'Packed' : renderButtonText(own, vars);
  if (!step.trigger && !step.custom) return '';
  const name = (step.name ?? '').trim();
  if (!name) return step.trigger ? renderButtonText(TRIGGER_LABELS[step.trigger].button, vars) : 'Done';
  /* On a button the country is its flag and long words take their short
     forms; with no lot to say which country, the word "origin" stands in. */
  const said = renderButtonText(name, vars);
  return shortButtonText(said);
}

/** The most a button made from a step's name says: a pill on a phone, not a sentence. */
export const BUTTON_TEXT_MAX = 24;
/** Past this it is cut to whole words whatever it loses: the most a seller's own button words may be. */
export const BUTTON_TEXT_HARD_MAX = 28;

/** Who did it, said at the start of a step's name - the button needs only what happened. */
const BUTTON_ACTOR = /^(?:the\s+)?(?:seller|supplier|shop|buyer|courier|(?:freight\s+)?forwarder|(?:domestic\s+)?handler)\s+(?=\S)/i;
/** A word a button should not end on. */
const BUTTON_TAIL = /\s+(?:to|at|from|in|on|for|with|by|of|and|&|the|a|an|into|onto)$/i;

/**
 * A step's name cut down to button size, in its own words rather than with an
 * ellipsis: the last part of a two-part name ("Purchases & ships to
 * forwarder" → "Ships to forwarder"), then without the actor ("Forwarder
 * consolidates" → "Consolidates"), then as many whole words as fit, never
 * ending on "to" or "the".
 */
export function shortButtonText(text: string, max = BUTTON_TEXT_MAX): string {
  const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
  let out = text.replace(/\s+/g, ' ').trim();
  if (out.length <= max) return capital(out);
  // "Out for delivery: handed to the courier" - the title is the button.
  if (/^[^:]{3,}:\s/.test(out)) out = out.slice(0, out.indexOf(':')).trim();
  // With no country set yet, the stand-in word is the long one.
  if (out.length > max) out = out.replace(/\bdestination\b/gi, 'dest.');
  const parts = out.split(/\s*(?:&|\+|,|;|\band\b|\bthen\b)\s*/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1) out = parts[parts.length - 1]!;
  if (out.length > max) out = out.replace(BUTTON_ACTOR, '');
  /* Then the longest words from the middle, keeping what happened (the first
     word) and where (the last): "Received at international WH" → "Received at WH". */
  const small = /^(?:to|at|from|in|on|for|with|by|of|the|a|an|into|onto)$/i;
  const words = out.split(' ');
  let dropped = 0;
  while (words.join(' ').length > max && words.length > 2 && dropped < 2) {
    dropped += 1;
    let drop = -1;
    for (let index = 1; index < words.length - 1; index += 1) {
      // Whose it is ("forwarder's WH") is the point of the step, so it stays.
      if (!small.test(words[index]!) && !/['’]s$/i.test(words[index]!)
        && (drop < 0 || words[index]!.length > words[drop]!.length)) drop = index;
    }
    if (drop < 0) break;
    words.splice(drop, 1);
  }
  if (words.length >= 2 && words.join(' ').length <= max) out = words.join(' ');
  /* A little over is better than losing what the step means: up to the
     length a seller's own button words may be, it is kept whole. */
  if (out.length > max && words.join(' ').length <= BUTTON_TEXT_HARD_MAX) out = words.join(' ');
  if (out.length > BUTTON_TEXT_HARD_MAX) {
    let fitted = '';
    for (const word of out.split(' ')) {
      const next = fitted ? `${fitted} ${word}` : word;
      if (next.length > max) break;
      fitted = next;
    }
    while (BUTTON_TAIL.test(fitted)) fitted = fitted.replace(BUTTON_TAIL, '');
    out = fitted || `${out.slice(0, max - 1)}…`;
  }
  return capital(out);
}

/**
 * The line shown in the gap right after a step, before the next one, when
 * the step has not been given a `waitMessage` of its own.
 *
 * Keyed by trigger rather than by step name, because the name is the
 * seller's to write and two routes calling the same checkpoint different
 * things should still read sensibly in the gap that follows it. Only the two
 * "arrived and waiting to move on" checkpoints get a default - the others
 * (packed, ready, dispatched) are not places a buyer waits, they are the
 * hand-off itself.
 */
export const DEFAULT_WAIT_MESSAGES: Partial<Record<StepTrigger, string>> = {
  china_received: 'Prepping for {origin} dispatch',
  india_received: 'In transit',
};

/**
 * The wait messages a seller reaches for most often, offered as a picker the
 * same way `TRACKING_STATUS_OPTIONS` offers step names - one tap to say a
 * common wait rather than typing it slightly differently on every route.
 * `{origin}`/`{dest}` work here exactly as they do in a step's own
 * name or description. `'Custom'` is the sentinel that opens free text.
 */
export const WAIT_MESSAGE_PRESETS = [
  'Prepping for {origin} dispatch',
  'In transit',
  'Being consolidated at the forwarder',
  'Awaiting customs clearance',
  'Leaving {origin}',
  'Arriving in {dest}',
] as const;

/**
 * The sentinel a step's `waitMessage` carries to say, explicitly, that the
 * gap after it says nothing - distinct from an unset `waitMessage`, which
 * falls back to `DEFAULT_WAIT_MESSAGES`. Without this a step whose trigger
 * has a default (the two "arrived and waiting" checkpoints) could never be
 * silenced, only overwritten with different words.
 */
export const NO_WAIT_MESSAGE = '__silent__';

/** What the buyer reads in the gap after this step, if anything. */
export function waitMessageFor(step: RouteStep | undefined): string | null {
  if (!step) return null;
  const own = step.waitMessage?.trim();
  if (own === NO_WAIT_MESSAGE) return null;
  if (own) return own;
  return (step.trigger && DEFAULT_WAIT_MESSAGES[step.trigger]) || null;
}

/**
 * A step's name or description, with `{origin}`/`{dest}` filled in
 * from the lot travelling it.
 *
 * Route text is written once and reused by every lot on that route, so a
 * country cannot be baked into it at authoring time - "Received at 'China'
 * Dispatch Center" only means the same thing for a shop always shipping from
 * China. Steps hold the token instead and every screen that shows a step runs
 * it through this before a person reads it.
 */
export function renderStepText(text: string, vars: { origin?: string | null; destination?: string | null }): string {
  /* Quotes around a token are dropped with it: routes written before this
     said "Received at '{dest}' Warehouse", and a buyer should never
     read the punctuation that held a placeholder. A lot with no country set
     reads as plain words rather than as the token's name in quotes. */
  /* A known country is said with its flag in front: "Received at 🇮🇳 India warehouse". */
  const place = (country: string | null | undefined, word: string) => {
    const name = country?.trim();
    if (!name) return word;
    return COUNTRIES.includes(name) ? `${countryFlag(name)} ${name}` : name;
  };
  const out = placeWarehouse(text, vars.origin)
    .replace(/'?\{origin\}'?/g, place(vars.origin, 'the origin'))
    .replace(/'?\{dest(?:ination|\.)?\}'?/g, place(vars.destination, 'the destination'));
  // A step that opens on a place with no country set still opens on a capital.
  return /^'?\{/.test(text) ? out.charAt(0).toUpperCase() + out.slice(1) : out;
}

/**
 * The words "origin" and "destination" written out in a step, turned into
 * the `{origin}`/`{dest}` tags, so they read as the lot's own countries:
 * "Dispatched from the origin" becomes "Dispatched from {origin}". A tag
 * already there is left alone; with no country set the tag reads as the
 * plain word again, so nothing is lost.
 */
export function tagPlaces(text: string): string {
  return text
    .replace(/(?<![{\p{L}])(?:\bthe\s+)?\borigin\b(?!\})/giu, '{origin}')
    .replace(/(?<![{\p{L}])(?:\bthe\s+)?\bdestination\b(?!\})/giu, '{dest}')
    .replace(/\{destination\}/g, '{dest}');
}

/** Every word a step shows, with its places tagged - see `tagPlaces`. */
export function tagStepPlaces<T extends Partial<Pick<RouteStep, 'name' | 'description' | 'button' | 'waitMessage'>>>(step: T): T {
  return {
    ...step,
    ...(typeof step.name === 'string' ? { name: tagPlaces(step.name) } : {}),
    ...(typeof step.description === 'string' ? { description: tagPlaces(step.description) } : {}),
    ...(typeof step.button === 'string' ? { button: tagPlaces(step.button) } : {}),
    ...(typeof step.waitMessage === 'string' ? { waitMessage: tagPlaces(step.waitMessage) } : {}),
  };
}

/**
 * Which side a step is on, for a route that may predate the field.
 *
 * The fallback reproduces exactly what the app did before: the first two
 * steps were the pre-lot ladder and everything after belonged to the lot.
 */
export function sideOf(step: RouteStep, index: number): StepSide {
  return step.side ?? (index < LEGACY_PRE_STEPS ? 'pre' : 'post');
}

/** Anything with a ladder in it: a lot's route, a saved template, a preset. */
interface HasSteps { steps: RouteStep[] }

/**
 * The steps an item travels on its own, before it joins a lot.
 *
 * Takes anything with steps - a lot's snapshot, a saved template, a preset -
 * because the answer depends on the steps and on nothing else about it.
 */
export function preSteps(route: HasSteps): RouteStep[] {
  return route.steps.filter((step, index) => sideOf(step, index) === 'pre');
}

/**
 * Where the hand-over sits: the index of the first `post` step.
 *
 * Equal to the step count when a route has no `post` steps at all, which is a
 * journey that never consolidates - a courier run, or a domestic sale.
 */
export function joinIndexOf(route: HasSteps): number {
  const at = route.steps.findIndex((step, index) => sideOf(step, index) === 'post');
  return at === -1 ? route.steps.length : at;
}

/**
 * Whether a lot can travel this route at all.
 *
 * A route with no lot steps - a courier run, one parcel per order - is a
 * fine route for a listing, but a lot put on it has nothing of its own to
 * move, and every step would be moved for items that were meant to be worked
 * one at a time.
 */
export function routeJoinsLot(route: HasSteps): boolean {
  return joinIndexOf(route) < route.steps.length;
}

/**
 * Where a route breaks into its three parts: steps before the lot, steps the
 * lot moves, and steps worked per item after it. The Studio draws these as
 * lanes, and every list that summarises a route says the same three numbers.
 */
export function routeParts(route: HasSteps): { before: number; lot: number; after: number } {
  const join = joinIndexOf(route);
  if (join >= route.steps.length) return { before: route.steps.length, lot: 0, after: 0 };
  // As the Studio draws it: a lot never carries Dispatched, so items leave by then at the latest.
  const dispatched = route.steps.findIndex((step) => step.trigger === 'dispatched');
  const leave = Math.max(join, Math.min(leaveIndexOf(route), dispatched >= 0 ? dispatched : route.steps.length));
  return { before: join, lot: leave - join, after: route.steps.length - leave };
}

/** The route in one line, by its three parts, e.g. "1 before the lot · 2 in the lot · 3 after". */
export function routePartsLine(route: HasSteps): string {
  const { before, lot, after } = routeParts(route);
  if (lot === 0) return `${route.steps.length} ${route.steps.length === 1 ? 'step' : 'steps'}, never joins a lot`;
  return `${before} before the lot · ${lot} in the lot · ${after} after`;
}

/**
 * What a buyer could read differently between two copies of a route. A lot
 * carries a copy, so this is how to tell whether the route it was given has
 * been edited since.
 */
export function sameSteps(a: readonly RouteStep[], b: readonly RouteStep[]): boolean {
  const key = (steps: readonly RouteStep[]) => JSON.stringify(steps.map((step, index) => [
    step.name, step.description, sideOf(step, index), step.trigger ?? null, step.lastMile ?? false,
    step.forward ?? false, step.button ?? null, step.waitMessage ?? null, step.custom ?? false,
    step.assignee ?? null, step.typicalDays ?? null,
  ]));
  return key(a) === key(b);
}

/**
 * Where the lot breaks back apart: the index of the first step marked
 * `lastMile`. Equal to the step count when nothing is - a route that never
 * hands items back to travelling on their own, which is the ordinary case
 * for one written before this line existed.
 */
export function leaveIndexOf(route: HasSteps): number {
  const at = route.steps.findIndex((step) => step.lastMile);
  return at === -1 ? route.steps.length : at;
}

/**
 * The furthest step a whole lot may be moved to.
 *
 * Once a lot has landed it is unpacked, and each item goes to its own buyer:
 * dispatched on its own, delivered on its own. So the lot stops one short of
 * where items leave it - the first `lastMile` step when the seller drew that
 * line, and otherwise the final step, which is always "Delivered". Everything
 * from there on is reached one item at a time (a delivered tick, or moving
 * the item itself), never by moving the crate.
 */
export function lotEndIndex(route: HasSteps): number {
  const last = route.steps.length - 1;
  const leave = Math.min(leaveIndexOf(route), last);
  const end = leave - 1;
  // A route whose items leave the lot before it has taken a step of its own
  // is a drawing mistake; fall back to the step before "Delivered".
  return end >= lotOffset(route) ? end : Math.max(0, last - 1);
}

/**
 * The first rung an item reaches on its own again, once it is out of its lot.
 *
 * The rung after the crate's last one - or earlier, where the route binds a
 * last-mile tick (ready, packed, dispatched) to a step on the lot's half:
 * that step is reached by pressing the item's own button, not by moving the
 * crate, so from the seller's side that is where per-item tracking starts.
 * For drawing the line only; `lotEndIndex` still decides how far a lot moves.
 */
export function itemLeaveIndex(route: HasSteps): number {
  const afterCrate = lotEndIndex(route) + 1;
  const offset = lotOffset(route);
  const ownTick = route.steps.findIndex((step, index) => index > offset
    && (step.trigger === 'ready_to_dispatch' || step.trigger === 'packed' || step.trigger === 'dispatched'));
  return ownTick === -1 ? afterCrate : Math.min(afterCrate, ownTick);
}

/**
 * Where a lot's own ladder starts inside the route.
 *
 * A lot never gets "received at the international warehouse" - its items do,
 * one at a time, before they are in it. The route's two halves are exactly
 * this distinction, so the lot's timeline is the second half of it and the
 * item's timeline is the whole thing.
 *
 * A route with no lot steps at all (a courier run, where every parcel travels
 * alone) leaves a lot nothing to show, so it shows the whole route: that lot
 * is a contradiction the seller made, and an empty screen explains it worse
 * than a full one.
 */
export function lotOffset(route: HasSteps): number {
  const at = joinIndexOf(route);
  return at >= route.steps.length ? 0 : at;
}

/** What an item has physically done, as the buttons a shop presses record it. */
export type Ticks = Partial<Record<string, string | null>> | undefined;

/**
 * How far the buttons alone have carried this item.
 *
 * The furthest step whose trigger has been pressed, and -1 when none has. It
 * is derived rather than stored on purpose: untick a button pressed by mistake
 * and the timeline falls back to the last one that is still true, with nothing
 * to correct by hand and nothing left holding a position nobody remembers
 * setting.
 */
export function triggeredStep(route: HasSteps, ticks: Ticks): number {
  let at = -1;
  route.steps.forEach((step, index) => {
    const key = stepTickKey(step);
    if (key && ticks?.[key]) at = Math.max(at, index);
  });
  return at;
}

/** True once any step on this route is worked by a button rather than by hand. */
export function hasTriggers(route: HasSteps): boolean {
  return route.steps.some((step) => Boolean(stepTickKey(step)));
}

/**
 * Where an item is on its lot's route.
 *
 * Three answers, and the furthest of them wins: the lot's own position, the
 * item's when it has been moved on its own, and the floor set by what the item
 * has physically done. The floor matters because a parcel counted into the
 * warehouse has finished travelling alone whether or not the crate has moved,
 * and a timeline that forgot it would rewind under its buyer.
 *
 * That floor is read off the buttons the shop bound to its own steps. A route
 * with none bound falls back to the hand-over - the old behaviour, and the
 * best a guess can do when nobody has said which tick means which step.
 */
export function itemStepOn(
  route: HasSteps,
  lotStep: number,
  own: number | undefined,
  ticks: Ticks,
): number {
  const alone = hasTriggers(route)
    ? triggeredStep(route, ticks)
    : (ticks?.china_received ? Math.max(0, lotOffset(route) - 1) : -1);
  /* A lot that is still filling has taken none of its own steps, so it carries
     its items nowhere: they are wherever their own buttons have put them. It
     sits one short of its first step, and that position is in the half of the
     route that happens to one item at a time - inheriting it would hand every
     new item an arrival it has not made. */
  const fromLot = lotStep >= lotOffset(route) ? lotStep : 0;
  const at = Math.max(own ?? fromLot, alone);
  return Math.max(0, Math.min(route.steps.length - 1, at));
}

/** A reusable ladder, saved under the seller who wrote it. */
export interface TrackingRoute extends BaseDocument {
  /** Partition key. A route belongs to one shop, like everything else here. */
  sellerId: string;
  name: string;
  steps: RouteStep[];
}

/**
 * The route as the lot carries it.
 *
 * A snapshot rather than a reference, on purpose: a route is a template, and
 * renaming a step on the template must not rewrite the timeline a buyer has
 * already been reading for three weeks. `routeId` is kept so the lot can say
 * which template it came from; it is not read back to resolve the steps.
 */
export interface LotRoute {
  routeId: string | null;
  name: string;
  steps: RouteStep[];
}

/** The ladder that has always been here, written out. */
/**
 * What each of the seven built-in steps actually means.
 *
 * Kept beside the labels rather than inside them because a label is what the
 * step is called and this is what happens there. The buyer reads these on
 * their timeline; the seller reads them while arranging a route.
 */
const BUILT_IN_DESCRIPTIONS: Record<string, string> = {
  ordering: 'The order is placed with you and you are sourcing the piece.',
  china_wh_received: 'The piece has arrived at the overseas warehouse and is waiting for a lot.',
  dispatched_from_china: 'The lot has left the warehouse and is on its way out of the country.',
  india_received: 'The lot has landed and is going through customs.',
  qc_repack: 'Every piece is checked and repacked for its own journey.',
  local_dispatch: 'Your parcel has been handed to the domestic courier.',
  delivered: 'It reached you.',
};

/** The two opening steps happen to one item; the rest happen to the whole lot. */
const BUILT_IN_SIDES: Record<string, StepSide> = {
  ordering: 'pre',
  china_wh_received: 'pre',
};

/**
 * Which tick moves which of the seven, so the built-in route works the way
 * every other one does: a shop that never opens the builder still gets a
 * timeline that moves when they press the buttons they already press.
 */
const BUILT_IN_TRIGGERS: Record<string, StepTrigger> = {
  china_wh_received: 'china_received',
  india_received: 'india_received',
  qc_repack: 'packed',
  local_dispatch: 'dispatched',
};

export const BUILT_IN_ROUTE: LotRoute = {
  routeId: null,
  name: 'Origin → Destination',
  steps: LOT_STAGES.map((stage, index) => ({
    id: stage,
    name: LOT_STAGE_LABELS[stage],
    description: BUILT_IN_DESCRIPTIONS[stage] ?? '',
    position: index,
    side: BUILT_IN_SIDES[stage] ?? 'post',
    trigger: BUILT_IN_TRIGGERS[stage],
  })),
};

/**
 * A step written out for a preset, before it becomes a real one.
 *
 * Presets are the point of this whole feature: a shop picking "Courier, end to
 * end" from a list gets a correct route in one tap, where the same shop in a
 * step builder gets one with customs missing.
 */
interface PresetStep {
  name: string;
  description: string;
  side: StepSide;
  /** The button that advances an item to it, where a button can. */
  trigger?: StepTrigger;
  /** Which stage box this step opens grouped into, on the visual builder. */
  stageId?: string;
  stageName?: string;
  stageIcon?: StageIcon;
  locked?: boolean;
  forward?: boolean;
  /** Who besides the shop presses it - on a template, the forwarder's own legs. */
  assignee?: StepAssignee;
}

export interface RoutePreset {
  id: string;
  name: string;
  /** One line on what kind of journey this is, for the card that offers it. */
  blurb: string;
  steps: readonly PresetStep[];
}

export const ROUTE_PRESETS: readonly RoutePreset[] = [
  {
    id: 'consolidated',
    name: 'Origin → Destination, consolidated',
    blurb: 'Pieces gather at your warehouse, then travel together as one lot.',
    steps: [
      { name: 'Ordering', description: 'The order is placed with you and you are sourcing the piece.', side: 'pre' },
      { name: 'At {origin} warehouse', description: 'The piece has arrived in {origin} and is waiting for a lot.', side: 'pre', trigger: 'china_received' },
      { name: 'Dispatched from {origin}', description: 'The lot has left {origin}.', side: 'post' },
      { name: 'In transit', description: 'On its way from {origin} to {dest}.', side: 'post' },
      { name: 'Customs in {dest}', description: 'Clearing customs on arrival in {dest}. Usually handled by the forwarder.', side: 'post' },
      { name: 'Landed in {dest}', description: 'The lot has been received in {dest}.', side: 'post', trigger: 'india_received' },
      { name: 'Out for delivery', description: 'Handed to the courier in {dest}.', side: 'post', trigger: 'dispatched' },
      { name: 'Delivered', description: 'It reached you.', side: 'post' },
    ],
  },
  {
    id: 'procurement',
    name: 'Chain procurement',
    blurb: 'You order from a supplier who orders from theirs. Longer before it moves.',
    steps: [
      { name: 'Order placed', description: 'Placed with the shop. The buyer pays (or marks payment sent), and the seller confirms it before sourcing begins.', side: 'pre' },
      { name: 'Ordered from the supplier', description: 'The shop has placed the order with their supplier.', side: 'pre' },
      { name: 'Supplier sourcing', description: 'The supplier is obtaining the piece.', side: 'pre' },
      { name: 'At {origin} warehouse', description: 'The piece has arrived in {origin} and is waiting for a lot.', side: 'pre', trigger: 'china_received' },
      { name: 'Dispatched from {origin}', description: 'The lot has left {origin}.', side: 'post' },
      { name: 'In transit', description: 'On its way from {origin} to {dest}.', side: 'post' },
      { name: 'Customs in {dest}', description: 'Clearing customs on arrival in {dest}.', side: 'post' },
      { name: 'Out for delivery', description: 'Handed to the courier in {dest}.', side: 'post', trigger: 'dispatched' },
      { name: 'Delivered', description: 'It reached you.', side: 'post' },
    ],
  },
  {
    id: 'forwarder',
    name: 'Supplier → forwarder',
    blurb: 'The supplier ships straight to your freight forwarder. No warehouse of yours.',
    steps: [
      { name: 'Order placed', description: 'Placed with the shop. The buyer pays (or marks payment sent), and the seller confirms it before sourcing begins.', side: 'pre' },
      { name: 'Supplier shipped', description: 'The supplier has sent the piece to the freight forwarder in {origin}.', side: 'pre' },
      { name: 'At the forwarder', description: 'Received and being consolidated into a lot.', side: 'post', trigger: 'china_received' },
      { name: 'Dispatched from {origin}', description: 'The lot has left {origin} for {dest}.', side: 'post' },
      { name: 'Customs in {dest}', description: 'Clearing customs on arrival in {dest}. Handled by the forwarder.', side: 'post' },
      { name: 'Landed in {dest}', description: 'The lot has been received in {dest}.', side: 'post', trigger: 'india_received' },
      { name: 'Delivered', description: 'It reached you.', side: 'post' },
    ],
  },
  {
    id: 'courier',
    name: 'Courier, end to end',
    blurb: 'DHL or similar, one parcel per order. Never joins a lot.',
    steps: [
      { name: 'Order placed', description: 'Placed with the shop. The buyer pays (or marks payment sent), and the seller confirms it before sourcing begins.', side: 'pre' },
      { name: 'Supplier shipped', description: 'The piece has been handed to the courier.', side: 'pre' },
      { name: 'Tracking issued', description: 'The courier has given the parcel a tracking number.', side: 'pre' },
      { name: 'In transit', description: 'On its way from {origin} to {dest}.', side: 'pre' },
      { name: 'Customs in {dest}', description: 'Clearing customs in {dest}. The courier handles this.', side: 'pre' },
      { name: 'Out for delivery', description: 'With the local courier for the last leg.', side: 'pre', trigger: 'dispatched' },
      { name: 'Delivered', description: 'It reached you.', side: 'pre' },
    ],
  },
  {
    id: 'preorder',
    name: 'Pre-order',
    blurb: 'Bought before it exists. Months of waiting before anything moves.',
    steps: [
      { name: 'Pre-order placed', description: 'Your spot is reserved against the release.', side: 'pre' },
      { name: 'Release month reached', description: 'The maker has reached the announced release window.', side: 'pre' },
      { name: 'Produced', description: 'The piece has been made and shipped to the warehouse.', side: 'pre' },
      { name: 'At {origin} warehouse', description: 'Arrived in {origin} and waiting for a lot.', side: 'pre', trigger: 'china_received' },
      { name: 'Dispatched from {origin}', description: 'The lot has left {origin}.', side: 'post' },
      { name: 'Customs in {dest}', description: 'Clearing customs on arrival in {dest}.', side: 'post' },
      { name: 'Out for delivery', description: 'Handed to the courier in {dest}.', side: 'post', trigger: 'dispatched' },
      { name: 'Delivered', description: 'It reached you.', side: 'post' },
    ],
  },
];

/**
 * What the builder opens with.
 *
 * Eight steps rather than the built-in seven, because this is what sellers
 * actually describe when asked: the extra is the flight itself, which the
 * seven-stage ladder folded into its neighbours and buyers asked about anyway.
 *
 * "Added to lot" used to be on this list and is not a step. An item can be in
 * a lot before it is listed, join one the moment it is bought, join halfway
 * through, or be re-filed into a later run - none of which a fixed rung can
 * describe. It is an event now, drawn where it happened.
 */
export const SUGGESTED_STEPS: readonly PresetStep[] = [
  {
    name: 'Order Placed', description: 'Placed with the shop. The buyer pays (or marks payment sent), and the seller confirms it before sourcing begins.', side: 'pre', locked: true,
    stageId: 'supplier', stageName: 'Supplier', stageIcon: 'supplier',
  },
  {
    name: 'Received at {origin} dispatch center',
    description: 'The piece is counted in and waiting for a lot.',
    side: 'pre', trigger: 'china_received',
    stageId: 'supplier', stageName: 'Supplier', stageIcon: 'supplier',
  },
  {
    name: 'Dispatched from {origin}', description: 'The lot has left the warehouse.', side: 'post',
    stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse',
  },
  {
    name: 'International transit', description: 'On its way out of the country.', side: 'post',
    stageId: 'transit', stageName: 'International Transit', stageIcon: 'transit',
  },
  {
    name: '{dest} customs', description: 'Clearing customs on arrival.', side: 'post',
    stageId: 'domestic', stageName: 'Domestic', stageIcon: 'customs',
  },
  {
    name: 'Received by seller', description: 'Landed, and with the shop.', side: 'post', trigger: 'india_received',
    stageId: 'domestic', stageName: 'Domestic', stageIcon: 'customs',
  },
  {
    name: 'Domestic dispatch', description: 'Handed to the courier for the last leg.', side: 'post', trigger: 'dispatched',
    stageId: 'domestic', stageName: 'Domestic', stageIcon: 'customs',
  },
  {
    name: 'Delivered', description: 'It reached you.', side: 'post',
    stageId: 'delivery', stageName: 'Final Delivery', stageIcon: 'delivery',
  },
];

/**
 * A named shape for the two-card "logistics scenario" picker, distinct from
 * `ROUTE_PRESETS`: those are journey shapes (courier, pre-order); these are
 * *where an order enters the lot's journey* - the thing this list exists to
 * make configurable rather than assumed.
 *
 * Adding a fourth scenario is adding one entry here, with its own steps
 * written the same way as the two below.
 */
export interface RouteTemplate {
  id: string;
  name: string;
  blurb: string;
  icon: StageIcon;
  steps: readonly PresetStep[];
}

export const ROUTE_TEMPLATES: readonly RouteTemplate[] = [
  {
    id: 'supplier_accumulates',
    name: 'Supplier Accumulates',
    blurb: 'The supplier gathers several customers’ orders into one shipment before it moves.',
    icon: 'supplier',
    steps: [
      { name: 'Order Placed', description: 'Placed with the shop. The buyer pays (or marks payment sent), and the seller confirms it before sourcing begins.', side: 'pre', locked: true, stageId: 'order', stageName: 'Order', stageIcon: 'supplier' },
      { name: 'Supplier Accumulates Orders', description: "Held at the supplier's until enough orders are ready to ship together.", side: 'pre', trigger: 'china_received', stageId: 'supplier', stageName: 'Supplier', stageIcon: 'supplier' },
      { name: 'Dispatched to Freight Forwarder', description: "Handed over from the supplier to the freight forwarder.", side: 'post', forward: true, stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse' },
      { name: 'Freight Forwarder Consolidates', description: 'Combined with other shipments travelling the same lane.', side: 'post', assignee: 'forwarder', stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse' },
      { name: 'Freight Forwarder Forwards to {dest}', description: 'On its way to {dest}.', side: 'post', forward: true, assignee: 'forwarder', stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse' },
      { name: 'Received at {dest} warehouse', description: 'Landed and with the shop.', side: 'post', trigger: 'india_received', stageId: 'destination', stageName: 'Destination', stageIcon: 'customs' },
      { name: 'Domestic Dispatch', description: 'Handed to the courier for the last leg.', side: 'post', trigger: 'dispatched', stageId: 'destination', stageName: 'Destination', stageIcon: 'customs' },
      { name: 'Delivered', description: 'It reached you.', side: 'post', stageId: 'delivery', stageName: 'Final Delivery', stageIcon: 'delivery' },
    ],
  },
  {
    id: 'direct_to_forwarder',
    name: 'Direct to Freight Forwarder',
    blurb: 'The seller buys from the supplier and has it shipped straight to the freight forwarder.',
    icon: 'warehouse',
    steps: [
      { name: 'Order Placed', description: 'Placed with the shop. The buyer pays (or marks payment sent), and the seller confirms it before sourcing begins.', side: 'pre', locked: true, stageId: 'order', stageName: 'Order', stageIcon: 'supplier' },
      { name: 'Seller Purchases & Ships to Freight Forwarder', description: 'Bought from the supplier and sent straight on, with no stop at the seller.', side: 'pre', forward: true, stageId: 'supplier', stageName: 'Supplier', stageIcon: 'supplier' },
      { name: 'Freight Forwarder Receives Goods', description: 'Counted in at the freight forwarder.', side: 'post', trigger: 'china_received', stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse' },
      { name: 'Freight Forwarder Consolidates', description: 'Combined with other shipments travelling the same lane.', side: 'post', assignee: 'forwarder', stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse' },
      { name: 'Freight Forwarder Forwards to {dest}', description: 'On its way to {dest}.', side: 'post', forward: true, assignee: 'forwarder', stageId: 'forwarder', stageName: 'Freight Forwarder', stageIcon: 'warehouse' },
      { name: 'Received at {dest} warehouse', description: 'Landed and with the shop.', side: 'post', trigger: 'india_received', stageId: 'destination', stageName: 'Destination', stageIcon: 'customs' },
      { name: 'Domestic Dispatch', description: 'Handed to the courier for the last leg.', side: 'post', trigger: 'dispatched', stageId: 'destination', stageName: 'Destination', stageIcon: 'customs' },
      { name: 'Delivered', description: 'It reached you.', side: 'post', stageId: 'delivery', stageName: 'Final Delivery', stageIcon: 'delivery' },
    ],
  },
];

/**
 * The tracking statuses a seller reaches for most often.
 *
 * Offered as a dropdown so a step is one tap to name rather than a blank field
 * every route repeats slightly differently - "Received at warehouse" typed once
 * as "warehouse received" is a step nobody's search or preset recognises later.
 * `'Custom'` is not a status; it is the sentinel that opens the free-text field
 * for the one in twenty steps that needs its own words.
 */
export const TRACKING_STATUS_OPTIONS = [
  'Order placed',
  'Payment received',
  'Supplier accepted',
  'Preparing order',
  'Accumulating orders',
  'Ready for dispatch',
  'Dispatched',
  'Received at warehouse',
  'Consolidating',
  'Shipment booked',
  'In transit',
  'Arrived at {dest}',
  'Customs clearance',
  'Customs cleared',
  'Received by domestic handler',
  'Out for delivery',
  'Delivered',
] as const;

/** Ids that are stable for a saved step and unique within a route. */
export function stepId(seed: number): string {
  return `st_${seed.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Positions renumbered, blanks dropped, names trimmed.
 *
 * Called on the way in from every editor, so nothing downstream has to wonder
 * whether positions are contiguous or whether a step has a name.
 */
export function normaliseSteps(
  steps: readonly Partial<RouteStep>[],
  /** Keep button words on steps with no button yet - for the pass before `assignButtons` hands them out. */
  { keepButtons = false }: { keepButtons?: boolean } = {},
): RouteStep[] {
  return steps
    .map((step, index) => ({
      id: step.id?.trim() || stepId(Date.now() + index),
      name: (step.name ?? '').trim(),
      description: (step.description ?? '').trim(),
      position: 0,
      // Carried through rather than recomputed: which side a step is on is a
      // decision the seller made, and dropping it here would silently move
      // every step back to the legacy split on the next save.
      side: step.side === 'pre' || step.side === 'post' ? step.side : undefined,
      // The same, and it matters more: dropping the binding would leave the
      // shop pressing a button that had quietly stopped moving anything.
      trigger: ORDER_CHECKPOINTS.includes(step.trigger as OrderCheckpoint)
        ? (step.trigger as StepTrigger)
        : undefined,
      // Carried through like `side` and `trigger`: dropping it here would
      // silently ungroup every stage box on the next save.
      stageId: step.stageId?.trim() || undefined,
      stageName: step.stageName?.trim() || undefined,
      stageIcon: STAGE_ICONS.includes(step.stageIcon as StageIcon) ? (step.stageIcon as StageIcon) : undefined,
      locked: step.locked === true || undefined,
      forward: step.forward === true || undefined,
      waitMessage: step.waitMessage?.trim() || undefined,
      lastMile: step.lastMile === true || undefined,
      button: step.trigger || step.custom || keepButtons ? step.button?.trim().slice(0, 28) || undefined : undefined,
      custom: step.custom === true && (keepButtons || !step.trigger) ? true : undefined,
      // A forwarder may be handed a lot step, which has no button of its own,
      // so theirs is carried whatever the step; `assignButtons` drops it where
      // it means nothing.
      typicalDays: cleanTypicalDays(step.typicalDays),
      assignee: step.assignee === 'forwarder' ? ('forwarder' as const)
        : (step.trigger || step.custom || keepButtons) && (step.assignee === 'supplier' || step.assignee === 'handler')
          ? step.assignee : undefined,
    }))
    .filter((step) => step.name.length > 0)
    .map((step, index) => ({ ...step, position: index }));
}

/** One stage box: its steps, in order, with the position each one sits at. */
export interface StageGroup {
  stageId: string;
  stageName: string;
  stageIcon: StageIcon | undefined;
  steps: { step: RouteStep; index: number }[];
}

/**
 * Steps folded into their stage boxes, for the builder and for the buyer's
 * timeline alike - one grouping, read the same way everywhere it is drawn.
 *
 * A step with no `stageId` is a box of one, named after itself: routes
 * written before stages existed, and the built-in route, still draw
 * correctly, just as one box per step.
 */
export function groupStages(steps: readonly RouteStep[]): StageGroup[] {
  const groups: StageGroup[] = [];
  steps.forEach((step, index) => {
    const id = step.stageId ?? step.id;
    const last = groups[groups.length - 1];
    if (last && last.stageId === id) {
      last.steps.push({ step, index });
      return;
    }
    groups.push({
      stageId: id,
      stageName: step.stageName ?? step.name,
      stageIcon: step.stageIcon,
      steps: [{ step, index }],
    });
  });
  return groups;
}

/** The route this lot travels: its own, or the one that has always been here. */
export function routeOf(lot: Pick<Lot, 'route'>): LotRoute {
  const route = lot.route;
  return route && route.steps.length > 0 ? route : BUILT_IN_ROUTE;
}

/**
 * Where the lot has got to, as an index into its route.
 *
 * A lot written before routes existed has no `currentStep`, so it is read from
 * the stage it does have - which for the built-in route is the same number.
 */
export function currentStepOf(lot: Pick<Lot, 'route' | 'currentStep' | 'stage'>): number {
  const steps = routeOf(lot).steps;
  if (typeof lot.currentStep === 'number') {
    return Math.max(0, Math.min(steps.length - 1, lot.currentStep));
  }
  const fromStage = LOT_STAGES.indexOf(lot.stage as LotStage);
  return fromStage >= 0 ? Math.min(steps.length - 1, fromStage) : 0;
}

/**
 * The coarse stage a route position corresponds to.
 *
 * `lot.stage` is still what the packing console, the lot card and the
 * analytics read, and none of them should have to learn a vocabulary the
 * seller invented this morning. So it is derived: the route is laid over the
 * seven fixed stages in proportion.
 *
 * For the built-in route - seven steps over seven stages - that is exactly the
 * identity, which is why nothing that existed before this behaves differently.
 * For a nine-step route it is an approximation, and it is meant to be: a stage
 * is a summary, and the route beside it is the precise answer.
 */
export function coarseStage(route: HasSteps, index: number): LotStage {
  const steps = Math.max(1, route.steps.length);
  const clamped = Math.max(0, Math.min(steps - 1, index));
  // The last step is always delivered, whatever the arithmetic says: a route
  // the seller has finished is a lot that has arrived.
  if (clamped === steps - 1) return LOT_STAGES[LOT_STAGES.length - 1]!;
  const mapped = Math.floor((clamped / steps) * LOT_STAGES.length);
  return LOT_STAGES[Math.min(LOT_STAGES.length - 1, mapped)]!;
}

/**
 * The route position a coarse stage corresponds to.
 *
 * The inverse of `coarseStage`, and it exists because there are two doors onto
 * the same lot: the route's own "move to next step", and the older
 * `advanceStage`, which names one of the seven fixed stages. A lot has one
 * position, so whichever door is used has to set it - otherwise a lot advanced
 * through the old one would read as still at step zero, and every buyer in it
 * would be told nothing had happened.
 *
 * The first step that reaches the stage, so advancing to `india_received`
 * lands on "Indian customs" rather than halfway through the leg before it.
 */
export function stepForStage(route: HasSteps, stage: LotStage): number {
  const target = LOT_STAGES.indexOf(stage);
  for (let index = 0; index < route.steps.length; index += 1) {
    if (LOT_STAGES.indexOf(coarseStage(route, index)) >= target) return index;
  }
  return Math.max(0, route.steps.length - 1);
}

export type StepState = 'done' | 'current' | 'todo';

/**
 * A step is ticked the moment it is reached, not only once it is behind you -
 * moving to a step is what "done" means here. What used to be drawn as a
 * separate "current" mark on the rung itself is now the gap after it (see
 * `waitMessageFor`): the rung is ticked, and the wait, if there is one, is
 * its own row underneath.
 */
export function stepStateAt(index: number, current: number): StepState {
  return index <= current ? 'done' : 'todo';
}

/** Whether the lot has reached the point where items are worked one by one. */
export function atSellerYet(lot: Pick<Lot, 'route' | 'currentStep' | 'stage'>): boolean {
  // Read off the coarse stage rather than a step name, because the name is the
  // seller's to write and this has to hold whatever they called it. India
  // received is where a lot stops being one object and becomes a pile of
  // parcels, which is exactly when per-item work starts.
  const stage = coarseStage(routeOf(lot), currentStepOf(lot));
  return LOT_STAGES.indexOf(stage) >= LOT_STAGES.indexOf('india_received');
}

/**
 * A lot number a person can say out loud.
 *
 * The id is a uuid because ids should be; this is what goes on the card, in the
 * channel post and in the message to the handler. Sequential per shop would
 * need a counter and a lock for no benefit - what matters is that it is short,
 * unambiguous, and the same every time anyone looks.
 */
export function lotNumberFrom(id: string, _createdAt?: string): string {
  return lotNo(`00-${id.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase()}`);
}

const LOT_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * A lot number as it is shown now. Numbers used to open with the two-digit
 * year, so every lot this year read "LOT 26-…" and they all looked alike;
 * the year is swapped for a letter and digit drawn from the number's own tail,
 * so a number saved the old way reads the same as one made today.
 */
/**
 * "Lot - PO", "Lot - 0042": a lot as people are shown it, everywhere.
 *
 * A name that already starts with "Lot" ("Lot #26", "Lot 24") is said as
 * it is, never "Lot - Lot #26".
 */
/** The longest a lot's name may be: short enough to sit on a lot card whole. */
export const LOT_NAME_MAX = 12;

export function lotTag(name: string | null | undefined, lotNumber?: string | null): string {
  const said = name?.trim() ?? '';
  if (/^lot\b/i.test(said)) return said;
  return `Lot - ${said || lotNo(lotNumber) || '?'}`;
}

/** "🇨🇳 → 🇮🇳": where a lot travels, as flags; empty when neither country is set. */
export function laneFlags(lot: { originCountry?: string | null; destinationCountry?: string | null }): string {
  if (!lot.originCountry?.trim() && !lot.destinationCountry?.trim()) return '';
  return `${countryFlag(lot.originCountry)} → ${countryFlag(lot.destinationCountry)}`;
}

export function lotNo(number: string): string;
export function lotNo(number: string | null | undefined): string | null | undefined;
export function lotNo(number: string | null | undefined): string | null | undefined {
  const match = number && /^\d\d-([A-Z0-9]{4})$/.exec(number);
  if (!match) return number;
  const tail = match[1] ?? '';
  let hash = 7;
  for (const char of tail) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return `${LOT_LETTERS[hash % LOT_LETTERS.length]}${2 + (Math.floor(hash / LOT_LETTERS.length) % 8)}-${tail}`;
}

/** A lot as an event names it: enough to read it back, never a pointer. */
export function lotRefOf(lot: { id: string; name: string; lotNumber?: string | null; createdAt: string }) {
  return {
    id: lot.id,
    name: lot.name,
    number: lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt),
  };
}

/**
 * What the wait between the two ladders is called.
 *
 * One string, shared, because the seller reads it on their board and the buyer
 * reads it on their timeline and the two describing the same wait differently
 * is how a support message starts.
 */
export const WAITING_FOR_LOT = 'Prepping for dispatch from the warehouse';

/** The same wait, before the item has a lot at all to be prepped into. */
export const WAITING_FOR_A_LOT = 'Waiting for a shipment to travel in';

/**
 * A name to open a lot under, when the seller has not thought of one.
 *
 * Prefilled rather than defaulted: a name that appears in the field is a name
 * the seller reads and corrects, and one applied silently when the field is
 * left blank is how a shop ends up with "Lot for Marvel Legends Rivals
 * Punisher" holding thirty other people's parcels.
 *
 * The month, because that is how consolidation runs are actually talked about,
 * and the origin when there is one.
 */
/**
 * Where a lot travels, by country: "China → India".
 *
 * A route template says "Origin → Destination" because the same template
 * serves every lane a shop runs; this is what fills those words in for one
 * particular lot, falling back to the generic word when the seller has not
 * picked a country yet.
 */
export function laneOf(lot: Pick<Lot, 'originCountry' | 'destinationCountry'>): string {
  return `${lot.originCountry?.trim() || 'Origin'} → ${lot.destinationCountry?.trim() || 'Destination'}`;
}


/**
 * A button's name short enough for a small pill or "Packed all 3". The
 * route's own wording can run to a sentence ("Received at the destination
 * warehouse"); for the checkpoints everyone knows, a word or two is enough.
 * Anything else - a seller's own button - keeps its own name.
 */
const SHORT_BUTTON: Record<string, string> = {
  china_received: 'At origin', china_packed: 'Packed at origin', india_received: 'Received',
  ready_to_dispatch: 'Checked', packed: 'Packed', dispatched: 'Dispatched', delivered: 'Delivered',
};
export function shortButtonLabel(key: string, label: string): string {
  /* A label already short - a flag and the short forms make most of them
     so ("Received at 🇮🇳 WH") - is kept; the stock short word otherwise. */
  if (label && label.length <= 22) return label;
  return SHORT_BUTTON[key] ?? label;
}
