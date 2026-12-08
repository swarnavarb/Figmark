import { Suspense, lazy, useState } from 'react';
import type { StepPhoto } from '@shared/models';
import { ApiRequestError, api } from '../api';
import { compressImage } from '../imageCompress';
import { Icon, Modal } from './ui';

/* The full-screen viewer is the feed's; loaded only when a photo is opened, so
   a timeline does not carry the whole feed in with it. */
const Lightbox = lazy(() => import('./SocialPost').then((module) => ({ default: module.Lightbox })));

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
export function StepPhotoPick({ value, onChange, disabled = false }: {
  /** The picked photo as a compressed data URL, or null for none. */
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="stepphoto-pick">
      {value ? (
        <span className="stepphoto-pick__has">
          <img src={value} alt="The photo you picked" className="stepphoto-pick__img" />
          <span className="stepphoto-pick__text">Photo added - the buyer sees it on this step.</span>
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
      {error && <span className="field__hint stepphoto-pick__error">{error}</span>}
    </div>
  );
}

/**
 * The camera beside a step already pressed: add a photo to it, change it, or
 * take it off. A replaced or removed photo is deleted for good.
 */
export function StepPhotoButton({ orderId, checkpoint, photo, onDone, label }: {
  orderId: string;
  /** Words beside the camera, where several steps' cameras sit together. */
  label?: string;
  /** The button's tick key: a checkpoint, or `custom:<step id>`. */
  checkpoint: string;
  photo: StepPhoto | null;
  onDone: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(dataUrl: string | null) {
    setBusy(true);
    setError(null);
    try {
      await api.setStepPhoto(orderId, checkpoint, dataUrl);
      await onDone();
      setOpen(false);
      setPicked(null);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={`stepact__photo${photo ? ' has-photo' : ''}${label ? ' has-label' : ''}`}
        title={photo ? 'Change or remove this step\'s photo' : 'Add a photo to this step'}
        aria-label={`${photo ? 'Change or remove the photo on' : 'Add a photo to'} ${label ?? 'this step'}`}
        onClick={() => { setPicked(null); setError(null); setOpen(true); }}>
        {/* The photo itself is on the timeline line; the button only says there is one. */}
        <Icon name="camera" size={13} />
        {label && <span>{label}</span>}
      </button>
      {open && (
        <Modal title={photo ? 'This step\'s photo' : 'Add a photo to this step'} onClose={() => setOpen(false)}>
          <div className="stack">
            {photo && !picked && (
              <img src={photo.url} alt="This step's photo" className="stepphoto-dialog__img" />
            )}
            <p className="field__hint" style={{ margin: 0 }}>
              Optional. It shows on the timeline beside this step, for you and the buyer.
            </p>
            <StepPhotoPick value={picked} onChange={setPicked} disabled={busy} />
            {error && <p className="notice notice--warn" style={{ margin: 0 }}>{error}</p>}
            <button type="button" className="btn btn--block" disabled={busy || !picked} onClick={() => void save(picked)}>
              {busy && picked ? 'Saving…' : photo ? 'Replace photo' : 'Save photo'}
            </button>
            {photo && (
              <button type="button" className="btn btn--quiet btn--block" disabled={busy} onClick={() => void save(null)}>
                {busy && !picked ? 'Removing…' : 'Remove photo'}
              </button>
            )}
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </>
  );
}
