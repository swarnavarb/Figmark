import { Spinner } from '../components/Spinner';
import { DenyChoice, defaultDenyOutcome, lastDenyChance, type DenyOutcome } from '../components/DenyChoice';
import { PaymentProofModal } from '../components/PaymentProof';
import { confirmAsk } from '../components/Ask';
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { waitlistPayLabel } from '@shared/preorder';
import { WaitlistDecide, type WaitlistDecision } from '../components/WaitlistDecide';
import { useUndo } from '../components/Undo';
import { ShipmentChip, StatusBanner, sellerStatus } from '../components/OrderStatus';
import { pressedWith, type CardButton } from '@shared/buttons';
import { ReceivedDialog } from '../components/ReceivedDialog';
import { SerialButtons, isPackButton, nextItemButton, nextItemNumber, nextStopIsLot } from '../components/SerialButtons';
import { playStepMovie, movieKindFor, stepTitle } from '../components/StepMovieHost';
import { LotMoveDialog } from '../components/LotMoveDialog';
import { AwayLine, ReadyPanel } from '../components/ReadyStrip';
import { DueChip, DueIcon, OwedAlert, ShipDialog, type OwedLine, type Shipment } from '../components/ShipDialog';
import { lotTag as lotTagOf } from '@shared/routes';
import type { OrderPhoto, PhotoAudience } from '@shared/models';
import { OrderPhotos } from '../components/OrderPhotos';
import { ItemsByBuyer, PieceCount, pcs, pieceCount } from '../components/OrderItems';
import { RestockChoice } from '../components/RestockChoice';
import { FreedSpotChoice, spotFor } from '../components/FreedSpotChoice';
import { ConditionTag } from '../components/ConditionTag';
import type { StoreAccess } from '@shared/stores';
import {
  ApiRequestError, api, mergeSales, type PartyRef, type SaleRow, type SalesResponse, type ShopWaitlistGroup,
  type FreedSpots, type SpotChoice,
} from '../api';
import { ItemHead } from '../components/ItemHead';
import { Avatar, EmptyState, ErrorNotice, Icon, Modal, Thumb, useConfirm } from '../components/ui';
import { SegPill } from '../components/SegPill';
import { SkelCards } from '../components/PageSkeletons';
import { formatDate, formatMoney, formatTotals, timeAgo } from '../format';
import { Svg } from '../components/BlockIcons';
import { MoreMenu } from '../components/MoreMenu';
import { BuyerName, CustomerShop } from '../components/CustomerPopup';
import {
  isDelivered, isClosed, type OrderState, stateOf, SegTabs, FileIntoLot, useShopBase, isCompleted,
} from './ShopParts';

/* The shop console. Orders: who bought what, and what to do about each. */


/** What a seller can be looking for on this screen. */
type OrderFilter = 'all' | 'answer' | 'nolot' | 'unpaid' | 'moving';

/** Delivered by the seller's word, and the buyer has not said it arrived yet. */
function awaitingBuyer(row: SaleRow): boolean {
  return isDelivered(row) && row.buyerSettled === false;
}

/** The item's own presses on its line, in route order - the lot's moves left out. */
function itemButtonsOf(row: SaleRow) {
  return (row.serial ?? []).flatMap((button) => (button.kind === 'item' ? [button] : []));
}

/**
 * Whether the order has reached its packing stage: its pack button (or
 * Dispatched, on a route with none) is next, or already behind it. From here
 * on money still owed is shown with a shaking sign, and said before every press.
 */
function fromPacking(row: SaleRow): boolean {
  if (!row.serial) {
    return Boolean(row.dispatchedAt) || Boolean(row.next
      && (isPackButton({ key: row.next.checkpoint, label: row.next.label }) || row.next.checkpoint === 'dispatched' || row.next.checkpoint === 'delivered'));
  }
  const items = itemButtonsOf(row);
  const pack = items.findIndex((button) => isPackButton(button));
  const from = pack >= 0 ? pack : items.findIndex((button) => button.key === 'dispatched');
  if (from < 0) return false;
  if (items.slice(from).some((button) => button.done)) return true;
  const next = nextItemButton(row.serial);
  return next ? items.findIndex((button) => button.key === next.key) >= from : false;
}

/** Money still owed on an order at its packing stage or later. */
function dueFromPacking(row: SaleRow): boolean {
  return row.outstandingMinor > 0 && !isClosed(row) && !isDelivered(row) && fromPacking(row);
}

/** Whether this order has the button pressed. */
function isPressed(row: SaleRow, key: string): boolean {
  if (key === 'delivered' && isDelivered(row)) return true;
  if (key === 'dispatched' && row.dispatchedAt) return true;
  return itemButtonsOf(row).some((button) => button.key === key && button.done);
}

/**
 * The customer's other orders pressed together with this one on `key` - one
 * press for their box - and still pressed there: an undo of it takes them
 * back too. Empty when it was pressed on its own.
 */
function pressedTogether(row: SaleRow, key: string, rows: readonly SaleRow[]): SaleRow[] {
  return pressedWith(key, row.pressTags, rows.filter((other) => other.id !== row.id && other.buyerId === row.buyerId),
    (other) => other.pressTags, (other) => isPressed(other, key));
}

/**
 * Whether a group's box is older than the press being undone: they were all
 * packed by one press. If not, the press being undone is the one that boxed
 * them, and undoing it unpacks them too.
 */
function packedTogether(row: SaleRow, group: readonly SaleRow[]): boolean {
  return itemButtonsOf(row).filter((button) => isPackButton(button)).some((button) => {
    const id = row.pressTags?.[button.key]?.id;
    return Boolean(id) && group.every((other) => other.pressTags?.[button.key]?.id === id);
  });
}

/** The warning said with a press on an order with money still owed, from the packing stage on. */
function owedAlertFor(rows: readonly SaleRow[], key: string, label: string) {
  const act = key === 'dispatched' ? 'dispatch' : key === 'delivered' ? 'deliver' : isPackButton({ key, label }) ? 'pack' : 'step';
  return <OwedAlert act={act} who={rows[0]?.buyer?.name ?? 'The customer'} lines={owedLines(rows, key)} />;
}

const ORDER_STATE_LABELS: Record<OrderState, string> = {
  active: 'Active',
  completed: 'Completed',
  closed: 'Cancelled',
};

/**
 * Every customer purchase, one card each.
 *
 * This was the Payments screen, and payments was too narrow a name for it.
 * Money is one of six things an order needs answering about and the other five
 * had nowhere to live: whether the piece has reached the warehouse, whether it
 * is in a lot, which lot, where that lot has got to, and whether the
 * buyer has been told any of it. Those answers were spread across three
 * screens, so the normal working day was a tour.
 *
 * Nothing that answered a payment has been taken away. It is on the card now,
 * next to the rest of what the order needs.
 */
