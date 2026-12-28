import { HAS_KEYBOARD } from '../keyboard';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { StepState } from '@shared/routes';
import { brandHueFor, initialsOf } from '../format';
import { itemArt } from '../itemArt';

/*
 * Icons live in their own file now, and this re-export is what keeps every
 * existing `import { Icon } from '../components/ui'` working while the set
 * grew from five glyphs to thirty-odd. One family, one stroke, one place.
 */
export { Icon } from './Icon';
import { Icon } from './Icon';
import { BackLink } from './ScrollManager';
import { ManagerMark } from './ManagerBadge';
export type { IconName } from './Icon';

/**
 * Stand-in for an item's photo: the kind of thing it is, standing on a stage
 * lit in its category's colour (see itemArt.ts), or a plain box when nothing
 * says what it is. Always drawn as a stand-in and never as the item itself.
 */
export function ItemArt({ seed, title, category, note }: {
  seed: string; title: string; category?: string | null;
  /** Said under the picture where it is shown large enough to be taken for the item. */
  note?: string;
}) {
  const { hue, picture } = itemArt(seed, title, category);
  return (
    <span className="itemart" style={{ ['--art' as string]: `var(--${hue})` } as CSSProperties}>
      {picture
        ? <span className="itemart__pic" style={{ backgroundImage: `url("${picture}")` }} aria-hidden="true" />
        : <span className="itemart__box" aria-hidden="true"><Icon name="box" size={24} /></span>}
      {note && <span className="itemart__note">{note}</span>}
    </span>
  );
}

/**
 * The picture on a listing, or a stand-in for one.
 *
 * Every screen that shows an item goes through here, which is why the photo
 * belongs here too: one place decides what an item looks like, so an item with
 * a photo has it everywhere and one without gets the same stand-in everywhere
 * rather than a broken image or a hole.
 */
export function Thumb({ seed, label, category, note, photo, className = 'thumb', priority = false, children }: {
  seed: string;
  label: string;
  /** What the item is, when the caller knows: picks the stand-in's picture. */
  category?: string | null;
  /** See ItemArt. */
  note?: string;
  /** The listing's leading photo, when it has one. Its small copy is drawn when there is one. */
  photo?: { url?: string; thumbUrl?: string } | null;
  className?: string;
  /**
   * One of the first pictures on the screen: fetched at once and ahead of the
   * rest. Lazy loading waits for layout before it asks, which is right for a
   * card further down and only slows the ones already in view.
   */
  priority?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={className}>
      {photo?.url ? <img className="thumb__img" src={photo.thumbUrl ?? photo.url} alt={label}
        loading={priority ? 'eager' : 'lazy'} decoding="async" {...(priority ? FIRST_IN_LINE : {})} />
        : <ItemArt seed={seed} title={label} category={category} note={note} />}
      {children}
    </div>
  );
}

/**
 * Asks the browser to fetch this image ahead of others. Written in lowercase
 * because React 18 passes the attribute through only under its HTML name.
 */
export const FIRST_IN_LINE = { fetchpriority: 'high' } as Record<string, string>;

/** The photo a listing leads with: the primary one, or simply the first. */
export function leadPhoto<P extends { url?: string; thumbUrl?: string; isPrimary?: boolean }>(listing: { photos?: P[] }): P | null {
  const photos = listing.photos ?? [];
  return photos.find((photo) => photo.isPrimary) ?? photos[0] ?? null;
}

/**
 * Somebody's mark.
 *
 * One of the six brand hues rather than an arbitrary one, so a conversation
 * list reads as Figmark's colours and not as a bag of random circles. Stable
 * per name, so a person is the same colour everywhere they appear.
 */
export function Avatar({ name, size = 38 }: { name: string; size?: number }) {
  return (
    <div
      className={`avatar avatar--${brandHueFor(name)}`}
      style={{ width: size, height: size, fontSize: size < 32 ? 11 : 13 }}
    >
      {initialsOf(name)}
    </div>
  );
}

/** Seller trust, shown identically wherever a seller appears. */
export function TrustBadge({ score, tier }: { score: number; tier?: string }) {
  const tone = score >= 80 ? 'ok' : score >= 50 ? 'warn' : 'danger';
  return (
    <span className={`badge badge--${tone}`} title={`Trust score ${score} of 100`}>
      <Icon name="star" size={11} /> {score}
      {tier === 'pro' && ' · Business'}
    </span>
  );
}

/**
 * Nothing here yet.
 *
 * Takes a node rather than a character, so callers can hand it a drawn icon.
 * The default is the six-point spark the "everything" tile uses, which is the
 * nearest thing this app has to a shrug.
 */
