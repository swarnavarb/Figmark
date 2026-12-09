import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiRequestError, api, type SaleRow } from '../api';
import { formatMoney, formatTotals } from '../format';
import { Modal } from './ui';
import { SlideToConfirm } from './SlideToConfirm';
import { Spinner } from './Spinner';
import '../styles/ReadyStrip.css';

/*
 * A customer's Ready to dispatch, as the lot screen shows it under their name:
 * one line while nothing of theirs has arrived, then the panel with the slide
 * and Notify. Shared with the route builder's preview so a seller trying a
 * route sees exactly what a real lot will show them.
 */

/** What the strip reads of an order. */
export type ReadyRow = Pick<SaleRow, 'id' | 'itemName' | 'currency' | 'outstandingMinor' | 'readyAt' | 'arrived' | 'lotCrew' | 'serial'>;

export type ReminderDraft = Awaited<ReturnType<typeof api.paymentReminderDraft>>;
type ReminderSent = { via: 'message' | 'bell'; thread: string | null };

/** How Notify gets its words and sends them. */
export interface Remind {
  draft: (ids: string[]) => Promise<ReminderDraft>;
  send: (ids: string[], text?: string) => Promise<ReminderSent>;
}

const LIVE: Remind = {
  draft: (ids) => api.paymentReminderDraft(ids),
  send: (ids, text) => api.paymentReminder(ids, text),
};

/**
 * Where a customer's orders stand before any has reached the destination: the
 * first step on the route not done yet, in the route's own words - "Not
 * arrived at 🇩🇪 WH" - for the order furthest behind.
 */
export function AwayLine({ rows, children }: {
  rows: readonly ReadyRow[];
  /** What is pressed for all of them at once while they travel together: the lot's move. */
  children?: ReactNode;
}) {
  /* The earliest step any of their orders still waits on. */
  let at = -1;
  let label: string | null = null;
  for (const row of rows) {
    const index = row.serial?.findIndex((button) => button.kind === 'item' && !button.done) ?? -1;
    if (index >= 0 && (at < 0 || index < at)) {
      at = index;
      label = row.serial![index]!.label;
    }
  }
  /* "At 🇩🇪 WH", "Received at dest. WH" and "Landed in destination" all name a place: say that. */
  const place = label?.match(/(?:^|\s)(?:at|in)\s+(.+)$/i)?.[1] ?? null;
  const text = place ? `Not arrived at ${place}` : label ? `Not arrived · next: ${label}` : 'Not arrived yet';
  const line = (
    <>
      <span className="rdy__dot" aria-hidden="true">…</span>
      <span className="rdy__status" role="status">
        {text}
        {rows.length > 1 && <span className="faint"> · {rows.length} orders on the way</span>}
      </span>
    </>
  );
  if (!children) return <div className="rdy rdy--wait rdy--away">{line}</div>;
  return (
    <div className="rdy rdy--wait rdy--away rdy--lot">
      <div className="rdy__top">{line}</div>
      {children}
    </div>
  );
}

/**
 * Notify, opened: the reminder the customer will get, in words the seller can
 * change before it goes, with the pay button that goes under them.
 */
