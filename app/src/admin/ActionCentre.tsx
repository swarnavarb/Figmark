import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError, admin, type ActionCentre as Centre, type ActionItem, type AdminUserRow } from './api';
import { goOps } from './nav';
import { formatMoney, timeAgo } from '../format';
import { Icon } from '../components/Icon';

/**
 * The action centre: everything across Figmark that needs an operator, each
 * one said simply with what to do, then a health report, a way to look anyone
 * up, and a few charts of the last two weeks.
 */

const QUEUES_CHANGED = 'figmark:ops-queues';

const URGENCY: Record<ActionItem['urgency'], { label: string; icon: string }> = {
  now: { label: 'Do this now', icon: '🔴' },
  today: { label: 'Decide today', icon: '🟠' },
  soon: { label: 'When you can', icon: '🔵' },
};

const SCORE = {
  good: { icon: '✅', text: 'Figmark is healthy' },
  watch: { icon: '🟠', text: 'Figmark needs a look' },
  bad: { icon: '🔴', text: 'Something needs fixing' },
} as const;

export function ActionCentre({ stamp }: { stamp: number }) {
  const [data, setData] = useState<Centre | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    admin.actionCentre()
      .then((next) => {
        setData(next);
        setError(null);
      })
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the action centre.'));
  }, []);

  useEffect(() => load(), [load, stamp]);
  useEffect(() => {
    window.addEventListener(QUEUES_CHANGED, load);
    return () => window.removeEventListener(QUEUES_CHANGED, load);
  }, [load]);

  if (error && !data) return <p className="notice notice--error">{error}</p>;
  if (!data) return <span className="skel ac__skel" aria-busy="true" aria-label="Loading the action centre" />;

  const todo = data.items.filter((item) => item.urgency !== 'soon');
  const later = data.items.filter((item) => item.urgency === 'soon');
  const score = SCORE[data.health.score];

  return (
    <section className="ac" aria-labelledby="ac-title">
      <div className="ac__head">
        <h2 id="ac-title">Action centre</h2>
        <span className={`ac__score ac__score--${data.health.score}`}>{score.icon} {score.text}</span>
      </div>

      <div className="ac__todo">
        <h3>{todo.length ? `You have ${todo.length} thing${todo.length === 1 ? '' : 's'} to do` : 'Nothing needs you right now 🎉'}</h3>
        {todo.length === 0 && <p className="muted">When someone breaks a rule, a dispute runs late, or a person asks for help, it shows up here.</p>}
        <ul className="ac__list">
          {todo.map((item) => <Action key={item.id} item={item} />)}
        </ul>
        {later.length > 0 && (
          <>
            <h3 className="ac__later">Also worth a look</h3>
            <ul className="ac__list">
              {later.map((item) => <Action key={item.id} item={item} />)}
            </ul>
          </>
        )}
      </div>

      <div className="ac__grid">
        <div className="card card--pad ac__health">
          <h3>Health report</h3>
          <ul>
            {data.health.items.map((item) => (
              <li key={item.label} className={`ac__check ac__check--${item.state}`}>
                <span className="ac__dot" aria-hidden="true" />
                <span><strong>{item.label}</strong><span>{item.says}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <PersonLookup />
      </div>

      <div className="ac__charts">
        <Chart title="New people" values={data.charts.signups} hint="People who joined each day" />
        <Chart title="Warnings sent" values={data.charts.warnings} hint="Warnings we sent to people for breaking a rule" tone="warn" />
        <Chart title="Your decisions" values={data.charts.decisions} hint="Decisions made on warning signs" />
        <Chart title="Alerts for admins" values={data.charts.alerts} hint="Things that needed an admin" tone="warn" />
        <Chart title="Disputes opened" values={data.charts.disputes} hint="New disputes each day" tone="bad" />
        <Chart title="Money to Figmark" values={data.charts.moneyMinor} hint="Fees paid to Figmark each day" money />
      </div>
    </section>
  );
}

function Action({ item }: { item: ActionItem }) {
  const urgency = URGENCY[item.urgency];
  return (
    <li className={`ac__item ac__item--${item.urgency}`}>
      <div className="ac__item-main">
        <span className="ac__chip">{urgency.icon} {urgency.label}{item.at && item.urgency !== 'soon' ? ` · waiting ${timeAgo(item.at)}` : ''}</span>
        <strong className="ac__title">{item.title}</strong>
        <p className="ac__what">{item.what}</p>
        <p className="ac__do"><span aria-hidden="true">👉 </span><b>What to do:</b> {item.todo}</p>
      </div>
      <button type="button" className="btn btn--sm ac__go" onClick={() => goOps(item.link)}>
        {item.button} <Icon name="right" size={14} />
      </button>
    </li>
  );
}

/** Look anyone up and open their account: behaviour, history and chats. */
function PersonLookup() {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<AdminUserRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);

  async function search(event?: FormEvent) {
    event?.preventDefault();
    const q = query.trim();
    if (!q) return;
    const ticket = ++asked.current;
    setBusy(true);
    try {
      const found = await admin.users(q);
      if (ticket === asked.current) setRows(found.users.slice(0, 6));
    } catch {
      if (ticket === asked.current) setRows([]);
    } finally {
      if (ticket === asked.current) setBusy(false);
    }
  }

  return (
    <div className="card card--pad ac__lookup">
      <h3>Check a person</h3>
      <p className="muted">See how someone behaves, what they did before, and their chats.</p>
      <form className="ac__search" onSubmit={search}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, email, phone or @username"
          aria-label="Find a person" />
        <button type="submit" className="btn btn--sm" disabled={busy || !query.trim()}>{busy ? 'Looking…' : 'Find'}</button>
      </form>
      {rows && (rows.length === 0 ? <p className="muted">Nobody found.</p> : (
        <ul className="ac__people">
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => goOps(`users/${row.id}`)}>
                <span><strong>{row.displayName}</strong><span className="faint">{row.email}</span></span>
                {row.needsReview ? <span className="badge badge--danger">⚠️ needs a decision</span>
                  : row.warnings.length ? <span className="badge badge--warn">⚠️ {row.warnings.length} warning sign{row.warnings.length === 1 ? '' : 's'}</span>
                  : row.suspended ? <span className="badge badge--warn">suspended</span> : <span className="badge badge--ok">no problems</span>}
              </button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

const dayLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Chart({ title, values, hint, tone, money }: {
  title: string; values: number[] | null; hint: string; tone?: 'warn' | 'bad'; money?: boolean;
}) {
  if (!values) {
    return <div className="card card--pad ac__chart"><h4>{title}</h4><p className="muted">Could not be counted.</p></div>;
  }
  const max = Math.max(...values, 1);
  const total = values.reduce((sum, n) => sum + n, 0);
  const show = (n: number) => (money ? formatMoney(n) : String(n));
  const now = Date.now();
  const dateOf = (index: number) => dayLabel.format(new Date(now - (values.length - 1 - index) * 86_400_000));
  return (
    <div className={`card card--pad ac__chart${tone ? ` ac__chart--${tone}` : ''}`}>
      <div className="ac__chart-head">
        <h4>{title}</h4>
        <strong>{show(total)}</strong>
      </div>
      <div className="ac__bars" role="img" aria-label={`${title}: ${show(total)} in the last ${values.length} days.`}>
        {values.map((value, index) => (
          <span key={index} className="ac__bar" title={`${dateOf(index)}: ${show(value)}`}>
            <span style={{ height: value === 0 ? undefined : `${Math.max(8, (value / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <span className="faint ac__chart-hint">{hint} · last {values.length} days</span>
    </div>
  );
}
