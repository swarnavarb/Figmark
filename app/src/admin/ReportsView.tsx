import { useCallback, useEffect, useState } from 'react';
import {
  DECISIONS_FOR, DECISION_LABELS, LISTING_DECISION_LABELS, REPORT_TARGET_LABELS, type ClaimRecord, type ContentReport, type ReportDecision,
} from '@shared/moderation';
import { ApiRequestError, admin } from './api';
import { useOpsFocus, useOpsTarget } from './nav';
import { timeAgo } from '../format';
import { FixRequest } from './FixRequest';
import { AdminPhotos } from './AdminPhotos';
import { SkelRows } from '../components/PageSkeletons';

type Row = ContentReport & { authorName: string; claimRecord?: ClaimRecord | null; photos?: string[] };

/** A decision's name: a listing check is not about taking anything down. */
const labelFor = (row: ContentReport, decision: ReportDecision) =>
  (row.targetType === 'listing' ? LISTING_DECISION_LABELS[decision] : undefined) ?? DECISION_LABELS[decision];

/**
 * Disputed reviews and comments, and authors asking for their own to be
 * validated - one queue, open ones first.
 *
 * A dispute is answered Kept or Removed. A validation request is answered
 * Validated (the review or comment shows a mark saying Figmark checked it)
 * or Not validated (it stays up, unmarked).
 */
export function ReportsView() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  useOpsFocus(useOpsTarget(), Boolean(rows));

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows((await admin.reports()).reports);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the reports.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (error) return <p className="notice notice--error">{error}</p>;
  if (!rows) return <SkelRows n={6} />;

  const open = rows.filter((row) => row.status === 'open');
  const done = rows.filter((row) => row.status !== 'open');

  return (
    <div className="stack">
      <p className="faint">
        {open.length} waiting · {done.length} decided
      </p>
      {open.length === 0 && <p className="muted">Nothing waiting. Nobody has disputed a review or comment.</p>}
      {open.map((row) => <div key={row.id} id={`ops-${row.id}`}><ReportCard row={row} onDone={load} /></div>)}
      {done.length > 0 && (
        <button type="button" className="btn btn--quiet" style={{ justifySelf: 'start' }}
          onClick={() => setShowDone((now) => !now)}>
          {showDone ? 'Hide decided' : `Show decided (${done.length})`}
        </button>
      )}
      {showDone && done.map((row) => <ReportCard key={row.id} row={row} onDone={load} />)}
    </div>
  );
}

function ReportCard({ row, onDone }: { row: Row; onDone: () => void | Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<ReportDecision | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: ReportDecision) {
    setBusy(decision);
    setError(null);
    try {
      await admin.resolveReport(row.id, { decision, note: note.trim() });
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that decision.');
    } finally {
      setBusy(null);
    }
  }

  const isOpen = row.status === 'open';
  return (
    <div className="card card--pad stack">
      <div className="row row--between">
        <b>
          {row.targetType === 'listing' ? '🔍 Photo check' : row.kind === 'validate' ? '✅ Validation request' : '⚠️ Dispute'} · {REPORT_TARGET_LABELS[row.targetType]}
        </b>
        <span className={`badge badge--${isOpen || row.status === 'disputed' ? 'warn' : row.status === 'removed' ? 'danger' : 'ok'}`}>
          {isOpen ? 'Open' : row.status === 'disputed' ? 'With a community manager' : labelFor(row, row.status as ReportDecision)}
        </span>
      </div>
      <blockquote className="notice" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{row.excerpt}</blockquote>
      <span className="faint">
        {row.targetType === 'listing' ? `Listed by ${row.authorName} · raised by the photo scan` : <>Written by {row.authorName} · {row.kind === 'validate' ? 'asked by its author' : `disputed by ${row.reporterName}`}</>}
        {' · '}{timeAgo(row.createdAt)}
      </span>
      <p style={{ margin: 0 }}><b>Why:</b> {row.reason}</p>
      {row.targetType === 'listing' && <AdminPhotos photos={row.photos ?? []} title={row.excerpt} />}
      {row.targetType === 'listing' && <PhotoCheck row={row} />}
      {row.targetType === 'listing' && <SendToFix row={row} />}
      {row.targetType === 'listing'
        ? <a className="faint" href={`/listing/${row.targetId}`} target="_blank" rel="noreferrer">Open the listing and its photo</a>
        : <span className="faint">Where: {row.targetType} {row.targetId} on {row.parentId}</span>}

      {isOpen ? (
        <>
          <label className="field">
            <span>Note to the people involved (optional)</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </label>
          {error && <p className="notice notice--error">{error}</p>}
          <div className="row">
            {DECISIONS_FOR[row.kind].map((decision) => (
              <button key={decision} type="button" disabled={busy !== null}
                className={`btn btn--sm${decision === 'removed' ? ' btn--danger' : decision === 'kept' || decision === 'declined' ? ' btn--quiet' : ''}`}
                onClick={() => void decide(decision)}>
                {busy === decision ? 'Saving…' : labelFor(row, decision)}
              </button>
            ))}
          </div>
        </>
      ) : row.status === 'disputed' ? (
        <span className="faint">Still up, marked as under dispute, until the community manager decides.</span>
      ) : (
        <span className="faint">
          Decided {row.resolvedAt ? timeAgo(row.resolvedAt) : ''}{row.resolvedBy ? ` by ${row.resolvedBy}` : ''}
          {row.resolutionNote ? ` · “${row.resolutionNote}”` : ''}
        </span>
      )}
    </div>
  );
}

/**
 * A seller's "it's 1 item" on a photo the scan read as several: the second
 * look at the photo, and how this seller's claims have gone before.
 */
function PhotoCheck({ row }: { row: Row }) {
  const opinion = row.photoCheck?.opinion ?? null;
  const record = row.claimRecord ?? null;
  const said = opinion === null
    ? { tone: 'warn', text: 'Not checked: the free AI could not answer. Look at the photo.' }
    : opinion.items === 1
      ? { tone: 'ok', text: opinion.source === 'memory' ? 'Decided before: this picture is 1 item.' : 'AI: 1 item - the seller looks right.' }
      : { tone: 'danger', text: `${opinion.source === 'memory' ? 'Decided before' : 'AI'}: ${opinion.items} items - the seller looks wrong.` };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <span className={`badge badge--${said.tone}`} style={{ justifySelf: 'start' }}>{said.text}</span>
      {record && record.claims > 1 && (
        <span className={record.flagged ? 'notice notice--error' : 'faint'}>
          {record.flagged ? '⚠️ Likely on purpose: ' : 'This seller: '}
          {record.wrong} of {record.decided} decided "1 item" claims were wrong ({record.claims} made).
        </span>
      )}
    </div>
  );
}

/** Any Photo check's listing can be sent back to its seller to fix, paused or not. */
function SendToFix({ row }: { row: Row }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  if (sent) return <span className="faint">✓ Sent to the seller to fix.</span>;
  return (
    <>
      <button type="button" className="btn btn--sm btn--quiet" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>Send to seller to fix…</button>
      {open && <FixRequest listingId={row.targetId} title={row.excerpt} onClose={() => setOpen(false)} onSent={() => { setOpen(false); setSent(true); }} />}
    </>
  );
}
