import { useEffect, useRef, useState, type ReactNode } from 'react';
import { nextButton } from '@shared/buttons';
import { inLot, isDirect } from '@shared/fulfilment';
import { ReceivedDialog } from './ReceivedDialog';
import { LotMoveDialog, shortLotStep } from './LotMoveDialog';
import { StepPhotoPick } from './StepPhoto';
import { StepPhotoButton } from './StepPhotoButton';
import { UndoStepButton, UndoStepDialog, pendingOf } from './UndoStepDialog';
import type { OrderCheckpoint } from '@shared/enums';
import type { OrderPhoto, PhotoAudience } from '@shared/models';
import { isStopped, owedMinor } from '@shared/orders';
import { renderStepText, stepButtonLabel, stepTickKey, ticksOf, type RouteStep, type StepAssignee } from '@shared/routes';
import { ApiRequestError, api, type OrderState } from '../api';
import { formatDate, formatMoney } from '../format';
import { ErrorNotice, Modal } from './ui';
import { useUndo } from './Undo';
import { haptic } from '../haptics';
import { playStepMovie, movieKindFor, stepTitle } from './StepMovieHost';
import { AWB_HINT } from './ShipDialog';
import '../styles/StepActButtons.css';

/** A button on a rung: the one to press next, one already pressed, or one further on, not open yet. */
export type StepButtonState = 'done' | 'next' | 'later';

type Vars = { origin?: string | null; destination?: string | null };

/**
 * Where a timeline's buttons stand.
 *
 * They go one at a time: the next one opens once the one before it is
 * pressed, and only the last one pressed - the one the item is on - can be
 * taken back. None is next while the lot still has to carry the item there.
 */
export function timelineButtons(
  steps: readonly RouteStep[],
  current: number,
  pressed: (key: string) => boolean,
): { next: number; waitingOnLot: boolean } {
  const found = nextButton(steps, current, pressed);
  return {
    next: found && 'step' in found ? found.index : -1,
    waitingOnLot: Boolean(found && found.index < 0),
  };
}

/**
 * How a keyed rung's button is drawn, and whether a pressed one may be
 * undone: only the last one pressed, and only while the item is still on its
 * step - not once a later button, or the lot, has moved it on.
 */
export function buttonStateAt(
  steps: readonly RouteStep[], index: number, current: number, next: number, pressed: (key: string) => boolean,
): { state: StepButtonState; undoable: boolean } {
  const key = stepTickKey(steps[index]!);
  if (key && pressed(key)) {
    const laterPressed = steps.slice(index + 1).some((step) => {
      const other = stepTickKey(step);
      return other !== null && pressed(other);
    });
    return { state: 'done', undoable: index >= current && !laterPressed };
  }
  return { state: index === next ? 'next' : 'later', undoable: false };
}

/**
 * The seller's button on one rung of a timeline: the tick that reaches this
 * step, in the words the route gave it. The same button on a real order and
 * in the Route Studio's preview, so what a seller tries there is what they
 * press here. Only two are ever drawn: the one to press next, and a pressed
 * one as a small tick that undoes.
 */
export function StepButton({ step, state, undoable = state === 'done', busy = false, vars, onPress, children }: {
  step: Pick<RouteStep, 'trigger' | 'button' | 'name' | 'custom' | 'assignee'>;
  state: StepButtonState;
  /** A pressed button that is not the last one pressed stays a plain tick: undo the later ones first. */
  undoable?: boolean;
  busy?: boolean;
  vars?: Vars;
  onPress: () => void;
  /** Anything else that belongs on this rung for the seller: courier details, a badge. */
  children?: ReactNode;
}) {
  /* A button further on is not drawn: it appears when it is the one to press. */
  if (state === 'later') return null;
  const label = stepButtonLabel(step, vars);
  /* Pressed: a tick that says so, and - on the latest one only - an undo
     icon beside it that asks before it takes anything back. */
  if (state === 'done') {
    return (
      <span className="stepact">
        <span className="stepact__btn is-done"
          title={undoable ? `${label} - pressed.` : `${label} - pressed. Undo the steps after it first.`}>
          <span aria-hidden="true">✓</span>
          {label}
        </span>
        {undoable && <UndoStepButton name={label} busy={busy} onClick={onPress} />}
        {children}
      </span>
    );
  }
  return (
    <span className="stepact">
      <button type="button" className={`stepact__btn is-${state}`} disabled={busy}
        title={`Press when this has happened: ${step.name}`}
        onClick={onPress}>
        {label}
      </button>
      {step.assignee && <AssigneeTag who={step.assignee} />}
      {children}
    </span>
  );
}

