import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError, admin, type ActionCentre as Centre, type ActionItem, type AdminUserRow } from './api';
import { goOps, showOps, warningsOf } from './nav';
import { SECTIONS, isTab } from './sections';
import { formatMoney, timeAgo } from '../format';
import { Icon, type IconName } from '../components/Icon';

/**
 * The action centre: the operators' own coach, as a shop has one. It says the
 * one thing to do first and why, then what else needs a decision, then what to
 * keep an eye on. Every line opens the very thing it is about. Under it, a way
 * to look anyone up and a few charts of the last two weeks.
 */

const QUEUES_CHANGED = 'figmark:ops-queues';

const URGENCY: Record<ActionItem['urgency'], string> = { now: 'Do this now', today: 'Decide today', soon: 'When you can' };

/** Lines shown before "Show all". */
const SHORT = 5;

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
  const [first, ...rest] = todo;
  const score = SCORE[data.health.score];
  const watch: CoachLine[] = [
    ...data.items.filter((item) => item.urgency === 'soon').map(lineOf),
    ...data.health.items.filter((item) => item.link && item.todo).map((item) => (
      { id: item.label, icon: iconOf(item.link!), tone: item.state === 'bad' ? 'now' as const : 'soon' as const, title: item.says, todo: item.todo!, link: item.link!, note: item.label })),
  ];
  const well = data.health.items.filter((item) => item.state === 'good');

  return (
    <section className="ac" aria-labelledby="ac-title">
      <div className="ac__coach">
        <div className="ac__head">
          <span className="ac__mark" aria-hidden="true"><Icon name="spark" size={18} /></span>
          <div className="ac__intro">
            <h2 id="ac-title">Action centre</h2>
            <p>{!first ? 'Nothing needs a decision from you right now 🎉'
              : rest.length === 0 ? 'One thing needs you. Here it is.'
              : `${todo.length} things need you. Start with this one.`}</p>
          </div>
          <span className={`ac__score ac__score--${data.health.score}`}>{score.icon} {score.text}</span>
        </div>

        {first ? <FirstThing item={first} />
          : <p className="muted ac__calm">When someone breaks a rule, a dispute runs late, or a person asks for help, it shows up here.</p>}
        {rest.length > 0 && <Lines title="Then these" lines={rest.map(lineOf)} />}
        {watch.length > 0 && <Lines title="Keep an eye on" lines={watch} />}
        {well.length > 0 && (
          <div className="ac__well">
            <h3>Going well</h3>
            <ul>{well.map((item) => <li key={item.label}><Icon name="check" size={14} /><span>{item.says}</span></li>)}</ul>
          </div>
        )}
      </div>

      <PersonLookup />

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

interface CoachLine { id: string; icon: IconName; tone: ActionItem['urgency']; title: string; todo: string; link: string; note: string }

/** The icon of the screen a line opens, so it looks like where it goes. */
function iconOf(link: string): IconName {
  const [tab = '', , part] = link.split('/');
  return part === 'warnings' ? 'bell' : isTab(tab) ? SECTIONS[tab].icon : 'bell';
}

/** Where an item is dealt with: a warning, at the warnings on that account rather than the top of it. */
const sourceOf = (item: ActionItem) => (/^(behaviour|habit):/.test(item.id) ? warningsOf(item.link) : item.link);
const noteOf = (item: ActionItem) => `${URGENCY[item.urgency]}${item.at && item.urgency !== 'soon' ? ` · ${timeAgo(item.at)}` : ''}`;
const lineOf = (item: ActionItem): CoachLine => {
  const link = sourceOf(item);
  return { id: item.id, icon: iconOf(link), tone: item.urgency, title: item.title, todo: item.todo, link, note: noteOf(item) };
};

function open(link: string) {
  const [tab, target] = link.split('/');
  // Already on this screen: go down to it.
  if (tab === 'overview' && target && showOps(target)) return;
  goOps(link);
}

/** The one to do first, with why. All of it is the button. */
function FirstThing({ item }: { item: ActionItem }) {
  const link = sourceOf(item);
  return (
    <button type="button" className={`ac__first ac__tone--${item.urgency}`} onClick={() => open(link)}>
      <span className="ac__icon" aria-hidden="true"><Icon name={iconOf(link)} size={20} /></span>
      <span className="ac__firsttext">
        <span className="ac__note">{noteOf(item)}</span>
        <strong>{item.title}</strong>
        <span className="ac__what">{item.what}</span>
        <span><b>What to do:</b> {item.todo}</span>
      </span>
      <span className="btn btn--sm ac__go">{item.button} <Icon name="right" size={14} /></span>
    </button>
  );
}

function Lines({ title, lines }: { title: string; lines: CoachLine[] }) {
  const [all, setAll] = useState(false);
  return (
    <div className="ac__group">
      <h3>{title}</h3>
      <ul className="ac__lines">
        {(all ? lines : lines.slice(0, SHORT)).map((line) => (
          <li key={line.id}>
            <button type="button" className={`ac__line ac__tone--${line.tone}`} onClick={() => open(line.link)}>
              <span className="ac__icon" aria-hidden="true"><Icon name={line.icon} size={16} /></span>
              <span className="ac__linetext">
                <span className="ac__note">{line.note}</span>
                <strong>{line.title}</strong>
                <span className="ac__what">{line.todo}</span>
              </span>
              <Icon name="right" size={16} />
            </button>
          </li>
        ))}
      </ul>
      {lines.length > SHORT && (
        <button type="button" className="opsdash__link" onClick={() => setAll((now) => !now)}>{all ? 'Show fewer' : `Show all ${lines.length}`}</button>
      )}
    </div>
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
