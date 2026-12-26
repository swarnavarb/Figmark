import { useEffect, useRef, useState, type ReactNode } from 'react';
import { nextButton, pressTagsOf, pressedWith } from '@shared/buttons';
import { inLot, isDirect } from '@shared/fulfilment';
import { ReceivedDialog } from './ReceivedDialog';
import { LotMoveDialog, shortLotStep } from './LotMoveDialog';
import { StepPhotoPick } from './StepPhoto';
import { StepPhotoButton } from './StepPhotoButton';
import { UndoStepButton, UndoStepDialog, pendingOf } from './UndoStepDialog';
import type { OrderCheckpoint } from '@shared/enums';
import type { Order, OrderPhoto, PhotoAudience } from '@shared/models';
import { sameDoor } from '@shared/shipping';
import { isStopped, owedMinor, shippingToComeMinor } from '@shared/orders';
import { renderStepText, stepButtonLabel, stepTickKey, ticksOf, type RouteStep, type StepAssignee } from '@shared/routes';
import { ApiRequestError, api, type OrderState } from '../api';
import { formatDate } from '../format';
import { ErrorNotice, Modal } from './ui';
import { useUndo } from './Undo';
import { haptic } from '../haptics';
import { playStepMovie, movieKindFor, stepTitle } from './StepMovieHost';
import { AWB_HINT, DueChip, OwedAlert } from './ShipDialog';
import '../styles/StepActButtons.css';
import { HAS_KEYBOARD } from '../keyboard';

/** A button on a rung: the one to press next, one already pressed, or one further on, not open yet. */
export type StepButtonState = 'done' | 'next' | 'later';

type Vars = { origin?: string | null; destination?: string | null };

/**
 * The latest step, being taken back: asking first, saying what the buyer will
 * see, and - when it was pressed for several of the customer's orders at once -
 * which of them it is taken back on too (`group`), and whether the box that
 * press made comes apart with it (`unpack`).
 */
