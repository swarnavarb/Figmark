import { Modal } from './ui';
import { StepPhotoPick } from './StepPhoto';
import type { PhotoAudience } from '@shared/models';
import '../styles/ReceivedDialog.css';

/**
 * The warehouse button, pressed for an item that is not in a lot yet.
 *
 * Received at the origin warehouse is the one step that happens before a lot,
 * so it is simply asked: has it arrived? Yes ticks it - undoable for three
 * minutes, and kept off the buyer's tracking until then - and the very next
 * thing asked is to put it in a lot, the only way on from there.
 */
export function ReceivedDialog({ itemName, busy = false, photo = null, onPhoto, showTo, onShowTo, onConfirm, onClose }: {
  /** Who sees the photo: the shop's choice, Customer ticked to start with. */
  showTo?: PhotoAudience[];
  onShowTo?: (who: PhotoAudience[]) => void;
  itemName: string;
  busy?: boolean;
  /** An optional photo of it on arrival, compressed; shown on the timeline beside this step. */
  photo?: string | null;
  onPhoto?: (dataUrl: string | null) => void;
  /** Mark it received; the caller then asks for a lot. */
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Received at the origin warehouse?" onClose={onClose}>
      <div className="stack">
        <p className="rcvd__intro">
          Has <b>{itemName}</b> been received at the origin warehouse?
        </p>
        <p className="rcvd__note">
          ↩️ You can undo this for <b>3 minutes</b> - it stays off the buyer's tracking until then.
          <br />📦 Next, put it in a lot: that is what moves it on from here.
        </p>
        {onPhoto && <StepPhotoPick value={photo} onChange={onPhoto} disabled={busy} showTo={showTo} onShowTo={onShowTo} />}
        <button type="button" className="btn btn--block" disabled={busy} onClick={onConfirm}>
          {busy ? 'Saving…' : 'Yes, received - next: add to a lot'}
        </button>
        <button type="button" className="btn btn--quiet btn--block" onClick={onClose}>Not yet</button>
      </div>
    </Modal>
  );
}
