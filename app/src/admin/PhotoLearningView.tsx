import { useEffect, useState } from 'react';
import { WRONG_CLAIMS_FLAG } from '@shared/moderation';
import { ApiRequestError, admin } from './api';
import { timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';

type Summary = Awaited<ReturnType<typeof admin.photoLearning>>;

/**
 * Sellers' "it's 1 item" on photos the scan read as several, and what
 * Figmark has learned from deciding them (api/src/photo-check.ts).
 *
 * Each claim is checked once - of an earlier decision on the same picture,
 * or of the free AI - and lands in Reports as a "Photo check" to decide.
 * Only those decisions are learned: the next seller who lists a decided
 * picture is answered from it. Sellers whose claims keep being overruled are
 * listed first: that is a seller doing it on purpose.
 */
export function PhotoLearningView() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    admin.photoLearning().then(setData).catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load it.'));
  }, []);
  if (error) return <p className="notice notice--error">{error}</p>;
  if (!data) return <SkelRows n={4} />;
  const categories = Object.entries(data.byCategory).sort((a, b) => b[1] - a[1]);
  const flagged = data.sellers.filter((seller) => seller.flagged);
  return (
    <div className="stack">
      <div className="card card--pad stack">
        <b>Sellers to watch</b>
        <span className="faint">Flagged at {WRONG_CLAIMS_FLAG} or more "1 item" claims overruled.</span>
        {data.sellers.length === 0
          ? <span className="muted">No seller's claim has been overruled yet.</span>
          : data.sellers.map((seller) => (
            <div key={seller.id} className={`row row--between${seller.flagged ? ' notice notice--error' : ''}`}>
              <b>{seller.flagged ? '⚠️ ' : ''}{seller.name}</b>
              <span className="faint">{seller.wrong} wrong of {seller.decided} decided · {seller.claims} claims</span>
            </div>
          ))}
        {flagged.length > 0 && <span className="faint">{flagged.length} likely doing it on purpose.</span>}
      </div>
      <div className="card card--pad stack">
        <b>Last 30 days</b>
        <span>{data.claims} "1 item" claims on photos the scan read as several · {data.checked} checked</span>
        <span>AI said 1 item for {data.aiSaidOne} · answered from earlier decisions {data.fromMemory}</span>
      </div>
      <div className="card card--pad stack">
        <b>Pictures learned: {data.remembered}</b>
        <span className="faint">Each from an operator's decision on a Photo check.</span>
        {categories.length > 0 && <span className="faint">{categories.map(([name, n]) => `${name} ${n}`).join(' · ')}</span>}
      </div>
      {data.recent.map((entry) => (
        <div key={entry.id} className="card card--pad row row--between">
          <span>
            <a href={`/listing/${entry.listingId}`} target="_blank" rel="noreferrer">{entry.title}</a>
            <span className="faint"> · {entry.category} · {timeAgo(entry.at)}</span>
          </span>
          <span className="faint">
            scan {entry.scanFound} · {entry.opinion ? `${entry.opinion.source === 'memory' ? 'decided before' : 'AI'}: ${entry.opinion.items}` : 'not checked'}
          </span>
        </div>
      ))}
    </div>
  );
}
