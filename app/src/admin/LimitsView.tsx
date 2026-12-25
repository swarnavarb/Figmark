import { useEffect, useState } from 'react';
import type { Pricing } from '@shared/billing';
import { DEFAULT_BEHAVIOUR, type BehaviourSettings } from '@shared/behaviour';
import { HABITS, HABIT_KINDS, type HabitKind } from '@shared/habits';
import { DEFAULT_LIMITS, HABIT_DAYS_MAX, HABIT_TIMES_MAX, type HabitLimit, type WatchNumber } from '@shared/watch-limits';
import { ApiRequestError, admin } from './api';
import { timeAgo } from '../format';
import { SkelCards } from '../components/PageSkeletons';

/**
 * Every number behind the automatic reminders and warnings: how long before a
 * deadline people are reminded, and how often something happens before the
 * person is warned or the team is told.
 */

type Draft = Pick<Pricing, 'behaviour' | 'limits'>;
type SignKey = Exclude<keyof BehaviourSettings, 'enabled'>;

const SIGNS: [SignKey, string][] = [
  ['windowDays', 'Counted over (days)'],
  ['fakeClaims', 'Payment claims not received'],
  ['unpaidOrders', 'Items or artwork reserved, not paid'],
  ['waitlistNoShows', 'Waitlist spots not paid'],
  ['refundOverdueDays', 'Refund not returned after (days)'],
  ['deniedPayments', 'Sellers: buyers told payment never arrived'],
];

const GROUPS: { title: string; hint: string; fields: [WatchNumber, string][] }[] = [
  {
    title: 'Reminders before a deadline', hint: 'Set 0 to turn a reminder off. Late orders and late artist work are still told to both sides once.',
    fields: [
      ['orderDueDays', 'Order due: days before'], ['workDueDays', 'Artist finish date: days before'], ['disputeHours', 'Dispute reply or decision: hours before'],
      ['refundFirstDay', 'Unsent refund: first reminder on day'], ['refundLastDays', 'Unsent refund: last reminder, days before it counts'],
    ],
  },
  {
    title: 'Forwarder bills above the estimate', hint: 'The customer sees how far above the estimate a bill is. Bills far above it count towards the forwarder\'s warning.',
    fields: [['billTellPct', 'Tell the customer from (%)'], ['billFarPct', 'Count against the forwarder from (%)']],
  },
  {
    title: 'Sudden run of page ratings', hint: 'Many one-star or five-star ratings of one forwarder or artist, close together. Only the team is told.',
    fields: [['burstHours', 'Within (hours)'], ['burstCount', 'Ratings, from anyone'], ['burstNewCount', 'Ratings, from new accounts'], ['newAccountDays', 'An account is new for (days)']],
  },
  {
    title: 'Friendly feedback tip', hint: 'For people whose reviews are nearly all one or two stars. It is a tip, never a warning. Set the reviews to 0 to turn it off.',
    fields: [['tipMinReviews', 'After this many reviews'], ['tipLowPct', 'Low reviews (% of them)'], ['tipMinShops', 'Across this many shops'], ['tipEveryDays', 'At most once every (days)']],
  },
];

const draftOf = ({ behaviour, limits }: Pricing): Draft => ({ behaviour, limits });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function NumberBox({ value, onChange, max }: { value: number; onChange: (next: number) => void; max?: number }) {
  return <input type="number" inputMode="numeric" min={0} max={max} value={value} onChange={(e) => onChange(Math.round(Number(e.target.value) || 0))} />;
}