export function EmptyState({ icon, title, children, actions }: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  /** Buttons out of the dead end, under the explanation. */
  actions?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty__icon">{icon ?? <Icon name="spark" size={26} />}</div>
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {actions && <div className="empty__actions">{actions}</div>}
    </div>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return <p className="notice notice--error">{message}</p>;
}

/**
 * Part of a page that could not load, and a way to ask for it again. Never
 * "nothing here": a list that did not arrive is not an empty one.
 */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="notice notice--error row" role="alert" style={{ justifyContent: 'space-between', gap: 10 }}>
      <span>Could not load {what}.</span>
      <button type="button" className="btn btn--quiet btn--sm" onClick={onRetry}>Try again</button>
    </div>
  );
}

/**
 * A whole page that could not load: what went wrong, and two ways on.
 *
 * Used to be the message alone, a dead end short of reloading by hand. Trying
 * again reloads the page, which starts every read it makes afresh; back goes
 * where you came from, as every back does.
 */
export function PageError({ message, title = 'This page did not load' }: { message: string; title?: string }) {
  return (
    <main className="page pageerror">
      <BackLink to="/">Back</BackLink>
      <EmptyState icon={<Icon name="close" size={26} />} title={title}>{message}</EmptyState>
      <div className="pageerror__acts">
        <button type="button" className="btn" onClick={() => window.location.reload()}>Try again</button>
      </div>
    </main>
  );
}

/**
 * A whole page whose subject is not there: the server answered, and the answer
 * was "no such thing". Not an error to retry - trying again asks the same
 * question and gets the same answer - so it offers ways on instead: back,
 * the catalogue, Discover. Looks like NotFoundPage, which is the same dead
 * end reached by an address the app has no screen for.
 */
export function PageMissing({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="page pageerror">
      <BackLink to="/">Back</BackLink>
      <EmptyState icon={<Icon name="search" size={26} />} title={title}>{children}</EmptyState>
      <div className="notfound__go">
        <Link to="/" className="btn">Go to the catalogue</Link>
        <Link to="/discover" className="btn btn--ghost">Discover</Link>
      </div>
    </main>
  );
}

export type { StepState };

/** Something that went wrong, with a real button to put it away. */
export function ErrorNote({ children, onClose, className = 'notice notice--error' }: { children: ReactNode; onClose: () => void; className?: string }) {
  return (
    <p className={`${className} errnote`} role="alert">
      <span>{children}</span>
      <button type="button" className="errnote__x" aria-label="Dismiss" onClick={onClose}><Icon name="close" size={14} /></button>
    </p>
  );
}

/**
 * How one step of a journey reads, drawn the same way everywhere a journey is
 * shown - a route's own ladder, the plain line a direct-ship order gets,
 * anywhere else one is added later. A tick once it is behind you, a small
 * spinner while it is the one under way, nothing yet for what has not been
 * reached: one vocabulary, whatever shape the route behind it actually has.
 */
export function StepMark({ state, size = 11 }: { state: StepState; size?: number }) {
  if (state === 'done') return <Icon name="check" size={size} className="stepmark stepmark--done" />;
  if (state === 'current') return <span className="stepmark stepmark--current" aria-hidden="true" />;
  return null;
}

/**
 * The gap between two steps, while whatever is in it is actually moving: a
 * small wave rather than a spinner, so "in transit" reads differently from
 * "working on it" does elsewhere in the app - this one specifically means
 * something is travelling, not that a request is pending.
 */
export function WaveLoader() {
  return (
    <span className="waveloader" aria-hidden="true">
      <span /><span /><span />
    </span>
  );
}

/**
 * A single number under a word. The unit both the lot cards and packing use.
 *
 * Give it an `onClick` and it becomes the door to the rows behind the number:
 * a count is a question ("which three?") and the tile is where the finger
 * already is. Without one it stays a plain div rather than a button that goes
 * nowhere.
 */
