import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, admin, type ActionItem, type OpsAlert, type WarningSentRow } from './api';
import { LimitsView } from './LimitsView';
import { goOps, useOpsTarget, warningsOf } from './nav';
import { timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';

/**
 * Everything the automatic warnings do, on one screen: the alerts raised for
 * the team, with the accounts that still need a decision first; the warnings
 * sent to people; and the limits behind both. The tab is in the address
 * ("#warnings/sent"), so other screens can link to one.
 */

const TABS = [['alerts', 'Alerts to admins'], ['sent', 'Warnings sent'], ['settings', 'Settings']] as const;
const QUEUES_CHANGED = 'figmark:ops-queues';

interface Data { waiting: ActionItem[]; sent: WarningSentRow[]; alerts: OpsAlert[] }

export function WarningsView() {
  const target = useOpsTarget();
  const tab = TABS.find(([id]) => id === target)?.[0] ?? 'alerts';
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [warnings, inbox] = await Promise.all([admin.warnings(), admin.inbox()]);
      setData({ ...warnings, alerts: inbox.items });
      setError(null);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the warnings.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function done(id: string) {
    setBusy(id);
    try {
      await admin.inboxDone(id);
      window.dispatchEvent(new Event(QUEUES_CHANGED));
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <div className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={`tab${tab === id ? ' is-on' : ''}`} aria-pressed={tab === id} onClick={() => goOps(`warnings/${id}`)}>
            {label}{id === 'alerts' && data && data.waiting.length > 0 ? ` (${data.waiting.length})` : ''}
          </button>
        ))}
      </div>
      {tab === 'settings' ? <LimitsView /> : (
        <>
          {error && <p className="notice notice--error" role="alert">{error}</p>}
          {!data ? (error ? null : <SkelRows n={5} />)
            : tab === 'sent' ? <Sent rows={data.sent} /> : <Alerts data={data} busy={busy} onDone={done} />}
        </>
      )}
    </div>
  );
}

function Alerts({ data, busy, onDone }: { data: Data; busy: string | null; onDone: (id: string) => Promise<void> }) {
  const waiting = new Set(data.waiting.map((item) => item.link));
  // An account still waiting is above already, however many alerts it raised.
  const earlier = data.alerts.filter((alert) => alert.done || !waiting.has(alert.link));
  return (
    <>
      <h2>Needs your decision</h2>
      {data.waiting.length === 0 ? <p className="muted">Nobody is waiting for a decision.</p> : (
        <div className="card">
          {data.waiting.map((item) => {
            const habit = item.id.startsWith('habit:') ? item.id.slice('habit:'.length) : null;
            return (
              <div key={item.id} className="warnlist__item">
                <strong>{item.title}</strong>
                <p>{item.what}</p>
                <span><b>What to do:</b> {item.todo}</span>
                {item.at && <span className="faint">{timeAgo(item.at)}</span>}
                <div className="warnlist__acts">
                  <button type="button" className="btn btn--sm" onClick={() => goOps(warningsOf(item.link))}>{item.button}</button>
                  {habit && (
                    <button type="button" className="btn btn--sm btn--ghost" disabled={busy !== null} onClick={() => void onDone(habit)}>
                      {busy === habit ? 'Saving…' : 'Nothing wrong, mark done'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <h2>All other alerts</h2>
      {earlier.length === 0 ? <p className="muted">No other alerts.</p> : (
        <div className="card">
          {earlier.map((alert) => (
            <div key={alert.id} className="warnlist__item">
              <strong>{alert.title}</strong>
              <p>{alert.body}</p>
              <span className="faint">{alert.done ? '✓ Done · ' : ''}{timeAgo(alert.at)}</span>
              <div className="warnlist__acts">
                <button type="button" className="btn btn--sm btn--ghost" onClick={() => goOps(alert.kind === 'behaviour' ? warningsOf(alert.link) : alert.link)}>Open</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Sent({ rows }: { rows: WarningSentRow[] }) {
  if (rows.length === 0) return <p className="muted">No warnings sent yet. Each one the system sends is listed here, with what it said.</p>;
  return (
    <>
      <p className="faint" style={{ margin: 0 }}>What the system told people, newest first.</p>
      <div className="card">
        {rows.map((row) => (
          <div key={row.id} className="warnlist__item">
            <strong>{row.name}</strong>
            <span>{row.title}</span>
            <p>{row.body}</p>
            <span className="faint">{timeAgo(row.at)}</span>
            <div className="warnlist__acts">
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => goOps(`users/${row.userId}/warnings`)}>Open their account</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
