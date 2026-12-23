import { useState } from 'react';
import type { StageEvent } from '@shared/models';
import { ApiRequestError, api } from '../api';
import { haptic } from '../haptics';
import { useUndo } from './Undo';
import { UndoStepButton, UndoStepDialog, pendingOf } from './UndoStepDialog';
import { ErrorNotice } from './ui';

/**
 * Taking the lot's latest step back from one of its items.
 *
 * The step was the lot's, so taking it back moves the whole lot, every item
 * in it, exactly as the undo on the lot's own Tracking does: inside its three
 * minutes it comes off with no trace; after them it is a move back of its own,
 * held three minutes and then told to every customer in the lot.
 */
export function useLotStepUndo(lotId: string | null, history: readonly StageEvent[], onDone: () => void | Promise<void>) {
  const [asking, setAsking] = useState<{ name: string; to: number; pending: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offerUndo = useUndo();

  /** The lot's latest move, if it is still inside its three minutes. */
  const latest = () => pendingOf([...history].reverse().find((event) => event.movedLot));

  async function confirm() {
    if (!asking || !lotId) return;
    const pending = latest();
    /* The three minutes ran out while the question was open: say the other thing and ask again. */
    if (asking.pending && !pending) {
      setAsking({ ...asking, pending: false });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (pending) {
        await api.stepLot(lotId, { to: asking.to, undoOf: pending.id });
      } else {
        const undo = (await api.stepLot(lotId, { to: asking.to })).undo;
        if (undo) {
          offerUndo({
            label: 'Lot moved back',
            until: undo.until,
            undo: async () => { await api.stepLot(lotId, { to: undo.to, undoOf: undo.id }); },
            onUndone: () => void onDone(),
            redo: true,
            onSettled: () => void onDone(),
          });
        }
      }
      haptic('tap');
      setAsking(null);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  /** The undo icon on the lot's latest step: `to` is the route position it goes back to. */
  function button(name: string, to: number) {
    return (
      <span className="stepact">
        <span className="stepact__btn is-done" title="The lot moved here.">
          <span aria-hidden="true">✓</span> Lot moved here
        </span>
        <UndoStepButton name={name} busy={busy}
          onClick={() => { setError(null); setAsking({ name, to, pending: Boolean(latest()) }); }} />
      </span>
    );
  }

  const dialog = (
    <>
      {error && <ErrorNotice message={error} />}
      {asking && (
        <UndoStepDialog name={asking.name} pending={asking.pending} who="every customer in this lot" busy={busy}
          extra={(
            <p className="field__hint" style={{ margin: 0 }}>
              🚢 This was a step of the whole lot, so the whole lot goes back - every item in it, not only this one.
            </p>
          )}
          onConfirm={() => void confirm()}
          onClose={() => setAsking(null)} />
      )}
    </>
  );

  return { button, dialog };
}
