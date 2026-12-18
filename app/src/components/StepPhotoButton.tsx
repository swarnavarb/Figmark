import { useState } from 'react';
import type { OrderPhoto, PhotoAudience } from '@shared/models';
import { OrderPhotos } from './OrderPhotos';
import { Icon, Modal } from './ui';

/**
 * The camera beside a step already pressed: this step's photos, any time.
 *
 * The same photos as "Photos of this order", narrowed to this step - add one,
 * choose who sees it, take it down. Shown to the customer, a photo goes on
 * their tracking where it has got to, dated when it was shown; taken down
 * after they saw it, that goes on too.
 */
export function StepPhotoButton({ orderId, checkpoint, photos, onChange, label, seller = false, me, audiences }: {
  orderId: string;
  /** The button's tick key: a checkpoint, or `custom:<step id>`. */
  checkpoint: string;
  /** The order's photos this viewer sees; this step's are picked out. */
  photos: OrderPhoto[];
  onChange: (photos: OrderPhoto[]) => void;
  /** Words beside the camera, where several steps' cameras sit together. */
  label?: string;
  /** The shop: sees every photo and sets who else does. */
  seller?: boolean;
  me?: string;
  audiences?: readonly PhotoAudience[];
}) {
  const [open, setOpen] = useState(false);
  const mine = photos.filter((photo) => photo.step === checkpoint);
  const has = mine.length > 0;
  const words = has ? `${mine.length} photo${mine.length === 1 ? '' : 's'} of ${label ?? 'this step'}` : `Add a photo to ${label ?? 'this step'}`;
  return (
    <>
      <button type="button" className={`stepact__photo${has ? ' has-photo' : ''}${label ? ' has-label' : ''}`}
        title={words} aria-label={words} onClick={() => setOpen(true)}>
        <Icon name="camera" size={13} />
        {label && <span>{label}</span>}
        {has && mine.length > 1 && <span className="stepact__photo-n">{mine.length}</span>}
      </button>
      {open && (
        <Modal title={has ? 'Photos of this step' : 'Add a photo to this step'} onClose={() => setOpen(false)}>
          <div className="stack">
            <p className="field__hint" style={{ margin: 0 }}>
              {seller
                ? 'Optional, any time. Tick Customer to put it on their tracking - they are told once the 3 minutes to change your mind are up.'
                : 'Optional, any time. The shop decides whether the customer sees it.'}
            </p>
            <OrderPhotos orderId={orderId} photos={photos} step={checkpoint} seller={seller} me={me}
              audiences={audiences} onChange={onChange} />
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setOpen(false)}>Done</button>
          </div>
        </Modal>
      )}
    </>
  );
}
