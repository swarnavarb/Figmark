import { useCallback, useEffect, useState } from 'react';
import { NEEDS_WORDS, SANCTION_LABELS, XP_PENALTY } from '@shared/disputes';
import { ApiRequestError, admin, type ActionChange, type PendingAction, type RepeatedTarget } from './api';
import { useOpsFocus, useOpsTarget } from './nav';
import { api as marketplace, type ForumRow } from '../api';
import { timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';
import { Select } from '../components/Select';

/**
 * Every action community managers asked for, waiting for Figmark.
 *
 * A manager only taps: a warning post, a rating cut, an alert banner, XP taken
 * away, removing the disputed content. Each lands here once the dispute is
 * final, and nothing happens to anybody until an admin approves it - wording
 * it, and setting how long or how hard, on the way through.
 *
 * An account that more than one dispute asked about is said first, so the
 * admin can read those disputes together and decide about the account as a
 * whole.
 */
export function ApprovalsView() {
  const [actions, setActions] = useState<PendingAction[] | null>(null);
  const [repeated, setRepeated] = useState<RepeatedTarget[]>([]);
  const [forums, setForums] = useState<ForumRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useOpsFocus(useOpsTarget(), Boolean(actions));

  const load = useCallback(async () => {
    try {
      const body = await admin.actions();
      setActions(body.actions);
      setRepeated(body.repeated ?? []);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the approvals.');
    }
  }, []);

  useEffect(() => {
    void load();
    marketplace.forums().then((body) => setForums(body.forums)).catch(() => setForums([]));
  }, [load]);

  async function decide(action: PendingAction, approve: boolean, change: ActionChange) {
    setBusy(action.id);
    setError(null);
    try {
      await admin.decideAction(action.id, { approve, ...change });
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not record that.');
    } finally {
      setBusy(null);
    }
  }

  if (!actions && !error) return <SkelRows n={6} />;
  const pending = (actions ?? []).filter((entry) => entry.status === 'pending');
  const done = (actions ?? []).filter((entry) => entry.status !== 'pending');
  // Requests about a repeated account first, grouped together.
  const repeatOrder = new Map(repeated.map((entry, i) => [entry.targetUserId, i]));
  const ordered = [...pending].sort((a, b) =>
    (repeatOrder.get(a.sanction.targetUserId) ?? Infinity) - (repeatOrder.get(b.sanction.targetUserId) ?? Infinity));

  return (
    <div className="stack">
      <p className="faint">
        Actions community managers asked for after a dispute. Nothing has been done to anyone yet: each one runs only
        when you approve it. Disputes won and lost are already counted on profiles and shop pages.
      </p>
      {repeated.length > 0 && (
        <div className="notice notice--warn" role="alert">
          <b>⚠️ The same account, from more than one dispute.</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {repeated.map((entry) => (
              <li key={entry.targetUserId}>
                {entry.targetName}: {entry.actions} request{entry.actions === 1 ? '' : 's'} from {entry.disputes} disputes
              </li>
            ))}
          </ul>
          <span className="faint">Read those disputes together before deciding.</span>
        </div>
      )}
      {error && <p className="notice notice--error">{error}</p>}
      {pending.length === 0 && <p className="muted">Nothing waiting.</p>}
      {ordered.map((action) => (
        <div key={action.id} id={`ops-${action.id}`}>
          <ApprovalCard action={action} forums={forums} busy={busy === action.id}
            repeat={repeated.find((entry) => entry.targetUserId === action.sanction.targetUserId) ?? null} onDecide={decide} />
        </div>
      ))}
      {done.length > 0 && (
        <div className="card">
          {done.slice(0, 50).map((action) => (
            <div key={action.id} className="userrow" style={{ cursor: 'default' }}>
              <div className="userrow__main">
                <span className="userrow__name">{SANCTION_LABELS[action.sanction.kind]} · {action.targetName}</span>
                <span className="userrow__meta">{action.decidedBy} · {action.decidedAt ? timeAgo(action.decidedAt) : ''}{action.note ? ` · ${action.note}` : ''}</span>
              </div>
              <div className="userrow__tags">
                <span className={`badge badge--${action.status === 'approved' ? 'ok' : 'warn'}`}>{action.status}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ApprovalCard({ action, forums, busy, repeat, onDecide }: {
  action: PendingAction;
  forums: ForumRow[];
  busy: boolean;
  repeat: RepeatedTarget | null;
  onDecide: (action: PendingAction, approve: boolean, change: ActionChange) => Promise<void>;
}) {
  const { kind } = action.sanction;
  const [message, setMessage] = useState(action.sanction.message ?? '');
  const [days, setDays] = useState(String(action.sanction.days ?? 7));
  const [severity, setSeverity] = useState<'light' | 'severe'>(action.sanction.severity ?? 'light');
  const [points, setPoints] = useState(String(action.sanction.points ?? 5));
  const [forumId, setForumId] = useState(action.sanction.forumId ?? '');
  const wordsNeeded = NEEDS_WORDS.includes(kind);

  const change: ActionChange = {
    message: message.trim(),
    ...(kind === 'warning_post' || kind === 'alert_banner' ? { days: Number(days) } : {}),
    ...(kind === 'warning_post' ? { forumId: forumId || null } : {}),
    ...(kind === 'xp_deduction' ? { severity } : {}),
    ...(kind === 'rating_reduction' ? { points: Number(points) } : {}),
  };

  return (
    <div className="card card--pad stack">
      <span className="card__title">
        {SANCTION_LABELS[kind]} · {action.targetName}
        {repeat && <span className="badge badge--warn" style={{ marginLeft: 8 }}>{repeat.disputes} disputes</span>}
      </span>
      <p className="faint" style={{ margin: 0 }}>
        Requested by {action.managerName} {timeAgo(action.createdAt)} ·{' '}
        <a href={`/dispute/${action.disputeId}`} target="_blank" rel="noreferrer">read the dispute</a>
      </p>
      <label className="field">
        <span>{kind === 'warning_post' ? 'Warning everyone sees' : kind === 'alert_banner' ? 'Alert on their page' : 'Note to them (optional)'}</span>
        <input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)}
          placeholder={wordsNeeded ? 'Required before approving' : ''} />
      </label>
      {(kind === 'warning_post' || kind === 'alert_banner') && (
        <label className="field">
          <span>Show for (days)</span>
          <input type="number" inputMode="decimal" min={1} max={60} value={days} onChange={(e) => setDays(e.target.value)} style={{ maxWidth: 120 }} />
        </label>
      )}
      {kind === 'warning_post' && (
        <label className="field">
          <span>Where</span>
          <Select value={forumId} onChange={(e) => setForumId(e.target.value)} style={{ maxWidth: 260 }}>
            <option value="">The feed</option>
            {forums.map((forum) => <option key={forum.id} value={forum.id}>{forum.name}</option>)}
          </Select>
        </label>
      )}
      {kind === 'xp_deduction' && (
        <label className="field">
          <span>Severity</span>
          <Select value={severity} onChange={(e) => setSeverity(e.target.value as 'light' | 'severe')} style={{ maxWidth: 220 }}>
            <option value="light">Light (−{XP_PENALTY.light} XP)</option>
            <option value="severe">Severe (−{XP_PENALTY.severe} XP)</option>
          </Select>
        </label>
      )}
      {kind === 'rating_reduction' && (
        <label className="field">
          <span>Rating points</span>
          <input type="number" inputMode="decimal" min={1} max={50} value={points} onChange={(e) => setPoints(e.target.value)} style={{ maxWidth: 120 }} />
        </label>
      )}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy || (wordsNeeded && message.trim().length < 4)}
          onClick={() => void onDecide(action, true, change)}>Approve</button>
        <button className="btn btn--quiet" disabled={busy} onClick={() => void onDecide(action, false, {})}>Turn down</button>
      </div>
    </div>
  );
}
