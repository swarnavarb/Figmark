import { useState, type ReactNode } from 'react';
import { Modal } from './ui';
import { StepPhotoPick } from './StepPhoto';
import type { PhotoAudience } from '@shared/models';
import { formatMoney } from '../format';

/** `photo`: an optional photo of the press, as a compressed data URL. */
export type Shipment = { courier?: string; awb?: string; photo?: string; photoShowTo?: PhotoAudience[] };

/** Under the AWB field when it must be filled: why it cannot wait. */
export const AWB_HINT = 'The courier and AWB are needed to dispatch: the customer tracks their parcel by them.';

/** Orders being packed or sent, for the money still owed on them. */
export type OwedLine = { itemName: string; owedMinor: number; currency: string };

/**
 * Payment pending, said before a pack or a dispatch goes ahead: how much,
 * on which orders when it is not all of them, and what going ahead means.
 * Nothing when everything is paid.
 */
export function OwedAlert({ lines, who, act }: { lines: readonly OwedLine[]; who: string; act: 'pack' | 'dispatch' }) {
  const owing = lines.filter((line) => line.owedMinor > 0);
  if (owing.length === 0) return null;
  const owed = owing.reduce((sum, line) => sum + line.owedMinor, 0);
  const first = who.split(/\s+/)[0] || who;
  const many = lines.length > 1;
  return (
    <p className="notice notice--warn" role="alert" style={{ margin: 0 }}>
      ⚠️ <b>Payment pending: {formatMoney(owed, owing[0]!.currency)} is not paid yet</b>
      {many && owing.length < lines.length ? <> on {owing.map((line) => line.itemName).join(', ')}</> : null}.
      {' '}{act === 'pack'
        ? <>You can still pack {many ? 'them' : 'it'} - nothing leaves until you dispatch, and {first} can pay any time before.</>
        : <>You can still send {many ? 'them' : 'it'} on trust - {first} is told it is unpaid, and {many ? 'the orders stay' : 'the order stays'} open until they pay.</>}
    </p>
  );
}

/**
 * Courier and AWB, asked as Dispatched is pressed - on the spot, without
 * leaving the list. Nothing is focused on open, so a phone does not throw its
 * keyboard over the question before it has been read. The AWB is required
 * for a dispatch to the customer (`awbRequired`): it is what they track the
 * parcel by. A hand-over to someone else keeps both optional.
 */
export function ShipDialog({ intro, alert, awb: askAwb = true, awbRequired = askAwb, courierRequired = awbRequired, hint, busy = false, title = '🚚 Dispatch it', submit = '🚚 Mark dispatched', photo: askPhoto = false, onClose, onSave }: {
  /** The AWB must be filled before it can be sent. */
  awbRequired?: boolean;
  /** The courier must be named before it can be sent: on whenever the AWB is required. */
  courierRequired?: boolean;
  /** Offer an optional photo of the parcel, shown on the step for the buyer. */
  photo?: boolean;
  intro: ReactNode;
  /** A warning shown above the fields - money still owed on what is going out. */
  alert?: ReactNode;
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
  const missing = (askAwb && awbRequired && !awb.trim()) || (courierRequired && !courier.trim());
  const note = hint ?? (askAwb && awbRequired ? AWB_HINT : 'Both are optional.');
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        if (missing) return;
        onSave({
          courier: courier.trim() || undefined, awb: askAwb ? awb.trim() || undefined : undefined,
          ...(askPhoto && photo ? { photo } : {}),
        });
      }}>
        {alert && <p className="notice notice--warn" role="alert" style={{ margin: 0 }}>{alert}</p>}
        <p style={{ margin: 0 }}>{intro}</p>
        <label className="field">
          <span>Courier name{courierRequired ? ' (required)' : ''}</span>
          <input value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80}
            required={courierRequired} aria-required={courierRequired}
            placeholder="Delhivery, Blue Dart, DTDC…" />
        </label>
        {askAwb && (
          <label className="field">
            <span>AWB / tracking number{awbRequired ? ' (required)' : ''}</span>
            <input value={awb} onChange={(event) => setAwb(event.target.value)} maxLength={80}
              required={awbRequired} aria-required={awbRequired} autoComplete="off" inputMode="text"
              placeholder="e.g. 1234567890" className="mono" />
          </label>
        )}
        {askPhoto && <StepPhotoPick value={photo} onChange={setPhoto} disabled={busy} />}
        <span className="field__hint">{note}</span>
        <button type="submit" className="btn btn--block" disabled={busy || missing}>{busy ? 'Saving…' : submit}</button>
        <button type="button" className="btn btn--quiet btn--block" onClick={onClose}>Cancel</button>
      </form>
    </Modal>
  );
}
