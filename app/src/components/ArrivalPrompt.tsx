import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { daysLeft, NOT_RECEIVED_EXTRA_DAYS } from '@shared/orders';
import { ApiRequestError, api, type PendingReviews } from '../api';
import { formatDate, formatMoney } from '../format';
import { haptic } from '../haptics';
import { useSession } from '../session';
import { ErrorNotice, Modal, Thumb } from './ui';
import { askForReviewsNow } from './PendingReviewsPrompt';
import '../styles/ArrivalPrompt.css';

/**
 * "Did it arrive?"
 *
 * A delivery the seller marked delivered is not finished until the buyer
 * says so - or the window closes on its own. Buyers forget, so this asks
 * them again and again: on opening the app, and on coming back to it after a
 * while, until every such order is answered. Each answer is one tap here:
 *
 * - Yes, I received it: closes the order, then asks for the review.
 * - Not received yet: tells the shop and keeps the order open a few more
 *   days, then offers the dispute if something is really wrong.
 *
 * The server decides which orders are waiting; this only decides when to ask.
 */

/** A moment after the app opens: long enough to land, short enough to be the first thing. */
const ASK_AFTER_MS = 6 * 1000;
/** Asked again after this long, whether the app stayed open or was opened again. */
const ASK_EVERY_MS = 3 * 60 * 60 * 1000;
const SEEN_KEY = 'figmark.arrivalPromptAt';
/** Not over another dialog, and not while the person is tapping or typing. */
const QUIET_MS = 4 * 1000;
const RETRY_MS = 15 * 1000;

type Waiting = PendingReviews['toConfirm'][number];
type Step = 'ask' | 'sure' | 'review' | 'told';

function askedRecently(): boolean {
  try {
    const at = Number(window.localStorage.getItem(SEEN_KEY) ?? 0);
    return Date.now() - at < ASK_EVERY_MS;
  } catch {
    return false;
  }
}

function markAsked(): void {
  try {
    window.localStorage.setItem(SEEN_KEY, String(Date.now()));
  } catch {
    /* A private window: it may ask again sooner, which is harmless. */
  }
}

