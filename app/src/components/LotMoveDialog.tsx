import { useEffect, useState } from 'react';
import { lotPhase, lotTakesOrders } from '@shared/fulfilment';
import { lotEndIndex, lotTag, renderStepText, shortButtonText } from '@shared/routes';
import { ApiRequestError, api, type LotContents } from '../api';
import { haptic } from '../haptics';
import { Spinner } from './Spinner';
import { useUndo } from './Undo';
import { ErrorNotice, Modal } from './ui';
import { movieKindFor, playStepMovie } from './StepMovieHost';

/** A lot step's name cut to button size: "Arrived in 🇮🇳" for "Arrived in 🇮🇳 India". */
export function shortLotStep(name: string): string {
  const max = 20;
  let out = name.replace(/\s+/g, ' ').trim();
  if (out.length <= max) return out;
  const flag = /[\u{1F1E6}-\u{1F1FF}]{2}/u.exec(out)?.[0];
  /* The flag says the country: "🇮🇳 India" is "🇮🇳". */
  out = out.replace(/([\u{1F1E6}-\u{1F1FF}]{2})\s+\p{Lu}\p{L}*/u, '$1')
    .replace(/\bwarehouse\b/gi, 'WH').replace(/\s+the\s+/gi, ' ').trim();
  if (out.length > max) out = shortButtonText(out, max);
  return flag && !out.includes(flag) ? `${out} ${flag}` : out;
}

/**
 * Moving a lot on to its next step, from wherever the Move lot button is.
 *
 * The press that used to send the seller to the lot's Tracking to press again
 * there: here it asks once - a note if they have one, and the courier and
 * tracking ID where the step is a hand-over - and moves the lot. Every item in
 * it moves with it, and the move can be taken back for three minutes from the
 * undo bar, as any lot move can.
 */
