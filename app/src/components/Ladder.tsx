import { HAS_KEYBOARD } from '../keyboard';
import { Fragment, useState, type ReactNode } from 'react';
import { isLotEvent, kindOf, settledHistory } from '@shared/fulfilment';
import { rangeForStep, type StepDayRanges } from '@shared/step-days';
import { DaysChip } from './StepDays';
import type { LotStage } from '@shared/enums';
import type { StageEvent } from '@shared/models';
import {
  joinIndexOf, leaveIndexOf, renderStepText, sideOf, stepNameKey, stepForStage, stepStateAt, waitMessageFor, type RouteStep, type StageIcon, lotNo,
} from '@shared/routes';
import { trackingSearchUrl } from '@shared/tracking-links';
import { formatDateOrdinal } from '../format';
import { lockedStep } from '@shared/buttons';
import { Icon } from './Icon';
import { StepLock } from './StepLock';
import { StepMark, WaveLoader } from './ui';
import { InfoTip } from './InfoTip';
import { StepPhotoThumb } from './StepPhoto';
import { UndoStepButton } from './UndoStepDialog';
import { STAGE_ICON_META } from './RouteBuilder';
import '../styles/Ladder.css';

/**
 * A route, drawn.
 *
 * Done, here, still to come - three states and no more, because a timeline that
 * needs a key is a timeline nobody reads. The same ladder is drawn for the
 * seller working a lot and the buyer watching it, from the same steps, so the
 * two cannot describe the journey differently.
 *
 * Give it `history` and it also shows what was actually said along the way.
 * Give it `onMove` and `onNote` as well and it becomes the seller's editor:
 * the rungs move the lot, and a note can be written at any of them - including
 * between two, which is where most of what a seller has to say actually
 * belongs ("still waiting on the airline, booked for Thursday" is not a step).
 */