export function ArrivalPrompt() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [queue, setQueue] = useState<Waiting[] | null>(null);
  const [step, setStep] = useState<Step>('ask');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return undefined;
    let live = true;
    let lastActive = Date.now();
    const touch = () => { lastActive = Date.now(); };
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch);
    const busyNow = () => Date.now() - lastActive < QUIET_MS
      || Boolean(document.querySelector('[aria-modal="true"], dialog[open]'))
      || /^\/(sell|order)(\/|$)/.test(window.location.pathname);
    let timer = 0;
    const ask = () => {
      window.clearTimeout(timer);
      if (!live || askedRecently() || document.visibilityState === 'hidden') return;
      if (busyNow()) { timer = window.setTimeout(ask, RETRY_MS); return; }
      void api.pendingReviews().then((result) => {
        if (!live || busyNow() || askedRecently()) return;
        if (result.toConfirm.length > 0) {
          markAsked();
          setStep('ask');
          setError(null);
          setQueue(result.toConfirm);
        }
      }).catch(() => undefined);
    };
    timer = window.setTimeout(ask, ASK_AFTER_MS);
    /* Coming back to the app after a while asks again, and so does leaving it open. */
    const onVisible = () => { if (document.visibilityState === 'visible') timer = window.setTimeout(ask, ASK_AFTER_MS); };
    document.addEventListener('visibilitychange', onVisible);
    const every = window.setInterval(ask, ASK_EVERY_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account, not per refresh of it
  }, [user?.id]);

  if (!queue || queue.length === 0) return null;
  const item = queue[0]!;
  const close = () => { markAsked(); setQueue(null); };
  const next = () => {
    setStep('ask');
    setError(null);
    setQueue((current) => (current && current.length > 1 ? current.slice(1) : null));
  };
  const go = (to: string) => { close(); navigate(to); };
  const order = item.link ?? `/order/${encodeURIComponent(item.orderId)}`;
  const parcel = item.parcel;
  const sep = order.includes('?') ? '&' : '?';
  const left = item.closesAt ? Math.max(1, daysLeft(item.closesAt)) : null;

  async function received() {
    setBusy(true);
    setError(null);
    try {
      if (parcel) await api.actOnServiceRequest(parcel.kind, parcel.ownerId, parcel.id, { action: 'complete' });
      else await api.confirmOrder(item.orderId);
      haptic('success');
      setStep('review');
    } catch (err) {
      haptic('error');
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  async function notYet() {
    setBusy(true);
    setError(null);
    try {
      if (parcel) await api.actOnServiceRequest(parcel.kind, parcel.ownerId, parcel.id, { action: 'not_received' });
      else await api.notReceived(item.orderId);
      haptic('success');
      // It stays open longer now: show the new date.
      if (item.closesAt) {
        const later = new Date(Date.parse(item.closesAt) + NOT_RECEIVED_EXTRA_DAYS * 86_400_000).toISOString();
        setQueue((current) => current && [{ ...item, closesAt: later }, ...current.slice(1)]);
      }
      setStep('told');
    } catch (err) {
      haptic('error');
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  const title = step === 'review' ? 'Enjoy it!' : step === 'told' ? 'We told them' : 'Did it arrive?';

  return (
    <Modal title={title} onClose={close}>
      <div className="arrpop">
        <Link to={order} onClick={close} className="arrpop__item">
          <Thumb seed={item.orderId} label={item.itemName} className="thumb arrpop__thumb"
            photo={item.photoUrl ? { url: item.photoUrl, thumbUrl: item.photoUrl } : null} />
          <span className="arrpop__text">
            <b>{item.itemName}</b>
            <small>
              {step === 'review' ? 'Marked as received ✓'
                : left !== null && item.closesAt ? `Closes on its own in ${left} ${left === 1 ? 'day' : 'days'} (${formatDate(item.closesAt)})`
                : parcel ? 'Package dispatched' : 'The shop marked it delivered'}
            </small>
          </span>
          {queue.length > 1 && <span className="arrpop__count">1 of {queue.length}</span>}
        </Link>

        {step === 'ask' && (
          <>
            <p className="arrpop__lead">
              {parcel
                ? (item.storeSaysDelivered ? 'Your forwarder says the package was delivered.' : 'Your package was dispatched a few days ago.')
                : 'The shop says it was delivered.'} Is it in your hands? Tell us either way
              {item.held ? ' - if you say nothing, the payment goes to the seller when it closes.' : ' - if you say nothing, it closes as received.'}
            </p>
            <button type="button" className="btn btn--lg btn--block arrpop__yes" disabled={busy} onClick={() => setStep('sure')}>
              📬 Yes, I received it
            </button>
            <div className="arrpop__alt">
              {item.canNotReceive ? (
                <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void notYet()}>
                  {busy ? 'Saving…' : '📭 Not received yet'}
                </button>
              ) : (
                <button type="button" className="btn btn--ghost" onClick={() => go(`${order}${sep}dispute=1`)}>
                  ⚖️ Raise a dispute
                </button>
              )}
              <button type="button" className="btn btn--quiet" onClick={queue.length > 1 ? next : close}>
                {queue.length > 1 ? 'Ask me later · next' : 'Ask me later'}
              </button>
            </div>
          </>
        )}

        {step === 'sure' && (
          <>
            <p className="arrpop__lead">
              {item.held && item.holdMinor && item.currency
                ? <>Only confirm once you have it and it is what you ordered. This pays <b>{formatMoney(item.holdMinor, item.currency)}</b> to the seller and cannot be undone.</>
                : 'Only confirm once you have it and it is what you ordered. This closes the order and cannot be undone.'}
            </p>
            <button type="button" className="btn btn--lg btn--block arrpop__yes" disabled={busy} onClick={() => void received()}>
              {busy ? 'Confirming…' : item.held ? 'Yes, release the payment' : 'Yes, I have it'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" disabled={busy} onClick={() => setStep('ask')}>Back</button>
          </>
        )}

        {step === 'review' && (
          <>
            <p className="arrpop__lead">
              Thanks for confirming - it counts as a completed order on your record. Rate {parcel ? 'your forwarder' : 'the shop'} while it is fresh:
              your review is what the next buyer reads, and it counts toward your quests.
            </p>
            <button type="button" className="btn btn--lg btn--block arrpop__yes" onClick={() => { if (queue.length > 1) next(); else close(); askForReviewsNow(); }}>
              ⭐ Rate {parcel ? 'the forwarder' : 'the shop'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={queue.length > 1 ? next : close}>
              {queue.length > 1 ? 'Later · next order' : 'Later'}
            </button>
          </>
        )}

        {step === 'told' && (
          <>
            <p className="arrpop__lead">
              {parcel ? 'Your forwarder knows' : 'The shop knows'} it has not reached you, and {parcel ? 'it' : 'the order'} stays open {NOT_RECEIVED_EXTRA_DAYS} more days.
              If something is wrong - lost, damaged, or not what you ordered - raise a dispute and a community manager will look into it.
            </p>
            <button type="button" className="btn btn--ghost btn--block" onClick={() => go(`${order}${sep}dispute=1`)}>
              ⚖️ Raise a dispute
            </button>
            <button type="button" className="btn btn--block" onClick={queue.length > 1 ? next : close}>
              {queue.length > 1 ? 'OK · next order' : 'OK'}
            </button>
          </>
        )}

        {error && <ErrorNotice message={error} />}
      </div>
    </Modal>
  );
}
