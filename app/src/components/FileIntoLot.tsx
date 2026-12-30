import { Suspense, useCallback, useEffect, useState } from 'react';
import { countryFlag } from '@shared/countries';
import { lotIsDone } from '@shared/fulfilment';
import type { Lot } from '@shared/models';
import { currentStepOf, lotOffset, renderStepText, routeOf } from '@shared/routes';
import { ApiRequestError, api, type LotSummary } from '../api';
import { ClosedLotNotice } from './ClosedLotNotice';
import { LotName, lotLabel } from './LotName';
import { NewLotButton } from './NewLotButton';
import { SkelRows } from './PageSkeletons';
import { ErrorNotice, LoadFailed, Modal } from './ui';
import { onDemand } from '../onDemand';

const NewLotForm = onDemand(() => import('../pages/LotsPage').then((module) => module.NewLotForm), 'part');

/** What filing needs of an order: which one, what it is called, and the listing it sold from. */
export interface FileRow { id: string; itemName: string; listingId: string }

/**
 * Put orders in a lot: one of the shop's open lots, or a new one.
 *
 * The one way to add an order to a lot, or move it to another, wherever it
 * is done from - the orders list, an order's own tracking, a lot being
 * emptied to delete it: each lot with where it goes and where it has got
 * to, a new lot opened right here, and the listing's later orders sent
 * straight in.
 */
export function FileIntoLot({ rows, ownerId, from, onClose, onDone }: {
  /** One order, or several going in together. */
  rows: readonly FileRow[];
  /** The shop's owner, when working someone else's store; mine otherwise. */
  ownerId?: string;
  /** Moving them out of this lot rather than adding them: it is not offered, and the buyer may be told why. */
  from?: { id: string; name: string };
  onClose: () => void;
  /** Handed what to tell the seller, once they are in. */
  onDone: (said: string) => void;
}) {
  const [lots, setLots] = useState<LotSummary[] | null>(null);
  const [lotId, setLotId] = useState('');
  /* The listing goes along by default: the next sale of it then lands in
     this lot without anybody filing it. */
  const [feed, setFeed] = useState(true);
  const [note, setNote] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [lotsFailed, setLotsFailed] = useState(false);
  const loadLots = useCallback(() => {
    setLotsFailed(false);
    void api.myLots(ownerId)
      .then((result) => {
        // Only lots still open to orders, and never the one they are leaving.
        const open = result.lots.filter((entry) => !lotIsDone(entry.lot) && entry.lot.id !== from?.id);
        setLots(open);
        if (open.length === 1) setLotId(open[0]!.lot.id);
      })
      .catch(() => setLotsFailed(true));
  }, [ownerId, from?.id]);
  useEffect(loadLots, [loadLots]);

  const picked = lots?.find((entry) => entry.lot.id === lotId)?.lot ?? null;
  /* Nothing goes into a closed lot: it is said here, with the way to reopen it. */
  const pickedClosed = picked?.status === 'filled';
  const reopened = (lot: Lot) => setLots((current) => current && current.map((entry) => (
    entry.lot.id === lot.id ? { ...entry, lot } : entry)));
  const oneListing = new Set(rows.map((row) => row.listingId)).size === 1;
  const one = rows.length === 1;

  async function file(lot: Lot) {
    setBusy(true);
    setError(null);
    try {
      const said = note.trim() || undefined;
      for (const row of rows) await api.assignOrderToLot(row.id, { lotId: lot.id, note: said });
      let fed = false;
      if (feed) {
        // Best effort: the orders are filed either way, which is what was asked.
        const listingIds = [...new Set(rows.map((row) => row.listingId))];
        fed = await api.assignToLot(lot.id, listingIds).then(() => true, () => false);
      }
      const what = one ? `${rows[0]!.itemName} is` : `${rows.length} orders are`;
      onDone(`${what} in ${lotLabel(lot)}.${fed ? ` New orders of ${oneListing ? 'this listing' : 'these listings'} will go straight in too.` : ''}`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
      setCreating(false);
    } finally {
      setBusy(false);
    }
  }

  // A lot opened here takes the orders straight away: no second trip to pick it.
  if (creating) {
    return (
      <Modal title="New lot" onClose={onClose}>
        {busy ? <p className="muted">{one ? 'Adding it' : 'Adding them'} to the new lot…</p> : (
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <NewLotForm bare storeId={ownerId} onCancel={() => setCreating(false)} onDone={(lot: Lot) => void file(lot)} />
          </Suspense>
        )}
      </Modal>
    );
  }

  const title = from
    ? (one ? `Move ${rows[0]!.itemName} to another lot` : `Move ${rows.length} items to another lot`)
    : (one ? `Add ${rows[0]!.itemName} to a lot` : `Add ${rows.length} orders to a lot`);

  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        {from && <p className="muted" style={{ margin: 0 }}>Now in <strong>{from.name}</strong>.</p>}
        <fieldset className="pickset">
          <legend>Choose a lot</legend>
          {lotsFailed ? <LoadFailed what="your lots" onRetry={loadLots} /> : lots === null ? (
            <SkelRows n={2} />
          ) : lots.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{from ? 'No other lot is open.' : 'No lots open yet.'} Create one below.</p>
          ) : (
            lots.map(({ lot }) => (
              <label key={lot.id} className={`pick${lotId === lot.id ? ' is-on' : ''}`}>
                <input type="radio" name="lot" checked={lotId === lot.id}
                  onChange={() => setLotId(lot.id)} />
                <LotPickBody lot={lot} />
              </label>
            ))
          )}
        </fieldset>

        {picked && pickedClosed && (
          <ClosedLotNotice lotId={picked.id} moved={lotHasMoved(picked)} onReopened={reopened} />
        )}

        <NewLotButton disabled={busy} onClick={() => setCreating(true)}
          note={`${one ? 'This order goes' : 'These orders go'} in once it is saved`} />

        <label className="tick">
          <input type="checkbox" checked={feed} onChange={(event) => setFeed(event.target.checked)} />
          <span>Send future orders of {oneListing ? 'this listing' : 'these listings'} straight into this lot</span>
        </label>

        {from && (
          <label className="field">
            <span>Note for the buyer (optional)</span>
            <textarea value={note} rows={2} onChange={(event) => setNote(event.target.value)}
              placeholder="Missed the cut-off — riding the next run instead." />
          </label>
        )}

        {error && <ErrorNotice message={error} />}
        <button type="button" className="btn btn--block"
          disabled={busy || !picked || pickedClosed}
          onClick={() => picked && void file(picked)}>
          {busy ? (from ? 'Moving…' : 'Adding…')
            : !picked ? 'Pick a lot first'
              : pickedClosed ? 'Lot is closed'
                : from ? (one ? 'Move it' : `Move all ${rows.length}`) : 'Add to lot'}
        </button>
      </div>
    </Modal>
  );
}

