import { Suspense, useState } from 'react';
import type { PhotoAudience, StepPhoto } from '@shared/models';
import { compressImage } from '../imageCompress';
import { Icon } from './ui';
import '../styles/StepPhoto.css';
import { onDemand } from '../onDemand';

const WHO: Record<PhotoAudience, string> = { buyer: 'Customer', supplier: 'Supplier', handler: 'Handler' };

/* The full-screen viewer is the feed's; loaded only when a photo is opened, so
   a timeline does not carry the whole feed in with it. */
const Lightbox = onDemand(() => import('./Lightbox').then((module) => module.Lightbox), 'box');

/**
 * A step's photo on the timeline: a small tilted print beside the line it
 * belongs to, opening full screen when tapped. The same for the seller and
 * the buyer.
 */
export function StepPhotoThumb({ photo, label = 'Photo of this step' }: { photo: Pick<StepPhoto, 'url' | 'thumbUrl'>; label?: string }) {
  const [origin, setOrigin] = useState<DOMRect | null | undefined>(undefined);
  return (
    <>
      <button type="button" className="stepphoto" aria-label={`${label} - open`} title="Open photo"
        onClick={(event) => setOrigin(event.currentTarget.getBoundingClientRect())}>
        <img src={photo.thumbUrl ?? photo.url} alt="" loading="lazy" />
      </button>
      {origin !== undefined && (
        <Suspense fallback={null}>
          <Lightbox plain photos={[photo.url]} start={0} origin={origin} onClose={() => setOrigin(undefined)} />
        </Suspense>
      )}
    </>
  );
}

/**
 * The optional photo in a step's dialog: pick one, see it, take it out
 * again. Compressed as soon as it is picked, so what is shown is what is sent.
 */
export function StepPhotoPick({ value, onChange, disabled = false, showTo, onShowTo, audiences = ['buyer', 'supplier', 'handler'] }: {
  /** The picked photo as a compressed data URL, or null for none. */
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
  /**
   * Who sees it, for the shop to choose - as on "Photos of this order".
   * Absent for the crew, whose photo the shop decides about later.
   */
  showTo?: PhotoAudience[];
  onShowTo?: (who: PhotoAudience[]) => void;
  audiences?: readonly PhotoAudience[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="stepphoto-pick">
      {value ? (
        <span className="stepphoto-pick__has">
          <img src={value} alt="The photo you picked" className="stepphoto-pick__img" />
          <span className="stepphoto-pick__text">
            {!showTo ? 'The shop decides who else sees it.'
              : showTo.includes('buyer') ? 'On the customer’s tracking, and they are told.'
                : 'Not on the customer’s tracking - only who you tick sees it.'}
          </span>
          <button type="button" className="btn btn--quiet btn--sm" disabled={disabled} onClick={() => onChange(null)}>
            Remove
          </button>
        </span>
      ) : (
        <label className={`stepphoto-pick__add${busy || disabled ? ' is-busy' : ''}`}>
          <input type="file" accept="image/*" disabled={busy || disabled}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              setBusy(true);
              setError(null);
              compressImage(file)
                .then(onChange)
                .catch(() => setError('That photo could not be read. Try another.'))
                .finally(() => setBusy(false));
            }} />
          <Icon name="camera" size={16} />
          <span>{busy ? 'Preparing photo…' : 'Add a photo (optional)'}</span>
        </label>
      )}
      {value && showTo && onShowTo && (
        <span className="stepphoto-pick__who" role="group" aria-label="Who sees this photo">
          <span className="faint">Show to</span>
          {audiences.map((who) => {
            const on = showTo.includes(who);
            return (
              <button key={who} type="button" disabled={disabled} aria-pressed={on}
                className={`stepphoto-pick__chip${on ? ' is-on' : ''}`}
                onClick={() => onShowTo(on ? showTo.filter((each) => each !== who) : [...showTo, who])}>
                {WHO[who]}
              </button>
            );
          })}
        </span>
      )}
      {error && <span className="field__hint stepphoto-pick__error">{error}</span>}
    </div>
  );
}
