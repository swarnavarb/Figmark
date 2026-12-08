import { useState, type ReactNode } from 'react';
import { Modal } from './ui';
import { StepPhotoPick } from './StepPhoto';
import type { PhotoAudience } from '@shared/models';

/** `photo`: an optional photo of the press, as a compressed data URL. */
export type Shipment = { courier?: string; awb?: string; photo?: string; photoShowTo?: PhotoAudience[] };

/**
 * Courier and AWB, asked as Dispatched is pressed - on the spot, without
 * leaving the list. Nothing is focused on open, so a phone does not throw its
 * keyboard over the question before it has been read; both fields are
 * optional, because the AWB often comes only once the courier has collected.
 */
export function ShipDialog({ intro, awb: askAwb = true, hint = 'No AWB yet? Dispatch now and add it later.', busy = false, title = '🚚 Dispatch it', submit = '🚚 Mark dispatched', photo: askPhoto = false, onClose, onSave }: {
  /** Offer an optional photo of the parcel, shown on the step for the buyer. */
  photo?: boolean;
  intro: ReactNode;
  /** For a hand-over step other than Dispatched: the dialog's title and its button. */
  title?: string;
  submit?: string;
  /** False when one answer would go on several parcels, each with its own AWB. */
  awb?: boolean;
  hint?: string;
  busy?: boolean;
  onClose: () => void;
  onSave: (shipment: Shipment) => void;
}) {
  const [courier, setCourier] = useState('');
  const [awb, setAwb] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        onSave({
          courier: courier.trim() || undefined, awb: askAwb ? awb.trim() || undefined : undefined,
          ...(askPhoto && photo ? { photo } : {}),
        });
      }}>
        <p style={{ margin: 0 }}>{intro}</p>
        <label className="field">
          <span>Courier name</span>
          <input value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80}
            placeholder="Delhivery, Blue Dart, DTDC…" />
        </label>
        {askAwb && (
          <label className="field">
            <span>AWB / tracking number</span>
            <input value={awb} onChange={(event) => setAwb(event.target.value)} maxLength={80}
              placeholder="e.g. 1234567890" className="mono" />
          </label>
        )}
        {askPhoto && <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} />}
        <span className="field__hint">{hint}</span>
        <button type="submit" className="btn btn--block" disabled={busy}>{busy ? 'Saving…' : submit}</button>
        <button type="button" className="btn btn--quiet btn--block" onClick={onClose}>Cancel</button>
      </form>
    </Modal>
  );
}