/** Taken a step of its own: past reopening, and past taking anything new. */
export function lotHasMoved(lot: Lot): boolean {
  return currentStepOf(lot) >= lotOffset(routeOf(lot));
}

/** Where a lot is, in a word or two, for a picker: filling, or the step it is on. */
export function lotStepLabel(lot: Lot): string {
  const route = routeOf(lot);
  const at = currentStepOf(lot);
  if (at < lotOffset(route)) return 'filling';
  return renderStepText(route.steps[at]?.name ?? 'filling', { origin: lot.originCountry, destination: lot.destinationCountry });
}

/** One lot in a picker: its name, where it goes, and where it has got to. */
export function LotPickBody({ lot }: { lot: Lot }) {
  return (
    <span className="pick__body">
      <span className="pick__name">
        <LotName name={lot.name} number={lot.lotNumber} />
        {lot.status === 'filled' && <span className="faint"> · 🔒 Closed</span>}
      </span>
      <span className="faint" style={{ display: 'grid', gap: 4, marginTop: 6, fontSize: 'var(--t-xs)' }}>
        <span>
          {lot.originCountry || lot.destinationCountry
            ? `${countryFlag(lot.originCountry)} ${lot.originCountry ?? '?'} → ${countryFlag(lot.destinationCountry)} ${lot.destinationCountry ?? '?'}`
            : 'Countries not set'}
        </span>
        <span>{lot.route?.name ?? 'Generic route'} · now: {lotStepLabel(lot)}</span>
      </span>
    </span>
  );
}
