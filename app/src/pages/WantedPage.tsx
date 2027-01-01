import { useToast } from '../components/Feedback';
import { WantDna } from '../components/DnaKit';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SkelCards } from '../components/PageSkeletons';
import { Link, useSearchParams } from 'react-router-dom';
import { CONDITION_TAGS, conditionWords } from '@shared/enums';
import { CATEGORIES, CONDITION_BUCKETS } from '@shared/catalog';
import { ApiRequestError, api, type WantCard, type WantDetail, type WantMatch } from '../api';
import { EmptyState, ErrorNotice, Modal, PersonLink, Thumb } from '../components/ui';
import { formatMoney, timeAgo } from '../format';
import { useSession } from '../session';
import { Icon } from '../components/Icon';
import { shrink } from '../components/PhotoManager';
import { VoicePicker, useVoice } from '../components/SocialVoice';

import { Select } from '../components/Select';
import { useDraftUploads } from '../draft-uploads';
import { DEFAULT_TIMED_DAYS, timeLeft } from '@shared/timed';
import { TimedPicker } from '../components/TimedPicker';
import { LoadsMore } from '../components/LoadsMore';

/** Requests shown at first, and added each time the end is reached. */
const BOARD_PAGE = 50;

/**
 * What people are looking for.
 *
 * The half of a marketplace that is normally silent. Somebody who cannot find
 * what they want leaves without saying so, and takes with them the one fact a
 * seller most needs — that there was demand at all. On an import marketplace
 * that is worth more than usual: most of what gets wanted here has not been
 * bought by anybody yet, so a seller reading this board is deciding what goes
 * in the next consignment.
 *
 * Which is why an answer is not only "here is one". It is also "I can get
 * this", and on this board that is the answer that matters.
 */