export function Ladder({
  steps, current, history, onMove, onNote, busy, whose, waitingFor, lotAction, noteView, vars, forwardExample,
  leaveAt, leaveNote, preNote, actFor, lockFrom, zones, noLot = false, moveFrom = 0, moveUpTo, backTo, ended, brief = false, days, onMoveNext, locks = false,
}: {
  /** Mark the steps no route can be without, for a seller reading a route. */
  locks?: boolean;
  steps: RouteStep[];
  current: number;
  /** Everything recorded against this journey, oldest first. */
  history?: StageEvent[];
  /**
   * The lot's own origin/destination, filled into any `{origin}`/
   * `{destination}` a step's text carries. Absent renders the tokens as the
   * plain words "origin"/"destination" - readable, if not the exact country.
   */
  vars?: { origin?: string | null; destination?: string | null };
  /** Seller-side: move to a step. Absent means the ladder is read-only. */
  onMove?: (to: number, details?: { trackingId?: string; shipper?: string }) => void | Promise<void>;
  /**
   * Seller-side: Move here on the next rung hands over to this instead of
   * asking for the courier and tracking ID inline - for a caller with its own
   * Move popup.
   */
  onMoveNext?: (to: number) => void;
  /** Seller-side: say something without moving. */
  onNote?: (note: string, at: number) => void | Promise<void>;
  busy?: boolean;
  /** What a note here reaches, said plainly under the box. */
  whose?: string;
  /**
   * The item is done travelling alone and its lot has not moved yet.
   *
   * A real place to be, and the ladder had nowhere to put it: the rung above
   * is finished and the rung below has not happened, so one of the two was
   * being drawn as the present and lying about it. This draws the wait.
   */
  waitingFor?: string | null;
  /** Rendered inside the lot marker, for whoever may change which lot it is. */
  lotAction?: (event: StageEvent) => ReactNode;
  /** A note drawn as more than text (a payment reference that opens its proof); null keeps the text. */
  noteView?: (event: StageEvent) => ReactNode;
  /**
   * Show, on every step handed over to a courier, an illustrative example of
   * the tracking ID/courier fields that step will ask for - read-only, for a
   * route being written where no real hand-over has happened yet to show one.
   */
  forwardExample?: boolean;
  /**
   * Where the item stops riding its lot and is worked one at a time again -
   * the index of the first rung past the crate's end. With a `leaveNote`
   * (said to the seller only: who moves the tracking from here) one quiet
   * line is drawn above it; without one, nothing.
   */
  leaveAt?: number;
  leaveNote?: ReactNode;
  /** Drawn under the Before the lot heading: where those steps are moved from (a link to the orders). */
  preNote?: ReactNode;
  /**
   * The seller's button for a rung, drawn on the rung itself - the tick that
   * reaches this step, pressed from the timeline it writes. Absent, or
   * returning nothing, draws no button.
   */
  actFor?: (step: RouteStep, index: number, steps: readonly RouteStep[]) => ReactNode;
  /**
   * From this rung on, a step not yet within reach is drawn locked: the last
   * mile, which opens one step at a time as the journey gets there rather
   * than sitting there as a list of things nobody can do yet.
   */
  lockFrom?: number;
  /**
   * Colour the rungs by part of the journey - before the lot, in it, after
   * it - where a seller is arranging one. Buyers read one journey, so their
   * timeline leaves this out.
   */
  zones?: { join: number; leave: number };
  /**
   * A journey with no lot at all - an in-hand item shipped straight from the
   * seller's shelf - so no Supplier, forwarder or domestic parts are drawn.
   */
  noLot?: boolean;
  /**
   * The furthest rung `onMove` may go to. Past it the move is not on offer at
   * all - a lot cannot be moved onto the steps its items take one at a time,
   * and a button that only answers with a refusal is worse than none.
   */
  moveUpTo?: number;
  /** The first rung `onMove` may go to - the lot's first step, where the lot does not start the route. */
  moveFrom?: number;
  /** The furthest back an undo may take it. Defaults to `moveFrom`. */
  backTo?: number;
  /**
   * The journey stopped here - the order was cancelled or turned down. The
   * rungs past where it got to are not drawn at all, and one last rung says
   * how it ended: nothing further is going to happen to it.
   */
  ended?: { label: string; at?: string | null; note?: string | null } | null;
  /** Each step's description behind an ⓘ by its name, so the timeline reads as a list of steps. */
  brief?: boolean;
  /**
   * How long each step usually takes, as the system measured it. Drawn on the
   * step it is on and the ones still to come; a step behind it already took
   * what it took.
   */
  days?: StepDayRanges | null;
}) {
  /** Which rung has its note box open. One at a time: this is a list, not a form. */
  const [noting, setNoting] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  /** A hand-over to a carrier: which forward step is being moved to, if any. */
  const [forwarding, setForwarding] = useState<number | null>(null);
  const [trackingId, setTrackingId] = useState('');
  const [shipper, setShipper] = useState('');

  function moveTo(index: number) {
    if (!onMove) return;
    void onMove(index, { trackingId: trackingId.trim() || undefined, shipper: shipper.trim() || undefined });
    setForwarding(null);
    setTrackingId('');
    setShipper('');
  }

  // What can still be undone is not on the timeline yet.
  const notes = notesByStep(steps, settledHistory(history ?? []), current, vars ?? {});
  /* Whether the lot has started carrying this item: until the item reaches a
     rung on the lot's half of the route, the lot is still a promise. */
  const stillWaiting = current < 0 || !steps[current] || sideOf(steps[current]!, current) === 'pre';
  const editable = !ended && Boolean(onMove || onNote);

  /*
   * The journey in its three parts, each under its own heading: the
   * supplier's (each item on its own, before the lot), the freight
   * forwarder's (the lot), and the domestic leg (each item on its own again,
   * to its buyer). Worked out from the steps themselves, so every timeline -
   * the seller's, the buyer's, the Studio's preview - is split the same way.
   */
  const stageStarts = noLot ? new Map<number, { name: string; lane: string; icon: StageIcon; hint?: string }>() : partStarts(steps, zones);

  async function send(at: number) {
    const text = draft.trim();
    if (!text || !onNote) return;
    await onNote(text, at);
    setDraft('');
    setNoting(null);
  }

  /*
   * The gap after the current rung, if anything is said in it: the explicit
   * wait a caller hands in (the pre-lot/lot boundary), or failing that
   * whatever this route says happens after its current step - a custom
   * message the seller wrote, or the default for the checkpoint it is bound
   * to. Nothing, most of the time: only a handful of steps are places a
   * buyer actually waits.
   */
  const gapMessage = ended ? null : waitingFor || (current >= 0 ? waitMessageFor(steps[current]) : null);
  const shown = ended ? steps.slice(0, Math.max(0, current + 1)) : steps;

  return (
    <ol className={`ladder${editable ? ' ladder--live' : ''}${ended ? ' ladder--ended' : ''}`}>
      {shown.map((step, index) => {
        // Reaching a step is what ticks it - the present is the gap after
        // it, drawn as its own row below, not a mark on the rung itself.
        const state = stepStateAt(index, current);
        const said = notes.get(index) ?? [];
        /* Locked: on the last mile and more than one step ahead of where the
           item is - it unlocks the moment the step before it is reached. */
        const locked = lockFrom !== undefined && index >= lockFrom && index > current + 1;
        const stage = stageStarts.get(index);
        return (
          <Fragment key={step.id}>
          {stage && (
            <li className={`ladder__stage ladder__stage--${stage.icon}`} aria-hidden="true">
              <Icon name={STAGE_ICON_META[stage.icon].icon} size={14} />
              <span>{stage.name}</span>
              <span className="ladder__stage-lane">· {stage.lane}</span>
              {stage.hint && <span className="ladder__stage-hint">({stage.hint})</span>}
            </li>
          )}
          {stage?.icon === 'supplier' && preNote && (
            <li className="ladder__stage-note">{preNote}</li>
          )}
          {/* Where the crate is unpacked and this piece goes on alone. Quiet on
              purpose: it is a change of who moves the tracking, not a step. */}
          {leaveNote && leaveAt === index && leaveAt > 0 && (
            <li className={`ladder__leave${index <= current ? ' is-past' : ''}`}>
              <span className="ladder__leave-line" aria-hidden="true" />
              <span className="ladder__leave-body">
                <span className="ladder__leave-text">{leaveNote}</span>
              </span>
            </li>
          )}
          <li className={`ladder__row is-${state}${locked ? ' is-locked' : ''}${zones
            ? ` ladder__row--${index < zones.join ? 'pre' : index < zones.leave ? 'lot' : 'post'}` : ''}`}>
            <span className="ladder__dot" aria-hidden="true">
              <StepMark state={state} size={11} />
            </span>

            <span className="ladder__body">
              <span className="ladder__name">
                {renderStepText(step.name, vars ?? {})}
                {locks && lockedStep(steps, index) && <>{' '}<StepLock why={lockedStep(steps, index)!} /></>}
                {brief && step.description && (
                  <InfoTip label={`About ${renderStepText(step.name, vars ?? {})}`}>
                    {renderStepText(step.description, vars ?? {})}
                  </InfoTip>
                )}
              </span>
              {!brief && step.description && <span className="faint">{renderStepText(step.description, vars ?? {})}</span>}
              {!ended && index >= Math.max(0, current) && index < steps.length - 1 && (() => {
                const range = rangeForStep(days, step.name);
                return range ? <DaysChip range={range} lead="Usually" className="ladder__days" /> : null;
              })()}
              {actFor?.(step, index, steps)}
              {/* Moving goes one rung at a time: the next rung's Move here
                  opens once the one before it is reached, and only the rung
                  it is on can be undone - so nothing is skipped by a slip. */}
              {editable && onMove && forwarding !== index && index >= moveFrom
                && (moveUpTo === undefined || index <= moveUpTo) && (() => {
                  if (index === current + 1) {
                    return (
                      <span className="stepact">
                        <button type="button" className="stepact__btn is-next ladder__move" disabled={busy}
                          onClick={() => (onMoveNext ? onMoveNext(index) : step.forward ? setForwarding(index) : void onMove(index))}>
                          <span aria-hidden="true">🚢</span> Move here
                        </button>
                      </span>
                    );
                  }
                  if (index === current && current - 1 >= (backTo ?? moveFrom)) {
                    return (
                      <span className="stepact">
                        <span className="stepact__btn is-done" title="Moved here.">
                          <span aria-hidden="true">✓</span> Moved here
                        </span>
                        {/* Back one step - asked first, by whoever moves it. */}
                        <UndoStepButton name={renderStepText(step.name, vars ?? {})} busy={busy} onClick={() => void onMove(current - 1)} />
                      </span>
                    );
                  }
                  return null;
                })()}

              {said.map((event, at) => (
                isLotEvent(event)
                  /* Joining a lot is not a rung, so it is not drawn as one: it
                     is a hand-over, marked where it actually happened - which
                     may be before the item was listed, at the moment it sold,
                     or halfway down the ladder. */
                  ? (
                    <span key={`${event.enteredAt}-${at}`} className="ladder__lot">
                      <span className="ladder__lot-icon" aria-hidden="true"><Icon name="box" size={13} /></span>
                      <span className="ladder__lot-text">
                        {kindOf(event) === 'moved' && event.from
                          ? <>Moved to <strong>{event.lot?.name}</strong> from {event.from.name}</>
                          /* Tense from where the journey actually is, so an
                             item still waiting reads as a promise and one
                             already moving reads as a fact. */
                          : stillWaiting
                            ? <>Will be shipped with <strong>{event.lot?.name}</strong></>
                            : <>Travelling with <strong>{event.lot?.name}</strong></>}
                        {event.lot?.number && <span className="ladder__lot-no">LOT {lotNo(event.lot.number)}</span>}
                      </span>
                      <span className="ladder__note-when">{when(event.enteredAt)}</span>
                      {lotAction?.(event)}
                    </span>
                  )
                  : (
                    <span key={`${event.enteredAt}-${at}`} className="ladder__note">
                      <span className="ladder__note-body">
                        {event.note && <span className="ladder__note-text">{noteView?.(event) ?? event.note}</span>}
                        {(event.trackingId || event.shipper) && (
                          <span className="ladder__note-text">
                            {event.shipper && <>Shipper: <strong>{event.shipper}</strong></>}
                            {event.shipper && event.trackingId && ' · '}
                            {event.trackingId && <>Tracking ID: <strong>{event.trackingId}</strong></>}
                            {/* No carrier API is connected yet, so this looks
                                the current status up rather than showing it inline. */}
                            {event.trackingId && (
                              <a href={trackingSearchUrl(event.shipper ?? '', event.trackingId)}
                                target="_blank" rel="noopener noreferrer" className="ladder__track-link">
                                Check status <Icon name="external" size={11} />
                              </a>
                            )}
                          </span>
                        )}
                      </span>
                      {/* The seller's photo of this press, beside the very line it belongs to. */}
                      {event.photo && <StepPhotoThumb photo={event.photo} label={`Photo: ${renderStepText(event.step ?? step.name, vars ?? {})}`} />}
                      <span className="ladder__note-when">{when(event.enteredAt)}</span>
                    </span>
                  )
              ))}

              {forwardExample && step.forward && !said.length && (
                <span className="ladder__forward-example">
                  <Icon name="box" size={12} />
                  <span>Tracking ID / AWB <em>e.g. DHL1234567890</em></span>
                  <span>Courier <em>e.g. DHL</em></span>
                </span>
              )}


              {/* The affordance that makes "between the steps" a place you can
                  write: it hangs under the rung the note will be filed at. */}
              {editable && noting !== index && onNote && (
                <span className="ladder__acts">
                  <button type="button" className="ladder__act" disabled={busy}
                    onClick={() => { setNoting(index); setDraft(''); }}>
                    <Icon name="plus" size={11} /> Note
                  </button>
                </span>
              )}

              {/* A hand-over to a carrier gets its two fields here, on the step
                  it actually happened at - not one global "tracking" field
                  that a second forward on the same lot would overwrite. Both
                  are optional, and a blank one is never shown to the buyer. */}
              {editable && forwarding === index && (
                <span className="ladder__write">
                  <input value={trackingId} onChange={(event) => setTrackingId(event.target.value)}
                    placeholder="Tracking ID / AWB" aria-label="Tracking ID or AWB number" />
                  <input value={shipper} onChange={(event) => setShipper(event.target.value)}
                    placeholder="Courier, e.g. DHL, Bluedart" aria-label="Courier or shipper" />
                  <span className="ladder__write-acts">
                    <button type="button" className="btn btn--sm" disabled={busy}
                      onClick={() => moveTo(index)}>
                      Move here
                    </button>
                    <button type="button" className="btn btn--quiet btn--sm" onClick={() => setForwarding(null)}>
                      Cancel
                    </button>
                  </span>
                  <span className="field__hint">
                    Both optional - buyers only see what you fill in, and nothing at all if you leave them blank.
                  </span>
                </span>
              )}

              {editable && noting === index && (
                <span className="ladder__write">
                  <textarea
                    value={draft}
                    rows={2}
                    autoFocus={HAS_KEYBOARD}
                    aria-label={`Note at ${step.name}`}
                    placeholder="Still waiting on the airline — booked for Thursday."
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void send(index);
                      if (event.key === 'Escape') setNoting(null);
                    }}
                  />
                  <span className="ladder__write-acts">
                    <button type="button" className="btn btn--sm" disabled={busy || !draft.trim()}
                      onClick={() => void send(index)}>
                      Add note
                    </button>
                    <button type="button" className="btn btn--quiet btn--sm"
                      onClick={() => setNoting(null)}>
                      Cancel
                    </button>
                    {whose && <span className="field__hint">{whose}</span>}
                  </span>
                </span>
              )}
            </span>
          </li>

          {/* The gap after the current rung, drawn as its own row rather than
              folded into either neighbour: it is neither done nor todo, it is
              what is happening right now, between the two. */}
          {gapMessage && index === current && (
            <li className="ladder__row ladder__row--wait is-current">
              <span className="ladder__dot" aria-hidden="true">
                <WaveLoader />
              </span>
              <span className="ladder__body">
                <span className="ladder__name">{renderStepText(gapMessage, vars ?? {})}</span>
                {waitingFor && (
                  <span className="faint">
                    Everything from here happens to the whole lot, not to this piece alone.
                  </span>
                )}
              </span>
            </li>
          )}
          </Fragment>
        );
      })}
      {ended && (
        <li className="ladder__row ladder__row--ended">
          <span className="ladder__dot" aria-hidden="true">✕</span>
          <span className="ladder__body">
            <span className="ladder__name">{ended.label}</span>
            {ended.note && <span className="faint">{ended.note}</span>}
            <span className="faint">The journey ends here.</span>
          </span>
          {ended.at && <span className="ladder__note-when">{when(ended.at)}</span>}
        </li>
      )}
    </ol>
  );
}