export function Orders({ store, lotId, onChanged, onTracking, onCrew }: {
  store: StoreAccess;
  /**
   * One lot's orders only, worked customer by customer - the lot's own
   * Customers & Orders section. The cards are these same cards, so the two
   * screens can never disagree about what an order needs.
   */
  lotId?: string;
  /** Something here moved the lot or an item in it: the lot screen re-reads its header. */
  onChanged?: () => void;
  /** Where "check the items in" goes when this is drawn inside the lot. */
  onTracking?: () => void;
  /** The lot's Crew, where a domestic handler is added - drawn inside the lot only. */
  onCrew?: () => void;
}) {
  const [data, setData] = useState<SalesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<SaleRow | null>(null);
  const [cancelling, setCancelling] = useState<SaleRow | null>(null);
  const [filing, setFiling] = useState<SaleRow[] | null>(null);
  /** Said once something is filed, so the order leaving the list is not a mystery. */
  const [notice, setNotice] = useState<string | null>(null);
  const [denyingClaim, setDenyingClaim] = useState<SaleRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();
  /** A lot being moved on to its next step, from a Move button on a card. */
  const [movingLot, setMovingLot] = useState<string | null>(null);
  /*
   * Both filters live in the URL, so opening an order and coming back lands
   * on the same list it was opened from - not "All, Active" with the order
   * somewhere below the fold.
   */
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const filter = (['all', 'answer', 'nolot', 'unpaid', 'moving'] as const).find((entry) => entry === params.get('show')) ?? 'all';
  /** Typed into the search box: a buyer, an item, or an order's number. */
  const query = lotId ? '' : params.get('q') ?? '';
  /** Delivered is done, called off is closed; everything else is still being worked. */
  const statusFilter: OrderState = (['completed', 'closed'] as const)
    .find((entry) => entry === params.get('state')) ?? 'active';
  const setParam = (key: string, value: string) => setParams((current) => {
    const copy = new URLSearchParams(current);
    copy.set(key, value);
    return copy;
  }, { replace: true });
  const setFilter = (next: OrderFilter) => setParam('show', next);
  const setStatusFilter = (next: OrderState) => setParam('state', next);
  const here = `${location.pathname}${location.search}`;
  const focusOrder = (location.state as { focusOrder?: string } | null)?.focusOrder ?? null;
  const [glowing, setGlowing] = useState<string | null>(null);
  /*
   * Inside a lot, each customer folds to one line. The whole-list choice is
   * remembered on this device, because a seller who likes it folded likes it
   * folded every time; a customer opened on its own is just for now.
   */
  const [allOpen, setAllOpenState] = useState<boolean>(() => readCustomersOpen());
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const setAllOpen = (open: boolean) => {
    setAllOpenState(open);
    setOpenOverride({});
    writeCustomersOpen(open);
  };

  /* Finished orders from the last ninety days, until the seller asks for the rest. */
  const [allHistory, setAllHistory] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.sales(store.ownerId, allHistory ? { history: 'all' } : {}));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your orders.');
    }
  }, [store.ownerId, allHistory]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * After a press: those orders and the rest of their lots, laid over the
   * book on screen - not the shop's whole book read again for one tick.
   */
  const refreshRows = useCallback(async (ids: string[]) => {
    try {
      const update = await api.sales(store.ownerId, { ids });
      setData((current) => (current ? mergeSales(current, update, ids) : update));
    } catch {
      await load();
    }
  }, [store.ownerId, load]);

  /* Coming back from an order: put it in the middle of the screen and let it
     glow for a moment, then forget the request so a reload does not repeat it. */
  useEffect(() => {
    if (!data || !focusOrder) return;
    const card = document.getElementById(`order-${focusOrder}`);
    if (card) {
      card.scrollIntoView({ block: 'center' });
      setGlowing(focusOrder);
    }
    /* It was drawn open to be found; keep it open once the request is forgotten. */
    const row = data.orders.find((entry) => entry.id === focusOrder);
    if (row) {
      setOpenOverride((current) => ({
        ...current,
        [customerKey(row)]: true,
        ...Object.fromEntries(groupKeysOf(row).map((key) => [key, true])),
      }));
    }
    navigate(here, { replace: true, state: null });
    const timer = window.setTimeout(() => setGlowing(null), 1800);
    return () => window.clearTimeout(timer);
  }, [data, focusOrder, here, navigate]);

  /** A press can be taken back for three minutes, from the undo bar. */
  const offerUndo = useUndo();

  /**
   * The order's next button, pressed from its card - or undone. The card's
   * next button comes from the server, read off the same route its timeline
   * draws, so the list is read again rather than guessed at here.
   */
  /** The order whose warehouse button was pressed with no lot to say what that means. */
  const [receiving, setReceiving] = useState<{ row: SaleRow; button: CardButton } | null>(null);
  /** An optional photo picked in that dialog, compressed; it goes with the press. */
  const [receivedPhoto, setReceivedPhoto] = useState<string | null>(null);
  const [receivedShowTo, setReceivedShowTo] = useState<PhotoAudience[]>(['buyer']);

  async function refresh(ids: string[]) {
    await refreshRows(ids);
    onChanged?.();
  }

  /**
   * Taking back a press made for several of the customer's orders at once:
   * one take-back for all of them, as it was one press. The confirmation
   * (on the order's buttons) has already listed every one.
   */
  async function undoTogether(row: SaleRow, group: SaleRow[], button: CardButton) {
    const all = [row, ...group];
    const ids = all.map((one) => one.id);
    const tag = row.pressTags?.[button.checkpoint];
    const pending = tag?.until && Date.parse(tag.until) > Date.now() ? tag.id : undefined;
    const unpack = isPackButton({ key: button.checkpoint, label: button.label }) || !packedTogether(row, group);
    setBusy(row.id);
    setError(null);
    try {
      const result = await api.setBox(ids, button.checkpoint, false, { pack: unpack, ...(pending ? { undoOf: pending } : {}) });
      const undo = result.undo;
      if (undo && !unpack) {
        offerUndo({
          label: `${row.buyer.name}'s ${all.length} orders: ${button.label} (undone)`,
          until: undo.until,
          undo: async () => { await api.setBox(ids, button.checkpoint, true, { undoOf: undo.id }); },
          onUndone: () => void refresh(ids),
          redo: true,
          onSettled: () => void refresh(ids),
        });
      }
      await refresh(ids);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  /** What an undo of `key` on this order takes back with it, for its confirmation: null when it was pressed alone. */
  function togetherOf(row: SaleRow, key: string) {
    const group = pressedTogether(row, key, book);
    if (group.length === 0) return null;
    return {
      names: [row.itemName, ...group.map((one) => one.itemName)],
      unpacks: !isPackButton({ key, label: '' }) && !packedTogether(row, group),
    };
  }

  async function press(row: SaleRow, button: CardButton, on: boolean, label?: string, shipment?: Shipment, asked = false) {
    /* Pressed for several of the customer's orders at once: taken back for all of them. */
    if (!on) {
      const group = pressedTogether(row, button.checkpoint, book);
      if (group.length > 0) {
        const items = itemButtonsOf(row);
        const at = items.findIndex((entry) => entry.key === button.checkpoint);
        const ahead = group.filter((other) => items.slice(at + 1).some((later) => isPressed(other, later.key)));
        if (ahead.length > 0) {
          setError(`${button.label} was pressed together with ${ahead.map((one) => one.itemName).join(', ')}, which ${ahead.length === 1 ? 'has' : 'have'} moved on since. Undo the later step there first.`);
          return;
        }
        await undoTogether(row, group, button);
        return;
      }
    }
    /* No lot yet: ask whether it really arrived, then put it in a lot. */
    const needsLot = on && button.checkpoint === 'china_received' && !row.lotId && !row.inHand;
    if (needsLot && receiving?.row.id !== row.id) {
      setReceivedPhoto(null);
      setReceivedShowTo(['buyer']);
      setReceiving({ row, button });
      return;
    }
    /* Packing it unpaid too: allowed, and said first - once: the order's own buttons already asked with it. */
    if (on && !asked && isPackButton({ key: button.checkpoint, label: button.label }) && row.outstandingMinor > 0
      && !await confirmAsk({
        title: `📦 ${button.label} · ${pcs(pieceCount([row]))}?`,
        alert: <OwedAlert act="pack" who={row.buyer?.name ?? 'The customer'} lines={owedLines([row])} />,
        body: row.itemName,
        action: `📦 ${button.label}`,
      })) return;
    /* Sending it unpaid is allowed, but never by a slip. */
    if (on && !asked && (button.checkpoint === 'dispatched' || button.checkpoint === 'delivered')
      && owedAt(row, button.checkpoint) > 0
      && !await confirmAsk({
        title: `${formatMoney(owedAt(row, button.checkpoint), row.currency)} is not paid yet`,
        alert: owedAlertFor([row], button.checkpoint, button.label),
        body: row.itemName,
        action: button.checkpoint === 'dispatched' ? 'Dispatch anyway' : 'Mark delivered anyway',
      })) return;
    /* Any other press from the packing stage on, with money still owed: said first too. */
    if (on && !asked && dueFromPacking(row) && !isPackButton({ key: button.checkpoint, label: button.label })
      && button.checkpoint !== 'dispatched' && button.checkpoint !== 'delivered'
      && !await confirmAsk({
        title: `${button.label}?`,
        alert: owedAlertFor([row], button.checkpoint, button.label),
        body: row.itemName,
        action: `✓ ${button.label}`,
      })) return;
    setBusy(row.id);
    setError(null);
    try {
      const photo = needsLot && receivedPhoto ? { photo: receivedPhoto, photoShowTo: receivedShowTo } : {};
      const result = await api.setCheckpoint(row.id, button.checkpoint, on, { ...(label ? { label } : shipment), ...photo });
      if (on) {
        playStepMovie({
          kind: movieKindFor(button.checkpoint, button.step || button.label), title: stepTitle(button.checkpoint, button.step || button.label),
          sub: shipment?.awb ? `${row.itemName} · AWB ${shipment.awb}` : `${row.itemName} · ${pcs(pieceCount([row]))}`,
          items: [{ name: row.itemName, photoUrl: row.photoUrl }],
        });
      }
      setReceiving(null);
      setReceivedPhoto(null);
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${row.itemName}: ${button.label}${on ? '' : ' (undone)'}`,
          until: undo.until,
          undo: async () => { await api.setCheckpoint(row.id, button.checkpoint, !on, undefined, undo.id); },
          onUndone: () => void refresh([row.id]),
          redo: !on,
          onSettled: () => void refresh([row.id]),
        });
      }
      await refresh([row.id]);
      /* Received, and still not in a lot: that is the next and only step. */
      if (needsLot) setFiling([row]);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  /** The seller's go-ahead for several orders at once - a customer's whole parcel. */
  async function markReady(rows: SaleRow[], on: boolean) {
    const todo = rows.filter((row) => Boolean(row.readyAt) !== on && (!on || row.arrived));
    if (todo.length === 0) return;
    setBusy(todo[0]!.id);
    setError(null);
    try {
      // The whole parcel in one request; any one refused is said, not swallowed.
      const result = await api.setCheckpoints(todo.map((row) => row.id), 'ready_to_dispatch', on);
      await refresh(todo.map((row) => row.id));
      if (result.failed > 0) {
        setError(result.results.find((entry) => !entry.ok)?.message ?? `${result.failed} could not be marked.`);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
      await load();
    } finally {
      setBusy(null);
    }
  }

  /**
   * One customer's orders as one box. Pack all puts them in one box; the box
   * then goes out on one AWB. One request, all or none, one Undo for the lot.
   */
  async function pressBox(rows: SaleRow[], button: CardButton, opts: { pack?: boolean; shipment?: Shipment } = {}) {
    if (rows.length === 0) return;
    const sending = button.checkpoint === 'dispatched';
    const owed = rows.reduce((sum, row) => sum + owedAt(row, button.checkpoint), 0);
    if (opts.pack && !sending && owed > 0 && !await confirmAsk({
      title: `📦 Pack ${rows.length} orders · ${pcs(pieceCount(rows))}?`,
      alert: <OwedAlert act="pack" who={rows[0]!.buyer?.name ?? 'The customer'} lines={owedLines(rows)} />,
      body: 'They go in one box, sent later on one AWB.',
      action: `📦 Pack ${rows.length} orders`,
    })) return;
    if (!opts.pack && !sending && (button.checkpoint === 'delivered' || owed > 0) && !await confirmAsk({
      title: `${button.checkpoint === 'delivered' ? '📬 Mark delivered' : button.label} · ${rows.length} orders?`,
      alert: owed > 0 ? owedAlertFor(rows, button.checkpoint, button.label) : undefined,
      body: <>One press for all of them, undone together too: {rows.map((row) => row.itemName).join(' · ')}.
        {button.checkpoint === 'delivered' ? ' The customer is told each one arrived.' : ''}</>,
      action: button.checkpoint === 'delivered' ? `📬 Mark ${rows.length} delivered` : `✓ ${button.label} · ${rows.length} orders`,
    })) return;
    if (sending && owed > 0 && !opts.shipment && !await confirmAsk({
      title: `${formatMoney(owed, rows[0]!.currency)} is not paid yet`,
      body: `Part of this box is still owed for. You can send it on trust: the buyer is told it is unpaid, and the orders stay open until they pay or you close them.`,
      action: 'Dispatch anyway',
    })) return;
    setBusy(rows[0]!.id);
    setError(null);
    const ids = rows.map((row) => row.id);
    const items = rows.map((row) => ({ name: row.itemName, photoUrl: row.photoUrl }));
    const pieces = pcs(pieceCount(rows));
    try {
      const result = await api.setBox(ids, button.checkpoint, true, {
        pack: opts.pack, courier: opts.shipment?.courier, awb: opts.shipment?.awb,
      });
      playStepMovie({
        kind: opts.pack ? 'packed' : movieKindFor(button.checkpoint, button.step || button.label),
        title: opts.pack ? `Packed in one box` : sending ? 'Box dispatched' : button.checkpoint === 'delivered' ? 'Box delivered' : stepTitle(button.checkpoint, button.step || button.label),
        sub: sending && opts.shipment?.awb ? `${rows.length} orders · AWB ${opts.shipment.awb}` : `${rows.length} orders · ${pieces}`,
        items,
      });
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${rows[0]!.buyer.name}'s box: ${opts.pack ? 'packed' : button.label}`,
          until: undo.until,
          undo: async () => { await api.setBox(ids, button.checkpoint, false, { pack: opts.pack, undoOf: undo.id }); },
          onUndone: () => void refresh(ids),
          onSettled: () => void refresh(ids),
        });
      }
      await refresh(ids);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
      await load();
    } finally {
      setBusy(null);
    }
  }

  /* Several claimed payments confirmed at once - for the seller who has just
     been through their bank statement and found every one of them there. */
  async function receivedAll(rows: SaleRow[]) {
    if (rows.length === 0) return;
    if (!await confirmAsk({
      title: `Confirm ${rows.length} payments arrived?`,
      body: `${formatTotals(rows.map((row) => ({ amountMinor: row.claim?.amountMinor ?? 0, currency: row.currency })))} in all. Check each one is in your account first: a buyer is told their payment was received, and that cannot be quietly taken back.`,
      action: `Confirm all ${rows.length}`,
    })) return;
    await answerMany(rows, 'received', 'payments confirmed');
  }

  /* One request for the lot of them; one refused (sold out since, cancelled
     by the buyer) is named and the rest still go through. */
  async function answerMany(rows: SaleRow[], action: 'received', done: string) {
    setBusy(rows[0]!.id);
    setError(null);
    setNotice(null);
    try {
      const answer = await api.answerOrders(rows.map((row) => row.id), action);
      const refused = answer.results.filter((entry) => !entry.ok)
        .map((entry) => `${rows.find((row) => row.id === entry.id)?.itemName ?? 'One order'}: ${entry.message ?? 'not done'}`);
      if (refused.length > 0) setError(`${answer.done} ${done}. ${refused.join(' ')}`);
      else setNotice(`${answer.done} ${done}.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    }
    await load();
    setBusy(null);
  }

  /* Confirming that a claimed payment arrived needs nothing typed, so it is
     done from the row - but it cannot be taken back, so it asks once first.
     Denying still needs a reason, so that opens its own small dialog. */
  async function settleReceived(row: SaleRow) {
    const sure = await confirm({
      title: row.claim?.amountMinor ? `Is ${formatMoney(row.claim.amountMinor)} in your account?` : 'Did this payment arrive?',
      body: `Check your bank or UPI app first. Confirming tells ${row.buyer.name} you were paid and moves the order on to shipping - it cannot be undone.`,
      action: 'Yes, I received it',
    });
    if (!sure) return;
    setBusy(row.id);
    setError(null);
    try {
      await api.settleClaim(row.id, { accept: true });
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not confirm that.');
    } finally {
      setBusy(null);
    }
  }

  if (error && !data) return <ErrorNotice message={error} />;
  if (!data) return <SkelCards n={3} h={110} />;

  const needsAnswer = new Set([...data.waiting, ...data.placed].map((row) => row.id));
  /* Inside a lot, the book is that lot's orders and nothing else. */
  const book = lotId ? data.orders.filter((row) => row.lotId === lotId) : data.orders;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = (row: SaleRow) => words.every((word) =>
    `${row.itemName} ${row.buyer.name} ${row.buyer.handle ?? ''} ${row.id}`.toLowerCase().includes(word));
  const scoped = book.filter((row) => stateOf(row) === statusFilter && found(row));
  const unpaid = scoped.filter((row) => row.paymentStatus === 'unpaid' || row.paymentStatus === 'partially_paid');
  const moving = scoped.filter((row) => row.status === 'shipped' || Boolean(row.dispatchedAt));
  /* The "All / To answer / No lot" split only means anything for active
     orders - a completed or cancelled one needs nothing answered and rides
     no lot search. */
  const toAnswer = scoped.filter((row) => needsAnswer.has(row.id));
  /* Paid (or taken on trust) and not sent yet: nothing to answer, but still
     the shop's move - so an empty "To answer" never reads as nothing to do. */
  const toShip = scoped.filter((row) => !needsAnswer.has(row.id) && !row.dispatchedAt
    && row.status !== 'shipped' && row.status !== 'delivered'
    && (row.paymentStatus === 'paid' || row.paymentStatus === 'partially_paid' || row.accepted));
  const withoutLot = scoped.filter((row) => row.awaitingLot);
  /* "No lot" means nothing inside a lot, where every order has one. */
  /* Inside a lot "To answer" only shows while something needs answering, so
     with nothing left to answer the list falls back to everything. */
  const chip = lotId && (filter !== 'answer' || toAnswer.length === 0) ? 'all' : filter;
  const shown = statusFilter !== 'active' || chip === 'all'
    ? scoped
    : chip === 'answer' ? toAnswer : chip === 'unpaid' ? unpaid : chip === 'moving' ? moving : withoutLot;
  const countOfState = (state: OrderState) => book.filter((row) => stateOf(row) === state).length;
  /* One customer at a time, inside a lot: a parcel goes to a person, not to a
     line item, so that is how a lot is worked. */
  const customers = lotId ? byCustomer(shown) : null;
  const isOpen = (customer: CustomerGroup) =>
    openOverride[customer.key] ?? (allOpen || customer.rows.some((row) => row.id === focusOrder));
  const everyOpen = customers ? customers.every(isOpen) : true;
  /* Off a lot: newest first with each pre-order kept together, or grouped by
     lot or by customer. The choice lives in the URL with the other filters. */
  const grouping: Grouping | null = lotId ? null
    : (['lot', 'customer'] as const).find((entry) => entry === params.get('group')) ?? 'recent';
  const laid = grouping ? groupOrders(shown, grouping) : null;
  const groupIsOpen = (group: OrderGroupOf) => openOverride[group.key] ?? group.rows.some((row) => row.id === focusOrder);

  /* How many open orders share each box, so a boxed order's card defers to its box. */
  const boxSizes = new Map<string, number>();
  for (const row of shown) {
    if (row.parcelId && !isDelivered(row) && !isClosed(row)) boxSizes.set(row.parcelId, (boxSizes.get(row.parcelId) ?? 0) + 1);
  }
  const card = (row: SaleRow, index: number) => (
    <OrderRow
      key={row.id}
      boxOf={row.parcelId && !isDelivered(row) ? boxSizes.get(row.parcelId) ?? 0 : 0}
      index={index}
      row={row}
      store={store}
      from={here}
      inLot={Boolean(lotId)}
      glowing={glowing === row.id}
      busy={busy === row.id}
      needsAnswer={needsAnswer.has(row.id)}
      onPress={(button, on, shipment, asked) => void press(row, button, on, undefined, shipment, asked)}
      togetherOf={(key) => togetherOf(row, key)}
      onPhotos={(photos) => setData((current) => current && {
        ...current,
        orders: current.orders.map((entry) => (entry.id === row.id ? { ...entry, photos } : entry)),
      })}
      onLotTracking={() => (row.lotId ? setMovingLot(row.lotId) : onTracking?.())}
      onFile={() => setFiling([row])}
      onReject={() => setRejecting(row)}
      onCancel={() => setCancelling(row)}
      onSettleReceived={() => void settleReceived(row)}
      onSettleDenied={() => setDenyingClaim(row)}
    />
  );

  if (lotId && book.length === 0) {
    return (
      <EmptyState title="Nobody in this lot yet">
        Customers and their orders appear here as orders are added to this lot.
      </EmptyState>
    );
  }

  if (book.length === 0) {
    return (
      <EmptyState title="No orders yet">
        Every purchase lands here — the money, the warehouse, the lot it travels in, and the one
        tick that tells the customer it has arrived.
      </EmptyState>
    );
  }

  return (
    <CustomerShop.Provider value={store.ownerId}>
    <div className="stack">
      {confirmDialog}
      {error && <ErrorNotice message={error} />}
      {notice && <p className="notice notice--ok" role="status">{notice}</p>}

      {/* Waitlist requests first: people waiting to hear from the shop. */}
      {!lotId && <WaitlistRequests store={store} onChanged={() => void load()} />}

      {lotId && <LotPulse rows={book} />}

      {/* Three big tiles for where orders are, each in its own colour, then
          chips for what an active order needs - the one that needs the
          seller lights up when anything is in it. */}
      {lotId ? (
        /* Inside a lot, one row: where orders are, the answer chip only when
           there is something to answer, and the switch that folds every customer. */
        <div className="ofilters">
          <div className="segwrap">
            <SegPill label="Order status" value={statusFilter} onChange={setStatusFilter}
              options={(['active', 'completed', 'closed'] as const).map((entry) => ({
                id: entry, label: ORDER_STATE_LABELS[entry], count: countOfState(entry),
              }))} />
          </div>
          {statusFilter === 'active' && toAnswer.length > 0 && (
            <button type="button" className={`ofilters__answer${chip === 'answer' ? ' is-on' : ''}`}
              aria-pressed={chip === 'answer'} aria-label={`To answer: ${toAnswer.length}`} title="To answer"
              onClick={() => setFilter(chip === 'answer' ? 'all' : 'answer')}>
              <Icon name="bell" size={14} /> <b>{toAnswer.length}</b>
            </button>
          )}
          {customers && customers.length > 0 && (
            <button type="button" className="ofilters__fold" aria-pressed={everyOpen}
              aria-label={everyOpen ? 'Collapse all customers' : 'Expand all customers'}
              title={everyOpen ? 'Collapse all' : 'Expand all'}
              onClick={() => setAllOpen(!everyOpen)}>
              <Icon name={everyOpen ? 'up' : 'down'} size={16} />
            </button>
          )}
        </div>
      ) : (() => {
        /* One row: the active list and its two shortcuts, then the finished
           ones. A shortcut or bucket with nothing in it is left off, unless
           it is the one open. */
        type View = OrderFilter | 'completed' | 'closed';
        const view: View = statusFilter === 'active' ? chip : statusFilter;
        const activeCount = countOfState('active');
        const answerCount = book.filter((row) => stateOf(row) === 'active' && needsAnswer.has(row.id)).length;
        const nolotCount = book.filter((row) => stateOf(row) === 'active' && row.awaitingLot).length;
        const tabs: { id: View; label: ReactNode; count?: number; hot?: boolean }[] = [
          { id: 'all', label: 'All', count: activeCount },
          { id: 'answer', label: 'To answer', count: answerCount, hot: answerCount > 0 },
          { id: 'nolot', label: 'No lot', count: nolotCount },
          // Reached from the figures above the tab; on the row only while open.
          { id: 'unpaid', label: 'Not paid' },
          { id: 'moving', label: 'On the way' },
          { id: 'completed', label: ORDER_STATE_LABELS.completed, count: countOfState('completed') },
          { id: 'closed', label: ORDER_STATE_LABELS.closed, count: countOfState('closed') },
        ];
        return (
          <>
          <div className="findbar">
            <label className="findbar__search">
              <Icon name="search" size={16} />
              <input type="search" value={query} placeholder="Search by buyer, item or order number"
                aria-label="Search orders" onChange={(event) => setParams((current) => {
                  const copy = new URLSearchParams(current);
                  if (event.target.value) copy.set('q', event.target.value); else copy.delete('q');
                  return copy;
                }, { replace: true })} />
            </label>
          </div>
          {/* Active, Completed, Cancelled: the same switch as every other desk. */}
          <SegPill label="Order status" value={statusFilter}
            onChange={(next) => setParams((current) => {
              const copy = new URLSearchParams(current);
              copy.set('state', next);
              copy.set('show', 'all');
              return copy;
            }, { replace: true })}
            options={(['active', 'completed', 'closed'] as const).map((entry) => ({ id: entry, label: ORDER_STATE_LABELS[entry], count: countOfState(entry) }))} />
          {/* The sorting chips only when there is more than "All" to choose from. */}
          {statusFilter === 'active' && tabs.filter((tab) => tab.id !== 'all' && tab.id !== 'completed' && tab.id !== 'closed' && (tab.id === view || (tab.count ?? 0) > 0)).length > 0 && (
            <div className="segwrap">
              <SegTabs label="Which active orders" value={view}
                onChange={(next) => setParams((current) => {
                  const copy = new URLSearchParams(current);
                  copy.set('state', 'active');
                  copy.set('show', next);
                  return copy;
                }, { replace: true })}
                tabs={tabs.filter((tab) => tab.id !== 'completed' && tab.id !== 'closed' && (tab.id === 'all' || tab.id === view || (tab.count ?? 0) > 0))} />
            </div>
          )}
          <div className="ogroup" role="group" aria-label="Group orders">
            <span className="ogroup__label">Group</span>
            {GROUPINGS.map((entry) => (
              <button key={entry.id} type="button" className={`ogroup__opt${grouping === entry.id ? ' is-on' : ''}`}
                aria-pressed={grouping === entry.id} title={entry.hint}
                onClick={() => setParams((current) => {
                  const copy = new URLSearchParams(current);
                  if (entry.id === 'recent') copy.delete('group'); else copy.set('group', entry.id);
                  return copy;
                }, { replace: true })}>
                {entry.label}
              </button>
            ))}
          </div>
          </>
        );
      })()}

      {statusFilter === 'active' && chip === 'answer' && (() => {
        const claimed = shown.filter((row) => row.paymentStatus === 'claimed' && row.claim);
        return claimed.length > 1 ? (
          <div className="bulkbar" role="group" aria-label="Answer several orders">
            {claimed.length > 1 && (
              <>
                <span><b>{claimed.length}</b> payments to confirm</span>
                <button type="button" className="btn btn--sm btn--ghost" disabled={busy !== null}
                  onClick={() => void receivedAll(claimed)}>
                  <Icon name="check" size={14} /> All received
                </button>
              </>
            )}
          </div>
        ) : null;
      })()}

      {shown.length === 0 ? (
        <div className="oempty">
          <span className="oempty__icon" aria-hidden="true">
            {statusFilter === 'completed' ? '📬' : statusFilter === 'closed' ? '🕊️'
              : chip === 'answer' ? (toShip.length > 0 ? '📦' : '🎉') : chip === 'nolot' ? '✅' : '🛍️'}
          </span>
          <b className="oempty__title">
            {statusFilter === 'completed'
              ? 'Nothing delivered yet'
              : statusFilter === 'closed'
                ? 'Nothing cancelled or turned down'
                : words.length > 0 ? 'No order matches that'
                : chip === 'answer'
                  ? (toShip.length > 0 ? 'No payments or orders to answer' : 'All caught up!')
                  : chip === 'nolot' ? 'Every order is in a lot'
                    : chip === 'unpaid' ? 'Nothing waiting to be paid' : chip === 'moving' ? 'Nothing on the way' : 'No active orders right now'}
          </b>
          <span className="faint">
            {statusFilter === 'completed'
              ? 'Orders land here once the customer confirms they arrived, or the time to say so runs out.'
              : statusFilter === 'closed'
                ? 'Good news — every order is still going.'
                : words.length > 0 ? 'Try a buyer’s name, an item, or part of the order number.'
                : chip === 'answer'
                  ? (toShip.length > 0
                    ? <>But {toShip.length === 1 ? '1 order is' : `${toShip.length} orders are`} still waiting to be shipped.{' '}
                      <button type="button" className="linkbtn" onClick={() => setFilter('all')}>See {toShip.length === 1 ? 'it' : 'them'}</button></>
                    : 'Nothing is waiting on you.')
                  : chip === 'nolot' ? 'Nothing is waiting to be filed.'
                    : chip === 'unpaid' ? 'Every active order is paid for.' : chip === 'moving' ? 'Dispatched orders show here until they are delivered.'
                      : 'New orders show up here the moment someone buys.'}
          </span>
        </div>
      ) : customers ? (
        <div className="ocusts">
          {/* The lot's pulse above already counts the whole lot; this counts only a filtered view. */}
          {(shown.length !== book.length) && (
            <span className="ocusts__count faint">
              {customers.length} {customers.length === 1 ? 'customer' : 'customers'} · {shown.length}{' '}
              {shown.length === 1 ? 'order' : 'orders'}
            </span>
          )}
          {customers.map((customer) => (
            <CustomerOrders key={customer.key} customer={customer} shopName={store.name}
              open={isOpen(customer)} needsAnswer={needsAnswer}
              busy={busy !== null} working={customer.rows.some((row) => row.id === busy)}
              onReady={(ids, on) => void markReady(customer.rows.filter((row) => ids.includes(row.id)), on)}
              onBox={(rows, button, opts) => void pressBox(rows, button, opts)}
              onLotTracking={() => (lotId ? setMovingLot(lotId) : onTracking?.())}
              onCrew={onCrew}
              onToggle={(open) => setOpenOverride((current) => ({ ...current, [customer.key]: open }))}>
              {customer.rows.map((row, index) => card(row, customer.start + index))}
            </CustomerOrders>
          ))}
        </div>
      ) : laid ? (
        <div className="orows">
          {(() => {
            /* Cards keep counting through the groups, for the stagger. */
            let at = 0;
            return laid.map((entry) => {
              if (entry.kind === 'row') return card(entry.row, at++);
              const start = at;
              at += entry.rows.length;
              return (
                <OrderGroup key={entry.key} group={entry} open={groupIsOpen(entry)} needsAnswer={needsAnswer}
                  busy={busy !== null}
                  onToggle={(open) => setOpenOverride((current) => ({ ...current, [entry.key]: open }))}
                  onFile={(rows) => setFiling(rows)}>
                  {entry.rows.map((row, index) => card(row, start + index))}
                </OrderGroup>
              );
            });
          })()}
        </div>
      ) : (
        <div className="orows">
          {shown.map((row, index) => card(row, index))}
        </div>
      )}

      {statusFilter !== 'active' && !allHistory && (data.olderCount ?? 0) > 0 && (
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setAllHistory(true)}>
          {/* The count is the shop's, so a lot's own list does not quote it. */}
          {lotId ? 'Show older orders' : `Show ${data.olderCount} older ${data.olderCount === 1 ? 'order' : 'orders'}`}
        </button>
      )}

      {movingLot && (
        <LotMoveDialog lotId={movingLot} onClose={() => setMovingLot(null)}
          onMoved={async () => { await load(); onChanged?.(); }} />
      )}

      {rejecting && (
        <RejectOrder
          row={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => { setRejecting(null); void load(); }}
        />
      )}

      {denyingClaim && (
        <DenyClaimRow
          row={denyingClaim}
          onClose={() => setDenyingClaim(null)}
          onDone={() => { setDenyingClaim(null); void load(); }}
        />
      )}

      {cancelling && (
        <CancelOrderRow
          row={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => { setCancelling(null); void load(); }}
        />
      )}

      {receiving && (
        <ReceivedDialog itemName={receiving.row.itemName} busy={busy === receiving.row.id}
          photo={receivedPhoto} onPhoto={setReceivedPhoto} showTo={receivedShowTo} onShowTo={setReceivedShowTo}
          onConfirm={() => void press(receiving.row, receiving.button, true)}
          onClose={() => setReceiving(null)} />
      )}

      {filing && (
        <FileIntoLot
          rows={filing}
          store={store}
          onClose={() => setFiling(null)}
          onDone={(said) => { const ids = filing.map((row) => row.id); setFiling(null); setNotice(said); void refresh(ids); }}
        />
      )}
    </div>
    </CustomerShop.Provider>
  );
}

/**
 * A lot at a glance, above its customers: how many people and orders, the
 * money still out, how far along the route the orders have got step by step,
 * and which couriers took the ones already sent.
 */
/**
 * Every pre-order waitlist in the shop that needs the seller, on the Orders
 * tab: accept someone and they are asked to pay right away; reject them and
 * they are let go. An accepted buyer who has not paid can be rejected too,
 * so the place goes to the next one. Once bookings close the seller has a
 * week to decide, and the date is said.
 */
function WaitlistRequests({ store, onChanged }: { store: StoreAccess; onChanged?: () => void }) {
  const [groups, setGroups] = useState<ShopWaitlistGroup[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setGroups((await api.waitlistRequests(store.ownerId)).groups);
    } catch {
      setGroups([]);
    }
  }, [store.ownerId]);
  useEffect(() => { void load(); }, [load]);

  async function decide(listingId: string, decision: WaitlistDecision) {
    setBusy(decision.entryId);
    setProblem(null);
    try {
      await api.decidePreOrder(listingId, decision);
      await load();
      onChanged?.();
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not do that.');
    } finally {
      setBusy(null);
    }
  }

  if (!groups || groups.length === 0) return null;
  const waiting = groups.reduce((sum, group) => sum + group.waiting.length, 0);

  return (
    <section className="wlreq" aria-label="Waitlist requests">
      <header className="wlreq__head">
        <span className="wlreq__icon" aria-hidden="true">⏳</span>
        <span>
          <b>Waitlist requests</b>
          <small>{waiting > 0 ? `${waiting} waiting for you to accept or reject` : 'Accepted buyers still to pay'}</small>
        </span>
      </header>
      {problem && <p className="notice notice--error">{problem}</p>}
      {groups.map((group) => (
        <div key={group.listingId} className="wlreq__group">
          <Link to={`/listing/${group.listingId}`} className="wlreq__item">
            <Thumb seed={group.listingId} label={group.title} photo={group.photo ? { url: group.photo } : null} />
            <span>
              <b>{group.title}</b>
              {group.decideBy
                ? <small className="wlreq__due">Bookings closed · by {formatDate(group.decideBy)} anyone not accepted and paid is rejected automatically</small>
                : <small className="faint">{formatMoney(group.priceMinor, group.currency)} · pre-order</small>}
            </span>
          </Link>
          {[...group.accepted, ...group.waiting].map((entry) => (
            <div key={entry.id} className={`wlreq__row${entry.acceptedAt ? ' is-accepted' : ''}`}>
              <span className="wlreq__who">
                <b>{entry.ref.name}</b>
                <small className="faint">
                  {entry.acceptedAt
                    ? 'Accepted · waiting for their payment'
                    : `joined ${timeAgo(entry.joinedAt)}`}
                </small>
              </span>
              <WaitlistDecide entry={entry} name={`${entry.ref.name} for ${group.title}`} busy={busy !== null}
                standardPay={waitlistPayLabel(group.waitlistPayHours).toLowerCase()}
                onDecide={(decision) => void decide(group.listingId, decision)}
                message={{ item: group.title, listingId: group.listingId, as: store.handle ?? null }} />
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function LotPulse({ rows }: { rows: readonly SaleRow[] }) {
  const live = rows.filter((row) => !isClosed(row));
  const people = new Set(live.map(customerKey)).size;
  const money = (pick: (row: SaleRow) => number) =>
    formatTotals(live.map((row) => ({ amountMinor: pick(row), currency: row.currency })), live[0]?.currency);
  const pendingCount = live.filter((row) => row.outstandingMinor > 0).length;

  /* Every order in a lot rides the same route, so one order's line of
     buttons names the steps and each order's own line says which are done.
     Only the orders' own presses: the lot's moves are said on Tracking. */
  const template = live.find((row) => row.serial && row.serial.length > 0)?.serial ?? [];
  const steps = template.flatMap((button, index) => button.kind === 'lot' ? [] : [{
    label: button.label,
    index,
    done: live.filter((row) => row.serial?.[index]?.done).length,
  }]);
  /** The step whose who's-there-and-who-isn't is open. */
  const [shown, setShown] = useState<number | null>(null);
  const shownStep = steps.find((step) => step.index === shown) ?? null;

  const couriers = new Map<string, number>();
  for (const row of live) {
    const name = row.shipment?.courier?.trim();
    if (name) couriers.set(name, (couriers.get(name) ?? 0) + 1);
  }

  return (
    <section className="lpulse lpulse--slim" aria-label="This lot at a glance">
      {/* Money first, as three tiles: what it comes to, what is in, and - the
          one that needs chasing - what is still owed, bigger and in amber. */}
      {(() => {
        const totalMinor = live.reduce((acc, row) => acc + row.totalMinor, 0);
        const paidMinor = live.reduce((acc, row) => acc + Math.min(row.paidMinor, row.totalMinor), 0);
        const share = totalMinor > 0 ? Math.min(100, Math.round((paidMinor / totalMinor) * 100)) : 0;
        return (
          <>
          {/* Who and how much, as three small blocks; items opens the list. */}
          <div className="lpulse__counts">
            <span className="lpulse__count" style={{ '--i': 0 } as CSSProperties}><b>{people}</b>{people === 1 ? 'customer' : 'customers'}</span>
            <span className="lpulse__count" style={{ '--i': 1 } as CSSProperties}><b>{live.length}</b>{live.length === 1 ? 'order' : 'orders'}</span>
            {live.length > 0 && (
              <span className="lpulse__count lpulse__itemcount" style={{ '--i': 2 } as CSSProperties}>
                <PieceCount rows={live} title={live[0]?.lotName || 'This lot'} />
              </span>
            )}
          </div>
          <div className="lpulse__money">
            <div className="lpulse__tile" style={{ '--i': 0 } as CSSProperties}>
              <small>Total</small>
              <b>{money((row) => row.totalMinor)}</b>
              <span>Order value</span>
            </div>
            <div className="lpulse__tile lpulse__tile--paid" style={{ '--i': 1, '--fill': `${share}%` } as CSSProperties}>
              <small>Paid</small>
              <b>{money((row) => Math.min(row.paidMinor, row.totalMinor))}</b>
              <span>{share}% collected</span>
            </div>
            <div className={`lpulse__tile lpulse__tile--${pendingCount > 0 ? 'due' : 'clear'}`} style={{ '--i': 2 } as CSSProperties}>
              <small>{pendingCount > 0 ? 'To collect' : 'Balance'}</small>
              <b>{money((row) => row.outstandingMinor)}</b>
              <span>{pendingCount > 0 ? `${pendingCount} ${pendingCount === 1 ? 'order owes' : 'orders owe'}` : 'All paid ✓'}</span>
            </div>
          </div>
          </>
        );
      })()}

      {steps.length > 0 && live.length > 0 && (
        <div className="lpulse__progress">
          <small className="lpulse__head">Orders done at each step</small>
          <ol className="lpulse__strip" aria-label="Orders at each step">
            {steps.map((step, index) => {
              const state = step.done === live.length ? 'all' : step.done > 0 ? 'some' : 'none';
              return (
                <li key={index}>
                  <button type="button" className={`lpulse__chip lpulse__chip--${state}`}
                    aria-haspopup="dialog" aria-label={`${step.label}: ${step.done} of ${live.length} orders. See who`}
                    onClick={() => setShown(step.index)}>
                    <span className="lpulse__chipname">{step.label}</span>
                    <b>{state === 'all' ? '✓' : `${step.done}/${live.length}`}</b>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {shownStep && (
        <StepWhoDialog label={shownStep.label} rows={live}
          isDone={(row) => Boolean(row.serial?.[shownStep.index]?.done)} onClose={() => setShown(null)} />
      )}

      {couriers.size > 0 && (
        <div className="lpulse__couriers">
          <small>Sent with</small>
          {[...couriers].sort((a, b) => b[1] - a[1]).map(([name, count]) => (
            <span key={name} className="lpulse__courier">🚚 {name} <b>{count}</b></span>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * One step of the lot's route, opened from its chip: whose orders have
 * reached it and whose have not, each side grouped by customer.
 */
function StepWhoDialog({ label, rows, isDone, onClose }: {
  label: string;
  rows: readonly SaleRow[];
  isDone: (row: SaleRow) => boolean;
  onClose: () => void;
}) {
  const reached = byCustomer(rows.filter(isDone));
  const waiting = byCustomer(rows.filter((row) => !isDone(row)));
  const count = (groups: CustomerGroup[]) => groups.reduce((sum, group) => sum + group.rows.length, 0);
  const side = (title: string, tone: 'ok' | 'wait', groups: CustomerGroup[]) => (
    <section className={`stepwho__side stepwho__side--${tone}`}>
      <h3 className="stepwho__head">
        <span aria-hidden="true">{tone === 'ok' ? '✓' : '…'}</span> {title}
        <b>{count(groups)} {count(groups) === 1 ? 'order' : 'orders'}</b>
      </h3>
      {groups.length === 0
        ? <p className="stepwho__none">{tone === 'ok' ? 'Nobody yet.' : 'Everyone is here.'}</p>
        : <ItemsByBuyer rows={groups.flatMap((group) => group.rows)} />}
    </section>
  );
  return (
    <Modal title={label} layout="panel" onClose={onClose}>
      <div className="stepwho">
        {side('Reached', 'ok', reached)}
        {side('Not yet', 'wait', waiting)}
      </div>
    </Modal>
  );
}

/* ── Grouping the Orders list ───────────────────────────────────────────── */

/** How the Orders list is laid out, off a lot. */
type Grouping = 'recent' | 'lot' | 'customer';

const GROUPINGS: { id: Grouping; label: string; hint: string }[] = [
  { id: 'recent', label: 'Newest', hint: 'Newest first, each pre-order kept together' },
  { id: 'lot', label: 'By lot', hint: 'One group per lot, and the orders in none' },
  { id: 'customer', label: 'By customer', hint: 'One group per customer' },
];

/** A group of orders on the list: one pre-order, one lot, the ones in no lot, or one customer. */
interface OrderGroupOf {
  kind: 'group';
  key: string;
  type: 'preorder' | 'lot' | 'nolot' | 'inhand' | 'customer';
  title: string;
  rows: SaleRow[];
  lotId: string | null;
  buyer: PartyRef | null;
}

/** What the list draws, top to bottom: an order on its own, or a group of them. */
type Laid = { kind: 'row'; row: SaleRow } | OrderGroupOf;

/** Every group an order could sit in, so the one it is in opens when it is asked for. */
function groupKeysOf(row: SaleRow): string[] {
  return [
    `grp-pre-${row.listingId}`,
    row.lotId ? `grp-lot-${row.lotId}` : row.inHand ? 'grp-inhand' : 'grp-nolot',
    `grp-buyer-${customerKey(row)}`,
  ];
}

/**
 * The list laid out newest first. Grouped, each group sits where its newest
 * order would, and its orders keep their newest-first order inside it.
 *
 * - recent: every order on its own, except a pre-order's, which go together
 *   so a pre-order reads (and can be put in a lot) as the one thing it is.
 * - lot: one group per lot; the orders in no lot first, as the ones that need
 *   filing, then the in-hand ones that never need a lot.
 * - customer: one group per buyer.
 */
function groupOrders(rows: readonly SaleRow[], grouping: Grouping): Laid[] {
  const newest = [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const out: Laid[] = [];
  const groups = new Map<string, OrderGroupOf>();
  const into = (row: SaleRow, key: string, make: () => Omit<OrderGroupOf, 'kind' | 'key' | 'rows'>) => {
    let group = groups.get(key);
    if (!group) {
      group = { kind: 'group', key, rows: [], ...make() };
      groups.set(key, group);
      out.push(group);
    }
    group.rows.push(row);
  };
  for (const row of newest) {
    if (grouping === 'recent') {
      if (row.preOrder) into(row, `grp-pre-${row.listingId}`, () => ({ type: 'preorder', title: row.itemName, lotId: null, buyer: null }));
      else out.push({ kind: 'row', row });
    } else if (grouping === 'lot') {
      if (row.lotId) into(row, `grp-lot-${row.lotId}`, () => ({ type: 'lot', title: lotTag(row), lotId: row.lotId, buyer: null }));
      else if (row.inHand) into(row, 'grp-inhand', () => ({ type: 'inhand', title: 'In hand · no lot needed', lotId: null, buyer: null }));
      else into(row, 'grp-nolot', () => ({ type: 'nolot', title: 'Not in a lot', lotId: null, buyer: null }));
    } else {
      into(row, `grp-buyer-${customerKey(row)}`, () => ({ type: 'customer', title: row.buyer.name, lotId: null, buyer: row.buyer }));
    }
  }
  if (grouping === 'lot') {
    const rank = (entry: Laid) => (entry.kind === 'group' && entry.type === 'nolot' ? 0 : entry.kind === 'group' && entry.type === 'inhand' ? 1 : 2);
    out.sort((a, b) => rank(a) - rank(b));
  }
  return out;
}

const GROUP_ICONS: Record<OrderGroupOf['type'], string> = {
  preorder: '⏳', lot: '📦', nolot: '!', inhand: '🏠', customer: '',
};

/**
 * One group on the Orders list, shaped like a lot's customer: a head with
 * what the group is, how many orders and what is still owed, folding to one
 * line of its orders. A pre-order, or the orders in no lot, can go into a lot
 * from the head in one go.
 */
function OrderGroup({ group, open, needsAnswer, busy, onToggle, onFile, children }: {
  group: OrderGroupOf;
  open: boolean;
  needsAnswer: ReadonlySet<string>;
  busy: boolean;
  onToggle: (open: boolean) => void;
  /** Put these orders into a lot together. */
  onFile: (rows: SaleRow[]) => void;
  children: ReactNode;
}) {
  const base = useShopBase();
  const { rows, type } = group;
  const live = rows.filter((row) => !isClosed(row));
  const currency = rows[0]?.currency;
  const owing = live.filter((row) => row.outstandingMinor > 0);
  const paid = live.reduce((acc, row) => acc + Math.min(row.paidMinor, row.totalMinor), 0);
  const tone = live.length === 0 ? 'quiet' : owing.length > 0 ? (paid > 0 ? 'purple' : 'warn') : 'ok';
  /* The ones a lot could still take: live, imported, and in none yet. */
  const fileable = live.filter((row) => !row.lotId && !row.inHand);
  const canFile = fileable.length > 0 && (type === 'preorder' || type === 'nolot');
  /* A pre-order whose orders all ride one lot names it. */
  const lots = new Set(live.map((row) => row.lotId));
  const sharedLot = type === 'preorder' && lots.size === 1 && live[0]?.lotId ? live[0] : null;
  const panelId = `ogrp-${group.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return (
    <section className={`ocust ocust--${tone} ogrp ogrp--${type}${open ? ' is-open' : ' is-folded'}`}>
      <header className={`ocust__head${open ? '' : ' ocust__head--slim'}${type === 'customer' ? '' : ' ogrp__head--icon'}`}>
        <button type="button" className="ocust__fold" aria-expanded={open} aria-controls={panelId}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${group.title}`}
          onClick={() => onToggle(!open)}>
          <Icon name={open ? 'down' : 'right'} size={16} />
        </button>
        {type === 'customer'
          ? (open && <Avatar name={group.title} size={32} />)
          : <span className={`ogrp__icon ogrp__icon--${type}`} aria-hidden="true">{GROUP_ICONS[type]}</span>}
        <div className="ocust__who">
          {/* The two groups that are not just a heading wear their own label. */}
          {type === 'preorder' && <span className="ogrp__eyebrow ogrp__eyebrow--preorder">Pre-order</span>}
          {type === 'nolot' && <span className="ogrp__eyebrow ogrp__eyebrow--nolot">Needs a lot</span>}
          {type === 'lot' && group.lotId
            ? <Link to={`${base}?tab=lots&lot=${encodeURIComponent(group.lotId)}`} className="ocust__name">{group.title}</Link>
            : type === 'customer' && group.buyer
              ? <BuyerName buyer={{ ...group.buyer, name: group.title }} buyerId={rows[0]?.buyerId} className="ocust__name"
                  shipTo={[...rows].reverse().find((row) => row.shipTo)?.shipTo ?? null} />
              : <span className="ocust__name">{group.title}</span>}
          <span className="ocust__meta">
            {live.length} {live.length === 1 ? 'order' : 'orders'}
            {live.length > 0 && <> · <PieceCount rows={live} title={group.title} /></>}
            {rows.length !== live.length && ` · ${rows.length - live.length} cancelled`}
            {type === 'lot' && rows[0]?.lotStep && <> · {rows[0].lotStep}</>}
            {sharedLot && <> · {lotTag(sharedLot)}</>}
            {type === 'preorder' && !sharedLot && fileable.length > 0 && fileable.length < live.length && <> · {fileable.length} not in a lot</>}
          </span>
        </div>
        <div className="ocust__total">
          <span className={`badge badge--${tone === 'quiet' ? 'accent' : tone}`}>
            {live.length === 0 ? 'Nothing owed'
              : owing.length > 0 ? `${formatTotals(owing.map((row) => ({ amountMinor: row.outstandingMinor, currency: row.currency })), currency)} due`
                : 'Paid'}
          </span>
          {canFile && (
            <button type="button" className="ogrp__file" disabled={busy} onClick={() => onFile(fileable)}>
              📦 {fileable.length === 1 ? 'Add to a lot' : `Add all ${fileable.length} to a lot`}
            </button>
          )}
        </div>
      </header>

      {!open && (
        <div className="ocust__line" onClick={() => onToggle(true)}>
          {rows.map((row) => {
            const { tone: rowTone, label } = orderTone(row, needsAnswer.has(row.id));
            /* A customer's group names the item; every other group the buyer. */
            const name = type === 'customer' ? row.itemName : row.buyer.name;
            const step = shortStep(row);
            return (
              <span key={row.id} className={`ocust__chip ocust__chip--${rowTone}`}
                title={`${row.itemName} · ${row.buyer.name} · ${step} · ${label}`}>
                <i aria-hidden="true" />
                <span className="ocust__chipname">{name}</span>
                <span className="ocust__chipstep">{step}</span>
              </span>
            );
          })}
        </div>
      )}

      {open && (
        <div id={panelId} className="ocust__body">
          <div className="orows">{children}</div>
        </div>
      )}
    </section>
  );
}

/** One customer's orders in a lot, and what they come to between them. */
interface CustomerGroup {
  key: string;
  buyer: PartyRef;
  rows: SaleRow[];
  /** Where this customer's first card sits in the whole list, for the stagger. */
  start: number;
}

/* A buyer with no handle is still one person: their name keeps them together. */
function customerKey(row: SaleRow): string {
  return row.buyer.handle ?? `name:${row.buyer.name}`;
}

/** Whether a lot's customers start open, as last chosen on this device. */
const CUSTOMERS_OPEN_KEY = 'figmark.lot.customersOpen';

function readCustomersOpen(): boolean {
  try {
    /* Folded unless the seller chose open: a lot reads as a list of people first. */
    return window.localStorage.getItem(CUSTOMERS_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCustomersOpen(open: boolean) {
  try {
    window.localStorage.setItem(CUSTOMERS_OPEN_KEY, open ? '1' : '0');
  } catch {
    /* Private mode or blocked storage: the choice lasts as long as the screen. */
  }
}

/** Orders grouped by who bought them, in the order each customer first appears. */
function byCustomer(rows: readonly SaleRow[]): CustomerGroup[] {
  const groups = new Map<string, CustomerGroup>();
  for (const row of rows) {
    const key = customerKey(row);
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, buyer: row.buyer, rows: [row], start: 0 });
  }
  let start = 0;
  return [...groups.values()].map((group) => {
    const placed = { ...group, start };
    start += group.rows.length;
    return placed;
  });
}

/**
 * Where one order has got to, in a word or two, for its customer's folded
 * line: called off, delivered, or the furthest step pressed on its route.
 */
function shortStep(row: SaleRow): string {
  if (isClosed(row)) return ORDER_STATE_LABELS.closed;
  if (awaitingBuyer(row)) return 'Delivered · buyer to confirm';
  if (isCompleted(row)) return 'Delivered';
  if (row.done) return row.done.label;
  return 'Not started';
}

/**
 * One customer, as the head of their own little stack of order cards: who they
 * are, how many orders, and the money across all of them - what they come to,
 * what has landed, and what is still pending - so a seller packing their parcel
 * knows whether to chase before it goes out.
 *
 * Folded, it is two lines: the customer with their order count and what is
 * pending, then each order's name and where it has got to - enough to scan a
 * whole lot without the cards.
 */
/** The orders a ready press can still mean something for: live, and not gone out yet. */
function readyable(rows: readonly SaleRow[]): SaleRow[] {
  return rows.filter((row) => !isClosed(row) && !isDelivered(row) && !row.dispatchedAt && !row.inHand && !row.canReject);
}

/** A live order in a lot whose next stop is the lot's move, pressed once for the whole crate. */
function travelsWithLot(row: SaleRow): boolean {
  return !isClosed(row) && !row.canReject && nextStopIsLot(row.serial);
}

/** The money still owed on each order, for the payment-pending alert. */
function owedLines(rows: readonly SaleRow[], key?: string): OwedLine[] {
  return rows.map((row) => ({ itemName: row.itemName, owedMinor: owedAt(row, key), currency: row.currency }));
}

/** What is unpaid as `key` is pressed. Sending it unpacked skips the step that asks for the shipping, so that counts too. */
function owedAt(row: SaleRow, key?: string): number {
  return Math.max(0, row.outstandingMinor) + (key === 'dispatched' || key === 'delivered' ? row.shippingToComeMinor ?? 0 : 0);
}

/** An order still to go out: open, taken on, not dispatched. */
function stillToGo(row: SaleRow): boolean {
  return !isClosed(row) && !isDelivered(row) && !row.canReject && !row.dispatchedAt && row.status !== 'delivered';
}

/**
 * What one press can do for a customer's orders as one box: pack the ones
 * waiting to be packed into a single box, move a packed box on - Dispatch
 * box, on one AWB, then Delivered - and, for orders packed one by one, send
 * or deliver them together. Null when there is nothing a box press would add.
 */
function boxPlan(rows: readonly SaleRow[]) {
  const open = rows.filter(stillToGo);
  /* Still on its way: not delivered yet, whether sent or not. */
  const live = rows.filter((row) => !isClosed(row) && !isDelivered(row) && !row.canReject && row.status !== 'delivered');
  const next = (row: SaleRow) => nextItemButton(row.serial);
  /* The packed box: its live orders, and the press they all wait on - up to Delivered. */
  const parcels = new Map<string, SaleRow[]>();
  for (const row of live) if (row.parcelId) parcels.set(row.parcelId, [...(parcels.get(row.parcelId) ?? []), row]);
  const boxed = [...parcels.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const boxKey = boxed.length >= 2 ? next(boxed[0]!)?.key ?? null : null;
  const box = boxKey && boxed.every((row) => next(row)?.key === boxKey)
    ? { rows: boxed, button: next(boxed[0]!)! }
    : null;
  /* Waiting to be packed, and not in a box yet. */
  const toPack = open.filter((row) => !row.parcelId && isPackButton(next(row)));
  const waiting = open.filter((row) => !row.parcelId && !toPack.includes(row));
  const pack = toPack.length >= 2 ? { rows: toPack, button: next(toPack[0]!)!, waiting } : null;
  /* Packed one by one, all ready for the courier: still one box, one AWB. */
  const toSend = open.filter((row) => !row.parcelId && next(row)?.lastMile === 'dispatched');
  const send = !pack && toSend.length >= 2 ? { rows: toSend, button: next(toSend[0]!)! } : null;
  /* Sent one by one, all waiting on Delivered: one press for all of them. */
  const toDeliver = live.filter((row) => !row.parcelId && next(row)?.lastMile === 'delivered');
  const deliver = toDeliver.length >= 2 ? { rows: toDeliver, button: next(toDeliver[0]!)! } : null;
  return box || pack || send || deliver ? { box, pack, send, deliver, open } : null;
}

/** The customer's box: Pack all, then Dispatch box, then Delivered - each one press for every order in it. */
function BoxPanel({ rows, buyerName, busy, onBox }: {
  rows: readonly SaleRow[];
  buyerName: string;
  busy: boolean;
  onBox: (rows: SaleRow[], button: CardButton, opts?: { pack?: boolean; shipment?: Shipment }) => void;
}) {
  const [shipping, setShipping] = useState<{ rows: SaleRow[]; pack: boolean } | null>(null);
  const plan = boxPlan(rows);
  if (!plan) return null;
  const { box, pack, send, deliver } = plan;
  const asCard = (button: { key: string; label: string; step: string }): CardButton => ({ checkpoint: button.key, label: button.label, step: button.step });
  const names = (list: readonly SaleRow[]) => list.map((row) => row.itemName).join(' · ');
  const owedOn = (list: readonly SaleRow[], act: 'pack' | 'dispatch') => (
    <OwedAlert act={act} who={buyerName} lines={owedLines(list, act === 'dispatch' ? 'dispatched' : undefined)} />
  );
  /* Money still owed on a row's orders, from the packing stage on: shaking, beside its button. */
  const due = (list: readonly SaleRow[]) => {
    const owing = list.filter(dueFromPacking);
    return owing.length > 0
      ? <DueChip owedMinor={owing.reduce((sum, row) => sum + row.outstandingMinor, 0)} currency={owing[0]!.currency} many={owing.length} />
      : null;
  };
  const goButton = (list: SaleRow[], icon: ReactNode, label: ReactNode, onClick: () => void) => (
    <button type="button" className="obox__go" disabled={busy} onClick={onClick}>
      <span className="obox__n" aria-hidden="true">{busy ? <Spinner size={15} label="Saving" /> : icon}</span>
      <span className="obox__label">
        {label}
        <span className="obox__more"> · {list.length} orders · {pcs(pieceCount(list))}</span>
      </span>
    </button>
  );
  return (
    <div className="obox">
      {pack && (
        <div className="obox__row">
          <div className="obox__what">
            <b>📦 One box for {buyerName}</b>
            <span className="obox__sub">
              {pack.rows.length === plan.open.length ? 'Every order' : `${pack.rows.length} of ${plan.open.length} orders`} packed together, sent on one AWB.
              {pack.waiting.length > 0 && <> Not ready yet: {names(pack.waiting)}.</>}
            </span>
            {due(pack.rows)}
          </div>
          {goButton(pack.rows, nextItemNumber(pack.rows[0]!.serial) ?? '📦',
            <>{pack.rows.length === plan.open.length ? 'Pack all' : 'Pack'} {pack.rows.length} orders</>,
            () => onBox(pack.rows, asCard(pack.button), { pack: true }))}
        </div>
      )}
      {box && (
        <div className="obox__row obox__row--box">
          <div className="obox__what">
            <b>📦 {box.button.lastMile === 'delivered' ? 'Box sent' : 'Packed box'} · {box.rows.length} orders · {pcs(pieceCount(box.rows))}</b>
            <span className="obox__sub">{names(box.rows)}</span>
            {due(box.rows)}
          </div>
          {goButton(box.rows, nextItemNumber(box.rows[0]!.serial) ?? '📦',
            box.button.lastMile === 'dispatched' ? 'Dispatch box' : box.button.lastMile === 'delivered' ? 'Mark box delivered' : `${box.button.label} · box`,
            () => (box.button.lastMile === 'dispatched'
              ? setShipping({ rows: box.rows, pack: false })
              : onBox(box.rows, asCard(box.button))))}
        </div>
      )}
      {send && (
        <div className="obox__row obox__row--box">
          <div className="obox__what">
            <b>🚚 One parcel for {buyerName}</b>
            <span className="obox__sub">{names(send.rows)} - all ready to go: send them in one box, on one AWB.</span>
            {due(send.rows)}
          </div>
          {goButton(send.rows, '🚚', <>Dispatch {send.rows.length} orders together</>,
            () => setShipping({ rows: send.rows, pack: true }))}
        </div>
      )}
      {deliver && (
        <div className="obox__row obox__row--box">
          <div className="obox__what">
            <b>📬 Delivered together to {buyerName}</b>
            <span className="obox__sub">{names(deliver.rows)} - one press for all of them.</span>
            {due(deliver.rows)}
          </div>
          {goButton(deliver.rows, '📬', <>Mark {deliver.rows.length} orders delivered</>,
            () => onBox(deliver.rows, asCard(deliver.button)))}
        </div>
      )}
      {shipping && (
        <ShipDialog busy={busy} title="🚚 Dispatch the box" submit={`🚚 Dispatch ${shipping.rows.length} orders · ${pcs(pieceCount(shipping.rows))}`}
          alert={owedOn(shipping.rows, 'dispatch')}
          intro={<><b>{shipping.rows.length} orders · {pcs(pieceCount(shipping.rows))}</b> for <b>{buyerName}</b>, in one box. One AWB goes on every order in it.</>}
          onClose={() => setShipping(null)}
          onSave={(shipment) => {
            const { rows: list, pack: packing } = shipping;
            setShipping(null);
            const button = packing ? send?.button : box?.button;
            if (button) onBox(list, asCard(button), { shipment, pack: packing });
          }} />
      )}
    </div>
  );
}

function CustomerOrders({ customer, shopName, open, needsAnswer, onToggle, busy, working = false, onReady, onBox, onLotTracking, onCrew, children }: {
  /** One press for the customer's box: Pack all, Dispatch box. */
  onBox?: (rows: SaleRow[], button: CardButton, opts?: { pack?: boolean; shipment?: Shipment }) => void;
  customer: CustomerGroup;
  /** Printed at the top of the customer's packing slip. */
  shopName: string;
  open: boolean;
  needsAnswer: ReadonlySet<string>;
  onToggle: (open: boolean) => void;
  busy: boolean;
  /** One of their orders is saving right now. */
  working?: boolean;
  /** Ready to dispatch, for the orders of theirs the seller ticked. */
  onReady: (ids: string[], on: boolean) => void;
  /** The lot's Tracking, where the crate is moved. */
  onLotTracking: () => void;
  /** The lot's Crew, where a handler is added. */
  onCrew?: () => void;
  children: ReactNode;
}) {
  const { buyer, rows } = customer;
  const toGo = readyable(rows);
  const away = toGo.length > 0 && toGo.every((row) => !row.arrived && !row.readyAt);
  /* Orders whose next stop is the lot's move: they travel in one crate, so
     that move is one press for all of them, not one on each card. */
  const travelling = rows.filter(travelsWithLot);
  const lead = travelling.reduce<SaleRow | null>((best, row) =>
    (!best || (row.routeStep?.at ?? 0) < (best.routeStep?.at ?? 0) ? row : best), null);
  /* Called-off orders owe nothing; they are listed but not counted. */
  const live = rows.filter((row) => !isClosed(row));
  const sum = (pick: (row: SaleRow) => number) =>
    live.map((row) => ({ amountMinor: pick(row), currency: row.currency }));
  const total = live.reduce((acc, row) => acc + row.totalMinor, 0);
  const paid = live.reduce((acc, row) => acc + Math.min(row.paidMinor, row.totalMinor), 0);
  const pending = live.reduce((acc, row) => acc + row.outstandingMinor, 0);
  const share = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  const currency = rows[0]?.currency;
  const tone = live.length === 0 ? 'quiet' : pending > 0 ? (paid > 0 ? 'purple' : 'warn') : 'ok';
  const payWord = live.length === 0 ? 'Nothing owed' : pending <= 0 ? 'Paid' : paid > 0 ? 'Partially paid' : 'Not paid';
  const panelId = `ocust-${customer.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return (
    <section className={`ocust ocust--${tone}${open ? ' is-open' : ' is-folded'}`}>
      <header className={`ocust__head${open ? '' : ' ocust__head--slim'}`}>
        <button type="button" className="ocust__fold" aria-expanded={open} aria-controls={panelId}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${buyer.name}'s orders`}
          onClick={() => onToggle(!open)}>
          <Icon name={open ? 'down' : 'right'} size={16} />
        </button>
        {open && <Avatar name={buyer.name} size={32} />}
        <div className="ocust__who">
          {/* Pressed, the name opens their customer card: history with the shop, rating, address. */}
          <BuyerName buyer={buyer} buyerId={rows[0]?.buyerId} className="ocust__name"
            shipTo={[...rows].reverse().find((row) => row.shipTo)?.shipTo ?? null} />
          <span className="ocust__meta">
            {/* A cancelled order is listed, never counted as one. */}
            {live.length} {live.length === 1 ? 'order' : 'orders'}
            {live.length > 0 && <> · <PieceCount rows={live} title={buyer.name} /></>}
            {rows.length !== live.length && ` · ${rows.length - live.length} cancelled`}
            {/* Open, the sums ride along here instead of taking a row of their own. */}
            {/* The money rides along here, folded or open. */}
            {live.length > 0 && paid > 0 && pending > 0 && <> · Paid <b>{formatTotals(sum((row) => Math.min(row.paidMinor, row.totalMinor)), currency)}</b> of {formatTotals(sum((row) => row.totalMinor), currency)}</>}
            {live.length > 0 && (paid <= 0 || pending <= 0) && <> · Total <b>{formatTotals(sum((row) => row.totalMinor), currency)}</b></>}
          </span>
        </div>
        <div className="ocust__total">
          <span className={`badge badge--${tone === 'quiet' ? 'accent' : tone}`}>
            {pending > 0 && live.some(dueFromPacking) && <DueIcon label="Payment pending at packing" />}{' '}
            {pending <= 0 ? payWord : `${formatTotals(sum((row) => row.outstandingMinor), currency)} due`}
          </span>
          {open && live.length > 0 && (
            <button type="button" className="linkbtn ocust__slip" onClick={() => printPackingSlip(shopName, buyer.name, live)}>
              Packing slip
            </button>
          )}
        </div>
        {open && live.length > 0 && (
          <div className="ocust__bar" role="progressbar" aria-label="Paid so far" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${share}%` }} />
          </div>
        )}
      </header>

      {!open && (
        /* Each order on one line: a dot in its money colour, its name, and its step. */
        <div className="ocust__line" onClick={() => onToggle(true)}>
          {rows.map((row) => {
            const { tone: rowTone, label } = orderTone(row, needsAnswer.has(row.id));
            const step = shortStep(row);
            return (
              <span key={row.id} className={`ocust__chip ocust__chip--${rowTone}`}
                title={`${row.itemName} · ${step} · ${label}`}>
                <i aria-hidden="true" />
                <span className="ocust__chipname">{row.itemName}</span>
                <span className="ocust__chipstep">{step}</span>
              </span>
            );
          })}
        </div>
      )}

      {open && (
        <div id={panelId} className="ocust__body">
          {/* One press for the whole parcel: everything of theirs can go. The
              lot's handler waits for exactly this before dispatching. */}
          {/* Before anything of theirs has arrived there is nothing to clear
              or chase yet: just where it stands, in one line. */}
          {(away || lead) && (
            <AwayLine rows={away ? toGo : travelling}>
              {lead && (
                <SerialButtons lotOnly
                  buttons={lead.serial!}
                  busy={busy}
                  who={{ itemName: `${travelling.length} ${travelling.length === 1 ? 'order' : 'orders'}`, buyerName: buyer.name }}
                  onItem={() => undefined}
                  onLot={onLotTracking}
                  stepOf={lead.routeStep}
                />
              )}
            </AwayLine>
          )}
          {toGo.length > 0 && toGo.some((row) => row.arrived || row.readyAt) && (
            <ReadyPanel rows={toGo} buyerName={buyer.name} busy={busy} working={working} onReady={onReady} onAddHandler={onCrew} />
          )}
          {/* Their orders as one box: one press packs them, one sends them. */}
          {onBox && <BoxPanel rows={rows} buyerName={buyer.name} busy={busy} onBox={onBox} />}
          {/* Then their orders, in a tray of their own under the customer. */}
          <div className="ocust__orders">
            <div className="lrows">{children}</div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Where one order stands on its customer's Ready to dispatch, as a chip on its card. */
function ReadyChip({ row }: { row: SaleRow }) {
  // No handler on the lot: no Ready to dispatch, so nothing is held for it.
  if (readyable([row]).length === 0 || !row.lotCrew?.readyGate) return null;
  const [tone, text] = row.readyAt ? ['ok', 'Ready'] : !row.arrived ? ['away', 'Not arrived'] : ['held', 'Held'];
  return <span className={`readychip readychip--${tone}`} title={row.readyAt ? 'Cleared to dispatch' : !row.arrived ? 'Still on its way to the destination' : 'Not cleared to dispatch yet'}>{text}</span>;
}

/**
 * Total, paid and balance on one small line over a thin bar of how much has
 * landed. The same line sits under a customer and under each of their
 * orders, so a lot and the Orders list read alike.
 */
/** The buyer said it has not reached them yet: how long after dispatch, on the card so the shop chases the courier. */
function NotReceivedChip({ said }: { said: { at: string; daysSinceDispatch: number } }) {
  return (
    <span className="due-chip" role="status" title={`Said on ${formatDate(said.at)}`}>
      <DueIcon /> 📭 Not received yet · {said.daysSinceDispatch} {said.daysSinceDispatch === 1 ? 'day' : 'days'} since dispatch
    </span>
  );
}

function MoneyLine({ total, paid, balance, share, due, alert, children }: {
  total: string;
  paid: string;
  balance: string;
  /** How much of the total has landed, 0-100. */
  share: number;
  due: boolean;
  /** Money still owed on something packed or further along: the warning shakes beside the balance. */
  alert?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="mline">
      <div className="mline__bar" aria-hidden="true"><span style={{ '--p': `${share}%` } as CSSProperties} /></div>
      <div className="mline__row">
        <span>Total <b>{total}</b></span>
        <span>Paid <b>{paid}</b></span>
        <span className={due ? 'is-due' : 'is-clear'}>Balance <b>{alert && <DueIcon label="Payment pending" />}{alert && ' '}{balance}</b></span>
        {children}
      </div>
    </div>
  );
}

/** The payment words a seller uses, rather than the ones the model stores. */
const PAYMENT_WORDS: Record<string, string> = {
  unpaid: 'Not paid',
  claimed: 'Says paid',
  paid: 'Paid',
  refunded: 'Refunded',
};

/**
 * The one state worth colouring the edge of a row with.
 *
 * A queue is read down its left edge before any word in it is, so the stripe
 * has to answer the only question a shop is asking while scrolling: does this
 * one need me. Disputes first, then anything waiting on an answer, then money
 * that has landed, then everything quietly in progress.
 */
function orderTone(row: SaleRow, needsAnswer: boolean): { tone: string; label: string } {
  if (row.status === 'dispute_raised') return { tone: 'danger', label: 'Dispute Raised' };
  if (row.status === 'payment_reversal_pending') return { tone: 'accent', label: 'Payment Reversal Pending' };
  if (row.status === 'cancelled_reversed') return { tone: 'ok', label: 'Cancelled + Reversed' };
  if (row.status === 'rejected') return { tone: 'danger', label: 'Rejected' };
  if (row.status === 'cancelled') return { tone: 'quiet', label: 'Cancelled' };
  if (row.holdState === 'disputed') return { tone: 'danger', label: 'In dispute' };
  if (row.closure) return { tone: 'quiet', label: 'Closed unpaid' };
  if (row.managerClosure) return { tone: 'quiet', label: row.outstandingMinor > 0 ? 'Closed unpaid' : 'Closed' };
  if (row.canReject) return { tone: 'warn', label: 'Unpaid — nothing sent yet' };
  if (needsAnswer) return { tone: 'warn', label: PAYMENT_WORDS[row.paymentStatus] ?? 'To answer' };
  if (row.paymentStatus === 'paid') return { tone: 'ok', label: 'Paid' };
  if (row.paymentStatus === 'partially_paid') return { tone: 'purple', label: row.shippingOwedMinor ? 'Shipping due' : 'Partially paid' };
  if (row.paymentStatus === 'refunded') return { tone: 'quiet', label: 'Refunded' };
  return { tone: 'quiet', label: PAYMENT_WORDS[row.paymentStatus] ?? row.paymentStatus };
}

/** "Lot - PO", "Lot - 0042": the lot an order rides, as the card names it. */
function lotTag(row: Pick<SaleRow, 'lotName' | 'lotNumber'>): string {
  return lotTagOf(row.lotName, row.lotNumber);
}

/**
 * Where the item itself has got to, in its route's words: the furthest of
 * its own steps done - its own presses, or the lot's moves it rode along on -
 * or, before any, the first one it is waiting for. Never the lot's step on its
 * own: a lot filling at the warehouse says nothing about whether this item has
 * been checked in there.
 */
function itemWhere(row: SaleRow): { text: string; done: boolean } | null {
  if (awaitingBuyer(row)) return { text: 'Delivered · waiting for the buyer to confirm', done: true };
  if (isCompleted(row)) return { text: 'Delivered', done: true };
  const steps = row.serial ?? [];
  let last = -1;
  steps.forEach((button, index) => { if (button.done) last = index; });
  if (last >= 0) return { text: steps[last]!.step, done: true };
  const first = steps[0];
  if (first) return { text: `Not yet: ${first.step}`, done: false };
  if (row.done) return { text: row.done.label, done: true };
  return null;
}

/** The two presses a buyer is told about, which ask before they happen. */
const LAST_MILE = new Set<string>(['dispatched', 'delivered']);

/**
 * One purchase, as a card that reads top to bottom: what it is and who
 * bought it, where the money has got to, and then - on a line of its own -
 * whatever it needs from the seller right now.
 *
 * A card needing an answer wears a slowly turning aura in its own colour, so
 * a seller scrolling a long list sees what is waiting on them before reading
 * a word. The decisions themselves are always labelled and coloured - green
 * for yes, red for no - because touch has no hover and a bare glyph is a
 * guess.
 */
/** Everything about one order's money, in full: what the strip on its card has to shorten. */
function OrderMoneyDialog({ row, onClose }: { row: SaleRow; onClose: () => void }) {
  const money = (minor: number) => formatMoney(minor, row.currency);
  const paid = Math.min(row.paidMinor, row.totalMinor);
  const due = Math.max(0, row.outstandingMinor);
  const share = row.totalMinor > 0 ? Math.min(100, Math.round((paid / row.totalMinor) * 100)) : 0;
  const lines: { label: string; value: string; tone?: 'ok' | 'warn' | 'dim' }[] = [
    ...(row.quantity > 1 ? [
      { label: 'Each', value: money(Math.round(row.totalMinor / row.quantity)) },
      { label: 'Quantity', value: `×${row.quantity}` },
    ] : []),
    { label: 'Total', value: money(row.totalMinor) },
    { label: 'Paid', value: money(paid), tone: 'ok' },
    { label: row.shippingOwedMinor ? 'Shipping due' : 'Due', value: money(due), tone: due > 0 ? 'warn' : 'dim' },
    ...(row.shippingToComeMinor ? [{ label: 'Shipping, asked for when you have it', value: money(row.shippingToComeMinor), tone: 'dim' as const }] : []),
    { label: 'Collected', value: `${share}%` },
    ...(row.creditMinor > 0 ? [{ label: 'Paid extra', value: money(row.creditMinor), tone: 'ok' as const }] : []),
    ...(row.keptCreditMinor > 0 ? [{ label: 'Kept as credit', value: money(row.keptCreditMinor) }] : []),
    ...(row.claim && row.claim.decision === null
      ? [{ label: 'Says they paid', value: money(row.claim.amountMinor ?? row.totalMinor), tone: 'warn' as const }] : []),
    ...(row.closure ? [{ label: 'Closed owing', value: money(row.closure.owedMinor), tone: 'warn' as const }] : []),
  ];
  return (
    <Modal title={row.itemName} onClose={onClose}>
      <dl className="omoney">
        {lines.map((line) => (
          <div key={line.label} className={`omoney__line${line.tone ? ` omoney__line--${line.tone}` : ''}`}>
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      <span className="omoney__bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
    </Modal>
  );
}

function OrderRow({
  index, row, store, from, inLot = false, glowing, busy, needsAnswer, onPress, togetherOf, onPhotos, onLotTracking, onFile, onReject,
  onCancel, onSettleReceived, onSettleDenied, boxOf = 0,
}: {
  /** Open orders in the box this one was packed in (0: not in one): the box is pressed, not each order. */
  boxOf?: number;
  index: number;
  row: SaleRow;
  store: StoreAccess;
  /** Where this list is, so the order page can come back to exactly here. */
  from: string;
  /**
   * Drawn inside its own lot, under its customer's head: the buyer and the
   * lot are already said above it, so the card does not say them again.
   */
  inLot?: boolean;
  glowing: boolean;
  busy: boolean;
  needsAnswer: boolean;
  /** `asked`: the order's own buttons already confirmed it, money owed included - do not ask twice. */
  onPress: (button: CardButton, on: boolean, shipment?: Shipment, asked?: boolean) => void;
  /** What an undo of a button takes back with it: the customer's orders pressed together with this one. */
  togetherOf?: (key: string) => { names: readonly string[]; unpacks: boolean } | null;
  onPhotos: (photos: OrderPhoto[]) => void;
  /** The Lot stop on this card's buttons: opens the lot's Tracking, where the crate is moved. */
  onLotTracking: () => void;
  onFile: () => void;
  onReject: () => void;
  onCancel: () => void;
  onSettleReceived: () => void;
  onSettleDenied: () => void;
}) {
  const base = useShopBase();
  /** The money strip's full breakdown, opened by pressing it. */
  const [moneyOpen, setMoneyOpen] = useState(false);
  /** The decision button last pressed: it turns a spinner while the card is busy. */
  const [pressed, setPressed] = useState<'received' | 'denied' | 'reject' | null>(null);
  /** The claimed payment's proof - reference and screenshot - opened from its line. */
  const [proofOpen, setProofOpen] = useState(false);
  useEffect(() => { if (!busy) setPressed(null); }, [busy]);
  const awaitingClaim = Boolean(row.claim && row.claim.decision === null);
  /* The lot's own page, the same place its Lot button on the route line opens. */
  const lotHref = row.lotId ? `${base}?tab=lots&lot=${encodeURIComponent(row.lotId)}` : null;
  /* Something to press: not called off, and not an unpaid order nobody has taken on. */
  const working = !isClosed(row) && !row.canReject;
  const { tone, label } = orderTone(row, needsAnswer);
  const paidShare = row.totalMinor > 0 ? Math.min(100, Math.round((row.paidMinor / row.totalMinor) * 100)) : 0;
  const orderLink = { pathname: `/order/${row.id}` };
  const linkState = { from };
  const statusLine = sellerStatus({
    placed: true,
    status: row.status,
    paymentStatus: row.paymentStatus,
    accepted: row.accepted,
    canPay: false,
    claimDenied: row.claim?.decision === 'denied' && row.paymentStatus !== 'paid',
    outstandingMinor: row.outstandingMinor,
    shippingOwedMinor: row.shippingOwedMinor,
    shippingToComeMinor: row.shippingToComeMinor,
    currency: row.currency,
    dispatched: Boolean(row.dispatchedAt) || row.status === 'shipped',
    shipment: row.shipment,
    receivedAt: null,
    inHand: row.inHand,
    disputed: row.holdState === 'disputed',
    closure: row.closure,
    managerClosure: row.managerClosure ?? null,
    keptCreditMinor: row.keptCreditMinor,
    claimOpen: awaitingClaim,
  });
  /* The badge already says "In dispute"; the banner would only say it again. */
  const disputed = row.holdState === 'disputed' || row.status === 'dispute_raised';
  /* What a card can do but rarely does, behind its ⋯. */
  const moreItems = [
    { label: <><Svg name="open" size={13} /> See the listing</>, to: `/listing/${row.listingId}` },
    row.canCancel && !awaitingClaim && { label: 'Cancel order', danger: true, disabled: busy, onClick: onCancel },
  ];

  /* Inside its lot: a slim row like the handler's - picture, name, tags, buttons. */
  if (inLot) {
    return (
      <article id={`order-${row.id}`}
        className={`lrow lrow--${tone}${needsAnswer ? ' is-urgent' : ''}${glowing ? ' is-glowing' : ''}${busy ? ' is-busy' : ''}`}>
        <Link to={orderLink} state={linkState} className="lrow__pic" tabIndex={-1} aria-hidden="true">
          <Thumb seed={row.id} label={row.itemName} photo={row.photoUrl ? { url: row.photoUrl } : null} className="thumb lrow__img" />
        </Link>
        <div className="lrow__top">
          <Link to={orderLink} state={linkState} className="lrow__name">{row.itemName}</Link>
          <span className={`badge badge--${tone === 'quiet' ? 'accent' : tone} lrow__badge`}>{label}</span>
        </div>
        <div className="lrow__meta">
          <ConditionTag condition={row.condition} />
          <ReadyChip row={row} />
          <span>{pcs(pieceCount([row]))}</span>
          {row.privateDeal && <span>🤝 Private</span>}
          <span>{timeAgo(row.createdAt)}</span>
        </div>

        {/* The money, always: what it costs, what has landed, what is left. */}
        <button type="button" className={`lrow__money lrow__wide${row.outstandingMinor > 0 ? ' is-due' : ' is-clear'}`}
          aria-haspopup="dialog" aria-label={`Money for ${row.itemName}: see the breakdown`} onClick={() => setMoneyOpen(true)}>
          <span className="lrow__cell"><small>Total</small><b>{formatMoney(row.totalMinor, row.currency)}</b></span>
          <span className="lrow__cell lrow__cell--paid"><small>Paid</small><b>{formatMoney(Math.min(row.paidMinor, row.totalMinor), row.currency)}</b></span>
          <span className="lrow__cell lrow__cell--due"><small>Due</small><b>{dueFromPacking(row) && <DueIcon label="Payment pending" />} {formatMoney(Math.max(0, row.outstandingMinor), row.currency)}</b></span>
          <span className="lrow__bar" aria-hidden="true"><span style={{ width: `${paidShare}%` }} /></span>
          {row.creditMinor > 0 && <span className="ocard__extra lrow__extra">{formatMoney(row.creditMinor, row.currency)} extra</span>}
        </button>
        {moneyOpen && <OrderMoneyDialog row={row} onClose={() => setMoneyOpen(false)} />}
        {row.notReceived && !isCompleted(row) && <div className="lrow__wide"><NotReceivedChip said={row.notReceived} /></div>}

        {/* Where it stands, in words: accepted and waiting to be paid, paid, on its way... */}
        {/* Where it stands, unless that is only "paid": the badge and the
            money line above already say so. */}
        {statusLine && !awaitingClaim && !disputed
          && !(row.paymentStatus === 'paid' && statusLine.tone === 'ok' && !row.dispatchedAt && row.status !== 'delivered') && (
          <div className="lrow__wide lrow__status">
            <StatusBanner compact line={statusLine} />
          </div>
        )}

        {proofOpen && row.claim && (
          <PaymentProofModal reference={row.claim.reference} claim={row.claim} currency={row.currency} onClose={() => setProofOpen(false)} />
        )}
        {awaitingClaim && row.claim && (
          <div className="ocard__claim lrow__wide">
            💸 Customer says they paid <b>{formatMoney(row.claim.amountMinor ?? row.totalMinor, row.currency)}</b>
            {(row.claim.reference || row.claim.screenshot) && (
              <> · <button type="button" className="ocard__ref ocard__ref--link" onClick={() => setProofOpen(true)}>
                {row.claim.reference ? `ref ${row.claim.reference}` : 'see screenshot'}{row.claim.reference && row.claim.screenshot ? ' 🖼' : ''}
              </button></>
            )}
          </div>
        )}
        {(row.canReject || awaitingClaim) && (
          <div className="ocard__decide lrow__wide">
            {row.canReject ? (
              <button type="button" className="orow__decide orow__decide--danger" disabled={busy} onClick={() => { setPressed("reject"); onReject(); }}>
                {busy && pressed === "reject" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Reject
              </button>
            ) : (
              <>
                <button type="button" className="orow__decide orow__decide--ok" disabled={busy}
                  aria-label="Confirm the payment arrived" onClick={() => { setPressed("received"); onSettleReceived(); }}>
                  {busy && pressed === "received" ? <Spinner size={15} label="Saving" /> : <Icon name="check" size={15} />} Received
                </button>
                <button type="button" className="orow__decide orow__decide--danger" disabled={busy}
                  aria-label="Say the payment has not arrived" onClick={() => { setPressed("denied"); onSettleDenied(); }}>
                  {busy && pressed === "denied" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Not received
                </button>
              </>
            )}
          </div>
        )}

        {/* While the crate is travelling, its move is pressed once under the
            customer; each order gets its own buttons back once it has landed. */}
        {working && row.serial && row.serial.length > 0 && !nextStopIsLot(row.serial) && (
          <div className="lrow__wide">
            {/* Folded as on the Orders tab: where it is and the next press,
                with All steps for the rest. */}
            <SerialButtons fold shipHere
              buttons={row.serial}
              busy={busy}
              more={(button) => (isPackButton(button) ? pcs(pieceCount([row])) : null)}
              held={boxOf > 1 && nextItemButton(row.serial)?.lastMile === 'dispatched' ? `Goes in the box of ${boxOf} - dispatch it above`
                : boxOf > 1 && nextItemButton(row.serial)?.lastMile === 'delivered' ? `Sent in the box of ${boxOf} - mark it delivered above` : null}
              alertFor={dueFromPacking(row) || (row.shippingToComeMinor ?? 0) > 0 ? (button) => owedAlertFor([row], button.key, button.label) : undefined}
              together={togetherOf}
              who={{ itemName: row.itemName, buyerName: row.buyer.name }}
              onItem={(key, on, shipment) => {
                const button = row.serial!.find((entry) => entry.kind === 'item' && entry.key === key);
                onPress({ checkpoint: key, label: button?.label ?? key, step: button?.step ?? key }, on, shipment, true);
              }}
              onLot={onLotTracking}
              orderLink={{ to: `/order/${row.id}`, state: linkState }}
              stepOf={row.routeStep}
            />
          </div>
        )}

        <div className="lrow__acts lrow__wide">
          <OrderPhotos orderId={row.id} photos={row.photos} seller compact onChange={onPhotos}
            audiences={['buyer', ...(row.lotCrew?.supplier ? ['supplier' as const] : []), ...(row.lotCrew?.handler ? ['handler' as const] : [])]} />
          <span className="ocard__spacer" />
          <MoreMenu label={`More for ${row.itemName}`} items={moreItems} />
          <Link to={orderLink} state={linkState} className="ocard__open" aria-label="Open this order">
            Open <Icon name="right" size={13} />
          </Link>
        </div>
      </article>
    );
  }

  return (
    <article id={`order-${row.id}`}
      className={`ocard ocard--${tone}${needsAnswer ? ' is-urgent' : ''}${glowing ? ' is-glowing' : ''}${busy ? ' is-busy' : ''}`}
      style={{ '--i': Math.min(index, 12) } as CSSProperties}>
      <ItemHead id={row.id} name={row.itemName} photoUrl={row.photoUrl} to={orderLink.pathname} state={linkState}
        badges={<>
          {row.privateDeal && <span className="badge badge--pink">🤝 Private deal</span>}
        </>}
        meta={<>
          {!inLot && <BuyerName buyer={row.buyer} buyerId={row.buyerId} shipTo={row.shipTo} className="ocard__buyer" />}
          {!inLot && <span aria-hidden="true">·</span>}
          <span>{timeAgo(row.createdAt)}</span>
          <span aria-hidden="true">·</span><span>{pcs(pieceCount([row]))}</span>
          <ConditionTag condition={row.condition} />
          {inLot && <ReadyChip row={row} />}
        </>}
        side={<span className={`badge badge--${tone === 'quiet' ? 'accent' : tone}`}>{label}</span>} />

      {/* The money on one small line: what it costs, what has landed, what is left. */}
      <MoneyLine share={paidShare} due={row.outstandingMinor > 0} alert={dueFromPacking(row) && row.outstandingMinor > 0}
        total={formatMoney(row.totalMinor, row.currency)}
        paid={formatMoney(Math.min(row.paidMinor, row.totalMinor), row.currency)}
        balance={formatMoney(Math.max(0, row.outstandingMinor), row.currency)}>
        {row.creditMinor > 0 && <span className="ocard__extra">{formatMoney(row.creditMinor, row.currency)} extra</span>}
      </MoneyLine>
      {row.notReceived && !isCompleted(row) && <NotReceivedChip said={row.notReceived} />}

      {/* The one line on where it stands. A claimed payment already has its
          own line below, with the amount and the reference. */}
      {statusLine && !awaitingClaim && !(row.serial && statusLine.tone === 'ok') && !disputed && (
        <StatusBanner line={statusLine} compact />
      )}

      {/* In hand: no lot and no warehouse, so what it needs is a courier. */}
      {row.inHand && (
        <div className="ocard__chips">
          <span className="ocard__chip ocard__chip--ok">🏠 In hand</span>
          {row.shipment
            ? <ShipmentChip shipment={row.shipment} />
            : row.dispatchedAt && (
              <Link to={orderLink} state={linkState} className="ocard__chip ocard__chip--none">➕ Add courier & AWB</Link>
            )}
        </div>
      )}

      {/* Where the item itself is - read off its own presses, never the
          lot's, so an order not yet checked in never reads as received. The
          lot it rides is named on the bottom row, by Open. */}
      {!row.inHand && !inLot && lotHref && (() => {
        const where = itemWhere(row);
        return where && (
          <div className="ocard__chips">
            <span className={`ocard__chip ocard__chip--${where.done ? 'ok' : 'none'}`}>
              <span className="ocard__chipname">{where.done ? '✓' : '⏳'} {where.text}</span>
            </span>
          </div>
        );
      })()}

      {proofOpen && row.claim && (
        <PaymentProofModal reference={row.claim.reference} claim={row.claim} currency={row.currency} onClose={() => setProofOpen(false)} />
      )}
      {awaitingClaim && row.claim && (
        <div className="ocard__claim">
          💸 Customer says they paid <b>{formatMoney(row.claim.amountMinor ?? row.totalMinor, row.currency)}</b>
          {(row.claim.reference || row.claim.screenshot) && (
              <> · <button type="button" className="ocard__ref ocard__ref--link" onClick={() => setProofOpen(true)}>
                {row.claim.reference ? `ref ${row.claim.reference}` : 'see screenshot'}{row.claim.reference && row.claim.screenshot ? ' 🖼' : ''}
              </button></>
            )}
        </div>
      )}

      {/* The decision, when there is one, gets a row of its own: two equal
          buttons, yes on the left in green and no on the right in red. */}
      {(row.canReject || awaitingClaim) && (
        <div className="ocard__decide">
          {row.canReject ? (
            <button type="button" className="orow__decide orow__decide--danger" disabled={busy}
              aria-label="Reject this order" onClick={() => { setPressed("reject"); onReject(); }}>
              {busy && pressed === "reject" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Reject
            </button>
          ) : (
            <>
              <button type="button" className="orow__decide orow__decide--ok" disabled={busy}
                aria-label="Confirm the payment arrived" onClick={() => { setPressed("received"); onSettleReceived(); }}>
                {busy && pressed === "received" ? <Spinner size={15} label="Saving" /> : <Icon name="check" size={15} />} Received
              </button>
              <button type="button" className="orow__decide orow__decide--danger" disabled={busy}
                aria-label="Say the payment has not arrived" onClick={() => { setPressed("denied"); onSettleDenied(); }}>
                {busy && pressed === "denied" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Not received
              </button>
            </>
          )}
        </div>
      )}

      {/* Tracking is never pressed on this list: it is updated on the lot,
          where every order riding it sits together. Not in one yet, adding it
          is what turns tracking on for the customer; in one, this opens the lot
          scrolled to this very order. */}
      {working && !row.inHand && (lotHref ? (
        <Link to={lotHref} state={{ focusOrder: row.id }} className="ocard__track ocard__track--update"
          aria-label={`Update tracking for ${row.buyer.name} - opens the lot at this order`}>
          <span className="ocard__track-icon" aria-hidden="true">📍</span>
          <span className="ocard__track-text">
            <b>Update tracking for customer</b>
            {row.routeStep && <small>Step {Math.min(row.routeStep.at + 1, row.routeStep.of)} of {row.routeStep.of} · on the lot</small>}
          </span>
          <Icon name="right" size={14} />
        </Link>
      ) : (
        <button type="button" className="ocard__track ocard__track--file" disabled={busy} onClick={onFile}
          aria-label="Add this order to a lot to enable tracking for its customer">
          <span className="ocard__track-icon" aria-hidden="true">📦</span>
          <span className="ocard__track-text">
            <b>Add to a lot</b>
            <small>Enable tracking for customer</small>
          </span>
          <Icon name="right" size={14} />
        </button>
      ))}

      {/* Inside its lot: its photos. Ready to dispatch is on its customer's strip. */}
      {inLot && (
        <OrderPhotos orderId={row.id} photos={row.photos} seller onChange={onPhotos}
          audiences={['buyer', ...(row.lotCrew?.supplier ? ['supplier' as const] : []), ...(row.lotCrew?.handler ? ['handler' as const] : [])]} />
      )}

      <div className="ocard__acts">
        {/* A domestic sale never goes near a warehouse and never joins a lot,
            and one that has been called off is not going anywhere at all. */}
        {/* The one press this order is waiting on, in its route's words - the
            same button its timeline shows. The two that tell the buyer
            something (dispatched, delivered) open the order, where they ask
            for the courier or a confirmation first. */}
        {working && row.inHand && !row.serial && row.next && (LAST_MILE.has(row.next.checkpoint) ? (
          <Link to={orderLink} state={{ ...linkState, act: row.next.checkpoint }} className="ocard__next"
            aria-label={`${row.next.label} - opens the order to confirm`}>
            <span aria-hidden="true">⚡</span> {row.next.label}
          </Link>
        ) : (
          <button type="button" className="ocard__next" disabled={busy}
            title={`Press when this has happened: ${row.next.step}`}
            onClick={() => onPress(row.next!, true)}>
            <span aria-hidden="true">⚡</span> {row.next.label}
          </button>
        ))}
        {/* Adding it to a lot is the tracking button above, not a small button here. */}
        {lotHref && !inLot && (
          <Link to={lotHref} className="ocard__lot" title={row.lotStep ? `Lot now: ${row.lotStep}` : undefined}>
            📦 {lotTag(row)}
          </Link>
        )}
        <span className="ocard__spacer" />
        <MoreMenu label={`More for ${row.itemName}`} items={moreItems} />
        <Link to={orderLink} state={linkState} className="ocard__open" aria-label="Open this order">
          Open <Icon name="right" size={13} />
        </Link>
      </div>
    </article>
  );
}

/**
 * Turning an order down.
 *
 * Every order is a promise made before anything moves, and sometimes it cannot
 * be kept: the stock went, the supplier pulled the line, the lot will not
 * fill. The reason is required because the buyer is owed one - they may have
 * already sent money - and because "cancelled" with no explanation is how a
 * shop loses somebody who would otherwise have waited.
 */
function RejectOrder({ row, onClose, onDone }: {
  row: SaleRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.rejectOrder(row.id, reason.trim());
      rememberReply('reject', reason);
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not turn that down.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Turn this order down" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          {row.itemName} — {row.buyer.name}, {formatMoney(row.totalMinor, row.currency)}.
        </p>
        <label className="field">
          <span>Why</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3}
            placeholder="Sold the last one this morning — sorry. Happy to put you first on the next run." />
          <SavedReplies kind="reject" onPick={setReason} />
          <span className="field__hint">
            They see this word for word. If they have already sent money, say what happens to it.
          </span>
        </label>
        {error && <p className="notice notice--error">{error}</p>}
        <p className="notice notice--warn" style={{ margin: 0 }}>
          The stock goes back on sale and, if they paid, the payment is marked for refund. This
          cannot be undone — a new order would have to be placed.
        </p>
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4}>
          {busy ? 'Sending…' : 'Turn it down'}
        </button>
      </form>
    </Modal>
  );
}

/**
 * Saying a claimed payment has not landed, from the row rather than the
 * order screen - the same "did it arrive" question, just answered "no"
 * here, which is the one answer that needs a reason attached for the buyer.
 */
function DenyClaimRow({ row, onClose, onDone }: {
  row: SaleRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const deniedBefore = row.claimsDenied ?? 0;
  const [outcome, setOutcome] = useState<DenyOutcome>(defaultDenyOutcome(deniedBefore));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Nothing paid on the order yet: the seller decides whether the item stays reserved.
  const firstMoney = row.firstMoney ?? (row.status === 'pending_payment' && row.claim?.plan !== 'additional');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.settleClaim(row.id, { accept: false, reason: reason.trim(), ...(firstMoney ? { keepWaiting: outcome === 'chance' && !lastDenyChance(deniedBefore) } : {}) });
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Say this payment has not arrived" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          {row.itemName} — {row.buyer.name}, {formatMoney(row.claim?.amountMinor ?? row.totalMinor, row.currency)}.
        </p>
        <label className="field">
          <span>What is wrong</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2}
            placeholder="Nothing has arrived, the amount is short, the reference does not match…" />
          <span className="field__hint">The buyer reads this and acts on it.</span>
        </label>
        {firstMoney && <DenyChoice name={`deny-row-${row.id}`} deniedBefore={deniedBefore} value={outcome} onChange={setOutcome} />}
        {error && <p className="notice notice--error">{error}</p>}
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4}>
          {busy ? <><Spinner size={15} label="Sending" /> Sending…</> : 'It has not arrived'}
        </button>
      </form>
    </Modal>
  );
}

/* ── Saved replies ─────────────────────────────────────────────────────── */

type ReplyKind = 'reject' | 'cancel';
const REPLY_KEY = (kind: ReplyKind) => `figmark.sell.replies.${kind}`;
const REPLY_STARTERS: Record<ReplyKind, string[]> = {
  reject: ['Sold the last one before your order came in — sorry.', 'I can no longer source this item.', 'I cannot ship to your address.'],
  cancel: ['Out of stock from my supplier.', 'Cancelled at the buyer’s request.', 'Payment was not received in time.'],
};

/** The reasons this seller has given before, newest first, then the starters. */
function savedReplies(kind: ReplyKind): string[] {
  let own: string[] = [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(REPLY_KEY(kind)) ?? '[]') as unknown;
    if (Array.isArray(raw)) own = raw.filter((entry): entry is string => typeof entry === 'string');
  } catch {
    /* A private window: the starters alone. */
  }
  return [...new Set([...own, ...REPLY_STARTERS[kind]])].slice(0, 5);
}

/** Keep a reason just given, so the next order like it is one tap. */
function rememberReply(kind: ReplyKind, reason: string): void {
  const text = reason.trim();
  if (text.length < 4 || text.length > 200) return;
  try {
    const kept = savedReplies(kind).filter((entry) => entry !== text && !REPLY_STARTERS[kind].includes(entry));
    window.localStorage.setItem(REPLY_KEY(kind), JSON.stringify([text, ...kept].slice(0, 4)));
  } catch {
    /* Nothing kept. */
  }
}

/**
 * Reasons to tap rather than retype.
 *
 * Turning an order down is usually one of the same three sentences. What was
 * said before is offered under the box; a tap fills it in, still editable.
 */
function SavedReplies({ kind, onPick }: { kind: ReplyKind; onPick: (text: string) => void }) {
  const [replies] = useState(() => savedReplies(kind));
  return (
    <span className="sayagain" role="group" aria-label="Saved replies">
      {replies.map((text) => (
        <button key={text} type="button" className="sayagain__one" onClick={() => onPick(text)}>{text}</button>
      ))}
    </span>
  );
}

/* ── Packing slip ──────────────────────────────────────────────────────── */

const slipText = (value: string) => value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

/**
 * One customer's parcel on a sheet of paper: who it is for and what goes in
 * the box, with a tick box per line for whoever packs it. No price, because a
 * slip travels inside a parcel that may be a gift.
 */
function printPackingSlip(shop: string, buyer: string, rows: readonly SaleRow[]): void {
  const sheet = window.open('', '_blank', 'width=640,height=800');
  if (!sheet) return;
  const lines = rows.map((row) => `<tr><td class="tick"></td><td>${slipText(row.itemName)}</td><td class="qty">× ${row.quantity}</td><td class="id">${slipText(row.id.slice(-8).toUpperCase())}</td></tr>`).join('');
  const units = rows.reduce((sum, row) => sum + row.quantity, 0);
  sheet.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Packing slip - ${slipText(buyer)}</title><style>
    body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:32px}
    h1{font-size:20px;margin:0 0 2px} p{margin:0;color:#555}
    table{width:100%;border-collapse:collapse;margin-top:20px} td{padding:9px 6px;border-bottom:1px solid #ddd;vertical-align:top}
    .tick{width:18px}.tick::before{content:"";display:block;width:14px;height:14px;border:1.5px solid #111;border-radius:3px;margin-top:3px}
    .qty{white-space:nowrap;text-align:right;font-weight:600}.id{white-space:nowrap;text-align:right;color:#777;font-size:12px}
    footer{margin-top:20px;color:#555}
  </style></head><body><h1>${slipText(buyer)}</h1><p>Packing slip · ${slipText(shop)} · ${new Date().toLocaleDateString()}</p>
  <table>${lines}</table><footer>${rows.length} ${rows.length === 1 ? 'line' : 'lines'} · ${units} ${units === 1 ? 'piece' : 'pieces'}</footer></body></html>`);
  sheet.document.close();
  sheet.focus();
  sheet.print();
}

/**
 * Calling off an order already accepted or placed.
 *
 * The X button's other meaning: once the buyer has been told yes, turning the
 * order down is `Cancel`, never `Reject` again — the two statuses must stay
 * apart, and this dialog is the one that produces `Cancelled` (or, once
 * anything was paid, starts the payment reversal that ends in
 * `Cancelled + Reversed`).
 */
function CancelOrderRow({ row, onClose, onDone }: {
  row: SaleRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [restock, setRestock] = useState<boolean | null>(null);
  // A pre-order booking frees spots rather than stock: the seller says where they go.
  const [spot, setSpot] = useState<SpotChoice | 'leave' | null>(null);
  const [freed, setFreed] = useState<FreedSpots | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paid = row.paymentStatus === 'paid' || row.paymentStatus === 'partially_paid';
  const isBooking = freed !== null && freed.spots > 0;
  const askStock = row.status !== 'shipped' && freed !== null && !isBooking;
  const spotPending = freed === null || (isBooking && spot === null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.cancelOrder(row.id, { reason: reason.trim(), message: message.trim() || undefined, restock: restock === true, spot: spotFor(spot) });
      rememberReply('cancel', reason);
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not cancel that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Cancel this order" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          {row.itemName} — {row.buyer.name}, {formatMoney(row.totalMinor, row.currency)}.
        </p>
        <label className="field">
          <span>Why</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3}
            placeholder="Out of stock, buyer requested it…" />
          <SavedReplies kind="cancel" onPick={setReason} />
        </label>
        <label className="field">
          <span>Message to the buyer</span>
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={2}
            placeholder={`Your order for ${row.itemName} has been cancelled.`} />
          <span className="field__hint">Edit it, or leave it blank for the default.</span>
        </label>
        {askStock && <RestockChoice quantity={row.quantity} value={restock} onChange={setRestock} />}
        <FreedSpotChoice orderId={row.id} value={spot} onChange={setSpot} onLoaded={setFreed} />
        {error && <p className="notice notice--error">{error}</p>}
        {paid ? (
          <p className="notice notice--warn" style={{ margin: 0 }}>
            Money has already been paid. This moves the order to <strong>Payment Reversal Pending</strong>
            {' '}until the reversal is recorded on the order page.
          </p>
        ) : (
          <p className="notice notice--warn" style={{ margin: 0 }}>
            The order becomes <strong>Cancelled</strong>. This cannot be undone.
          </p>
        )}
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4 || (askStock && restock === null) || spotPending}>
          {busy ? 'Cancelling…' : 'Cancel order'}
        </button>
      </form>
    </Modal>
  );
}
