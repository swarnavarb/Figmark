import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { reducedMotion } from '../motion';
import { Icon } from './Icon';
import type { PhotoPost, PhotoPoster } from './PhotoSales';
import { onDemand } from '../onDemand';

// Where to buy what is in the photo: only fetched once a photo is opened.
const PhotoSales = onDemand(() => import('./PhotoSales').then((module) => module.PhotoSales), 'quiet');

/** A photo filling the screen, with the rest a swipe or an arrow key away. */
export function Lightbox({ photos, start, onClose, title, caption, about, by, poster, post, origin, royal, listingId, plain = false }: {
  /** Just the photo: no where-to-buy or Product DNA under it - a parcel on its way is not for sale. */
  plain?: boolean;
  /** The post the photos are in, for staff on each photo's Product DNA page. */
  post?: PhotoPost | null;
  photos: string[];
  /** The listing these photos are of: one thing sold sends Product DNA straight to its product. */
  listingId?: string;
  start: number;
  onClose: () => void;
  /** Where the tapped photo sat, so the viewer grows out of it and shrinks back into it. */
  origin?: DOMRect | null;
  /** The listing's dress: a blurred wash of the photo behind it and gold chrome. */
  royal?: boolean;
  /** A heading over the photo - a collection card's name. */
  title?: string;
  /** One line under the heading - when it joined the collection. */
  caption?: string;
  /** The words shown with the photos - a post's text - searched with them for where to buy. Defaults to the title. */
  about?: string;
  /** Who posted the photos, so their own listings rank first among probable matches. */
  by?: string;
  /** Who posted them, to ask about a photo with nothing of theirs tagged on it. */
  poster?: PhotoPoster | null;
}) {
  const [index, setIndex] = useState(start);
  const touch = useRef<number | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const still = reducedMotion();

  /** The transform that puts the full-size photo exactly over the thumbnail it came from. */
  const fromOrigin = () => {
    const box = img.current?.getBoundingClientRect();
    if (!origin || !box || !box.width) return null;
    const dx = origin.left + origin.width / 2 - (box.left + box.width / 2);
    const dy = origin.top + origin.height / 2 - (box.top + box.height / 2);
    return `translate(${dx}px, ${dy}px) scale(${origin.width / box.width})`;
  };

  // Grows out of the photo that was tapped. Only the first photo does it: once
  // they have swiped on, the thumbnail on the page is no longer the one shown.
  useEffect(() => {
    const el = img.current;
    if (!el || still || !origin) return;
    const run = () => {
      const from = fromOrigin();
      if (from) el.animate([{ transform: from, borderRadius: '12px' }, { transform: 'none', borderRadius: '4px' }],
        { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
    };
    if (el.complete) run(); else el.addEventListener('load', run, { once: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const from = index === start ? fromOrigin() : null;
    if (still || !img.current) { onClose(); return; }
    shell.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
    img.current.animate(from
      ? [{ transform: 'none' }, { transform: from }]
      : [{ transform: 'none', opacity: 1 }, { transform: 'scale(0.92)', opacity: 0 }],
    { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }).finished.then(onClose, onClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, start, onClose, still]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') setIndex((at) => Math.min(photos.length - 1, at + 1));
      if (event.key === 'ArrowLeft') setIndex((at) => Math.max(0, at - 1));
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [close, photos.length]);

  return createPortal(
    <div ref={shell} className={`lightbox${royal ? ' lightbox--royal' : ''}`} role="dialog" aria-modal="true" aria-label="Photo"
      onClick={(event) => event.target === event.currentTarget && close()}
      onTouchStart={(event) => { touch.current = event.touches[0]?.clientX ?? null; }}
      onTouchEnd={(event) => {
        const from = touch.current;
        const to = event.changedTouches[0]?.clientX;
        touch.current = null;
        if (from === null || to === undefined || Math.abs(to - from) < 40) return;
        setIndex((at) => Math.max(0, Math.min(photos.length - 1, at + (to < from ? 1 : -1))));
      }}>
      {royal && <img loading="lazy" decoding="async" className="lightbox__wash" src={photos[index]} alt="" aria-hidden="true" />}
      <button type="button" className="lightbox__close" aria-label="Close" onClick={close}>
        <Icon name="close" size={20} />
      </button>
      {(title || caption) && (
        <div className="lightbox__head">
          {title && <b className="lightbox__title">{title}</b>}
          {caption && <span className="lightbox__caption">{caption}</span>}
        </div>
      )}
      <img loading="lazy" decoding="async" ref={img} key={index} className="lightbox__img" src={photos[index]} alt={`Photo ${index + 1} of ${photos.length}`} />
      {/* Following a link out of it leaves the photo behind, without the shrink back into the page. */}
      {!plain && (
        <Suspense fallback={null}>
          <PhotoSales url={photos[index]} about={about ?? title} by={by} poster={poster} post={post} onLeave={onClose} listingId={listingId} />
        </Suspense>
      )}
      {photos.length > 1 && (
        <>
          <span className="lightbox__count">{index + 1} / {photos.length}</span>
          {index > 0 && (
            <button type="button" className="lightbox__nav lightbox__nav--prev" aria-label="Previous photo"
              onClick={() => setIndex(index - 1)}>
              <Icon name="left" size={22} />
            </button>
          )}
          {index < photos.length - 1 && (
            <button type="button" className="lightbox__nav lightbox__nav--next" aria-label="Next photo"
              onClick={() => setIndex(index + 1)}>
              <Icon name="right" size={22} />
            </button>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
