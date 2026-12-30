import { clip } from '@shared/clip';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, admin, type PhotoDnaRow } from './api';
import { timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';
import { useConfirm } from '../components/ui';

const STATE: Record<PhotoDnaRow['state'], { label: string; tone: string }> = {
  doubt: { label: 'Scanner unsure', tone: 'warn' },
  none: { label: 'No product (scanner)', tone: 'accent' },
  card: { label: 'Share card', tone: 'accent' },
  removed: { label: 'Deleted by staff', tone: 'danger' },
  kept: { label: 'On, by staff', tone: 'ok' },
  added: { label: 'Added by the poster', tone: 'ok' },
};

/** Where a photo's Product DNA page is, so staff can see it the way people do. */
const pageOf = (row: PhotoDnaRow) => {
  const query = new URLSearchParams({ u: row.url });
  if (row.about) query.set('a', row.about);
  if (row.by) query.set('b', row.by);
  return `/dna/photo?${query.toString()}`;
};

/**
 * Photos and their Product DNA. The scanner reads every photo it is asked
 * about; a picture with nothing to buy in it - a share card, a screenshot,
 * a graphic - gets no Product DNA, and one it could not tell about is put
 * here first, for staff to keep or delete. Everything decided is listed
 * below: staff overrule the poster either way.
 */
export function PhotoDnaView() {
  const [rows, setRows] = useState<PhotoDnaRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows((await admin.photoDna()).photos);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the photos.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (error) return <p className="notice notice--error">{error}</p>;
  if (!rows) return <SkelRows n={5} />;
  const doubts = rows.filter((row) => row.state === 'doubt');
  const rest = rows.filter((row) => row.state !== 'doubt');
  return (
    <div className="stack">
      <p className="faint">{doubts.length} to look at · {rest.length} decided</p>
      {doubts.length === 0 && <p className="muted">Nothing to look at. The scanner has been sure about every photo.</p>}
      {doubts.map((row) => <PhotoCard key={row.blobName} row={row} onDone={load} />)}
      {rest.length > 0 && (
        <button type="button" className="btn btn--quiet" style={{ justifySelf: 'start' }} onClick={() => setShowAll((now) => !now)}>
          {showAll ? 'Hide decided' : `Show decided (${rest.length})`}
        </button>
      )}
      {showAll && rest.map((row) => <PhotoCard key={row.blobName} row={row} onDone={load} />)}
    </div>
  );
}

function PhotoCard({ row, onDone }: { row: PhotoDnaRow; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState<'removed' | 'kept' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const decide = async (state: 'removed' | 'kept') => {
    if (state === 'removed' && !(await confirm({
      title: 'Delete the Product DNA of this photo?', body: 'It goes from every post that shows it, for everybody.', action: 'Delete', danger: true,
    }))) return;
    setBusy(state);
    setError(null);
    try {
      await admin.decidePhotoDna(row.url, state);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(null);
    }
  };
  const state = STATE[row.state];
  const open = row.state === 'doubt';
  const closed = row.state === 'removed' || row.state === 'none' || row.state === 'card';
  return (
    <div className="card card--pad stack">
      {dialog}
      <div className="row row--between">
        <b>{open ? '🧬 Does this photo show a product?' : '🧬 Photo'}</b>
        <span className={`badge badge--${state.tone}`}>{state.label}</span>
      </div>
      <div className="row" style={{ gap: 12, alignItems: 'center' }}>
        <img src={row.url} alt="" width={96} height={96} loading="lazy" style={{ borderRadius: 10, objectFit: 'cover', flex: 'none' }} />
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          {row.why && <span><b>Why</b> {row.why}</span>}
          {row.about && <span className="faint" style={{ overflowWrap: 'anywhere' }}>“{row.about.length > 140 ? `${clip(row.about, 137)}…` : row.about}”</span>}
          <span className="faint">{timeAgo(row.at)}{row.decidedBy ? ` · by ${row.decidedBy}` : ''}</span>
        </div>
      </div>
      {error && <p className="notice notice--error">{error}</p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <a className="btn btn--sm btn--quiet" href={pageOf(row)} target="_blank" rel="noreferrer">See its Product DNA page</a>
        {!closed && (
          <button type="button" className="btn btn--sm btn--danger" disabled={busy !== null} onClick={() => void decide('removed')}>
            {busy === 'removed' ? 'Deleting…' : 'Delete Product DNA'}
          </button>
        )}
        {(open || closed) && (
          <button type="button" className="btn btn--sm btn--ok" disabled={busy !== null} onClick={() => void decide('kept')}>
            {busy === 'kept' ? 'Saving…' : open ? 'It shows a product: keep' : 'Add Product DNA'}
          </button>
        )}
      </div>
    </div>
  );
}
