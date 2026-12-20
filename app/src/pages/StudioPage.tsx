import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PIECE_SHELVES, PIECE_STATE_LABELS, fromPriceMinor, type PublicPiece } from '@shared/service-work';
import { ApiRequestError, api, type StorePageView } from '../api';
import { useSession } from '../session';
import { BackLink } from '../components/ScrollManager';
import { ErrorNotice, Icon } from '../components/ui';
import { Spinner } from '../components/Spinner';
import { formatMoney, timeAgo } from '../format';
import { ProBadge, CreditChip } from '../components/Billing';
import { ArtCanvas, StatusPill, StoreMark, accentStyle, artAspect } from '../components/StoreKit';
import { StandingChips, Stars, StoreChannel } from '../components/ServiceWorkKit';
import '../styles/StudioPage.css';

/**
 * An artist's studio, on one page.
 *
 * It reads like a gallery: the work first, sorted into what can be bought
 * today, what the artist makes to order, and what is only there to be seen.
 * Custom commissions are the heart of it - they start as a chat, the artist
 * sends a payment link into that chat, and from the payment on it is tracked
 * to the door exactly as a forwarder's parcel is. No tabs: everything a buyer
 * needs is one scroll away, with a strip of anchors to jump between shelves.
 */
export function StudioPage({ data, following, followers, onFollow, error }: {
  data: StorePageView;
  following: boolean;
  followers: number;
  onFollow: () => void;
  error: string | null;
}) {
  const { store, stats } = data;
  const { user } = useSession();
  const isTeam = (data.viewer?.rights.length ?? 0) > 0;
  const [viewing, setViewing] = useState<PublicPiece | null>(null);
  const shelves = useMemo(() => PIECE_SHELVES.map((shelf) => ({
    ...shelf,
    pieces: store.portfolio.filter((piece) => (shelf.states as readonly string[]).includes(piece.state)),
  })), [store.portfolio]);
  const hero = useMemo(() => {
    const order = ['ready', 'on_request', 'reserved', 'sold', 'unavailable'];
    return [...store.portfolio].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)).slice(0, 3);
  }, [store.portfolio]);
  const readyCount = shelves[0]!.pieces.filter((piece) => piece.state === 'ready').length;

  // A link straight to a section (#channel, #commission) scrolls there once the page has drawn.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: 'start' }));
  }, []);

  const chatHandle = store.chatHandle ?? store.handle;
  const chatTo = (say: string) => chatHandle
    ? `/messages/${encodeURIComponent(chatHandle)}?commission=1&say=${encodeURIComponent(say)}`
    : null;
  const commissionHref = user ? chatTo(`Hi ${store.name}! I'd love to commission a piece. Here's my idea: `) : '/';

  const jumps = [
    ...shelves.filter((shelf) => shelf.pieces.length > 0).map((shelf) => ({ id: shelf.id, label: shelf.title, count: shelf.pieces.length })),
    { id: 'commission', label: 'Commission', count: 0 },
    ...(store.offerings.length > 0 ? [{ id: 'services', label: 'Services', count: store.offerings.length }] : []),
    { id: 'reviews', label: 'Reviews', count: stats.standing.reviews },
    { id: 'channel', label: 'Channel', count: 0 },
  ];

  return (
    <main className="page atl-page" style={accentStyle(store.accent)}>
      <CreditChip storeId={`artist:${store.ownerId}`} />
      <BackLink to="/services/artist">{store.name}</BackLink>

      <header className="atl-hero">
        <div className="atl-hero__glow" aria-hidden="true" />
        <div className="atl-hero__text">
          <span className="atl-kicker">
            <StoreMark name={store.name} logoUrl={store.logoUrl} accent={store.accent} size={30} />
            Artist studio{store.city ? ` · ${[store.city, store.country].filter(Boolean).join(', ')}` : ''}
          </span>
          <h1>{store.name}{store.pro && <ProBadge size="md" />}</h1>
          {store.tagline && <p className="atl-hero__tag">{store.tagline}</p>}
          <div className="atl-hero__chips">
            <StandingChips standing={stats.standing} followers={followers} />
            {store.registered && <span className="sp-chip sp-chip--ok"><Icon name="check" size={12} /> Registered</span>}
            {store.since && <span className="sp-chip">Since {store.since}</span>}
            {store.status && store.status !== 'approved' && <StatusPill status={store.status} />}
          </div>
          <div className="atl-hero__cta">
            {isTeam ? (
              <Link to={`/services/store/artist/${store.ownerId}`} className="btn atl-btn"><Icon name="grip" size={14} /> Open dashboard</Link>
            ) : commissionHref ? (
              <Link to={commissionHref} className="btn atl-btn"><Icon name="message" size={15} /> Commission a piece</Link>
            ) : null}
            {readyCount > 0 && <a href="#ready" className="btn btn--ghost">Shop {readyCount} ready {readyCount === 1 ? 'piece' : 'pieces'}</a>}
            {user && !isTeam && (
              <button type="button" className={`btn btn--ghost${following ? ' is-on' : ''}`} onClick={onFollow} aria-pressed={following}>
                {following ? <><Icon name="check" size={14} /> Following</> : <><Icon name="plus" size={14} /> Follow</>}
              </button>
            )}
          </div>
          {!store.acceptingWork && <p className="atl-hero__closed">The commission queue is full right now — ready pieces can still be bought.</p>}
        </div>
        {hero.length > 0 && (
          <div className={`atl-salon atl-salon--${hero.length}`} aria-hidden="true">
            {hero.map((piece, index) => (
              <button key={piece.id} type="button" tabIndex={-1} className={`atl-salon__frame atl-salon__frame--${index}`} onClick={() => setViewing(piece)}>
                <ArtImage piece={piece} />
              </button>
            ))}
          </div>
        )}
      </header>

      <nav className="atl-jump" aria-label="On this page">
        {jumps.map((jump) => (
          <a key={jump.id} href={`#${jump.id}`}>{jump.label}{jump.count ? <span>{jump.count}</span> : null}</a>
        ))}
      </nav>
      {error && <ErrorNotice message={error} />}

      {shelves[0]!.pieces.length > 0 && <Shelf shelf={shelves[0]!} onOpen={setViewing} />}

      <section id="commission" className="atl-commission">
        <div className="atl-commission__lead">
          <span className="atl-eyebrow">Custom commissions</span>
          <h2>Your idea, made by hand.</h2>
          <p>Tell {store.name} what you have in mind — a repaint, a sculpt, a piece from scratch. You agree the details in chat; the artist sends a payment link right there, and you follow it from studio to doorstep.</p>
          <div className="atl-commission__cta">
            {isTeam ? (
              <Link to={`/services/store/artist/${store.ownerId}?tab=requests`} className="btn atl-btn">See your commissions</Link>
            ) : store.acceptingWork && commissionHref ? (
              <Link to={commissionHref} className="btn atl-btn"><Icon name="message" size={15} /> Start a commission chat</Link>
            ) : (
              <span className="badge badge--warn">Queue full — not taking new commissions</span>
            )}
            <span className="faint">{stats.commissions > 0 ? `${stats.commissions} finished here` : 'Every step tracked'} · rated by real buyers only</span>
          </div>
        </div>
        <ol className="atl-steps">
          <li><span className="atl-steps__n">1</span><b>Chat about your idea</b><span>Share reference photos, size, finish and budget. Ask anything.</span></li>
          <li><span className="atl-steps__n">2</span><b>Pay from the chat</b><span>The artist sends a payment link with the price and time. Pay them direct and attach the screenshot.</span></li>
          <li><span className="atl-steps__n">3</span><b>Watch it come to life</b><span>Paid → being made → dispatched with a tracking number.</span></li>
          <li><span className="atl-steps__n">4</span><b>It’s yours</b><span>Tap “I received it” — or “Not received yet” to keep it open. Then rate the studio.</span></li>
        </ol>
      </section>

      {shelves.slice(1).filter((shelf) => shelf.pieces.length > 0).map((shelf) => <Shelf key={shelf.id} shelf={shelf} onOpen={setViewing} />)}

      <div className="atl-lower">
        <div className="stack">
          {store.offerings.length > 0 && (
            <section id="services" className="atl-sec">
              <div className="atl-sechead"><h2>Services</h2><span className="faint">Send in your own piece to be worked on.</span></div>
              <div className="sp-rows">
                {store.offerings.map((offering) => {
                  const from = fromPriceMinor(offering.priceFromMinor, offering.products);
                  return (
                    <Link key={offering.id} to={`/services/artist/${store.slug}/service/${offering.id}`} className="sp-row">
                      <span className="sp-row__body">
                        <b>{offering.name}</b>
                        <span className="faint">{offering.turnaroundDays ? `About ${offering.turnaroundDays} days` : offering.description}</span>
                      </span>
                      {from > 0 && <span className="sp-row__price">from <b>{formatMoney(from)}</b></span>}
                      <Icon name="right" size={14} />
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section id="reviews" className="atl-sec">
            <div className="atl-sechead">
              <h2>Reviews</h2>
              {stats.standing.rating !== null && (
                <span className="sp-rating"><Stars value={stats.standing.rating} size={16} /> <b>{stats.standing.rating.toFixed(1)}</b> <span className="faint">from {stats.standing.reviews}</span></span>
              )}
            </div>
            {stats.reviews.length === 0 ? (
              <p className="faint">No reviews yet. Every finished piece can be rated by the person who bought it.</p>
            ) : (
              <div className="atl-reviews">
                {stats.reviews.slice(0, 6).map((review, index) => (
                  <article key={`${review.at}-${index}`} className="sp-review">
                    <span className="sp-review__head"><Stars value={review.stars} size={13} /> <b>{review.by}</b>
                      {review.subject && <span className="faint">· {review.subject}</span>}<span className="faint">· {timeAgo(review.at)}</span></span>
                    {review.text && <p>{review.text}</p>}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section id="channel" className="atl-sec">
            <div className="atl-sechead"><h2>Channel</h2><span className="faint">Studio updates, and questions from anyone.</span></div>
            <StoreChannel kind="artist" ownerId={store.ownerId} storeName={store.name}
              accentLogo={<StoreMark name={store.name} logoUrl={store.logoUrl} accent={store.accent} size={22} />} />
          </section>
        </div>

        <aside className="atl-about">
          <h3>About the studio</h3>
          <p>{store.about}</p>
          {store.specialties.length > 0 && <div className="sp-tags">{store.specialties.map((tag) => <span key={tag} className="sp-chip">{tag}</span>)}</div>}
          {store.links.length > 0 && (
            <div className="atl-about__links">
              {store.links.map((link) => (
                <a key={link.url} href={link.url} target="_blank" rel="noreferrer"><Icon name="external" size={13} /> {link.label}</a>
              ))}
            </div>
          )}
          {chatHandle && !isTeam && user && (
            <Link to={`/messages/${encodeURIComponent(chatHandle)}`} className="btn btn--ghost btn--sm"><Icon name="message" size={14} /> Message the studio</Link>
          )}
        </aside>
      </div>

      {viewing && (
        <PieceView piece={viewing} store={store} isTeam={isTeam} signedIn={Boolean(user)}
          chatHref={(say) => chatTo(say)} onClose={() => setViewing(null)} />
      )}
    </main>
  );
}

type Shelf = (typeof PIECE_SHELVES)[number] & { pieces: PublicPiece[] };

function Shelf({ shelf, onOpen }: { shelf: Shelf; onOpen: (piece: PublicPiece) => void }) {
  return (
    <section id={shelf.id} className={`atl-shelf atl-shelf--${shelf.id}`}>
      <div className="atl-shelf__head">
        <h2>{shelf.title} <span className="atl-shelf__count">{shelf.pieces.length}</span></h2>
        <p>{shelf.line}</p>
      </div>
      <div className="atl-wall">
        {shelf.pieces.map((piece, index) => (
          <button key={piece.id} type="button" className={`atl-piece atl-piece--${piece.state}`} onClick={() => onOpen(piece)}
            style={{ '--i': index } as CSSProperties}>
            <span className="atl-piece__frame">
              <ArtImage piece={piece} />
              <span className="atl-piece__state">{PIECE_STATE_LABELS[piece.state]}</span>
              {piece.state === 'ready' && piece.priceMinor ? <span className="atl-piece__price">{formatMoney(piece.priceMinor)}</span> : null}
              {piece.state === 'on_request' && piece.priceMinor ? <span className="atl-piece__price"><small>from</small> {formatMoney(piece.priceMinor)}</span> : null}
              <span className="atl-piece__hover" aria-hidden="true"><Icon name="right" size={16} /></span>
            </span>
            <span className="atl-piece__label">
              <b>{piece.title || piece.caption}</b>
              {(piece.medium || piece.size) && <span>{[piece.medium, piece.size].filter(Boolean).join(' · ')}</span>}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The piece's picture, at its own shape: a photo, or a demo canvas. */
function ArtImage({ piece, large = false }: { piece: Pick<PublicPiece, 'url' | 'title' | 'caption'>; large?: boolean }) {
  const label = piece.title || piece.caption || 'Artwork';
  if (piece.url.startsWith('seed:')) {
    return (
      <span className="atl-img" role="img" aria-label={label} style={{ aspectRatio: String(artAspect(piece.url)) }}>
        <ArtCanvas seed={piece.url} />
      </span>
    );
  }
  return <img className={`atl-img${large ? ' atl-img--large' : ''}`} src={piece.url} alt={label} loading="lazy" decoding="async" />;
}

/**
 * One piece, large, with what can be done about it: buy it now, ask for one
 * like it, or commission something in its spirit.
 */
function PieceView({ piece, store, isTeam, signedIn, chatHref, onClose }: {
  piece: PublicPiece;
  store: StorePageView['store'];
  isTeam: boolean;
  signedIn: boolean;
  chatHref: (say: string) => string | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const pictures = [piece.url, ...(piece.photos ?? [])];
  const title = piece.title || piece.caption || 'Artwork';

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', close); document.body.style.overflow = before; };
  }, [onClose]);

  async function buy() {
    if (!signedIn) { navigate('/'); return; }
    setBusy(true);
    setError(null);
    try {
      const view = await api.buyPiece(store.ownerId, piece.id, {});
      navigate(view.link);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not go through.');
      setBusy(false);
    }
  }

  const ask = chatHref(piece.state === 'on_request'
    ? `Hi! I'd love one like "${title}". `
    : `Hi! I love "${title}" — could you make something in that spirit for me? `);

  return (
    <div className="atl-view" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="atl-view__scrim" aria-label="Close" onClick={onClose} />
      <div className="atl-view__panel">
        <button type="button" className="atl-view__close" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        <div className="atl-view__art">
          <span className="atl-view__stage" key={pictures[shown]}>
            <ArtImage piece={{ ...piece, url: pictures[shown]! }} large />
          </span>
          {pictures.length > 1 && (
            <span className="atl-view__thumbs">
              {pictures.map((url, index) => (
                <button key={url} type="button" className={index === shown ? 'is-on' : ''} onClick={() => setShown(index)} aria-label={`Picture ${index + 1}`}>
                  <ArtImage piece={{ ...piece, url }} />
                </button>
              ))}
            </span>
          )}
        </div>
        <div className="atl-view__info">
          <span className={`atl-view__state atl-view__state--${piece.state}`}>{PIECE_STATE_LABELS[piece.state]}</span>
          <h2>{title}</h2>
          <span className="atl-view__by">by {store.name}</span>
          {piece.caption && piece.caption !== title && <p>{piece.caption}</p>}
          <dl className="atl-view__facts">
            {piece.medium && <div><dt>Medium</dt><dd>{piece.medium}</dd></div>}
            {piece.size && <div><dt>Size</dt><dd>{piece.size}</dd></div>}
          </dl>

          {piece.state === 'ready' && (
            <div className="atl-view__buy">
              <span className="atl-view__price">{formatMoney(piece.priceMinor ?? 0)}</span>
              {isTeam ? <p className="faint">This is your own piece.</p> : (
                <button type="button" className="btn atl-btn" disabled={busy} onClick={() => void buy()}>
                  {busy ? <><Spinner size={14} /> Reserving…</> : signedIn ? 'Buy now' : 'Sign in to buy'}
                </button>
              )}
              <ul className="atl-view__promise">
                <li><Icon name="lock" size={13} /> Held for you while you pay — nobody else can buy it</li>
                <li><Icon name="check" size={13} /> Pay the artist direct, with a screenshot as proof</li>
                <li><Icon name="truck" size={13} /> Dispatched with tracking; closes when you say you have it</li>
              </ul>
            </div>
          )}
          {piece.state === 'reserved' && <p className="atl-view__note">Someone is paying for this one right now. If it falls through, it comes back here.</p>}
          {piece.state === 'on_request' && (
            <div className="atl-view__buy">
              {piece.priceMinor ? <span className="atl-view__price"><small>from</small> {formatMoney(piece.priceMinor)}</span> : null}
              <p className="faint">Made to order. Tell the artist what you want changed — size, colours, character — and they send a payment link in the chat.</p>
              {!isTeam && (signedIn && ask
                ? <Link to={ask} className="btn atl-btn"><Icon name="message" size={15} /> Ask for one like this</Link>
                : <Link to="/" className="btn atl-btn">Sign in to ask</Link>)}
            </div>
          )}
          {(piece.state === 'sold' || piece.state === 'unavailable') && (
            <div className="atl-view__buy">
              <p className="faint">{piece.state === 'sold' ? 'This piece has found its home.' : 'From the artist’s own collection — not for sale.'} Want something like it?</p>
              {!isTeam && (signedIn && ask
                ? <Link to={ask} className="btn btn--ghost"><Icon name="message" size={15} /> Commission something similar</Link>
                : <Link to="/" className="btn btn--ghost">Sign in to commission</Link>)}
            </div>
          )}
          {error && <ErrorNotice message={error} />}
        </div>
      </div>
    </div>
  );
}