type TakeBack = { checkpoint: string; name: string; pending: boolean; group: Order[]; unpack: boolean };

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
  const [takingBack, setTakingBack] = useState<TakeBack | null>(null);
  /** A press asked about first - money still owed on it, or one press for the customer's whole box. */
  const [confirming, setConfirming] = useState<{ checkpoint: string; label: string; list: Order[] } | null>(null);
  /** The hand-over being pressed is from the packing step on, with money still owed: said in its dialog. */
  const [handingDue, setHandingDue] = useState(false);
  /** The lot this order rides, being moved on from its timeline. */
  const [movingLot, setMovingLot] = useState<string | null>(null);
  /** A packing step being pressed: which of the customer's orders go in the box with this one. */
  const [packing, setPacking] = useState<{ checkpoint: string; label: string } | null>(null);
  /** The customer's other orders in this lot that can take this press too, and those picked. */
  const [mates, setMates] = useState<Order[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const order = state?.order;
  const offerUndo = useUndo();
  const live = Boolean(state && order && state.side === 'seller' && order.placedAt !== null && !isStopped(order.status));
  /** Still owed on it: sending it anyway is allowed, and said out loud first. */
  const unpaidMinor = order ? owedMinor(order) : 0;

  /**
   * The customer's other orders in this lot that wait on the same press as
   * this one, at the same door: one box with it. Those already boxed with it
   * always go together.
   */
  function matesFor(checkpoint: string, steps: readonly RouteStep[], current: number): Order[] {
    return (state?.lotmates ?? []).filter((mate) => {
      if (!sameDoor(mate.shipTo, order!.shipTo)) return false;
      const theirTicks = ticksOf(mate);
      const pressedThere = (key: string) => Boolean(theirTicks[key]) || (key === 'delivered' && mate.status === 'delivered');
      const at = timelineButtons(steps, current, pressedThere);
      return at.next >= 0 && stepTickKey(steps[at.next]!) === checkpoint;
    });
  }
  const boxedWith = (mate: Order) => Boolean(order?.parcelId && mate.parcelId === order.parcelId);
  /** Opening a press that can take more than this order: everyone eligible picked to start with. */
  function offer(list: Order[]) {
    setMates(list);
    setPicked(new Set(list.map((mate) => mate.id)));
  }
  const chosen = () => mates.filter((mate) => picked.has(mate.id) || boxedWith(mate));
  const piecesOf = (list: readonly Pick<Order, 'quantity'>[]) => list.reduce((sum, one) => sum + Math.max(1, one.quantity ?? 1), 0);
  /* Sending it unpacked skips the step that asks for the shipping, so that counts too. */
  const owedLines = (list: readonly Order[], sending = false) =>
    list.map((one) => ({ itemName: one.itemName, owedMinor: owedMinor(one) + (sending ? shippingToComeMinor(one) : 0), currency: one.currency }));

  /** One press for this order and the customer's others picked with it: one box, one notice. */
  async function tickBox(checkpoint: string, list: Order[], opts: { pack: boolean; shipment?: { courier?: string; awb?: string } }) {
    if (!order) return;
    const all = [order, ...list];
    const ids = all.map((one) => one.id);
    setBusy(true);
    setError(null);
    try {
      const result = await api.setBox(ids, checkpoint, true, { pack: opts.pack, courier: opts.shipment?.courier, awb: opts.shipment?.awb });
      haptic('success');
      const sending = checkpoint === 'dispatched';
      playStepMovie({
        kind: opts.pack && !sending ? 'packed' : movieKindFor(checkpoint, ''),
        title: sending ? 'Box dispatched' : opts.pack ? 'Packed in one box' : checkpoint === 'delivered' ? 'Box delivered' : `${all.length} orders updated`,
        sub: sending && opts.shipment?.awb ? `${all.length} orders · AWB ${opts.shipment.awb}` : `${all.length} orders · ${piecesOf(all)} items`,
        items: all.map((one) => ({ name: one.itemName })),
      });
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${all.length} orders: ${sending ? 'dispatched in one box' : opts.pack ? 'packed in one box' : checkpoint === 'delivered' ? 'delivered' : 'updated together'}`,
          until: undo.until,
          undo: async () => { await api.setBox(ids, checkpoint, false, { pack: opts.pack, undoOf: undo.id }); },
          onUndone: () => void onDone(),
          onSettled: () => void onDone(),
        });
      }
      setShipping(false);
      setPacking(null);
      setConfirming(null);
      setPhoto(null);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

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
      setPacking(null);
      setConfirming(null);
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
    return { actFor: (_current: number) => undefined, boxPanel: (_steps: readonly RouteStep[], _current: number): ReactNode => null, dialogs: null };
  }

  const dispatched = Boolean(order.checkpoints?.dispatched);
  const delivered = order.status === 'delivered';
  const received = Boolean(order.receivedAt);
  const released = order.hold.state === 'released';
  const held = order.hold.state === 'held';

  function openShipping(list: Order[] = []) {
    offer(list);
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
  async function takeBack(asked: TakeBack) {
    const pending = pendingPress(asked.checkpoint);
    /* The three minutes ran out while the question was open: what was said no
       longer holds, so say the other thing and let them answer again. */
    if (asked.pending && !pending) {
      setTakingBack({ ...asked, pending: false });
      return;
    }
    if (asked.group.length > 0) {
      await takeBackBox(asked, pending);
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

  /**
   * Taking back a press made for several of the customer's orders at once:
   * one take-back for all of them, as it was one press. A box that press made
   * is unpacked with it; one packed earlier stays packed.
   */
  async function takeBackBox(asked: TakeBack, pending: { id: string } | null) {
    const all = [order!, ...asked.group];
    const ids = all.map((one) => one.id);
    setBusy(true);
    setError(null);
    try {
      const result = await api.setBox(ids, asked.checkpoint, false, { pack: asked.unpack, ...(pending ? { undoOf: pending.id } : {}) });
      haptic('tap');
      const undo = result.undo;
      if (undo && !asked.unpack) {
        offerUndo({
          label: `Undone on ${all.length} orders: ${asked.name}`,
          until: undo.until,
          undo: async () => { await api.setBox(ids, asked.checkpoint, true, { undoOf: undo.id }); },
          onUndone: () => void onDone(),
          redo: true,
          onSettled: () => void onDone(),
        });
      }
      setTakingBack(null);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  /** Whether another of the customer's orders has this button pressed. */
  const pressedOn = (one: Order, key: string) => Boolean(ticksOf(one)[key]) || (key === 'delivered' && one.status === 'delivered');
  /** The press that boxes an item: Packed, or a shop's own button that says it packs. */
  const isPackStep = (step: RouteStep) => {
    const key = stepTickKey(step);
    return key === 'packed' || Boolean(key?.startsWith('custom:') && /\bpack/i.test(stepButtonLabel(step, vars)));
  };
  /** From the packing step on: where money still owed is shown, and said before every press. */
  const fromPacking = (steps: readonly RouteStep[], index: number) => {
    const pack = steps.findIndex(isPackStep);
    const from = pack >= 0 ? pack : steps.findIndex((step) => stepTickKey(step) === 'dispatched');
    return from >= 0 && index >= from;
  };
  /** Whether these orders were packed by one press with this one - their box is older than the press being undone. */
  const packedTogether = (steps: readonly RouteStep[], group: readonly Order[]) => {
    const mine = pressTagsOf(order!);
    return steps.filter(isPackStep).map((step) => stepTickKey(step)!).some((key) => {
      const id = mine[key]?.id;
      return Boolean(id) && group.every((one) => pressTagsOf(one)[key]?.id === id);
    });
  };

  function press(step: RouteStep, pressed: boolean, steps: readonly RouteStep[], current: number) {
    const checkpoint = stepTickKey(step)!;
    if (pressed) {
      /* Pressed for several of the customer's orders at once: taken back for all of them. */
      const group = pressedWith(checkpoint, pressTagsOf(order!), state!.lotmates ?? [], pressTagsOf, (one) => pressedOn(one, checkpoint));
      /* One of them has moved on since: that later step comes off first, or the box would come apart mid-way. */
      const at = steps.indexOf(step);
      const ahead = group.filter((one) => steps.slice(at + 1).some((later) => {
        const key = stepTickKey(later);
        return key !== null && pressedOn(one, key);
      }));
      if (ahead.length > 0) {
        setError(`This was pressed together with ${ahead.map((one) => one.itemName).join(', ')}, which ${ahead.length === 1 ? 'has' : 'have'} moved on since. Undo the later step there first.`);
        return;
      }
      setTakingBack({
        checkpoint, name: renderStepText(step.name, vars ?? {}), pending: Boolean(pendingPress(checkpoint)),
        group, unpack: group.length > 0 && (isPackStep(step) || !packedTogether(steps, group)),
      });
      return;
    }
    const index = steps.indexOf(step);
    const owedHere = unpaidMinor > 0 && fromPacking(steps, index);
    if (checkpoint === 'dispatched') { openShipping(matesFor(checkpoint, steps, current)); return; }
    /* Delivered, for a box sent together: one press for every order in it. */
    if (checkpoint === 'delivered') {
      const sentWith = pressedWith('dispatched', pressTagsOf(order!), matesFor(checkpoint, steps, current), pressTagsOf, () => true);
      const box = matesFor(checkpoint, steps, current).filter((one) => boxedWith(one) || sentWith.includes(one));
      if (box.length > 0) { setPhoto(null); setConfirming({ checkpoint, label: stepButtonLabel(step, vars), list: box }); return; }
    }
    /* Packing: with the customer's other orders, or with money still owed, ask first. */
    const label = stepButtonLabel(step, vars);
    if (checkpoint === 'packed' || (checkpoint.startsWith('custom:') && /\bpack/i.test(label))) {
      const list = matesFor(checkpoint, steps, current);
      if (list.length > 0 || unpaidMinor > 0) {
        offer(list);
        setPhoto(null);
        setPacking({ checkpoint, label });
        return;
      }
    }
    setPhoto(null);
    if (checkpoint === 'china_received' && !inLot(order!) && !isDirect(order!)) { setReceiving(true); return; }
    if (checkpoint === 'delivered') { setAsking(true); return; }
    if (step.forward) { setCourier(''); setAwb(''); setHandingDue(owedHere); setHanding(step); return; }
    /* Money still owed, from the packing step on: said before every press, never pressed past by a slip. */
    if (owedHere) { setConfirming({ checkpoint, label: stepButtonLabel(step, vars), list: [] }); return; }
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
          onPress={() => press(step, pressed, steps, current)}>
          {/* A photo of this press: optional, added or changed any time after it. */}
          {pressed && shown === 'done' && photos && (
            <StepPhotoButton orderId={order!.id} checkpoint={checkpoint} photos={photos.list} seller onChange={photos.onChange} />
          )}
          {checkpoint === 'dispatched' && dispatched && !delivered && (
            <button type="button" className="ladder__act" disabled={busy} onClick={() => openShipping()}>
              {order!.shipment ? '✏️ Courier & AWB' : '➕ Courier & AWB'}
            </button>
          )}
          {checkpoint === 'delivered' && delivered && (received || released) && (
            <span className="badge badge--ok">{received ? '📬 Buyer confirmed' : 'Delivered'}{released ? ' · paid out' : ''}</span>
          )}
          {shown === 'next' && unpaidMinor > 0 && fromPacking(steps, index) && (
            <DueChip owedMinor={unpaidMinor} currency={order!.currency} />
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

  /**
   * The customer's box, as the lot's own orders show it: one press packs every
   * order of theirs waiting to be packed into a single box, and one press moves
   * a packed box on - Dispatch box on one AWB, then Delivered. The same panel,
   * so an order opened on its own is worked exactly as it is from the lot.
   */
  function boxPanel(steps: readonly RouteStep[], current: number): ReactNode {
    const others = (state!.lotmates ?? []).filter((mate) => mate.status !== 'delivered');
    if (others.length === 0 || delivered) return null;
    const nextOf = (one: Order): RouteStep | null => {
      const at = timelineButtons(steps, current, (key) => pressedOn(one, key));
      return at.next >= 0 ? steps[at.next]! : null;
    };
    const keyOf = (one: Order) => { const step = nextOf(one); return step ? stepTickKey(step) : null; };
    const names = (list: readonly Order[]) => list.map((one) => one.itemName).join(' · ');
    const pcs = (list: readonly Order[]) => { const n = piecesOf(list); return `${n} ${n === 1 ? 'item' : 'items'}`; };
    const owedOn = (list: readonly Order[]) => list.reduce((sum, one) => sum + owedMinor(one), 0);
    const door = others.filter((mate) => sameDoor(mate.shipTo, order!.shipTo));
    const elsewhere = others.filter((mate) => !door.includes(mate));
    const mine = nextOf(order!);
    const myKey = mine ? stepTickKey(mine) : null;
    const myIndex = mine ? steps.indexOf(mine) : -1;
    const buyerName = state!.counterparty.name;
    const elsewhereNote = elsewhere.length > 0
      ? <> Going to a different address, so not in this box: {names(elsewhere)}.</> : null;
    /* Money still owed on the orders a row is about, from the packing step on: shaking, beside its button. */
    const due = (list: readonly Order[]) => (myIndex >= 0 && fromPacking(steps, myIndex)
      ? <DueChip owedMinor={owedOn(list)} currency={order!.currency} many={list.filter((one) => owedMinor(one) > 0).length} />
      : null);
    /* One press for several of them: asked first when it delivers or when money is still owed. */
    const pressAll = (list: Order[]) => {
      if (!mine || !myKey) return;
      if (myKey === 'dispatched') { openShipping(list); return; }
      if (isPackStep(mine)) { offer(list); setPhoto(null); setPacking({ checkpoint: myKey, label: stepButtonLabel(mine, vars) }); return; }
      if (myKey === 'delivered' || owedOn([order!, ...list]) > 0) {
        setPhoto(null);
        setConfirming({ checkpoint: myKey, label: stepButtonLabel(mine, vars), list });
        return;
      }
      void tickBox(myKey, list, { pack: false });
    };
    const go = (icon: string, label: ReactNode, list: Order[]) => (
      <button type="button" className="obox__go" disabled={busy} onClick={() => pressAll(list)}>
        <span className="obox__n" aria-hidden="true">{icon}</span>
        <span className="obox__label">{label}</span>
      </button>
    );

    /* Already in a box with some of them: the box moves on as one, up to Delivered. */
    const inBox = door.filter(boxedWith);
    if (order!.parcelId && inBox.length > 0) {
      const box = [order!, ...inBox];
      const together = Boolean(myKey) && inBox.every((mate) => keyOf(mate) === myKey);
      return (
        <div className="obox">
          <div className="obox__row obox__row--box">
            <div className="obox__what">
              <b>📦 {dispatched ? 'Box sent' : 'Packed box'} · {box.length} orders · {pcs(box)}</b>
              <span className="obox__sub">{names(box)}{elsewhereNote}</span>
              {due(box)}
            </div>
            {together && mine && go(myKey === 'delivered' ? '📬' : myKey === 'dispatched' ? '🚚' : '📦', <>
              {myKey === 'dispatched' ? 'Dispatch box' : myKey === 'delivered' ? 'Mark box delivered' : `${stepButtonLabel(mine, vars)} · box`}
              <span className="obox__more"> · {box.length} orders · {pcs(box)}</span>
            </>, inBox)}
          </div>
        </div>
      );
    }

    /* Not in a box: those of theirs waiting on the same press as this one go with it. */
    const loose = door.filter((mate) => !mate.parcelId);
    const ready = myKey ? loose.filter((mate) => keyOf(mate) === myKey) : [];
    const waiting = loose.filter((mate) => !ready.includes(mate) && !mate.checkpoints?.dispatched);
    const notReady = waiting.length > 0 ? <> Not ready yet: {names(waiting)}.</> : null;
    if (ready.length > 0 && mine) {
      const all = [order!, ...ready];
      const every = all.length === others.length + 1;
      const head = isPackStep(mine) ? `📦 One box for ${buyerName}`
        : myKey === 'dispatched' ? `🚚 One parcel for ${buyerName}`
          : myKey === 'delivered' ? `📬 Delivered together to ${buyerName}` : `✓ ${buyerName}'s orders together`;
      const sub = isPackStep(mine) ? <>{every ? 'Every order' : `${all.length} of ${others.length + 1} orders`} packed together, sent on one AWB.</>
        : myKey === 'dispatched' ? <>{names(all)} - all ready to go: send them in one box, on one AWB.</>
          : <>{names(all)} - one press for all of them.</>;
      const label = isPackStep(mine) ? <>{every ? 'Pack all' : 'Pack'} {all.length} orders</>
        : myKey === 'dispatched' ? <>Dispatch {all.length} orders together</>
          : myKey === 'delivered' ? <>Mark {all.length} orders delivered</> : <>{stepButtonLabel(mine, vars)} · {all.length} orders</>;
      return (
        <div className="obox">
          <div className={`obox__row${isPackStep(mine) ? '' : ' obox__row--box'}`}>
            <div className="obox__what">
              <b>{head}</b>
              <span className="obox__sub">{sub}{notReady}{elsewhereNote}</span>
              {due(all)}
            </div>
            {go(isPackStep(mine) ? '📦' : myKey === 'dispatched' ? '🚚' : myKey === 'delivered' ? '📬' : '✓',
              <>{label}<span className="obox__more"> · {pcs(all)}</span></>, ready)}
          </div>
        </div>
      );
    }

    /* Nothing to press together yet: say what the customer's other orders wait on, so the box is not forgotten. */
    if (dispatched || waiting.length + elsewhere.length === 0) return null;
    return (
      <div className="obox">
        <div className="obox__row">
          <div className="obox__what">
            <b>📦 {buyerName} has {others.length} more {others.length === 1 ? 'order' : 'orders'} in this lot</b>
            <span className="obox__sub">
              {waiting.length > 0 && <>Not ready to go with this one yet: {waiting.map((mate) => {
                const step = nextOf(mate);
                return `${mate.itemName}${step ? ` (next: ${stepButtonLabel(step, vars)})` : ''}`;
              }).join(' · ')}. Once they reach the same step they can be packed and sent with it.</>}
              {elsewhereNote}
            </span>
          </div>
        </div>
      </div>
    );
  }

  const dialogs = (
    <>
      {error && <ErrorNotice message={error} />}

      {shipping && (
        <Modal title={dispatched ? '🚚 Courier & AWB' : '🚚 Dispatch it'} onClose={() => setShipping(false)}>
          <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            if (!courier.trim() || !awb.trim()) return;
            const shipment = { courier: courier.trim(), awb: awb.trim() };
            const list = dispatched ? [] : chosen();
            if (list.length > 0) {
              const boxed = Boolean(order.parcelId) && list.every(boxedWith);
              void tickBox('dispatched', list, { pack: !boxed, shipment });
            } else {
              void tick('dispatched', true, shipment);
            }
          }}>
            {!dispatched && <OwedAlert act="dispatch" who={state.counterparty.name} lines={owedLines([order, ...chosen()], true)} />}
            {!dispatched && mates.length > 0 && (
              <Together order={order} mates={mates} picked={picked} locked={boxedWith} busy={busy} act="dispatch"
                onPick={(id, on) => setPicked((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; })} />
            )}
            <p style={{ margin: 0 }}>
              {isDirect(order)
                ? 'Add the courier and AWB so the buyer can track their parcel.'
                : 'Add the courier and AWB for this parcel so the buyer can track it.'}
            </p>
            <label className="field">
              <span>Courier name (required)</span>
              <input value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80} required aria-required
                placeholder="Delhivery, Blue Dart, DTDC…" autoFocus={HAS_KEYBOARD} />
            </label>
            <label className="field">
              <span>AWB / tracking number (required)</span>
              <input value={awb} onChange={(event) => setAwb(event.target.value)} maxLength={80} required aria-required
                placeholder="e.g. 1234567890" className="mono" />
            </label>
            {!dispatched && chosen().length === 0 && <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} showTo={photoShowTo} onShowTo={setPhotoShowTo} />}
            {!dispatched && (
              <span className="field__hint">
                {AWB_HINT}
                {held ? ` This starts the ${state.autoReleaseDays}-day protection window.` : ''}
              </span>
            )}
            <button type="submit" className="btn btn--block"
              disabled={busy || !awb.trim() || !courier.trim()}>
              {busy ? 'Saving…' : dispatched ? 'Save details'
                : chosen().length > 0 ? `🚚 Dispatch ${chosen().length + 1} orders · ${piecesOf([order, ...chosen()])} items` : '🚚 Mark dispatched'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setShipping(false)}>Cancel</button>
          </form>
        </Modal>
      )}

      {packing && (
        <Modal title={`📦 ${packing.label}`} onClose={() => setPacking(null)}>
          <div className="stack">
            <OwedAlert act="pack" who={state.counterparty.name} lines={owedLines([order, ...chosen()])} />
            {mates.length > 0 && (
              <Together order={order} mates={mates} picked={picked} locked={boxedWith} busy={busy} act="pack"
                onPick={(id, on) => setPicked((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; })} />
            )}
            {chosen().length === 0 && <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} showTo={photoShowTo} onShowTo={setPhotoShowTo} />}
            <button type="button" className="btn btn--block" disabled={busy}
              onClick={() => (chosen().length > 0
                ? void tickBox(packing.checkpoint, chosen(), { pack: true })
                : void tick(packing.checkpoint, true))}>
              {busy ? 'Saving…' : chosen().length > 0
                ? `📦 Pack ${chosen().length + 1} orders · ${piecesOf([order, ...chosen()])} items in one box`
                : `📦 ${packing.label} · ${piecesOf([order])} ${piecesOf([order]) === 1 ? 'item' : 'items'}`}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setPacking(null)}>Cancel</button>
          </div>
        </Modal>
      )}

      {confirming && (() => {
        const all = [order, ...confirming.list];
        const delivering = confirming.checkpoint === 'delivered';
        const many = all.length > 1;
        return (
          <Modal title={`${delivering ? '📬' : '✓'} ${confirming.label}${many ? ` · ${all.length} orders` : ''}`} onClose={() => setConfirming(null)}>
            <div className="stack">
              <OwedAlert act={delivering ? 'deliver' : 'step'} who={state.counterparty.name} lines={owedLines(all, delivering)} />
              {many ? (
                <div className="boxpick">
                  <span className="boxpick__head">{delivering ? '📬 Delivered together' : '📦 One press for the whole box'}</span>
                  <span className="boxpick__hint">These went together, so they move on together - and can be undone together.</span>
                  {all.map((one) => (
                    <span key={one.id} className="boxpick__row is-locked">
                      <span className="boxpick__name">{one.itemName}</span>
                      <span className="boxpick__meta">{one.id === order.id ? 'this order' : ''}{owedMinor(one) > 0 ? `${one.id === order.id ? ' · ' : ''}payment pending` : ''}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0 }}><strong>{confirming.label}</strong> for <strong>{order.itemName}</strong>.</p>
              )}
              {delivering && (
                <p style={{ margin: 0 }}>
                  This tells <strong>{state.counterparty.name}</strong> that {many ? 'they have' : <><strong>{order.itemName}</strong> has</>} reached them.
                  {held && ' It does not release the held payment - the buyer confirms that, or it releases on its own if they raise no dispute.'}
                </p>
              )}
              {!many && <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} showTo={photoShowTo} onShowTo={setPhotoShowTo} />}
              <button type="button" className="btn btn--block" disabled={busy}
                onClick={() => (many
                  ? void tickBox(confirming.checkpoint, confirming.list, { pack: false })
                  : void tick(confirming.checkpoint, true))}>
                {busy ? 'Saving…' : many
                  ? `${delivering ? '📬 Mark' : '✓'} ${all.length} orders${delivering ? ' delivered' : ` · ${confirming.label}`}`
                  : `✓ ${confirming.label}`}
              </button>
              <button type="button" className="btn btn--quiet btn--block" onClick={() => setConfirming(null)}>Cancel</button>
            </div>
          </Modal>
        );
      })()}

      {handing && (
        <Modal title="🚚 Courier & AWB" onClose={() => setHanding(null)}>
          <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            void tick(stepTickKey(handing)!, true, { courier: courier.trim(), awb: awb.trim() });
          }}>
            {handingDue && <OwedAlert act="step" who={state.counterparty.name} lines={owedLines([order])} />}
            <p style={{ margin: 0 }}>Add the courier and AWB for this leg, if you have them. The buyer sees what you fill in.</p>
            <label className="field">
              <span>Courier name</span>
              <input value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80}
                placeholder="DHL, Delhivery, Blue Dart…" autoFocus={HAS_KEYBOARD} />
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
            <OwedAlert act="deliver" who={state.counterparty.name} lines={owedLines([order], true)} />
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
            together={takingBack.group.length > 0 ? [order.itemName, ...takingBack.group.map((one) => one.itemName)] : undefined}
            unpacks={takingBack.unpack && !/\bpack/i.test(takingBack.name)}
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

  return { actFor, boxPanel, dialogs };
}