export function LotMoveDialog({ lotId, onClose, onMoved }: {
  lotId: string;
  onClose: () => void;
  /** Called once the lot has moved (or been undone), to read whatever shows it again. */
  onMoved: () => void | Promise<void>;
}) {
  const [data, setData] = useState<LotContents | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [shipper, setShipper] = useState('');
  /** What is being done right now, said on the button that did it. */
  const [working, setWorking] = useState<'move' | 'close' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Items still missing a button, when the server refused the move for them. */
  const [held, setHeld] = useState<{ itemName: string; buyerName: string; label: string }[] | null>(null);
  const offerUndo = useUndo();

  useEffect(() => {
    let cancelled = false;
    api.lotContents(lotId)
      .then((contents) => { if (!cancelled) setData(contents); })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof ApiRequestError ? err.message : 'Could not load this lot.');
      });
    return () => { cancelled = true; };
  }, [lotId]);

  const lot = data?.lot;
  const route = data?.route;
  const vars = { origin: lot?.originCountry, destination: lot?.destinationCountry };
  const to = route ? Math.max(route.currentStep + 1, route.offset) : -1;
  const next = route?.steps[to];
  const pastCrate = Boolean(route && to > lotEndIndex(route));
  const filling = lot ? lotTakesOrders(lotPhase(lot)) : false;
  const name = next ? renderStepText(next.name, vars) : '';

  async function move() {
    if (!lot || !next) return;
    setWorking('move');
    setError(null);
    setHeld(null);
    try {
      const result = await api.stepLot(lot.id, {
        to,
        note: note.trim() || undefined,
        trackingId: next.forward ? trackingId.trim() || undefined : undefined,
        shipper: next.forward ? shipper.trim() || undefined : undefined,
      });
      haptic();
      playStepMovie({ kind: movieKindFor(next.trigger ?? null, name), title: name, sub: `${lotTag(lot.name)} · every order in it moved` });
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${lotTag(lot.name)} moved to ${shortLotStep(name)}`,
          until: undo.until,
          undo: async () => { await api.stepLot(lot.id, { to: undo.to, undoOf: undo.id }); },
          onUndone: () => void onMoved(),
          onSettled: () => void onMoved(),
        });
      }
      await onMoved();
      onClose();
    } catch (err) {
      const list = err instanceof ApiRequestError && err.code === 'orders_not_ready' && Array.isArray(err.detail?.held)
        ? (err.detail!.held as { itemName: string; buyerName: string; label: string }[])
        : null;
      setHeld(list);
      setError(err instanceof Error ? err.message : 'That did not save.');
    } finally {
      setWorking(null);
    }
  }

  /** A lot still taking orders is shut first: only a closed lot sets off. */
  async function closeLot() {
    if (!lot) return;
    setWorking('close');
    setError(null);
    try {
      const result = await api.closeLot(lot.id, true);
      haptic();
      setData((current) => current && { ...current, lot: result.lot });
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${lotTag(lot.name)} closed`,
          until: undo.until,
          undo: async () => { await api.closeLot(lot.id, false, undo.id); },
          onUndone: () => void onMoved(),
        });
      }
      void onMoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save.');
    } finally {
      setWorking(null);
    }
  }

  const busy = working !== null;

  return (
    <Modal title={next ? `🚢 ${shortLotStep(name)}` : '🚢 Move lot'} onClose={onClose}>
      <div className="stack">
        {!data && !loadError && (
          <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Spinner size={16} label="Loading the lot" /> <span className="faint">Loading the lot…</span>
          </p>
        )}
        {loadError && <ErrorNotice message={loadError} />}

        {lot && route && (!next || pastCrate) && (
          <p style={{ margin: 0 }}>
            <strong>{lotTag(lot.name)}</strong> has done its part of the journey. From here each item is
            dispatched and delivered on its own, from its own order.
          </p>
        )}

        {lot && next && !pastCrate && filling && (
          <>
            <p style={{ margin: 0 }}>
              <strong>{lotTag(lot.name)}</strong> is still taking orders. Close it first: only a closed lot
              moves on to <strong>{name}</strong>.
            </p>
            {error && <ErrorNotice message={error} />}
            <button type="button" className="btn btn--block" disabled={busy} onClick={() => void closeLot()}>
              {working === 'close' ? <><Spinner size={14} label="Closing" /> Closing…</> : '🔒 Close the lot'}
            </button>
          </>
        )}

        {lot && next && !pastCrate && !filling && (
          <form className="stack" onSubmit={(event) => { event.preventDefault(); void move(); }}>
            <p style={{ margin: 0 }}>
              <strong>{lotTag(lot.name)}</strong> moves to <strong>{name}</strong>. Every item in it moves with
              it, and every customer in it reads the new step.
            </p>
            {next.forward && (
              <>
                <label className="field">
                  <span>Tracking ID / AWB</span>
                  <input value={trackingId} onChange={(event) => setTrackingId(event.target.value)} maxLength={80}
                    placeholder="e.g. DHL1234567890" className="mono" />
                </label>
                <label className="field">
                  <span>Courier</span>
                  <input value={shipper} onChange={(event) => setShipper(event.target.value)} maxLength={80}
                    placeholder="DHL, Bluedart…" />
                </label>
              </>
            )}
            <label className="field">
              <span>Note <span className="faint">(optional)</span></span>
              <textarea value={note} rows={2} onChange={(event) => setNote(event.target.value)}
                placeholder="Still waiting on the airline — booked for Thursday." />
            </label>
            <span className="field__hint">
              {next.forward ? 'All optional - customers only see what you fill in. ' : 'Optional - customers read it on their tracking. '}
              You can undo the move for 3 minutes.
            </span>
            {error && <ErrorNotice message={error} />}
            {held && held.length > 0 && (
              <ul className="faint" style={{ margin: 0, paddingLeft: 18 }}>
                {held.map((row, index) => (
                  <li key={index}>{row.itemName} ({row.buyerName}) - needs “{row.label}”</li>
                ))}
              </ul>
            )}
            <button type="submit" className="btn btn--block" disabled={busy}>
              {working === 'move' ? <><Spinner size={14} label="Moving" /> Moving…</> : `🚢 Move to ${shortLotStep(name)}`}
            </button>
          </form>
        )}

        <button type="button" className="btn btn--quiet btn--block" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