/** Who else may press a button, said beside it. */
export function AssigneeTag({ who }: { who: StepAssignee }) {
  return (
    <span className={`stepact__who is-${who}`}>
      {who === 'supplier' ? '🏭 Supplier' : who === 'forwarder' ? '✈️ Forwarder' : '🧑‍🔧 Handler'} can press this too
    </span>
  );
}

/** Where a Move lot button goes: the lot's Tracking, scrolled to the rung it moves to next. */
export function lotMoveHref(lotId: string): string {
  return `/shop?tab=lots&lot=${encodeURIComponent(lotId)}&view=tracking&focus=move`;
}

/**
 * What sits on the rung after the item's own when the lot, not a button,
 * moves it next. The same Move lot button the order card carries, a size
 * smaller to sit on a timeline rung.
 */
export function LotMoves({ n, label, onOpen }: { n?: number; label?: string; onOpen?: () => void }) {
  return (
    <span className="stepact">
      <span className="stepact__wait">🚢 Moved with the lot</span>
      {onOpen && (
        <button type="button" className="lotmove" title={label ? `Move the lot to: ${label}` : 'Move the lot on'} onClick={onOpen}>
          {n !== undefined && <span className="lotmove__n" aria-hidden="true">{n}</span>}
          <span>{label ?? 'Move lot'}</span>
        </button>
      )}
    </span>
  );
}

/**
 * Every button on a real order's timeline, and the two dialogs behind them.
 *
 * Dispatched asks for the courier and AWB; delivered asks first, because the
 * buyer is told and the protection clock is what it starts. Every other step
 * is one press. A step not yet reached can still be pressed - a parcel does
 * not wait for the screen - but it asks first, so it is never done by a slip.
 */