/**
 * The customer's orders in this lot that can go with this press: one or
 * several, picked here, in one box. This order is always in it, and so are
 * those already boxed with it.
 */
function Together({ order, mates, picked, locked, busy, act, onPick }: {
  order: Order;
  mates: readonly Order[];
  picked: ReadonlySet<string>;
  locked: (mate: Order) => boolean;
  busy: boolean;
  act: 'pack' | 'dispatch';
  onPick: (id: string, on: boolean) => void;
}) {
  const pcs = (one: Order) => { const n = Math.max(1, one.quantity ?? 1); return `${n} ${n === 1 ? 'item' : 'items'}`; };
  return (
    <fieldset className="boxpick">
      <legend className="boxpick__head">
        {act === 'pack' ? '📦 Pack with this customer\'s other orders' : '🚚 Send with this customer\'s other orders'}
      </legend>
      <span className="boxpick__hint">
        Same customer, same lot. Pick one order or several - they go in one box{act === 'dispatch' ? ' on one courier and AWB' : ''}.
      </span>
      <label className="boxpick__row is-locked">
        <input type="checkbox" checked disabled />
        <span className="boxpick__name">{order.itemName}</span>
        <span className="boxpick__meta">{pcs(order)} · this order</span>
      </label>
      {mates.map((mate) => {
        const fixed = locked(mate);
        return (
          <label key={mate.id} className={`boxpick__row${fixed ? ' is-locked' : ''}`}>
            <input type="checkbox" checked={fixed || picked.has(mate.id)} disabled={busy || fixed}
              onChange={(event) => onPick(mate.id, event.target.checked)} />
            <span className="boxpick__name">{mate.itemName}</span>
            <span className="boxpick__meta">
              {pcs(mate)}{fixed ? ' · in its box' : ''}{owedMinor(mate) > 0 ? ' · payment pending' : ''}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
