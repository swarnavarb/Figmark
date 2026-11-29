import { useCallback, useEffect, useState } from 'react';
import { WRONG_CLAIMS_FLAG } from '@shared/moderation';
import { ApiRequestError, admin, type PhotoCaseRow } from './api';
import { FixRequest } from './FixRequest';
import { AdminPhotos } from './AdminPhotos';
import { timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';

type Summary = Awaited<ReturnType<typeof admin.photoLearning>>;

const CHOICE: Record<PhotoCaseRow['seller'], string> = {
  one_override: '1 item',
  pieces: 'items individually',
  set: 'a set',
  copies: 'copies in stock',
};

const OUTCOME: Record<PhotoCaseRow['outcome'], { label: string; tone: string }> = {
  agreed: { label: 'Agreed - learned', tone: 'ok' },
  accepted: { label: 'Check agreed - learned', tone: 'ok' },
  review: { label: 'Needs a decision', tone: 'warn' },
};

type Filter = 'all' | 'review' | 'one' | 'several';

/**
 * Every photo the scan saw several things in, and what the seller and
 * Figmark made of it (api/src/photo-check.ts).
 *
 * Figmark learns on its own where they agree; a seller's "1 item" the check
 * does not agree with waits for a decision (a Photo check in Reports). Any
 * case can be corrected here - what the photo really shows is learned over
 * anything Figmark learned itself, and a 1-item listing is charged for it -
 * or sent back to the seller to fix, paused off sale or not.
 */
export function PhotoLearningView() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const load = useCallback(() => {
    admin.photoLearning().then(setData).catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load it.'));
  }, []);
  useEffect(load, [load]);
  if (error) return <p className="notice notice--error">{error}</p>;
  if (!data) return <SkelRows n={4} />;
  const categories = Object.entries(data.byCategory).sort((a, b) => b[1] - a[1]);
  const shown = data.recent.filter((row) => filter === 'all'
    || (filter === 'review' && row.outcome === 'review' && row.check?.status === 'open')
    || (filter === 'one' && row.seller === 'one_override')
    || (filter === 'several' && row.seller !== 'one_override'));
  return (
    <div className="stack">
      <div className="card card--pad stack">
        <b>Sellers to watch</b>
        <span className="faint">Flagged "likely on purpose" at {WRONG_CLAIMS_FLAG} or more "1 item" claims found wrong.</span>
        {data.sellers.length === 0
          ? <span className="muted">No seller's "1 item" has been found wrong yet.</span>
          : data.sellers.map((seller) => (
            <div key={seller.id} className={`row row--between${seller.flagged ? ' notice notice--error' : ''}`}>
              <b>{seller.flagged ? '⚠️ ' : ''}{seller.name}</b>
              <span className="faint">{seller.wrong} wrong of {seller.decided} decided · {seller.claims} claims</span>
            </div>
          ))}
      </div>
      <div className="card card--pad stack">
        <b>Last 30 days: {data.cases} photos the scan read as several</b>
        <span>{data.agreed} sold as several (learned) · {data.accepted} "1 item" the check agreed with (learned) · {data.review} needed a decision</span>
        <span className="faint">
          Pictures known: {data.remembered} ({data.byOperator} decided by an operator)
          {categories.length > 0 ? ` · ${categories.map(([name, n]) => `${name} ${n}`).join(' · ')}` : ''}
        </span>
      </div>
      <div className="row" role="tablist" style={{ flexWrap: 'wrap', gap: 6 }}>
        {(['all', 'review', 'one', 'several'] as Filter[]).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={filter === key}
            className={`btn btn--sm${filter === key ? '' : ' btn--quiet'}`} onClick={() => setFilter(key)}>
            {{ all: 'All', review: 'Waiting on a decision', one: 'Seller said 1 item', several: 'Seller sold as several' }[key]}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="muted">Nothing here.</p>}
      {shown.map((row) => <CaseCard key={`${row.id}-${row.at}`} row={row} onDone={load} />)}
    </div>
  );
}