function NotifyDialog({ rows, buyerName, remind, onClose, onSent }: {
  rows: ReadyRow[];
  buyerName: string;
  remind: Remind;
  onClose: () => void;
  onSent: (sent: { via: 'message' | 'bell'; thread: string | null }) => void;
}) {
  const ids = rows.map((row) => row.id);
  const key = ids.join(',');
  const [draft, setDraft] = useState<ReminderDraft | null>(null);
  const [text, setText] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'sending'>('loading');
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    remind.draft(key.split(',')).then((answer) => {
      if (!live) return;
      setDraft(answer);
      setText(answer.text);
      setState('ready');
    }).catch((err) => {
      if (!live) return;
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not load the message.');
      setState('ready');
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one draft per set of orders
  }, [key]);

  async function send() {
    setState('sending');
    setProblem(null);
    try {
      const sent = await remind.send(ids, text.trim() === draft?.text ? undefined : text.trim());
      onSent(sent);
      onClose();
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not send that.');
      setState('ready');
    }
  }

  const first = buyerName.split(/\s+/)[0] || buyerName;
  const blocked = Boolean(draft?.tooSoon);
  return (
    <Modal title={`Remind ${first} to pay`} onClose={onClose}>
      <div className="stack">
        {state === 'loading' ? <Spinner size={20} label="Loading the message" /> : draft && (
          <>
            <p className="nfy__lead">
              <b>{formatMoney(draft.owedMinor, draft.currency)}</b> due.{' '}
              {draft.via === 'message'
                ? <>Goes to {first} as a message from your shop.</>
                : <>{first} has no chat handle yet, so it goes to their notifications.</>}
            </p>
            <label className="nfy__field">
              <span>Message</span>
              <textarea value={text} rows={6} maxLength={1000} disabled={state === 'sending'}
                onChange={(event) => setText(event.target.value)} />
            </label>
            {/* What lands under the words in their chat: one tap to pay. */}
            <div className="nfy__preview" aria-label="The button they get">
              <span className="nfy__btn">💳 {draft.button.label}</span>
              <small className="faint">Added under your message - it opens their order to pay.</small>
            </div>
            {text.trim() !== draft.text && (
              <button type="button" className="linkbtn nfy__reset" onClick={() => setText(draft.text)}>Use the suggested words</button>
            )}
            {blocked && <p className="notice">{first} was already reminded in the last 24 hrs. You can send again tomorrow.</p>}
          </>
        )}
        {problem && <p className="notice notice--error">{problem}</p>}
        <div className="nfy__acts">
          <button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button>
          <button type="button" className="btn nfy__send" disabled={!draft || blocked || state !== 'ready' || text.trim().length === 0}
            onClick={() => void send()}>
            {state === 'sending' ? <Spinner size={16} label="Sending" /> : <span aria-hidden="true">🔔</span>}
            {state === 'sending' ? 'Sending' : 'Send'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * The seller's Ready to dispatch for one customer: an edge-to-edge strip with
 * one slide for the whole parcel, and the orders listed inside it so a parcel
 * can go out in parts.
 *
 * Every order that has arrived starts ticked - except that when some are paid
 * and some are not, only the paid ones are, so the usual split (send what is
 * paid, hold what is owed) is one slide. Untick an order to hold it. Orders
 * still on their way cannot be ticked: the handler cannot send what they do
 * not have. Once everything that has arrived is cleared, the same slide,
 * pulled back, holds the ticked ones again.
 *
 * Notify sits beside the slide while anything is owed: a message from the
 * shop in the customer's chat, with a button to pay. What it all means is
 * behind the i.
 */
export function ReadyPanel({ rows, buyerName, busy, working = false, onReady, remind = LIVE }: {
  rows: ReadyRow[];
  buyerName: string;
  /** Something on this screen is saving: hold still. */
  busy: boolean;
  /** It is this panel's own press that is saving: show the spinner. */
  working?: boolean;
  /** Clear these orders to go, or hold them again. */
  onReady: (ids: string[], on: boolean) => void;
  /** How Notify drafts and sends: the shop's real reminder, or a sample's pretend one. */
  remind?: Remind;
}) {
  const [notice, setNotice] = useState<{ state: 'busy' | 'sent' | 'error'; text?: string; thread?: string | null } | null>(null);
  /** The explanation, behind the i: the panel itself says only where things stand. */
  const [info, setInfo] = useState(false);

  const cleared = rows.filter((row) => row.readyAt);
  const pending = rows.filter((row) => row.arrived && !row.readyAt);
  const away = rows.filter((row) => !row.arrived && !row.readyAt);
  /* What the slide does now: clear what has arrived, hold what is cleared, or wait. */
  const mode = pending.length > 0 ? 'clear' : cleared.length > 0 ? 'hold' : 'wait';
  /* Ticks only choose what goes next. Once slid, the cleared orders are fixed:
     each can be held back on its own, or all of them by sliding back. */
  const pool = mode === 'clear' ? pending : [];
  const paidPending = pending.filter((row) => row.outstandingMinor <= 0);
  const defaults = paidPending.length > 0 && paidPending.length < pending.length ? paidPending : pool;
  const poolKey = pool.map((row) => row.id).join(',');
  /** The seller's own ticks, kept only while the same orders are on offer. */
  const [ticks, setTicks] = useState<{ key: string; ids: Set<string> } | null>(null);
  const picked = ticks?.key === poolKey ? ticks.ids : new Set(defaults.map((row) => row.id));
  const chosen = mode === 'hold' ? cleared : pool.filter((row) => picked.has(row.id));
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id); else next.add(id);
    setTicks({ key: poolKey, ids: next });
  };

  const total = rows.length;
  const owedAll = rows.filter((row) => !row.readyAt && row.outstandingMinor > 0);
  const owedChosen = mode === 'clear' ? chosen.filter((row) => row.outstandingMinor > 0) : [];
  const tone = mode === 'wait' ? 'wait' : mode === 'hold' ? 'done' : owedChosen.length > 0 ? 'due' : 'paid';
  const money = (list: ReadyRow[]) => formatTotals(list.map((row) => ({ amountMinor: row.outstandingMinor, currency: row.currency })), rows[0]?.currency);
  const first = buyerName.split(/\s+/)[0] || buyerName;
  const handler = rows.find((row) => row.lotCrew?.handlerName)?.lotCrew?.handlerName ?? null;
  const orders = (n: number) => `${n} ${n === 1 ? 'order' : 'orders'}`;

  /* One short line on where it stands; the list below carries the detail. */
  const lead = mode === 'wait'
    ? `Not arrived yet · ${orders(away.length)} on the way`
    : mode === 'hold'
      ? `Ready · ${handler ?? 'your handler'} can dispatch`
      : owedChosen.length > 0
        ? `Payment pending · ${money(owedChosen)} due`
        : chosen.length === 0 ? 'Tick what can go' : 'Fully paid';
  const held = pool.length - chosen.length;
  const status = [lead, held > 0 ? `${held} held` : null, away.length > 0 && mode !== 'wait' ? `${away.length} not arrived` : null]
    .filter(Boolean).join(' · ');

  /* Counted as what will be ready once slid, cleared ones included. */
  const after = cleared.length + chosen.length;
  const label = mode === 'wait'
    ? 'Ready to dispatch'
    : chosen.length === 0
      ? 'Tick an order first'
      : after === total
        ? total === 1 ? 'Ready to dispatch' : `Ready to dispatch all ${total}`
        : `Ready to dispatch ${after} of ${total}`;
  const onLabel = cleared.length === total
    ? total === 1 ? 'Ready to dispatch' : `All ${total} ready to dispatch`
    : `${cleared.length} of ${total} ready to dispatch`;

  /** Notify's popup, where the seller reads and edits the reminder before it goes. */
  const [composing, setComposing] = useState(false);
  function sent(answer: { via: 'message' | 'bell'; thread: string | null }) {
    setNotice({
      state: 'sent',
      thread: answer.thread,
      text: answer.via === 'message' ? `Message sent to ${first}.` : `${first} has no chat handle yet, so it went to their notifications.`,
    });
  }

  const infoId = `rdy-info-${rows[0]?.id ?? 'x'}`;
  const them = total > 1 ? 'them' : 'it';

  return (
    <div className={`rdy rdy--${tone}`}>
      <div className="rdy__top">
        <span className="rdy__dot" aria-hidden="true">{tone === 'done' ? '✓' : tone === 'paid' ? '₹' : tone === 'wait' ? '…' : '!'}</span>
        <span className="rdy__status" role="status">{status}</span>
        <button type="button" className={`rdy__i${info ? ' is-open' : ''}`} aria-expanded={info} aria-controls={infoId}
          aria-label="What Ready to dispatch does" onClick={() => setInfo(!info)}>i</button>
      </div>
      {info && (
        <div id={infoId} className="rdy__info">
          <p>
            {handler
              ? <>Ready to dispatch tells your domestic handler, <b>{handler}</b>, to dispatch {them} to {buyerName}.
                {' '}They cannot send anything you have not cleared.</>
              : <>Ready to dispatch clears {them} to go out to {buyerName}. Tag a domestic handler on the lot and
                {' '}they will be told to dispatch {them}.</>}
          </p>
          {total > 1 && (
            <p>Untick an order to hold it back and send the rest. When some are paid and some are not, only the paid ones
              {' '}start ticked. An order can be cleared once it reaches the destination.</p>
          )}
          {owedAll.length > 0 && (
            <p>{money(owedAll)} is still due. <b>Notify</b> sends {first} a message from your shop with a button to pay -
              {' '}once every 24 hrs at most.</p>
          )}
          {mode === 'hold' && <p>Slide back to hold them all again{cleared.length > 1 ? ', or press Hold on one order to keep just that one back' : ''}.</p>}
        </div>
      )}

      {total > 1 && (
        <ul className="rdy__list" aria-label={`${buyerName}'s orders`}>
          {rows.map((row) => {
            const state = row.readyAt ? 'ready' : !row.arrived ? 'away' : 'open';
            const tickable = mode === 'clear' && state === 'open';
            const ticked = tickable && picked.has(row.id);
            const Line = tickable ? 'label' : 'div';
            return (
              <li key={row.id} className={`rdy__item is-${state}${ticked ? ' is-ticked' : ''}`}>
                <Line className="rdy__line">
                  {tickable
                    ? <input type="checkbox" checked={ticked} disabled={busy} onChange={() => toggle(row.id)} />
                    : <span className="rdy__mark" aria-label={state === 'ready' ? 'Ready' : 'Not arrived'}>{state === 'ready' ? '✓' : ''}</span>}
                  <span className="rdy__name">{row.itemName}</span>
                  <span className={`rdy__chip rdy__chip--${state === 'away' ? 'away' : row.outstandingMinor > 0 ? 'due' : 'paid'}`}>
                    {state === 'away' ? 'On the way'
                      : row.outstandingMinor > 0 ? `${formatMoney(row.outstandingMinor, row.currency)} due` : 'Paid'}
                  </span>
                  {/* A cleared order can be taken back on its own. */}
                  {state === 'ready' && (mode === 'clear' || cleared.length > 1) && (
                    <button type="button" className="rdy__hold" disabled={busy}
                      aria-label={`Hold ${row.itemName} back`} onClick={() => onReady([row.id], false)}>Hold</button>
                  )}
                </Line>
              </li>
            );
          })}
        </ul>
      )}

      <div className="rdy__row">
        <SlideToConfirm on={mode === 'hold'} label={label} onLabel={onLabel}
          disabled={busy || mode === 'wait' || chosen.length === 0} working={working}
          onChange={(next) => onReady(chosen.map((row) => row.id), next)} />
        {owedAll.length > 0 && (
          <button type="button" className={`rdy__notify${notice?.state === 'sent' ? ' is-sent' : ''}`}
            aria-busy={notice?.state === 'busy'}
            aria-haspopup="dialog"
            disabled={busy || notice?.state === 'busy' || notice?.state === 'sent'} onClick={() => setComposing(true)}>
            {notice?.state === 'busy'
              ? <Spinner size={16} label="Sending" />
              : <span aria-hidden="true">{notice?.state === 'sent' ? '✓' : '🔔'}</span>}
            {notice?.state === 'sent' ? 'Notified' : notice?.state === 'busy' ? 'Sending' : 'Notify'}
          </button>
        )}
      </div>
      {composing && <NotifyDialog rows={owedAll} buyerName={buyerName} remind={remind} onClose={() => setComposing(false)} onSent={sent} />}
      {notice?.text && (
        <small className={`rdy__note${notice.state === 'error' ? ' is-error' : ''}`} role="status">
          {notice.text}
          {notice.thread && <> <Link to={notice.thread} className="rdy__open">Open chat ›</Link></>}
        </small>
      )}
    </div>
  );
}