export function LimitsView() {
  const [saved, setSaved] = useState<Pricing | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);

  const fill = (pricing: Pricing) => { setSaved(pricing); setDraft(structuredClone(draftOf(pricing))); };
  useEffect(() => {
    void admin.pricing().then(fill).catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the limits.'));
  }, []);

  if (!draft && !error) return <SkelCards n={3} h={140} mark={false} chips={0} />;
  if (!draft || !saved) return <p className="notice notice--error">{error}</p>;

  const change = (next: Partial<Draft>) => { setDraft({ ...draft, ...next }); setOk(false); setError(null); };
  const setHabit = (kind: HabitKind, patch: Partial<HabitLimit>) => change({
    limits: { ...draft.limits, habits: { ...draft.limits.habits, [kind]: { ...draft.limits.habits[kind], ...patch } } },
  });
  const defaults: Draft = { behaviour: { ...DEFAULT_BEHAVIOUR, enabled: draft.behaviour.enabled }, limits: DEFAULT_LIMITS };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      fill(await admin.savePricing(draft!));
      setOk(true);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="card card--pad stack">
        <h2>Warnings</h2>
        <p className="field__hint" style={{ margin: 0 }}>Nobody is ever paused automatically: at a limit, you decide.</p>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={draft.behaviour.enabled} onChange={(e) => change({ behaviour: { ...draft.behaviour, enabled: e.target.checked } })} />
          <span>Send warnings and team alerts (deadline reminders and the feedback tip go either way)</span>
        </label>
      </div>

      <div className="card card--pad stack">
        <h2>Buying and selling</h2>
        <p className="field__hint" style={{ margin: 0 }}>The person is warned each time. At the limit, they wait under Alerts to admins for your decision.</p>
        <div className="warnlimits__grid">
          {SIGNS.map(([key, label]) => (
            <label key={key} className="field"><span>{label}</span>
              <NumberBox value={draft.behaviour[key]} onChange={(next) => change({ behaviour: { ...draft.behaviour, [key]: next } })} /></label>
          ))}
        </div>
      </div>

      <div className="card card--pad stack">
        <h2>Social, forwarders and artists</h2>
        <p className="field__hint" style={{ margin: 0 }}>How many times it happens before the person is warned, and before your team is told. Set 0 to turn one off.</p>
        <div className="warnlimits">
          <div className="warnlimits__row warnlimits__row--head" aria-hidden="true"><span>What happens</span><span>Over (days)</span><span>Warn at</span><span>Tell team at</span></div>
          {/* The run of ratings has its own numbers below. */}
          {HABIT_KINDS.filter((kind) => kind !== 'review_burst').map((kind) => {
            const row = draft.limits.habits[kind];
            return (
              <div key={kind} className="warnlimits__row" role="group" aria-label={HABITS[kind].label}>
                <span><b>{HABITS[kind].label}</b><small className="faint" style={{ display: 'block' }}>{HABITS[kind].hint}</small></span>
                <label><span>Over (days)</span><NumberBox max={HABIT_DAYS_MAX} value={row.days} onChange={(days) => setHabit(kind, { days })} /></label>
                {row.warnAt === null ? <span className="warnlimits__never">Not warned</span>
                  : <label><span>Warn at</span><NumberBox max={HABIT_TIMES_MAX} value={row.warnAt} onChange={(warnAt) => setHabit(kind, { warnAt })} /></label>}
                {row.alertAt === null ? <span className="warnlimits__never">Team not told</span>
                  : <label><span>Tell team at</span><NumberBox max={HABIT_TIMES_MAX} value={row.alertAt} onChange={(alertAt) => setHabit(kind, { alertAt })} /></label>}
              </div>
            );
          })}
        </div>
      </div>

      {GROUPS.map((group) => (
        <div key={group.title} className="card card--pad stack">
          <h2>{group.title}</h2>
          <p className="field__hint" style={{ margin: 0 }}>{group.hint}</p>
          <div className="warnlimits__grid">
            {group.fields.map(([key, label]) => (
              <label key={key} className="field"><span>{label}</span>
                <NumberBox value={draft.limits[key]} onChange={(next) => change({ limits: { ...draft.limits, [key]: next } })} /></label>
            ))}
          </div>
        </div>
      ))}

      <div className="card card--pad stack">
        {saved.updatedAt && <p className="faint" style={{ margin: 0 }}>Fees or limits last changed {timeAgo(saved.updatedAt)}{saved.updatedBy ? ` by ${saved.updatedBy}` : ''}.</p>}
        {error && <p className="notice notice--error" role="alert">{error}</p>}
        {ok && <p className="notice notice--ok" role="status">Saved. The new limits are used within a minute.</p>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" disabled={busy || same(draftOf(saved), draft)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save limits'}</button>
          <button type="button" className="btn btn--ghost" disabled={busy || same(defaults, draft)} onClick={() => change(defaults)}>Fill in the defaults</button>
        </div>
      </div>
    </div>
  );
}