function CaseCard({ row, onDone }: { row: PhotoCaseRow; onDone: () => void }) {
  const [items, setItems] = useState(String(row.seller === 'one_override' ? Math.max(2, row.scanFound) : row.sellerCount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const outcome = row.review
    ? (row.review.verdict === 'fine'
      ? { label: `Fine ✓ ${row.review.by}`, tone: 'ok' }
      : { label: `Corrected: ${row.review.items} ${row.review.items === 1 ? 'item' : 'items'}`, tone: row.review.items === 1 ? 'ok' : 'danger' })
    : row.outcome === 'review' && row.check && row.check.status !== 'open'
    ? { label: row.check.status === 'removed' ? 'Decided: several' : 'Decided: 1 item', tone: row.check.status === 'removed' ? 'danger' : 'ok' }
    : OUTCOME[row.outcome];
  const check = row.opinion
    ? `${row.opinion.source === 'memory' ? 'known' : 'AI'}: ${row.opinion.items}`
    : row.seller === 'one_override' ? 'AI: no answer' : 'not asked';
  const correct = async (count: number | 'fine') => {
    setBusy(true); setError(null);
    try {
      if (count === 'fine') await admin.photoFine(row.listingId);
      else await admin.photoCorrect(row.listingId, count);
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  };
  const fixOpen = row.fix && !row.fix.fixedAt && !row.fix.cancelledAt;
  return (
    <div className="card card--pad stack" style={{ gap: 8 }}>
      <div className="row row--between" style={{ flexWrap: 'wrap', gap: 6 }}>
        <a href={`/listing/${row.listingId}`} target="_blank" rel="noreferrer"><b>{row.title}</b></a>
        <span className={`badge badge--${outcome.tone}`}>{outcome.label}</span>
      </div>
      <span className="faint">
        {row.sellerFlagged ? '⚠️ ' : ''}{row.sellerName} · {row.category} · {timeAgo(row.at)}{row.gone ? ' · listing removed' : ''}
      </span>
      <AdminPhotos photos={row.photos} title={row.title} />
      <span>
        Scan: {row.scanFound} items · Seller: {CHOICE[row.seller]}{row.seller !== 'one_override' ? ` (${row.sellerCount})` : ''} · Check: {check} · Fee now: {row.chargedNow}
      </span>
      {row.known && <span className="faint">Figmark knows this picture as {row.known.items} {row.known.items === 1 ? 'item' : 'items'} ({row.known.by === 'operator' ? 'an operator decided' : 'learned on its own'}).</span>}
      {fixOpen && (
        <span className="notice notice--warn">
          Sent to the seller to fix {timeAgo(row.fix!.requestedAt)}{row.paused ? ' - paused off sale' : ''}: “{row.fix!.note}”
        </span>
      )}
      {row.fix?.fixedAt && <span className="faint">✓ The seller fixed it {timeAgo(row.fix.fixedAt)}.</span>}
      {error && <p className="notice notice--error">{error}</p>}
      {!row.gone && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void correct('fine')}
            title="What the seller listed is what the photo shows. Learned, and any fix request withdrawn.">✓ Fine</button>
          <span className="faint">or correct it - the photo really shows:</span>
          <button type="button" className="btn btn--sm btn--quiet" disabled={busy} onClick={() => void correct(1)}>1 item</button>
          <input type="number" min={2} max={500} value={items} onChange={(event) => setItems(event.target.value)}
            aria-label="How many items" style={{ width: 72 }} />
          <button type="button" className="btn btn--sm btn--quiet" disabled={busy || !(Number(items) >= 2)} onClick={() => void correct(Number(items))}>items</button>
          {fixOpen
            ? <button type="button" className="btn btn--sm btn--quiet" disabled={busy}
              onClick={() => void admin.listingFix(row.listingId, { cancel: true }).then(onDone).catch(() => undefined)}>Withdraw fix request</button>
            : <button type="button" className="btn btn--sm btn--danger" disabled={busy} onClick={() => setFixing(true)}>Send to seller to fix</button>}
        </div>
      )}
      {fixing && <FixRequest listingId={row.listingId} title={row.title} onClose={() => setFixing(false)} onSent={() => { setFixing(false); onDone(); }} />}
    </div>
  );
}
