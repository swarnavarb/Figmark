import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { SerialButton } from '@shared/buttons';
import { shortButtonLabel } from '@shared/routes';
import { Modal } from './ui';
import { Spinner } from './Spinner';
import { shortLotStep } from './LotMoveDialog';
import { ShipDialog, type Shipment } from './ShipDialog';
import '../styles/SerialButtons.css';

type ItemButton = Extract<SerialButton, { kind: 'item' }>;

/** What the line draws: one of the item's own buttons, or the single stop for the lot's moves. */
type Entry =
  | { kind: 'item'; button: ItemButton }
  | { kind: 'lot'; done: boolean; step: string };

/** The stops on an item's line, and which of them comes next. */
function stopsOf(buttons: readonly SerialButton[]) {
  /* The lot's moves fold into one stop, where the first of them falls. */
  const entries: Entry[] = [];
  const lotSteps = buttons.filter((button) => button.kind === 'lot');
  for (const button of buttons) {
    if (button.kind === 'item') entries.push({ kind: 'item', button });
    else if (!entries.some((entry) => entry.kind === 'lot')) {
      const ahead = lotSteps.find((step) => !step.done);
      entries.push({
        kind: 'lot',
        done: !ahead,
        step: (ahead ?? lotSteps[lotSteps.length - 1])?.step ?? '',
      });
    }
  }
  const pressed = (entry: Entry) => (entry.kind === 'lot' ? entry.done : entry.button.done);
  /* One at a time, both ways: only the next one presses, and only the last
     one pressed takes back. */
  const lastDone = entries.reduce((last, entry, index) => (pressed(entry) ? index : last), -1);
  /* A stop behind the furthest one reached has been passed, pressed or not:
     an order already delivered is never asked for its warehouse tick. */
  const doneOf = (entry: Entry) => pressed(entry) || entries.indexOf(entry) < lastDone;
  const nextAt = entries.findIndex((entry) => !doneOf(entry));
  const doneCount = entries.filter(doneOf).length;
  return { entries, lastDone, doneOf, nextAt, doneCount };
}

/**
 * The item's next stop is the lot's moves: the crate is travelling, so what
 * happens next happens to every order in it at once, not to this one.
 */
export function nextStopIsLot(buttons: readonly SerialButton[] | null | undefined): boolean {
  if (!buttons || buttons.length === 0) return false;
  const { entries, nextAt } = stopsOf(buttons);
  return nextAt >= 0 && entries[nextAt]!.kind === 'lot';
}

/** The item's own button that comes next, or null when the next stop is the lot's or nothing is left. */
export function nextItemButton(buttons: readonly SerialButton[] | null | undefined): ItemButton | null {
  if (!buttons || buttons.length === 0) return null;
  const { entries, nextAt } = stopsOf(buttons);
  const entry = nextAt >= 0 ? entries[nextAt] : undefined;
  return entry && entry.kind === 'item' ? entry.button : null;
}

/** The place on the line of the item's next press - the number its button carries. */
export function nextItemNumber(buttons: readonly SerialButton[] | null | undefined): number | null {
  if (!buttons || buttons.length === 0) return null;
  const { entries, nextAt } = stopsOf(buttons);
  return nextAt >= 0 && entries[nextAt]?.kind === 'item' ? nextAt + 1 : null;
}

/** The press that boxes an item: Packed, or a shop's own button that says it packs. */
export function isPackButton(button: Pick<ItemButton, 'key' | 'label'> | null | undefined): boolean {
  if (!button) return false;
  return button.key === 'packed' || (button.key.startsWith('custom:') && /\bpack/i.test(button.label));
}

/**
 * An item's buttons in a lot, one after another on an even grid, read left
 * to right: done ones carry a tick, the rest their place on the line.
 *
 * Only the item's own presses are buttons here (received, packed, ready,
 * dispatched, delivered and the shop's custom ones). The lot's moves happen
 * to the whole crate, so they are one stop on the line - "Lot" - at the point
 * in the route where the crate takes over, and it opens the lot's Tracking,
 * where the crate is moved. Every press of the item's own asks first: each
 * one changes what a buyer reads.
 */