export function WantedPage() {
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ wants: WantCard[]; mine: WantCard[]; more?: boolean } | null>(null);
  const [category, setCategory] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  // The Create sheet's "Post an ISO Request" lands here with the form open.
  const [asking, setAsking] = useState(params.get('ask') === '1');
  const [openWant, setOpenWant] = useState<WantCard | null>(null);

  // How much of the board is showing. Every read asks for that much, so a tap
  // that reads it again does not take back what was scrolled to.
  const showing = useRef(BOARD_PAGE);
  const [more, setMore] = useState<'busy' | 'failed' | null>(null);
  const chosen = useRef(category);
  chosen.current = category;

  const load = useCallback(async () => {
    setError(null);
    try {
      const board = await api.wants({ ...(category ? { category } : {}), limit: showing.current });
      // Another category was picked while this one was being read.
      if (chosen.current === category) setData(board);
    } catch (err) {
      if (chosen.current === category) setError(err instanceof ApiRequestError ? err.message : 'Could not load the board.');
    }
  }, [category]);

  async function loadMore() {
    if (more === 'busy') return;
    setMore('busy');
    try {
      const board = await api.wants({ ...(category ? { category } : {}), limit: showing.current + BOARD_PAGE });
      if (chosen.current === category) {
        showing.current += BOARD_PAGE;
        setData(board);
      }
      setMore(null);
    } catch {
      setMore('failed');
    }
  }

  useEffect(() => {
    showing.current = BOARD_PAGE;
    setMore(null);
    void load();
  }, [load]);

  // A notification names one hunt. Opening the board on the right tab and
  // leaving somebody to find it would be most of the way to useless, so the
  // hunt in the URL opens itself — including a closed one, which is exactly
  // the case a stale notification points at.
  // Arriving again with the form asked for (from the sheet, while already here).
  const askParam = params.get('ask') === '1';
  useEffect(() => {
    if (askParam && user) setAsking(true);
  }, [askParam, user]);
  const stopAsking = () => {
    setAsking(false);
    if (params.get('ask')) {
      const next = new URLSearchParams(params);
      next.delete('ask');
      setParams(next, { replace: true });
    }
  };

  const askedFor = params.get('want');
  const askedBuyer = params.get('buyer');
  useEffect(() => {
    if (!askedFor || !askedBuyer || openWant?.id === askedFor) return;
    void api
      .want(askedFor, askedBuyer)
      .then((detail) => setOpenWant(detail.want))
      .catch(() => undefined);
  }, [askedFor, askedBuyer, openWant?.id]);

  if (error) return <ErrorNotice message={error} />;
  if (!data) {
    return (
      <div className="wanted" aria-hidden="true">
        <div className="wanthero wanthero--loading" />
      </div>
    );
  }

  // Yours, under the same filter as everything else — filtering to Trading
  // cards and still being shown your own hunt for a figure reads as the filter
  // being broken.
  const openMine = data.mine.filter(
    (want) => want.status === 'open' && (!category || want.category === category),
  );
  // And not a second time further down: the board is everybody else's.
  const others = data.wants.filter((want) => want.buyerId !== user?.id);

  return (
    <div className="wanted">
      {/* The ask is the headline: a board nobody posts to is a board nobody
          reads, so posting is the biggest thing on it. */}
      <section className="wanthero">
        <span className="wanthero__kicker"><Icon name="target" size={13} /> Wanted · in search of (ISO)</span>
        <h2 className="wanthero__title">What are you looking for?</h2>
        <div className="wanthero__row">
          {user && (
            <button type="button" className="wanthero__ask" onClick={() => setAsking(true)}>
              <Icon name="plus" size={15} /> Post a want
            </button>
          )}
          <span className="wanthero__stat">
            {openMine.length > 0
              ? `${openMine.length} yours · ${others.length}${data.more ? '+' : ''} from others`
              : `${others.length}${data.more ? '+' : ''} open`}
          </span>
        </div>
      </section>

      {openMine.length > 0 && (
        <section className="wanted__section">
          <h3 className="wanted__title">Your wants</h3>
          <div className="wanted__list">
            {openMine.map((want) => (
              <WantRow key={want.id} want={want} mine onOpen={() => setOpenWant(want)}
                onChanged={load} />
            ))}
          </div>
        </section>
      )}

      <div className="chips chips--tight wanted__cats">
        <button type="button" className={`chip${category === '' ? ' is-on' : ''}`}
          onClick={() => setCategory('')}>
          Everything
        </button>
        {CATEGORIES.map((entry) => (
          <button key={entry} type="button" className={`chip${category === entry ? ' is-on' : ''}`}
            onClick={() => setCategory(entry)}>
            {entry}
          </button>
        ))}
      </div>

      {others.length === 0 ? data.more ? null : (
        // Your own wants are listed above, so with only yours on the board the
        // empty state speaks about everybody else's, not the board as a whole.
        <EmptyState title={openMine.length > 0 ? 'Nobody else has posted a want yet' : 'No open wants yet'}>
          {category
            ? `Nothing ${openMine.length > 0 ? 'from anyone else ' : ''}under that category yet. Try Everything.`
            : openMine.length > 0
              ? 'Yours is up above. Sellers who have it can answer you there.'
              : 'Be the first — what are you looking for that nobody has listed?'}
        </EmptyState>
      ) : (
        <div className="wanted__list">
          {others.map((want) => (
            <WantRow key={want.id} want={want} mine={false} onOpen={() => setOpenWant(want)}
              onChanged={load} />
          ))}
        </div>
      )}
      {data.more && <LoadsMore onReach={() => void loadMore()} busy={more === 'busy'} failed={more === 'failed'} />}

      {asking && user && (
        <AskDialog
          onClose={stopAsking}
          onPosted={async () => {
            stopAsking();
            await load();
          }}
        />
      )}

      {openWant && (
        <WantDialog
          card={openWant}
          onClose={() => {
            setOpenWant(null);
            // Or the link in the URL immediately reopens what was just closed.
            if (askedFor) {
              const next = new URLSearchParams(params);
              next.delete('want');
              next.delete('buyer');
              setParams(next, { replace: true });
            }
          }}
          onChanged={load}
        />
      )}
    </div>
  );
}

/**
 * How many other people are hunting for this, from the reader's side.
 *
 * The stored count includes whoever pressed the button, so a reader who is one
 * of them has to be taken out of it — "1 person looking too" when that one
 * person is you says somebody else is there when nobody is.
 */