export function Tile({ value, label, tone, onClick, open }: {
  value: string;
  label: string;
  tone?: 'blue' | 'green';
  onClick?: () => void;
  /** Whether the rows behind this number are showing. */
  open?: boolean;
}) {
  const className =
    `tile${tone ? ` tile--${tone}` : ''}${onClick ? ' tile--tap' : ''}${open ? ' is-open' : ''}`;
  const body = (
    <>
      <div className="tile__value">{value}</div>
      <div className="tile__label">{label}</div>
    </>
  );

  return onClick ? (
    <button type="button" className={className} onClick={onClick} aria-expanded={open ?? false}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

/**
 * A modal dialog.
 *
 * Escape closes it and so does the backdrop, because the way out of a dialog
 * should be the thing people reach for without thinking. Used for choices worth
 * interrupting the page for — turning an order down is one.
 */
/** Dialogs open now, the newest last. */
const openDialogs: object[] = [];

/**
 * What every dialog owes the keyboard: Escape closes it, Tab stays inside it,
 * focus moves into it on opening and goes back to whatever opened it on
 * closing, and the page behind does not scroll under it.
 */
export function useDialog(ref: { current: HTMLElement | null }, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    // Only the dialog on top hears the keyboard: Escape on a confirmation
    // asked over a dialog closes the confirmation, not both.
    const self = {};
    openDialogs.push(self);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = ref.current;
    const focusable = () => [...(box?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [])].filter((element) => element.offsetParent !== null || element === document.activeElement);
    // The first field if there is one, else the dialog itself - never the close button by default.
    // On a touch screen focusing a field opens the on-screen keyboard over the
    // dialog before anyone asked to type (tapping Share raised the keyboard for
    // its optional "say something" box), so there the dialog itself takes focus.
    // A field that must be typed into straight away says so with autoFocus.
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const first = (touch ? null : focusable().find((element) => element.matches('input, select, textarea'))) ?? box;
    if (first && !box?.contains(document.activeElement)) first.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== self) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab' || !box) return;
      const items = focusable();
      if (items.length === 0) { event.preventDefault(); return; }
      const [head, tail] = [items[0]!, items[items.length - 1]!];
      if (event.shiftKey && (document.activeElement === head || document.activeElement === box)) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault();
        head.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      openDialogs.splice(openDialogs.indexOf(self), 1);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [ref]);
}