export function useStepActs(
  state: OrderState | null,
  onDone: () => void | Promise<void>,
  /** Opened from an order card's Dispatched or Delivered button: ask straight away. */
  opening?: OrderCheckpoint | null,
  /** The lot's countries, for the words on the buttons. */
  vars?: Vars,
  /** Received at the origin warehouse with no lot yet: what comes next is putting it in one. */
  onNeedsLot?: () => void,
  /** The order's photos, the seller's view: each pressed button's camera opens its step's. */
  photos?: { list: OrderPhoto[]; onChange: (photos: OrderPhoto[]) => void },
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shipping, setShipping] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The warehouse button pressed with no lot yet: asking whether it really arrived. */
  const [receiving, setReceiving] = useState(false);
  const opened = useRef(false);
  const [courier, setCourier] = useState('');
  const [awb, setAwb] = useState('');
  /** A step the route marked as a courier hand-over, being pressed: asking for its courier and AWB. */
  const [handing, setHanding] = useState<RouteStep | null>(null);
  /** The optional photo picked in whichever step dialog is open, compressed. */
  const [photo, setPhoto] = useState<string | null>(null);
  /** Who sees it: the customer to start with, as on any step photo. */
  const [photoShowTo, setPhotoShowTo] = useState<PhotoAudience[]>(['buyer']);
  /** The latest step, being taken back: asking first, and saying what the buyer will see. */
  const [takingBack, setTakingBack] = useState<{ checkpoint: string; name: string; pending: boolean } | null>(null);
  /** The lot this order rides, being moved on from its timeline. */
  const [movingLot, setMovingLot] = useState<string | null>(null);

  const order = state?.order;
  const offerUndo = useUndo();
  const live = Boolean(state && order && state.side === 'seller' && order.placedAt !== null && !isStopped(order.status));
  /** Still owed on it: sending it anyway is allowed, and said out loud first. */
  const unpaidMinor = order ? owedMinor(order) : 0;

  async function tick(checkpoint: string, on: boolean, shipment?: { courier?: string; awb?: string; label?: string }) {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      /* The dialog's photo goes with the press it was picked for, and never with a take-back. */
      const withPhoto = on && photo ? { ...shipment, photo, photoShowTo } : shipment;
      const result = await api.setCheckpoint(order.id, checkpoint, on, withPhoto);
      haptic(on ? 'success' : 'tap');
      if (on) {
        const name = handing?.name ?? null;
        playStepMovie({
          kind: movieKindFor(checkpoint, name ?? ''), title: stepTitle(checkpoint, name),
          sub: checkpoint === 'dispatched' && shipment?.awb ? `${order.itemName} · AWB ${shipment.awb}` : order.itemName,
          items: [{ name: order.itemName }],
        });
      }
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: on ? `${order.itemName} updated` : `Undone: ${takingBack?.name ?? 'a step'}`,
          until: undo.until,
          undo: async () => { await api.setCheckpoint(order.id, checkpoint, !on, undefined, undo.id); },
          onUndone: () => void onDone(),
          redo: !on,
          onSettled: () => void onDone(),
        });
      }
      setShipping(false);
      setAsking(false);
      setReceiving(false);
      setHanding(null);
      setTakingBack(null);
      setPhoto(null);
      setPhotoShowTo(['buyer']);
      await onDone();
      if (on && checkpoint === 'china_received' && !inLot(order) && !isDirect(order)) onNeedsLot?.();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  /* Once, when the order is first there to act on. */
  useEffect(() => {
    if (opened.current || !live || !order || !opening) return;
    opened.current = true;
    if (opening === 'dispatched' && !order.checkpoints?.dispatched) {
      setCourier(order.shipment?.courier ?? '');
      setAwb(order.shipment?.awb ?? '');
      setShipping(true);
    }
    if (opening === 'delivered' && order.status !== 'delivered') setAsking(true);
  }, [live, order, opening]);

  if (!live || !state || !order) {
    return { actFor: (_current: number) => undefined, dialogs: null };
  }

  const dispatched = Boolean(order.checkpoints?.dispatched);
  const delivered = order.status === 'delivered';
  const received = Boolean(order.receivedAt);
  const released = order.hold.state === 'released';
  const held = order.hold.state === 'held';

  function openShipping() {
    setPhoto(null);
    setCourier(order!.shipment?.courier ?? '');
    setAwb(order!.shipment?.awb ?? '');
    setShipping(true);
  }

  /** The press of this button still inside its three minutes, if it is: nobody has seen it yet. */
  function pendingPress(checkpoint: string) {
    return pendingOf([...order!.stageHistory].reverse().find((event) => event.tick === checkpoint));
  }

  /**
   * Taking the latest step back, once the seller has said yes. Inside its
   * three minutes it comes off as if never pressed; after them it is an undo of
   * its own, held three minutes like any step and then told to the buyer.
   */
  async function takeBack(asked: { checkpoint: string; name: string; pending: boolean }) {
    const pending = pendingPress(asked.checkpoint);
    /* The three minutes ran out while the question was open: what was said no
       longer holds, so say the other thing and let them answer again. */
    if (asked.pending && !pending) {
      setTakingBack({ ...asked, pending: false });
      return;
    }
    if (!pending) {
      await tick(asked.checkpoint, false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.setCheckpoint(order!.id, asked.checkpoint, false, undefined, pending.id);
      haptic('tap');
      setTakingBack(null);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  function press(step: RouteStep, pressed: boolean) {
    const checkpoint = stepTickKey(step)!;
    if (pressed) {
      setTakingBack({ checkpoint, name: renderStepText(step.name, vars ?? {}), pending: Boolean(pendingPress(checkpoint)) });
      return;
    }
    if (checkpoint === 'dispatched') { openShipping(); return; }
    setPhoto(null);
    if (checkpoint === 'china_received' && !inLot(order!) && !isDirect(order!)) { setReceiving(true); return; }
    if (checkpoint === 'delivered') { setAsking(true); return; }
    if (step.forward) { setCourier(''); setAwb(''); setHanding(step); return; }
    void tick(checkpoint, true);
  }

  const ticks = ticksOf(order);
  const pressedNow = (key: string) => Boolean(ticks[key]) || (key === 'delivered' && delivered);

  function actFor(current: number) {
    return (step: RouteStep, index: number, steps: readonly RouteStep[]): ReactNode => {
      const at = timelineButtons(steps, current, pressedNow);
      const checkpoint = stepTickKey(step);
      if (!checkpoint) {
        return at.waitingOnLot && index === current + 1
          ? <LotMoves n={index + 1} label={shortLotStep(renderStepText(step.name, vars ?? {}))}
              onOpen={order!.lotId ? () => setMovingLot(order!.lotId!) : undefined} />
          : null;
      }
      const pressed = pressedNow(checkpoint);
      const { state: shown, undoable } = buttonStateAt(steps, index, current, at.next, pressedNow);
      /* Undoing is not offered where it would undo something else too: a
         dispatch once delivered, a delivery the buyer has already confirmed. */
      const frozen = pressed && ((checkpoint === 'dispatched' && delivered) || (checkpoint === 'delivered' && (received || released)));
      return (
        <StepButton step={step} state={shown} undoable={undoable && !frozen} busy={busy} vars={vars}
          onPress={() => press(step, pressed)}>
          {/* A photo of this press: optional, added or changed any time after it. */}
          {pressed && shown === 'done' && photos && (
            <StepPhotoButton orderId={order!.id} checkpoint={checkpoint} photos={photos.list} seller onChange={photos.onChange} />
          )}
          {checkpoint === 'dispatched' && dispatched && !delivered && (
            <button type="button" className="ladder__act" disabled={busy} onClick={openShipping}>
              {order!.shipment ? '✏️ Courier & AWB' : '➕ Courier & AWB'}
            </button>
          )}
          {checkpoint === 'delivered' && delivered && (received || released) && (
            <span className="badge badge--ok">{received ? '📬 Buyer confirmed' : 'Delivered'}{released ? ' · paid out' : ''}</span>
          )}
          {checkpoint === 'dispatched' && shown === 'next' && held && (
            <span className="field__hint">Starts the {state!.autoReleaseDays}-day protection window.</span>
          )}
          {checkpoint === 'delivered' && delivered && !received && held && (
            <span className="field__hint">
              Waiting for the buyer to confirm{order!.hold.autoReleaseAt ? ` — releases on ${formatDate(order!.hold.autoReleaseAt)} if no dispute` : ''}.
            </span>
          )}
        </StepButton>
      );
    };
  }

  const dialogs = (
    <>
      {error && <ErrorNotice message={error} />}

      {shipping && (
        <Modal title={dispatched ? '🚚 Courier & AWB' : '🚚 Dispatch it'} onClose={() => setShipping(false)}>
          <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            void tick('dispatched', true, { courier: courier.trim(), awb: awb.trim() });
          }}>
            {!dispatched && unpaidMinor > 0 && (
              <p className="notice notice--warn" style={{ margin: 0 }}>
                ⚠️ <b>{formatMoney(unpaidMinor, order.currency)} is not paid yet.</b> You can still send it on
                trust; the buyer is told it is unpaid, and the order stays open until they pay or you close it.
              </p>
            )}
            <p style={{ margin: 0 }}>
              {isDirect(order)
                ? 'Add the courier and AWB so the buyer can track their parcel.'
                : 'Add the courier and AWB for this parcel so the buyer can track it.'}
            </p>
            <label className="field">
              <span>Courier name</span>
              <input value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80}
                placeholder="Delhivery, Blue Dart, DTDC…" autoFocus />
            </label>
            <label className="field">
              <span>AWB / tracking number (required)</span>
              <input value={awb} onChange={(event) => setAwb(event.target.value)} maxLength={80} required aria-required
                placeholder="e.g. 1234567890" className="mono" />
            </label>
            {!dispatched && <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} showTo={photoShowTo} onShowTo={setPhotoShowTo} />}
            {!dispatched && (
              <span className="field__hint">
                {AWB_HINT}
                {held ? ` This starts the ${state.autoReleaseDays}-day protection window.` : ''}
              </span>
            )}
            <button type="submit" className="btn btn--block"
              disabled={busy || !awb.trim()}>
              {busy ? 'Saving…' : dispatched ? 'Save details' : '🚚 Mark dispatched'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setShipping(false)}>Cancel</button>
          </form>
        </Modal>
      )}

      {handing && (
        <Modal title="🚚 Courier & AWB" onClose={() => setHanding(null)}>
          <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            void tick(stepTickKey(handing)!, true, { courier: courier.trim(), awb: awb.trim() });
          }}>
            <p style={{ margin: 0 }}>Add the courier and AWB for this leg, if you have them. The buyer sees what you fill in.</p>
            <label className="field">
              <span>Courier name</span>
              <input value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80}
                placeholder="DHL, Delhivery, Blue Dart…" autoFocus />
            </label>
            <label className="field">
              <span>AWB / tracking number</span>
              <input value={awb} onChange={(event) => setAwb(event.target.value)} maxLength={80}
                placeholder="e.g. 1234567890" className="mono" />
            </label>
            <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} showTo={photoShowTo} onShowTo={setPhotoShowTo} />
            <button type="submit" className="btn btn--block" disabled={busy}>
              {busy ? 'Saving…' : `✓ ${stepButtonLabel(handing, vars)}`}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setHanding(null)}>Cancel</button>
          </form>
        </Modal>
      )}

      {asking && (
        <Modal title="Mark delivered?" onClose={() => setAsking(false)}>
          <div className="stack">
            <p style={{ margin: 0 }}>
              This tells <strong>{state.counterparty.name}</strong> that <strong>{order.itemName}</strong> has
              reached them. They can then add it to their collection and review the order.
              {held && ' It does not release the held payment - the buyer confirms that, or it releases on its own if they raise no dispute.'}
            </p>
            {unpaidMinor > 0 && (
              <p className="notice notice--warn" style={{ margin: 0 }}>
                ⚠️ <b>{formatMoney(unpaidMinor, order.currency)} is not paid yet.</b> The order stays open until it is.
              </p>
            )}
            <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} showTo={photoShowTo} onShowTo={setPhotoShowTo} />
            <button type="button" className="btn btn--block" disabled={busy}
              onClick={() => void tick('delivered', true)}>
              {busy ? 'Marking…' : 'Mark delivered'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </Modal>
      )}

      {takingBack && (() => {
        const shots = (photos?.list ?? []).filter((photo) => photo.step === takingBack.checkpoint).length;
        return (
          <UndoStepDialog name={takingBack.name} pending={takingBack.pending} who={state.counterparty.name} busy={busy}
            extra={shots > 0 && (
              <p className="field__hint" style={{ margin: 0 }}>
                📷 {shots === 1 ? 'Its photo is' : `Its ${shots} photos are`} deleted too.
              </p>
            )}
            onConfirm={() => void takeBack(takingBack)}
            onClose={() => setTakingBack(null)} />
        );
      })()}

      {movingLot && (
        <LotMoveDialog lotId={movingLot} onClose={() => setMovingLot(null)} onMoved={onDone} />
      )}

      {receiving && (
        <ReceivedDialog itemName={order.itemName} busy={busy} photo={photo} onPhoto={setPhoto}
          showTo={photoShowTo} onShowTo={setPhotoShowTo}
          onConfirm={() => void tick('china_received', true)}
          onClose={() => setReceiving(false)} />
      )}

    </>
  );

  return { actFor, dialogs };
}
