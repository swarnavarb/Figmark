import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DISPUTE_STATUS_LABELS } from '@shared/enums';
import { ApiRequestError, api, type CommunityAppeal, type CommunityDesk } from '../api';
import { EmptyState, ErrorNotice, PageError } from '../components/ui';
import { formatDateOrdinal, formatMoney } from '../format';
import { WorkSwitcher } from '../components/WorkSwitcher';
import { PageLoading, useToast } from '../components/Feedback';
import '../styles/CommunityServicePage.css';

type Tab = 'waiting' | 'all' | 'earnings';

/**
 * Services → My Job → Community Service.
 *
 * Only community managers - the people Figmark appointed - reach it. Their
 * whole job on one screen: the disputes waiting on their decision (oldest
 * deadline first) and the held payments agreed and waiting for them to
 * release, every case they have held a round of, and what they have earned.
 * Managers never hold money - Figmark holds every protected payment.
 * And one switch: whether they are taking new disputes.
 */
export function CommunityServicePage() {
  const toast = useToast();
  const [desk, setDesk] = useState<CommunityDesk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('waiting');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDesk(await api.communityCases());
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your desk.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !desk) return <PageError message={error} />;
  if (!desk) return <PageLoading />;

  const waiting = desk.cases.filter((row) => row.waitingOnMe)
    .sort((a, b) => (a.decideBy ?? '').localeCompare(b.decideBy ?? ''));

  async function toggle() {
    setBusy(true);
    try {
      await api.communityAvailability(!desk!.manager.available);
      await load();
      toast('Availability updated.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <WorkSwitcher />
      <div className="page__head">
        <div>
          <h1>Community Service</h1>
          <p className="muted">{desk.manager.name} · community manager since {formatDateOrdinal(desk.manager.since)}</p>
        </div>
        {/* Green when new disputes can reach them, red when they cannot - the
            one thing on this desk they most need to see at a glance. */}
        <button type="button" disabled={busy} aria-pressed={desk.manager.available}
          className={`dutybtn dutybtn--${desk.manager.available ? 'on' : 'off'}`}
          onClick={() => void toggle()}>
          <span className="dutybtn__dot" aria-hidden="true" />
          {desk.manager.available ? 'Taking new disputes' : 'Not taking new disputes'}
        </button>
      </div>

      <div className="card card--pad" style={{ marginBottom: 18 }}>
        <div className="tiles tiles--big">
          <Tile value={String(waiting.length + (desk.appeals?.length ?? 0))} label="Need your decision" />
          <Tile value={String(desk.openCases)} label="Open cases" />
          <Tile value={formatMoney(desk.earnings.totalMinor, 'INR')} label="Earned" />
        </div>
        <p className="faint" style={{ margin: '12px 0 0' }}>
          {desk.stats.decided} decided
          {desk.stats.averageHoursToDecide !== null && ` · ${desk.stats.averageHoursToDecide < 1 ? 'under an hour' : `${desk.stats.averageHoursToDecide}h`} to decide on average`}
          {' '}· {desk.stats.overturned} overturned on escalation
        </p>
      </div>

      {(desk.appeals?.length ?? 0) > 0 && (
        <section id="appeals" className="stack" style={{ marginBottom: 18 }}>
          <h2 style={{ margin: 0 }}>Appeals to decide</h2>
          <p className="faint" style={{ margin: 0 }}>
            Members paused or warned for a pattern who paid to appeal. Look at what they sent and their record, then decide. They are sent your note.
          </p>
          {desk.appeals!.map((appeal) => <AppealCard key={appeal.userId} appeal={appeal} onDone={() => void load()} />)}
        </section>
      )}

      <div className="tabs" style={{ marginBottom: 14 }}>
        <button type="button" className={`tab${tab === 'waiting' ? ' is-on' : ''}`} onClick={() => setTab('waiting')}>
          Waiting {waiting.length}
        </button>
        <button type="button" className={`tab${tab === 'all' ? ' is-on' : ''}`} onClick={() => setTab('all')}>
          All {desk.cases.length}
        </button>
        <button type="button" className={`tab${tab === 'earnings' ? ' is-on' : ''}`} onClick={() => setTab('earnings')}>
          Earnings
        </button>
      </div>

      {error && <ErrorNotice message={error} />}

      {(tab === 'waiting' || tab === 'all') && (() => {
        const rows = tab === 'waiting' ? waiting : desk.cases;
        if (rows.length === 0) {
          return (
            <EmptyState title={tab === 'waiting' ? 'Nothing waiting on you' : 'No cases yet'}>
              Disputes reach you when a member picks you, when a purchase you were assigned to under buyer
              protection is disputed, or when the system assigns you one because you are available.
            </EmptyState>
          );
        }
        return (
          <ul className="rfhist cmdesk">
            {rows.map((row) => (
              <li key={row.id} className={`rfhist__row rfhist__row--${row.waitingOnMe ? 'not_received' : 'received'}`}>
                <span className="rfhist__icon" aria-hidden="true">⚖️</span>
                <span className="rfhist__body">
                  {/* The whole row opens the case: the title alone was too small a target to find. */}
                  <b><Link to={`/dispute/${row.id}`} className="rfhist__open">{row.about}{row.protected ? ' · protected' : ''}</Link></b>
                  <small>{row.raiser} vs {row.respondent} · round {row.round}{row.myRounds.length > 0 && ` (you: ${row.myRounds.join(', ')})`}</small>
                  <small>“{row.reason}”</small>
                  {row.decideBy && <small className={row.overdue ? 'is-danger' : ''}>{row.releaseDue ? 'Release by' : 'Decide by'} {formatDateOrdinal(row.decideBy)}{row.overdue ? ' - overdue' : ''}</small>}
                  <small className="rfhist__cta">Open the case chat →</small>
                </span>
                <span className="rfhist__side">
                  <span className={`badge ${row.waitingOnMe ? 'badge--danger' : row.result ? 'badge--ok' : ''}`}>
                    {row.releaseDue ? 'Release due' : row.waitingOnMe ? 'Your decision' : row.result?.how === 'settled' ? 'Settled' : DISPUTE_STATUS_LABELS[row.status]}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        );
      })()}


      {tab === 'earnings' && (desk.earnings.payments.length === 0 ? (
        <EmptyState title="Nothing earned yet">
          You earn a share of every buyer protection fee on purchases you are assigned to, and of every dispute
          and escalation fee paid on cases you hold, after Figmark's commission. Fees are set by Figmark and paid through the payment gateway.
        </EmptyState>
      ) : (
        <ul className="rfhist">
          {desk.earnings.payments.map((entry) => (
            <li key={entry.id} className="rfhist__row rfhist__row--received">
              <span className="rfhist__icon" aria-hidden="true">₹</span>
              <span className="rfhist__body">
                <b>{entry.kind === 'protection' ? 'Buyer protection' : entry.kind === 'escalation' ? 'Escalation' : entry.kind === 'appeal' ? 'Appeal' : 'Dispute'} fee</b>
                <small>{formatDateOrdinal(entry.paidAt)} · paid {formatMoney(entry.amountMinor, entry.currency)}</small>
              </span>
              <span className="rfhist__side"><b>{formatMoney(entry.shareMinor, entry.currency)}</b></span>
            </li>
          ))}
        </ul>
      ))}
    </main>
  );
}

/** One paid appeal: what stands, what they wrote and sent, and the decision. */
function AppealCard({ appeal, onDone }: { appeal: CommunityAppeal; onDone: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const what = appeal.paused.buy && appeal.paused.sell ? 'Buying and selling paused'
    : appeal.paused.buy ? 'Buying paused' : appeal.paused.sell ? 'Selling paused' : 'Warned';

  async function decide(outcome: 'restore' | 'keep') {
    setBusy(true);
    setProblem(null);
    try {
      await api.decideCommunityAppeal(appeal.userId, outcome, note.trim());
      toast(outcome === 'restore' ? `Handed back to ${appeal.name}` : `Kept as it is; ${appeal.name} is told`, 'ok');
      onDone();
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad stack" style={{ gap: 10 }}>
      <div className="row row--between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <b>{appeal.name}</b>
        <span className={`badge ${appeal.overdue ? 'badge--danger' : ''}`}>
          {appeal.decideBy ? `Decide by ${formatDateOrdinal(appeal.decideBy)}${appeal.overdue ? ' - overdue' : ''}` : 'Your decision'}
        </span>
      </div>
      <small className="faint">
        {what}{appeal.paused.reason ? `: “${appeal.paused.reason}”` : ''} · appeal {appeal.appealNumber} · raised {formatDateOrdinal(appeal.at)}
      </small>
      {appeal.warnings.length > 0 && (
        <small className="faint">{appeal.warnings.map((w) => `${w.label}: ${w.count} (limit ${w.limit})`).join(' · ')}</small>
      )}
      <blockquote style={{ margin: 0 }}>“{appeal.text}”</blockquote>
      {appeal.attachments.length > 0 && (
        <div className="shots__grid">
          {appeal.attachments.map((file, index) => (
            <a key={file.url} className="shots__item" href={file.url} target="_blank" rel="noreferrer noopener">
              <img loading="lazy" decoding="async" src={file.url} alt={file.caption || `Attachment ${index + 1}`} />
              {file.caption && <small>{file.caption}</small>}
            </a>
          ))}
        </div>
      )}
      <label className="field">
        <span>Your note to them (required)</span>
        <textarea rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)}
          placeholder="What you found, and why you decided this way" />
      </label>
      {problem && <p className="notice notice--error" style={{ margin: 0 }}>{problem}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--sm" disabled={busy || note.trim().length < 10} onClick={() => void decide('restore')}>
          Hand back buying and selling
        </button>
        <button type="button" className="btn btn--sm btn--ghost" disabled={busy || note.trim().length < 10} onClick={() => void decide('keep')}>
          Keep as it is
        </button>
      </div>
    </div>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="tile">
      <div className="tile__value" style={{ fontSize: 'var(--t-lg)' }}>{value}</div>
      <div className="tile__label">{label}</div>
    </div>
  );
}
