import { useState } from 'react';
import type { Lot } from '@shared/models';
import { ApiRequestError, api } from '../api';
import { haptic } from '../haptics';

/** What reopening does, said the same wherever a seller is asked. */
export const REOPEN_WARNING = 'Every customer in this lot gets a notification that it reopened, and it shows on their tracking.';

/**
 * Said where something is about to be added to a closed lot.
 *
 * Nothing goes into a closed lot. The way in is reopening it, which its
 * customers are told about - so the seller is asked first, here, rather than
 * finding the button refused or reopening without knowing who hears of it.
 * A lot that has already set off cannot be reopened at all.
 */
export function ClosedLotNotice({ lotId, moved, onReopened }: {
  lotId: string;
  /** Taken a step of its own: past reopening. */
  moved: boolean;
  /** `quiet` when it had only just closed: the close was taken back, and nobody was told either way. */
  onReopened: (lot: Lot, quiet: boolean) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (moved) {
    return (
      <p className="notice notice--warn" role="status" style={{ margin: 0 }}>
        🔒 This lot has already set off, so nothing can be added to it. Pick another lot, or start a new one.
      </p>
    );
  }

  async function reopen() {
    setBusy(true);
    setError(null);
    try {
      const { lot, undone } = await api.closeLot(lotId, false);
      haptic('success');
      setAsking(false);
      onReopened(lot, Boolean(undone));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not reopen the lot.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notice notice--warn stack" role="status" style={{ margin: 0, gap: 'var(--s2)' }}>
      <span>🔒 <b>This lot is closed</b>, so nothing can be added to it. To add orders, reopen it first.</span>
      {asking ? (
        <>
          <span>⚠️ {REOPEN_WARNING} Reopen it?</span>
          <span className="row" style={{ gap: 'var(--s2)', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void reopen()}>
              {busy ? 'Reopening…' : 'Yes, reopen lot'}
            </button>
            <button type="button" className="btn btn--sm btn--quiet" disabled={busy} onClick={() => setAsking(false)}>
              Keep it closed
            </button>
          </span>
        </>
      ) : (
        <span>
          <button type="button" className="btn btn--sm" onClick={() => setAsking(true)}>Reopen lot</button>
        </span>
      )}
      {error && <span className="field__hint" style={{ color: 'var(--danger-text)' }}>{error}</span>}
    </div>
  );
}
