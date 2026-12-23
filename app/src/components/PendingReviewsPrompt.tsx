import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { REVIEW_ASK_EVERY_HOURS } from '@shared/orders';
import { reviewTextProblem } from '@shared/review-text';
import { ReviewPhotoPicker, keepReviewPhotos } from './ReviewPhotos';
import { ApiRequestError, api, type PendingReviews } from '../api';
import { haptic } from '../haptics';
import { useSession } from '../session';
import { Modal, Thumb } from './ui';
import '../styles/PendingReviews.css';

/**
 * "You have 2 pending reviews."
 *
 * A review written while the trade is fresh is what a trust tier is built
 * from, and the people who owe one rarely remember on their own. So the app
 * asks right after something closes - the moment a parcel is confirmed, or
 * when the app next opens after one closed by itself - and then again every
 * few hours until each one is rated. Every trade is its own row with its own
 * stars and its own Post button, so three reviews are three taps and none of
 * them leaves the popup.
 *
 * The server decides what is still owed (and lets go of old trades); this only
 * decides when to ask.
 */

/** A moment after the app opens: long enough to land, not long enough to forget. */
const ASK_AFTER_MS = 20 * 1000;
const ASK_EVERY_MS = REVIEW_ASK_EVERY_HOURS * 60 * 60 * 1000;
const SEEN_KEY = 'figmark.reviewPromptAt';
/** Asked only at a quiet moment: not over another dialog, and not while the person is tapping or typing. */
const QUIET_MS = 6 * 1000;
const RETRY_MS = 20 * 1000;
/** Something just closed: ask now, whenever it was last asked. */
export const REVIEW_NOW_EVENT = 'figmark:review-now';
/** A review was posted from the popup: an open page about that trade reloads. */
export const REVIEWED_EVENT = 'figmark:reviewed';

/** Ask for the reviews now - right after a trade closes. */
export function askForReviewsNow(): void {
  window.dispatchEvent(new Event(REVIEW_NOW_EVENT));
}