function othersLine(seekerCount: number, joined: boolean): string {
  const others = joined ? seekerCount - 1 : seekerCount;
  if (others === 0) return joined ? 'just you so far' : 'nobody else yet';
  return `${others} other${others === 1 ? '' : 's'} looking too`;
}

/**
 * One hunt on the board, with the one action worth taking on it.
 *
 * +Me is under the card rather than only inside the dialog, because saying "me
 * too" needs to cost one tap from the list. Making somebody open a post to
 * agree with it is most of the reason nobody agrees with it.
 */
function WantRow({ want, mine, onOpen, onChanged }: {
  want: WantCard;
  mine: boolean;
  onOpen: () => void;
  onChanged: () => Promise<void>;
}) {
  const { user } = useSession();
  const [busy, setBusy] = useState(false);

  async function joinIn() {
    setBusy(true);
    try {
      await api.alsoMe(want.id, want.buyerId);
      await onChanged();
    } catch {
      // The board reloads either way; a failed tap simply does not move it.
    } finally {
      setBusy(false);
    }
  }

  // Answering a hunt is offering to sell, so it is a seller's button.
  const seller = Boolean(user?.capabilities.canSell);

  return (
    <div className="wantcard">
      <span className="ctype ctype--iso">Wanted</span>
      <WantBody want={want} onOpen={onOpen} />
      <div className="alsome alsome--card">
        {mine || !user ? (
          <span className="faint">{mine ? 'Your want' : 'Sign in to join'}</span>
        ) : (
          <button type="button" className={`btn btn--sm${want.joined ? ' btn--quiet' : ''}`}
            disabled={busy} onClick={() => void joinIn()}>
            {want.joined ? '✓ You are in' : '+Me'}
          </button>
        )}
        <span className="alsome__count">{othersLine(want.seekerCount, want.joined)}</span>
        {!mine && seller && (
          <button type="button" className="btn btn--sm wantcard__offer" onClick={onOpen}>
            <Icon name="tag" size={13} /> Offer to sell
          </button>
        )}
      </div>
    </div>
  );
}

/** The hunt itself, which opens it. */
function WantBody({ want, onOpen }: { want: WantCard; onOpen: () => void }) {
  return (
    <button type="button" className="want" onClick={onOpen}>
      {want.photoUrls?.[0] && <img className="want__photo" src={want.photoUrls[0]} alt="" loading="lazy" />}
      <div className="want__main">
        <span className="want__title">{want.title}</span>
        <span className="faint">
          {want.category}
          {want.condition ? ` · ${conditionWords(want.condition)!.words}` : ''} · asked {timeAgo(want.createdAt)} · {timeLeft(want.expiresAt)}
        </span>
        {(want.matchCount ?? 0) > 0 && (
          <span className="want__matches">
            <Icon name="check" size={12} /> {want.matchCount} inventory {want.matchCount === 1 ? 'match' : 'matches'} found
          </span>
        )}
      </div>
      <div className="want__side">
        <span className="want__budget">
          {/* "Open to offers" is a real answer for a rare piece, and not the
              same as no budget at all. */}
          {want.budgetMinor === null
            ? 'Open to offers'
            : `up to ${formatMoney(want.budgetMinor, want.currency)}`}
        </span>
        {/* How many others is on the row below, next to the button that
            changes it. Twice on one card is once too many. */}
        <span className={`badge${want.offerCount > 0 ? ' badge--accent' : ''}`}>
          {want.offerCount === 0
            ? 'no answers'
            : `${want.offerCount} ${want.offerCount === 1 ? 'answer' : 'answers'}`}
        </span>
      </div>
    </button>
  );
}