export function Modal({ title, onClose, children, layout = 'box', badge, onShare, bare = false }: {
  title: string;
  /** Panel only: no header bar - the content starts at the top, with a round close button over its corner. */
  bare?: boolean;
  /** Shown beside the title, like a Pro badge. */
  badge?: ReactNode;
  onClose: () => void;
  /** A share button just before the close button: badges and honours. */
  onShare?: () => void;
  children: ReactNode;
  /** `box`, the default: a card. `panel`: a header bar over a scrolling body, which becomes a sheet on a phone. */
  layout?: 'box' | 'panel';
}) {
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  const shareButton = onShare && (
    <button type="button" className="btn btn--quiet btn--sm" onClick={onShare} aria-label="Share">
      <Icon name="share" size={14} />
    </button>
  );

  // Rendered at the top of the document rather than where it was written.
  //
  // A dialog has to sit above everything, and `position: fixed` cannot do that
  // from inside a stacking context - which `.tab-view` creates, because it is
  // animated. So the modal was fixed to its tab rather than to the window, and
  // the header and tab bar drew over the top of it however high its z-index
  // went. A portal is the fix that keeps working when somebody animates
  // something else later.
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}
      onClick={(event) => event.target === event.currentTarget && onClose()}>
      {layout === 'panel' ? (
        <div className={`modal__panel${bare ? ' modal__panel--bare' : ''}`} ref={box} tabIndex={-1}>
          {bare ? (
            <button type="button" className="modal__floatclose" onClick={onClose} aria-label="Close">
              <Icon name="close" size={16} />
            </button>
          ) : (
          <div className="modal__head">
            <h2 className={badge ? 'modal__badged' : undefined}>{title}{badge}</h2>
            <span className="modal__actions">
              {shareButton}
              <button type="button" className="btn btn--quiet btn--sm" onClick={onClose} aria-label="Close">
                <Icon name="close" size={14} />
              </button>
            </span>
          </div>
          )}
          <div className="modal__body">{children}</div>
        </div>
      ) : (
        <div className="modal__box" ref={box} tabIndex={-1}>
          <div className="row row--between" style={{ marginBottom: 10 }}>
            <h2 className="modal__title" style={{ margin: 0 }}>{title}</h2>
            <span className="modal__actions">
              {shareButton}
              <button type="button" className="btn btn--quiet btn--sm" onClick={onClose} aria-label="Close">
                <Icon name="close" size={14} />
              </button>
            </span>
          </div>
          {children}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** What a confirmation asks, and what its two buttons say. */
export interface ConfirmAsk {
  title: string;
  body?: ReactNode;
  /** A warning above the question - money still owed, say. */
  alert?: ReactNode;
  /** The button that does it. */
  action: string;
  /** Red, for something that cannot be undone. */
  danger?: boolean;
}

/**
 * "Are you sure?", drawn by the app rather than the browser.
 *
 * `window.confirm` on a phone is the browser's own box - the site's address
 * across the top, buttons in the system's words, nothing of the app around
 * it. This is the same question in the app's own dialog. `confirm(...)`
 * resolves true for the action, false for cancel, Escape or a tap outside;
 * render `dialog` anywhere in the component.
 */
export function useConfirm() {
  const [asking, setAsking] = useState<ConfirmAsk | null>(null);
  const settle = useRef<((yes: boolean) => void) | null>(null);

  const confirm = useCallback((ask: ConfirmAsk) => new Promise<boolean>((resolve) => {
    settle.current?.(false);
    settle.current = resolve;
    setAsking(ask);
  }), []);

  const answer = useCallback((yes: boolean) => {
    settle.current?.(yes);
    settle.current = null;
    setAsking(null);
  }, []);

  // Leaving with the question open answers it "no", so nothing waits forever.
  useEffect(() => () => settle.current?.(false), []);

  const dialog = asking ? (
    <Modal title={asking.title} onClose={() => answer(false)}>
      <div className="confirm">
        {asking.alert}
        {asking.body && <p className="confirm__body">{asking.body}</p>}
        <div className="confirm__actions">
          <button type="button" className="btn btn--ghost" onClick={() => answer(false)}>Cancel</button>
          <button type="button" className={`btn${asking.danger ? ' btn--danger' : ''}`} autoFocus={HAS_KEYBOARD}
            onClick={() => answer(true)}>
            {asking.action}
          </button>
        </div>
      </div>
    </Modal>
  ) : null;

  return { confirm, dialog };
}

/**
 * Somebody's name, as a link to their page.
 *
 * Every reference to a person or a shop is an address, and the one place that
 * decides what happens when there is no address to give. Accounts that predate
 * handles have none, and catalog fixtures were never sign-in accounts at all —
 * those render as plain text rather than as a link to a 404.
 *
 * Which page it opens is decided by whoever built the reference, not here: a
 * seller's name carries the shop's handle, a buyer's carries the person's.
 */
type Tag = { level: number; title: string; shop?: boolean };

export function PersonLink({ party, className, children, bare, levelFrom = 0, after, shopMark = true }: {
  party: { name: string; handle: string | null; level?: Tag; id?: string | null; href?: string } | null | undefined;
  className?: string;
  children?: ReactNode;
  /** Leave the level tagline off, where the name sits inside something that already shows it. */
  bare?: boolean;
  /**
   * The lowest level worth a tagline here. Below it a person shows no level,
   * and a shop only its Shop mark - in a busy feed "Lv 1 Newcomer" on every
   * other post is noise, not news.
   */
  levelFrom?: number;
  /** Sits on the name's own line, after it - such as a Follow button - never on the tagline under it. */
  after?: ReactNode;
  /** Leave the "Shop" mark off, where it is plain the name is a shop's. */
  shopMark?: boolean;
}) {
  if (!party) return null;
  const label = children ?? party.name;
  const name = party.href
    ? <Link to={party.href} className={className ? `${className} personlink` : 'personlink'}>{label}</Link>
    : party.handle
    ? <Link to={`/${party.handle}`} className={className ? `${className} personlink` : 'personlink'}>{label}</Link>
    : <span className={className}>{label}</span>;
  // A community manager's shield goes wherever their name does - a person's
  // name, never their shop's: a shop is not a community manager.
  const mark = party.level?.shop ? null : <ManagerMark id={party.id} handle={party.handle} />;
  if (bare || !party.level) return after ? <span className="pname__line">{name}{mark}{after}</span> : <>{name}{mark}</>;
  if (party.level.level < levelFrom) {
    return party.level.shop && shopMark
      ? <span className="pname"><span className="pname__line">{name}{after}</span><span className="lvtag"><span className="lvtag__shop">Shop</span></span></span>
      : <span className="pname__line">{name}{mark}{after}</span>;
  }
  // The level reads as a tagline under the name.
  return <span className="pname"><span className="pname__line">{name}{mark}{after}</span><LevelChip tag={shopMark ? party.level : { ...party.level, shop: false }} /></span>;
}

/**
 * A level as a tagline: "LV 5 · Collector", the same for buyers and shops,
 * with a Shop mark on a shop. `inline` sits it beside a name on one line.
 */
export function LevelChip({ tag, inline = false }: { tag: Tag | null | undefined; inline?: boolean }) {
  if (!tag) return null;
  return (
    <span className={`lvtag lvtag--l${levelRung(tag.level)}${inline ? ' lvtag--inline' : ''}`} title={`Level ${tag.level} · ${tag.title}`}>
      <span className="lvtag__lv">Lv {tag.level}</span>
      <span className="lvtag__title">{tag.title}</span>
      {tag.shop && <span className="lvtag__shop">Shop</span>}
    </span>
  );
}

/** Which colour a level wears: its own up to ten, then one per titled band. */
function levelRung(level: number): number {
  if (level >= 50) return 50;
  if (level >= 30) return 30;
  if (level >= 20) return 20;
  if (level >= 15) return 15;
  return Math.min(Math.max(Math.floor(level), 1), 10);
}