const ITEM_ALONE = new Set(['india_received', 'ready_to_dispatch', 'packed', 'dispatched', 'delivered']);

/** Where each part of the journey starts on a timeline, and what it is called. */
function partStarts(steps: RouteStep[], zones?: { join: number; leave: number }): Map<number, { name: string; lane: string; icon: StageIcon; hint?: string }> {
  const join = zones?.join ?? joinIndexOf({ steps });
  /* Items leave the lot where the route says, or at the first thing that
     happens to each item alone - arriving, checking, packing, dispatch. */
  const own = steps.findIndex((step, index) => index >= join && Boolean(step.trigger && ITEM_ALONE.has(step.trigger)));
  const leave = Math.max(join, zones?.leave ?? Math.min(leaveIndexOf({ steps }), own < 0 ? steps.length : own));
  /* Order placed opens every journey and is the shop's, not the supplier's. */
  const first = steps[0] && (steps[0].locked || /^order placed$/i.test(steps[0].name.trim())) ? 1 : 0;
  const out = new Map<number, { name: string; lane: string; icon: StageIcon; hint?: string }>();
  if (first < join) out.set(first, { name: 'Supplier', lane: 'Before the lot', icon: 'supplier' });
  /* Said where it changes: from here the orders ride together, and from the
     domestic leg each is worked on its own again. */
  if (join < leave && join < steps.length) out.set(join, { name: 'Freight forwarder', lane: 'In the lot', icon: 'transit', hint: 'The orders travel together in the lot from here' });
  if (leave < steps.length) out.set(leave, { name: 'Domestic', lane: 'After the lot', icon: 'delivery', hint: 'The orders are updated individually from here' });
  return out;
}