function askedRecently(): boolean {
  try {
    return Date.now() - Number(window.localStorage.getItem(SEEN_KEY) ?? 0) < ASK_EVERY_MS;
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

type Owed = PendingReviews['pending'][number];

export function PendingReviewsPrompt() {
  const { user } = useSession();
  const [owed, setOwed] = useState<Owed[] | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const open = useRef(false);
  open.current = Boolean(owed);

  useEffect(() => {
    if (!user) return undefined;
    let live = true;
    let lastActive = Date.now();
    const touch = () => { lastActive = Date.now(); };
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch);
    const busy = () => Date.now() - lastActive < QUIET_MS
      || Boolean(document.querySelector('[aria-modal="true"], dialog[open]'))
      || /^\/sell(\/|$)/.test(window.location.pathname);
    let timer = 0;
    const ask = (now = false) => {
      window.clearTimeout(timer);
      if (!live || open.current || document.visibilityState === 'hidden') return;
      if (!now && askedRecently()) return;
      if (busy()) { timer = window.setTimeout(() => ask(now), RETRY_MS); return; }
      void api.pendingReviews().then((result) => {
        if (!live || open.current || (!now && askedRecently())) return;
        if (busy()) { timer = window.setTimeout(() => ask(now), RETRY_MS); return; }
        if (result.pending.length > 0) {
          markAsked();
          setDone(new Set());
          setOwed(result.pending);
        }
      }).catch(() => undefined);
    };
    timer = window.setTimeout(() => ask(), ASK_AFTER_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') timer = window.setTimeout(() => ask(), ASK_AFTER_MS); };
    /* Right after a close the person has just tapped something: give it a beat, then ask. */
    const onNow = () => { lastActive = 0; timer = window.setTimeout(() => ask(true), 1200); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(REVIEW_NOW_EVENT, onNow);
    const every = window.setInterval(() => ask(), Math.min(ASK_EVERY_MS, 30 * 60 * 1000));
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(REVIEW_NOW_EVENT, onNow);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account, not per refresh of it
  }, [user?.id]);

  if (!owed || owed.length === 0) return null;
  const close = () => { markAsked(); setOwed(null); };
  const left = owed.filter((entry) => !done.has(entry.orderId)).length;
  const allDone = left === 0;

  return (
    <Modal title={allDone ? 'Thanks for rating!' : `You have ${left} pending review${left === 1 ? '' : 's'}`} onClose={close}>
      <div className="pendrev">
        <p className="pendrev__lead">
          {allDone
            ? 'Every one is rated. Your reviews are what the next buyer reads, and they count toward your quests.'
            : `Tap the stars, say a line about how it went, and post - one at a time, right here. Your rating is what the other side's trust score is built from. We will keep asking every ${REVIEW_ASK_EVERY_HOURS} hours until ${owed.length === 1 ? 'it is' : 'they are'} rated.`}
        </p>
        <ul className="pendrev__list">
          {owed.map((entry) => (
            <ReviewRow key={entry.orderId} entry={entry} done={done.has(entry.orderId)} onClose={close}
              onDone={() => setDone((now) => new Set(now).add(entry.orderId))} />
          ))}
        </ul>
        <div className="pendrev__acts">
          <button type="button" className={allDone ? 'btn' : 'btn btn--ghost'} onClick={close}>{allDone ? 'Done' : 'Later'}</button>
        </div>
      </div>
    </Modal>
  );
}

/** One trade: its stars, its words, optional photos and its own Post button. */
function ReviewRow({ entry, done, onDone, onClose }: { entry: Owed; done: boolean; onDone: () => void; onClose: () => void }) {
  const [stars, setStars] = useState(0);
  const [words, setWords] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const page = entry.link ?? `/order/${encodeURIComponent(entry.orderId)}`;
  const who = entry.parcel ? 'Rate your forwarder' : entry.side === 'buyer' ? 'Rate the shop' : 'Rate the buyer';

  const wordsWrong = reviewTextProblem(words);
  async function post() {
    setTouched(true);
    if (!stars || wordsWrong) return;
    setBusy(true);
    setError(null);
    try {
      if (entry.parcel) await api.actOnServiceRequest(entry.parcel.kind, entry.parcel.ownerId, entry.parcel.id, { action: 'review', stars, text: words.trim(), photoUrls: photos });
      else await api.reviewOrder(entry.orderId, stars, words.trim(), photos);
      keepReviewPhotos(photos);
      haptic('success');
      onDone();
      window.dispatchEvent(new Event(REVIEWED_EVENT));
    } catch (err) {
      haptic('error');
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`pendrev__row${done ? ' pendrev__row--done' : ''}`}>
      <Link to={page} onClick={onClose} className="pendrev__item">
        <Thumb seed={entry.orderId} label={entry.itemName} className="pendrev__thumb"
          photo={entry.photoUrl ? { url: entry.photoUrl, thumbUrl: entry.photoUrl } : null} />
        <span className="pendrev__text">
          <b>{entry.itemName}</b>
          <small>{done ? 'Rated ✓ - thank you' : who}</small>
        </span>
      </Link>
      {!done && (
        <div className="pendrev__rate">
          <span className="pendrev__stars" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((star) => (
              <button key={star} type="button" role="radio" aria-checked={star === stars} aria-label={`${star} star${star === 1 ? '' : 's'}`}
                className={star <= stars ? 'is-on' : ''} onClick={() => setStars(star)}>★</button>
            ))}
          </span>
          <button type="button" className="btn btn--sm" disabled={busy || !stars || Boolean(wordsWrong)} onClick={() => void post()}>
            {busy ? 'Posting…' : 'Post review'}
          </button>
        </div>
      )}
      {!done && stars > 0 && (
        <label className="pendrev__words">
          <span className="sr-only">What you would tell the next person</span>
          <textarea rows={2} maxLength={2000} value={words} onChange={(event) => setWords(event.target.value)} onBlur={() => setTouched(true)}
            placeholder={entry.parcel ? 'How was the forwarder? Speed, packing, updates…' : entry.side === 'buyer' ? 'What arrived, how it was packed, how the shop dealt with you…' : 'How was the buyer? Paid on time, easy to deal with…'} />
          {touched && wordsWrong && <small className="pendrev__hint">{wordsWrong}</small>}
        </label>
      )}
      {!done && stars > 0 && (
        <div className="pendrev__photos">
          <span className="sr-only">Photos, optional</span>
          <ReviewPhotoPicker value={photos} onChange={setPhotos} disabled={busy} />
        </div>
      )}
      {error && <p className="pendrev__error" role="alert">{error}</p>}
    </li>
  );
}
