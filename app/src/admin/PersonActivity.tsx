import { useEffect, useState } from 'react';
import { ApiRequestError, admin, type ChatLine, type ChatThread, type PersonHistory } from './api';
import { formatDate, timeAgo } from '../format';
import { SkelRows } from '../components/PageSkeletons';

/**
 * One person, in more depth: what they have done and what was done about
 * them, and their chats. Opening a chat is recorded in the audit trail.
 */

const KIND_ICON: Record<string, string> = {
  joined: '👋', bought: '🛒', sold: '💰', listed: '🏷️', review: '⭐', dispute: '⚖️', warning: '⚠️', decision: '🛡️', team: '🛠️',
};

const SHOWN = 15;

export function HistoryPanel({ id }: { id: string }) {
  const [data, setData] = useState<PersonHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    setData(null);
    admin.history(id).then(setData)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load their history.'));
  }, [id]);

  return (
    <div className="card card--pad stack">
      <span className="card__title">Their history</span>
      {error ? <p className="notice notice--error">{error}</p> : !data ? <SkelRows n={3} /> : (
        <>
          <div className="pa__facts">
            <Fact n={data.summary.purchases} label="bought" />
            <Fact n={data.summary.sales} label="sold" />
            <Fact n={data.summary.listings} label="listed" />
            <Fact n={data.summary.disputesAgainst} label="disputes against them" bad={data.summary.disputesAgainst > 0} />
            <Fact n={data.summary.warningsSent} label="warnings sent" bad={data.summary.warningsSent > 0} />
            <Fact n={data.summary.averageRating ?? '—'} label="average stars" />
          </div>
          <ul className="pa__timeline">
            {(all ? data.events : data.events.slice(0, SHOWN)).map((event, index) => (
              <li key={index} className={event.tone ? `pa__event pa__event--${event.tone}` : 'pa__event'}>
                <span className="pa__icon" aria-hidden="true">{KIND_ICON[event.kind] ?? '•'}</span>
                <span className="pa__text">{event.text}</span>
                <span className="faint pa__when" title={formatDate(event.at)}>{timeAgo(event.at)}</span>
              </li>
            ))}
          </ul>
          {data.events.length > SHOWN && (
            <button type="button" className="btn btn--quiet btn--sm" style={{ justifySelf: 'start' }} onClick={() => setAll((v) => !v)}>
              {all ? 'Show less' : `Show all ${data.events.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Fact({ n, label, bad }: { n: number | string; label: string; bad?: boolean }) {
  return (
    <span className={`pa__fact${bad ? ' pa__fact--bad' : ''}`}>
      <strong>{n}</strong>
      <span>{label}</span>
    </span>
  );
}

export function ChatsPanel({ id }: { id: string }) {
  const [threads, setThreads] = useState<ChatThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<ChatThread | null>(null);
  const [lines, setLines] = useState<ChatLine[] | null>(null);

  useEffect(() => {
    setThreads(null);
    setOpen(null);
    admin.chats(id).then((next) => setThreads(next.threads))
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load their chats.'));
  }, [id]);

  function show(thread: ChatThread) {
    setOpen(thread);
    setLines(null);
    admin.chat(id, thread.threadId).then((next) => setLines(next.messages))
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not open that chat.'));
  }

  return (
    <div className="card card--pad stack">
      <span className="card__title">Their chats {threads && <span className="faint">{threads.length}</span>}</span>
      <p className="faint">Read a chat only when you need to, for example to check a complaint. Each chat you open is written in the audit trail.</p>
      {error && <p className="notice notice--error">{error}</p>}
      {!threads ? <SkelRows n={3} /> : threads.length === 0 ? <p className="muted">No chats.</p> : open ? (
        <div className="stack">
          <button type="button" className="btn btn--quiet btn--sm" style={{ justifySelf: 'start' }} onClick={() => setOpen(null)}>← All chats</button>
          <strong>Chat with {open.with} <span className="faint">@{open.withHandle}</span></strong>
          {!lines ? <SkelRows n={3} /> : (
            <ul className="pa__chat">
              {lines.map((line) => (
                <li key={line.id} className={line.mine ? 'pa__msg pa__msg--mine' : 'pa__msg'}>
                  <span className="pa__msg-who">{line.fromName} · <span className="faint">{formatDate(line.at)}</span></span>
                  <span className="pa__msg-body">
                    {line.body || (line.photos ? `📷 ${line.photos} photo${line.photos === 1 ? '' : 's'}` : line.deal ? '🤝 A deal card' : '…')}
                    {line.body && line.photos > 0 && <span className="faint"> · 📷 {line.photos}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <ul className="pa__threads">
          {threads.map((thread) => (
            <li key={thread.threadId}>
              <button type="button" onClick={() => show(thread)}>
                <span className="pa__thread-top">
                  <strong>{thread.with}</strong>
                  <span className="faint">{timeAgo(thread.lastAt)}</span>
                </span>
                <span className="faint">{thread.asShop ? 'As their shop · ' : ''}{thread.count} message{thread.count === 1 ? '' : 's'} · {thread.last}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
