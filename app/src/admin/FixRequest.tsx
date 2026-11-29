import { useState } from 'react';
import { ApiRequestError, admin } from './api';
import { Confirm } from './Confirm';

/**
 * Send a listing back to its shop to fix. The shop is notified and the fix
 * waits under Needs attention in its coach; paused, the listing is off sale
 * until the shop saves the fix (shared/listing-fix.ts).
 */
export function FixRequest({ listingId, title, onClose, onSent }: {
  listingId: string; title: string; onClose: () => void; onSent: () => void;
}) {
  const [kind, setKind] = useState<'items' | 'details'>('items');
  const [note, setNote] = useState('This photo shows several items. Please mark each one - sold individually or as a set.');
  const [pause, setPause] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try {
      await admin.listingFix(listingId, { kind, note: note.trim(), pause });
      onSent();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
      setBusy(false);
    }
  };
  return (
    <Confirm title={`Send "${title}" to the seller to fix`} confirmLabel="Send to seller" busy={busy}
      onConfirm={send} onCancel={onClose}>
      <div className="stack">
        <label className="field">
          <span>What to fix</span>
          <select value={kind} onChange={(event) => setKind(event.target.value as 'items' | 'details')}>
            <option value="items">Mark the items in the photo (individually or as a set)</option>
            <option value="details">Something else - the note says what</option>
          </select>
        </label>
        <label className="field">
          <span>Note to the seller</span>
          <textarea rows={3} value={note} maxLength={600} onChange={(event) => setNote(event.target.value)} />
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={pause} onChange={(event) => setPause(event.target.checked)} />
          <span>Pause the listing until the seller fixes it (off sale)</span>
        </label>
        {error && <p className="notice notice--error">{error}</p>}
      </div>
    </Confirm>
  );
}
