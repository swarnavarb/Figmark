import { useEffect, useState } from 'react';
import { ApiRequestError, admin } from './api';
import { timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';

type Summary = Awaited<ReturnType<typeof admin.photoLearning>>;

const CHOICE: Record<Summary['recent'][number]['seller'], string> = {
  one: '1 item',
  one_override: '1 item (said so)',
  copies: 'copies in stock',
  set: 'as a set',
  pieces: 'individually',
};

/**
 * What the sell form's photo check has learned (api/src/photo-check.ts).
 *
 * When the scan sees several things in a photo, it asks again - of photos
 * confirmed before, or of the free AI. Every such listing is logged with what
 * the seller chose; where the AI and the seller agree, or an operator decides
 * a "Photo check" report, the photo is remembered and the next seller who
 * lists it is answered at once.
 */
export function PhotoLearningView() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    admin.photoLearning().then(setData).catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load it.'));
  }, []);
  if (error) return <p className="notice notice--error">{error}</p>;
  if (!data) return <SkelRows n={4} />;
  const agreement = data.checked ? Math.round((data.sellersAgreed / data.checked) * 100) : null;
  const categories = Object.entries(data.byCategory).sort((a, b) => b[1] - a[1]);
  return (
    <div className="stack">
      <div className="card card--pad stack">
        <b>Photos remembered: {data.remembered}</b>
        <span className="faint">{data.byOperator} decided by an operator, the rest agreed by the AI and the seller.</span>
        {categories.length > 0 && <span className="faint">{categories.map(([name, n]) => `${name} ${n}`).join(' · ')}</span>}
      </div>
      <div className="card card--pad stack">
        <b>Last 30 days</b>
        <span>{data.cases} listings where the scan saw several things · {data.checked} checked again</span>
        <span>The AI said 1 item for {data.aiSaidOne} · sellers agreed with it {agreement === null ? '-' : `${agreement}%`} of the time</span>
      </div>
      {data.recent.length === 0
        ? <p className="muted">Nothing yet. Listings whose photo the scan reads as several things show here.</p>
        : data.recent.map((entry) => (
          <div key={entry.id} className="card card--pad row row--between">
            <span>
              <a href={`/listing/${entry.listingId}`} target="_blank" rel="noreferrer">{entry.title}</a>
              <span className="faint"> · {entry.category} · {timeAgo(entry.at)}</span>
            </span>
            <span className="faint">
              scan {entry.scanFound} · {entry.opinion ? `${entry.opinion.source === 'memory' ? 'memory' : 'AI'} ${entry.opinion.items}` : 'not checked'} · seller: {CHOICE[entry.seller]}
            </span>
          </div>
        ))}
    </div>
  );
}