/** Saying what you are after. */
function AskDialog({ onClose, onPosted }: { onClose: () => void; onPosted: () => Promise<void> }) {
  const uploads = useDraftUploads();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [category, setCategory] = useState<string>(CATEGORIES[0]!);
  const [budget, setBudget] = useState('');
  const [condition, setCondition] = useState<string>('');
  const [days, setDays] = useState(DEFAULT_TIMED_DAYS);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<HTMLInputElement | null>(null);

  async function addPhotos(list: FileList | null) {
    const picked = Array.from(list ?? []).slice(0, 4 - photos.length);
    if (picked.length === 0) return;
    setUploading(true);
    try {
      for (const file of picked) {
        const stored = await uploads.upload(await shrink(file));
        setPhotos((all) => [...all, stored.url]);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not upload that photo.');
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.postWant({
        title: title.trim(),
        details: details.trim(),
        category,
        budgetMinor: budget.trim() ? Math.round(Number(budget) * 100) : null,
        condition: condition || null,
        photoUrls: photos,
        days,
      });
      await onPosted();
      toast('Posted. Sellers can answer your hunt now.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not post that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Wanted - in search of" onClose={onClose}>
      <label className="field">
        <span>The item</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder="1/7 scale Rem, Furyu — any colourway" />
      </label>

      <div className="isophotos">
        {photos.map((url) => (
          <span key={url} className="isophotos__tile">
            <img loading="lazy" decoding="async" src={url} alt="" />
            <button type="button" aria-label="Remove photo" onClick={() => {
              uploads.discard(url);
              setPhotos((all) => all.filter((entry) => entry !== url));
            }}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
        {photos.length < 4 && (
          <button type="button" className="isophotos__add" disabled={uploading} onClick={() => files.current?.click()}>
            <Icon name="image" size={18} /> {uploading ? 'Adding…' : 'Add photos'}
          </button>
        )}
        <input ref={files} type="file" accept="image/*" multiple hidden
          onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
      </div>

      <div className="field-row">
        <label className="field">
          <span>Category</span>
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
          </Select>
        </label>
        <label className="field">
          <span>Condition</span>
          <Select value={condition} onChange={(e) => setCondition(e.target.value)}>
            <option value="">Any</option>
            {CONDITION_TAGS.map((tag) => <option key={tag} value={tag}>{CONDITION_BUCKETS[tag].label}</option>)}
          </Select>
        </label>
      </div>

      <label className="field">
        <span>Budget</span>
        <input value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.,]/g, ''))}
          inputMode="decimal" placeholder="Leave blank to hear offers" />
        <span className="field__hint">
          Optional. For something rare, "what will you take" is a real answer.
        </span>
      </label>

      <div className="field">
        <span>Keep it up for</span>
        <TimedPicker days={days} onChange={setDays} label="Keep it up for" />
        <span className="field__hint">Then it is deleted, with its answers and photos.</span>
      </div>

      <label className="field">
        <span>Anything else</span>
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3}
          placeholder="Box condition, how soon you need it, what you have already tried." />
      </label>

      {error && <ErrorNotice message={error} />}

      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button>
        <button type="button" className="btn" disabled={busy || uploading || title.trim().length < 3}
          onClick={() => void submit()}>
          {busy ? 'Posting…' : 'Post it'}
        </button>
      </div>
    </Modal>
  );
}

/** One hunt, everything said about it, and a way to answer. */
function WantDialog({ card, onClose, onChanged }: {
  card: WantCard;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const { user } = useSession();
  // A collector who knows where one is and a shop that stocks it can both
  // answer - so the answer goes out in whichever voice is picked.
  const { voice: picked } = useVoice();
  // Wants are answered by people and shops; switched to a freight or art
  // store, you answer as yourself.
  const voice = picked.storeId?.includes(':') ? { ...picked, storeId: null } : picked;
  const as = voice.storeId ? 'shop' : 'person';
  const [data, setData] = useState<WantDetail | null>(null);
  const [message, setMessage] = useState('');
  const [price, setPrice] = useState('');
  // One of your own items that answers it, attached to the answer.
  const [offering, setOffering] = useState<WantMatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Whose items count as yours here: the shop you are answering as, or you.
  const speaker = voice.storeId ?? user?.id ?? null;

  const load = useCallback(async () => {
    try {
      const detail = await api.want(card.id, card.buyerId);
      const yours = detail.yoursBy?.[as] ?? null;
      setData(detail);
      setMessage(yours?.message ?? '');
      setPrice(yours?.priceMinor ? String(yours.priceMinor / 100) : '');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not open that.');
    }
  }, [card.id, card.buyerId, as]);

  useEffect(() => {
    void load();
  }, [load]);

  async function answer() {
    setBusy(true);
    setError(null);
    try {
      await api.offerOnWant(card.id, card.buyerId, {
        message: message.trim(),
        priceMinor: price.trim() ? Math.round(Number(price) * 100) : null,
        storeId: voice.storeId,
        listingId: offering?.id ?? null,
      });
      await load();
      await onChanged();
      toast('Offer sent to the buyer.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send that.');
    } finally {
      setBusy(false);
    }
  }

  async function joinIn() {
    setBusy(true);
    setError(null);
    try {
      await api.alsoMe(card.id, card.buyerId);
      await load();
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not do that.');
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    try {
      await api.closeWant(card.id, card.buyerId);
      await onChanged();
      onClose();
      toast('Hunt closed.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not close that.');
      setBusy(false);
    }
  }

  return (
    <Modal title={card.title} onClose={onClose}>
      <p className="faint" style={{ marginTop: 0 }}>
        <PersonLink party={card.buyer} /> · {card.category}
        {card.condition ? ` · ${conditionWords(card.condition)!.words}` : ''} · {timeAgo(card.createdAt)} · {timeLeft(card.expiresAt)}
      </p>

      <dl className="kv">
        <dt>Budget</dt>
        <dd>{card.budgetMinor === null ? 'Open to offers' : formatMoney(card.budgetMinor, card.currency)}</dd>
      </dl>
      {card.details && <p className="muted">{card.details}</p>}
      {/* The product this hunt is for: its prices, shops and owners, one tap away. */}
      <WantDna buyerId={card.buyerId} wantId={card.id} title={card.title} />
      {card.photoUrls?.length > 0 && (
        <div className="isophotos isophotos--view">
          {card.photoUrls.map((url) => (
            <a key={url} className="isophotos__tile" href={url} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={url} alt="" /></a>
          ))}
        </div>
      )}

      {/* Under the post, and the count beside it: how many people want the same
          thing is the number a seller is actually deciding on. */}
      {data && !data.mine && card.status === 'open' && (
        <div className="alsome">
          <button type="button" className={`btn${data.joined ? ' btn--quiet' : ''}`}
            disabled={busy || !user} onClick={() => void joinIn()}>
            {data.joined ? '✓ You are in' : '+Me'}
          </button>
          {/* Counted from where the reader stands. "1 person looking too" when
              that one person is you reads as somebody else being there. */}
          <span className="alsome__count">{othersLine(data.seekerCount, data.joined)}</span>
        </div>
      )}
      {data?.mine && (
        <div className="alsome">
          <span className="faint">Your want.</span>
          <span className="alsome__count">{othersLine(data.seekerCount, false)}</span>
        </div>
      )}

      {!data ? (
        <SkelCards n={2} h={96} chips={1} />
      ) : (
        <>
          {/* The automated half of answering: what is already listed that looks like it. */}
          {(data.matches?.length ?? 0) > 0 && (
            <section className="detail__section">
              <h3>
                <Icon name="check" size={14} /> {data.matches!.length} inventory {data.matches!.length === 1 ? 'match' : 'matches'} found
              </h3>
              <div className="wantmatch">
                {data.matches!.map((match) => {
                  const yours = speaker !== null && match.sellerId === speaker;
                  return (
                    <div key={match.id} className={`wantmatch__row${offering?.id === match.id ? ' is-on' : ''}`}>
                      <Link to={`/listing/${encodeURIComponent(match.id)}`} className="wantmatch__item">
                        <Thumb seed={match.id} label={match.title} photo={match.photoUrl ? { url: match.photoUrl } : null}
                          className="thumb wantmatch__photo" />
                        <span className="wantmatch__name">{match.title}</span>
                        <span className="faint">{formatMoney(match.priceMinor, match.currency)} · {conditionWords(match.condition)?.words}</span>
                      </Link>
                      {yours && !data.mine && card.status === 'open' && (
                        <button type="button" className="btn btn--sm" onClick={() => {
                          setOffering(match);
                          setPrice(String(match.priceMinor / 100));
                          if (!message.trim()) setMessage(`I have this listed: ${match.title}.`);
                        }}>
                          {offering?.id === match.id ? '✓ Offering' : 'Offer this'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="detail__section">
            <h3>Answers {data.offers.length > 0 && <span className="faint">({data.offers.length})</span>}</h3>
            {data.offers.length === 0 ? (
              <p className="faint">Nobody has answered yet.</p>
            ) : (
              <div className="stack">
                {data.offers.map((offer) => (
                  <article key={offer.id} className="card card--pad stack">
                    <div className="row row--between">
                      <span className="isoanswer__who">
                        <PersonLink party={offer.seller} />
                        <span className={`isoanswer__tag isoanswer__tag--${offer.voice}`}>{offer.voice === 'shop' ? 'Shop' : 'Collector'}</span>
                      </span>
                      <span className="faint">{timeAgo(offer.createdAt)}</span>
                    </div>
                    <p className="muted" style={{ margin: 0 }}>{offer.message}</p>
                    {offer.priceMinor !== null && (
                      <dl className="kv">
                        <dt>{Object.values(data.yoursBy).some((mine) => mine?.id === offer.id) ? 'Your price' : 'Their price'}</dt>
                        <dd>{formatMoney(offer.priceMinor, card.currency)}</dd>
                      </dl>
                    )}
                    {/* An answer with nothing attached is the one that matters
                        here: most of what is wanted has not been bought yet. */}
                    {offer.listing && !data.mine && (
                      <a className="btn btn--quiet btn--sm" style={{ justifySelf: 'start' }}
                        href={`/listing/${offer.listing.id}`}>
                        {offer.listing.title} · {formatMoney(offer.listing.priceMinor, offer.listing.currency)}
                      </a>
                    )}
                    {/* The asker's way forward: buy what is listed, or talk it
                        through - a private deal at their price is made in the chat. */}
                    {data.mine && (
                      <div className="row" style={{ flexWrap: 'wrap' }}>
                        {offer.listing && (
                          <Link className="btn btn--sm" to={`/listing/${offer.listing.id}`}>
                            🛒 View and buy · {formatMoney(offer.listing.priceMinor, offer.listing.currency)}
                          </Link>
                        )}
                        {offer.seller.handle && (
                          <Link className="btn btn--quiet btn--sm"
                            to={`/messages/${encodeURIComponent(offer.seller.handle)}${offer.listing ? `?about=${encodeURIComponent(offer.listing.id)}` : ''}`}>
                            💬 Message {offer.seller.name}
                          </Link>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          {data.mine ? (
            card.status === 'open' && (
              <button className="btn btn--quiet" style={{ justifySelf: 'start' }}
                disabled={busy} onClick={() => void close()}>
                {busy ? 'Closing…' : 'I have found it — close this'}
              </button>
            )
          ) : user ? (
            <section className="detail__section">
              <div className="isoanswer__as">
                <VoicePicker size={34} />
                <span>
                  <strong>{data.yoursBy?.[as] ? 'Your answer' : 'Answer'} as {voice.name}</strong>
                  <span className="faint">Tap the photo to answer as {voice.storeId ? 'yourself' : 'your shop'}.</span>
                </span>
              </div>
              {offering && (
                <div className="itemchip">
                  <Icon name="tag" size={12} /> With your item: {offering.title}
                  <button type="button" className="iconbtn" aria-label="Do not attach it" onClick={() => setOffering(null)}>
                    <Icon name="close" size={12} />
                  </button>
                </div>
              )}
              <label className="field">
                <span>What you have, or what you can get</span>
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
                  placeholder="I can add this to the October Guangzhou run — about three weeks." />
              </label>
              <label className="field">
                <span>Your price</span>
                <input value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ''))}
                  inputMode="decimal" placeholder="Optional" />
              </label>
              {error && <ErrorNotice message={error} />}
              <button className="btn" style={{ justifySelf: 'start' }}
                disabled={busy || message.trim().length < 4} onClick={() => void answer()}>
                {busy ? 'Sending…' : data.yoursBy?.[as] ? 'Update your offer' : 'Offer to sell'}
              </button>
            </section>
          ) : (
            <p className="faint">Sign in to answer this.</p>
          )}
        </>
      )}
    </Modal>
  );
}