/**
 * Which rung each recorded event belongs under.
 *
 * By the step name it was recorded against, because that is what was written
 * at the time - a route renamed since should not silently re-file six weeks of
 * history.
 *
 * An event whose step is not on this ladder still happened, and there are two
 * ordinary ways to have one: an item that joined a lot after reading a
 * different ladder first, and history from before routes existed. Those fall
 * back to the rung their coarse stage implies, which is roughly where they
 * belong rather than bunched at the top pretending to be the beginning.
 */
function notesByStep(
  steps: RouteStep[], history: StageEvent[], current: number,
  vars: { origin?: string | null; destination?: string | null },
): Map<number, StageEvent[]> {
  const index = new Map<string, number>();
  /* By key, not the exact name: an event filed under a step's older wording
     still belongs to that rung. */
  steps.forEach((step, at) => { const key = stepNameKey(step.name); if (!index.has(key)) index.set(key, at); });

  /*
   * Walked in the order things happened, not the order they were stored.
   *
   * A payment, a claim, a credit - anything the order records without naming
   * a rung - only knows the order's coarse stage, and that stage does not move
   * when a checkpoint is ticked. Filed by stage alone, a payment made the day
   * after the parcel reached the warehouse sat under "Order placed", above the
   * warehouse rung, reading as if it came first. So an unnamed event goes no
   * higher than the furthest rung a named one had already reached by then.
   */
  const time = (event: StageEvent) => new Date(event.enteredAt).getTime() || 0;
  const ordered = history.map((event, at) => ({ event, at }))
    .sort((a, b) => time(a.event) - time(b.event) || a.at - b.at);

  let reached = -1;
  /* Rungs a step back took back. Reaching one again is news of its own: after
     "taken back", "reopened" and "closed", the timeline otherwise ended on the
     close, as if the lot had never set off again. */
  const retaken = new Set<number>();
  const out = new Map<number, StageEvent[]>();
  for (const { event } of ordered) {
    const named = event.step ? index.get(stepNameKey(event.step)) : undefined;
    const before = reached;
    if (named !== undefined) reached = Math.max(reached, named);
    /* A move back to an earlier rung: recorded against the rung it went back
       to, but it happened after the one it left, and says so there. */
    /* On a lot's own ladder the rung it went back to (where it sat closed) is
       not drawn at all; a move filed against a step off the ladder, from a
       rung on it, can only have been a move back. */
    const back = typeof event.undoFrom === 'number' && !event.note && before >= 0
      && (named === undefined ? Boolean(event.movedLot) : named < before);
    if (back) retaken.add(before);
    const again = !back && !event.note && typeof event.undoFrom === 'number'
      && named !== undefined && retaken.has(named);
    if (again) retaken.delete(named);
    if (!back && !again && !event.note && !event.trackingId && !event.shipper && !isLotEvent(event)) continue;
    let at = named ?? Math.max(stepForStage({ steps }, event.stage as LotStage), reached);
    /* Lot news after a step back - the step taken back, a reopen, a close -
       is read in the order it happened: under the furthest rung reached so
       far, not above it at the rung the lot was put back to. */
    const lotNews = back || event.closedLot || event.reopenedLot
      || event.note === 'Lot reopened for orders.' || event.note === 'Lot closed – prepping for dispatch.';
    if (lotNews && before >= 0 && (named === undefined ? back || at > before : named < before)) at = before;
    const backTo = named !== undefined ? steps[named]?.name : event.step;
    const shown = back
      ? { ...event, note: `↩ ${renderStepText(steps[before]?.name ?? 'A step', vars)} – taken back.${backTo ? ` Back at ${renderStepText(backTo, vars)}.` : ''}` }
      : again
        ? { ...event, note: renderStepText(steps[named]!.name, vars) }
        : event;
    /*
     * Joining a lot happens to the item where it is, so it can never sit
     * below the rung the item has reached. Filed by a step name borrowed from
     * another lot's route, or by a coarse stage that rounds up, it used to
     * land several rungs ahead - "Will be shipped with…" hanging under
     * Domestic dispatch while the parcel was still leaving China.
     */
    if (isLotEvent(event) && current >= 0 && at > current) at = current;
    const existing = out.get(at);
    if (existing) existing.push(shown);
    else out.set(at, [shown]);
  }
  return out;
}

/** A date a person reads at a glance, not a timestamp. */
function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return formatDateOrdinal(iso);
}