export function SerialButtons({ buttons, busy, who, onItem, onLot, orderLink, stepOf, compact = false, shipHere = false, fold = false, lotOnly = false, more, held, alertFor, together }: {
  /** Said in a press's confirmation - money still owed, from the packing stage on. */
  alertFor?: (button: ItemButton) => ReactNode;
  /** Pressed for several of the customer's orders at once: all of their names, which an undo takes back together. */
  together?: (key: string) => { names: readonly string[]; unpacks: boolean } | null;
  /** A few words after a button's own label - "2 items" on Packed. */
  more?: (button: ItemButton) => string | null;
  /** The next press belongs to the box this item is in, pressed on its customer: why, in a few words. */
  held?: string | null;
  buttons: readonly SerialButton[];
  busy: boolean;
  /** Named in every confirmation, so nobody confirms the wrong parcel. */
  who: { itemName: string; buyerName: string };
  onItem: (key: string, on: boolean, shipment?: Shipment) => void | Promise<void>;
  /** The Lot stop: takes the seller to the lot's Tracking. */
  onLot: () => void;
  /** Dispatched asks for the courier and AWB, which the order page takes. */
  orderLink?: { to: string; state?: unknown };
  /**
   * Where it is on the route, counted over every step - the one count every
   * screen uses. The buttons below are fewer than the steps (the lot's moves
   * fold into one stop), so their own tally is never the headline.
   */
  stepOf?: { at: number; of: number } | null;
  /** Small pills in a row, for an order on a slim row. */
  compact?: boolean;
  /** Dispatched asks for the courier and AWB right here, instead of on the order page. */
  shipHere?: boolean;
  /**
   * Folded to the one button that is next, with every step a tap away - for
   * a list, where a whole line of pills on every card is more than anyone reads.
   */
  fold?: boolean;
  /**
   * The one Move lot press shared by every order in the crate: folded, with
   * no item steps behind it, since those belong to each order on its own.
   */
  lotOnly?: boolean;
}) {
  const [asking, setAsking] = useState<{ button: ItemButton; on: boolean } | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [shipping, setShipping] = useState<ItemButton | null>(null);
  /** The button last pressed: it turns a spinner until the save lands. */
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => { if (!busy) setPending(null); }, [busy]);

  const { entries, lastDone, doneOf, nextAt, doneCount } = stopsOf(buttons);

  function confirm() {
    if (!asking) return;
    const { button, on } = asking;
    setAsking(null);
    setPending(button.key);
    void onItem(button.key, on);
  }

  const dialogs = (
    <>
      {shipping && (
        <ShipDialog busy={busy} onClose={() => setShipping(null)}
          intro={<><b>{who.itemName}</b> for <b>{who.buyerName}</b>. Add the courier and AWB so they can track their parcel.</>}
          alert={alertFor?.(shipping)}
          onSave={(shipment) => { const button = shipping; setShipping(null); setPending(button.key); void onItem(button.key, true, shipment); }} />
      )}

      {asking && (
        <Modal title={asking.on ? 'Confirm this step' : 'Undo this step?'} onClose={() => setAsking(null)}>
          <div className="stack">
            {asking.on ? (
              <p>
                <strong>{asking.button.label}</strong> for <strong>{who.itemName}</strong>
                {' '}({who.buyerName}). Their tracking moves to “{asking.button.step}”.
                {asking.button.lastMile === 'delivered' && (
                  <> They are told it arrived and can review it. A payment under buyer protection is
                  not released by this; once every item in the lot is delivered, the lot closes itself.</>
                )}
              </p>
            ) : (() => {
              const group = together?.(asking.button.key) ?? null;
              return group ? (
                <div className="notice notice--warn" role="alert" style={{ margin: 0 }}>
                  <b>⚠️ {asking.button.label} was pressed for {group.names.length} orders together, so it is undone on all {group.names.length}</b>
                  {' '}({who.buyerName}):
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {group.names.map((name, at) => <li key={`${name}-${at}`}>{name}</li>)}
                  </ul>
                  {group.unpacks && <span style={{ display: 'block', marginTop: 6 }}>The box that press made is unpacked too.</span>}
                </div>
              ) : (
                <p>
                  Take back <strong>{asking.button.label}</strong> on <strong>{who.itemName}</strong>
                  {' '}({who.buyerName})? Their tracking goes back to the step before.
                </p>
              );
            })()}
            {asking.on && alertFor?.(asking.button)}
            <button type="button" className={`btn btn--block${asking.on ? '' : ' btn--danger'}`}
              disabled={busy} onClick={confirm}>
              {asking.on ? `Yes — ${asking.button.label}` : together?.(asking.button.key) ? `Undo on all ${together(asking.button.key)!.names.length} orders` : 'Undo it'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setAsking(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );

  /* One stop on the line, drawn the same folded or open. */
  const stop = (entry: Entry, index: number) => {
    const done = doneOf(entry);
    const state = done ? 'done' : index === nextAt ? 'next' : 'later';
    const shut = entry.kind === 'item' && (state === 'later' || (done && index !== lastDone));
    const className = `serial__btn serial__btn--${state} serial__btn--${entry.kind}`;
    /* Each stop comes in after the one before it. */
    const style = { '--s': index } as CSSProperties;

    if (entry.kind === 'lot') {
      return (
        <li key="lot" style={style}>
          <button type="button" className={className} data-serial-state={state}
            title={done ? 'The lot has done its part — open its Tracking' : `Move the lot to: ${entry.step}`}
            onClick={onLot}>
            <span className="serial__n" aria-hidden="true">{done ? '✓' : index + 1}</span>
            <span className="serial__label">{lotOnly || (fold && !unfolded) ? (done || !entry.step ? 'Move lot' : shortLotStep(entry.step)) : 'Lot'}</span>
          </button>
        </li>
      );
    }

    const { button } = entry;
    const body = (
      <>
        {busy && pending === button.key
          ? <Spinner size={14} label="Saving" />
          : <span className="serial__n" aria-hidden="true">{done ? '✓' : index + 1}</span>}
        <span className="serial__label">
          {compact ? shortButtonLabel(button.key, button.label) : button.label}
          {!done && more?.(button) ? <span className="serial__more-words"> · {more(button)}</span> : null}
        </span>
      </>
    );
    /* In a box with the customer's other orders: the box is pressed, above. */
    if (held && state === 'next') {
      return (
        <li key={button.key} style={style}>
          <span className={`${className} serial__btn--boxed`} data-serial-state="held" title={held}>
            <span className="serial__n" aria-hidden="true">📦</span>
            <span className="serial__label">{held}</span>
          </span>
        </li>
      );
    }
    /* Dispatched is pressed on the order, where the courier and AWB go in. */
    if (button.lastMile === 'dispatched' && !done && shipHere && !shut) {
      return (
        <li key={button.key} style={style}>
          <button type="button" className={className} data-serial-state={state} disabled={busy || shut} title="Asks for the courier and AWB"
            onClick={() => setShipping(button)}>
            {body}
          </button>
        </li>
      );
    }
    if (button.lastMile === 'dispatched' && !done && orderLink && !shut) {
      return (
        <li key={button.key} style={style}>
          <Link to={orderLink.to} state={{ ...(orderLink.state as object | undefined), act: 'dispatched' }}
            className={className} data-serial-state={state} title="Opens the order for the courier and AWB">
            {body}
          </Link>
        </li>
      );
    }
    return (
      <li key={button.key} style={style}>
        <button type="button" className={className} data-serial-state={state} disabled={busy || shut}
          title={shut ? (done ? 'Done. Undo the buttons after it first.' : 'Opens once the button before it is pressed')
            : done ? `Done — press to undo: ${button.step}` : `Moves this item to: ${button.step}`}
          onClick={() => setAsking({ button, on: !done })}>
          {body}
        </button>
      </li>
    );
  };

  const folded = lotOnly || (fold && !unfolded);
  const allDone = doneCount === entries.length;
  const stepWord = stepOf ? `Step ${Math.min(stepOf.at + 1, stepOf.of)} of ${stepOf.of}` : 'Route';
  const tally = `${doneCount} of ${entries.length} ${entries.length === 1 ? 'button' : 'buttons'} done`;

  if (folded) {
    return (
      <div className={`serial serial--folded${compact ? ' serial--compact' : ''}`}>
        <div className="serial__fold">
          <span className="serial__where" title={tally}>
            {allDone ? '✓ All done' : stepWord}
            <span className="serial__meter" aria-hidden="true">
              <span style={{ width: `${entries.length ? (doneCount / entries.length) * 100 : 0}%` }} />
            </span>
          </span>
          {!allDone && nextAt >= 0 && <ol className="serial__list serial__list--one">{stop(entries[nextAt]!, nextAt)}</ol>}
          {!lotOnly && (
            <button type="button" className="serial__more" aria-expanded={false} onClick={() => setUnfolded(true)}>
              All steps
            </button>
          )}
        </div>
        {dialogs}
      </div>
    );
  }

  return (
    <div className={`serial${compact ? ' serial--compact' : ''}`}>
      <div className="serial__head">
        <span>{stepWord}</span>
        {fold
          ? <button type="button" className="serial__more" aria-expanded onClick={() => setUnfolded(false)}>Fewer</button>
          : allDone
            ? <span className="serial__count serial__count--all">✓ All done</span>
            : <span className="serial__count" title="Buttons pressed">{tally}</span>}
      </div>
      <ol className="serial__list">
        {entries.map(stop)}
      </ol>
      {dialogs}
    </div>
  );
}

