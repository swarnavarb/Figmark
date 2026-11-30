import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  hourName, replyText,
  type CoachFixKind, type CoachPlan, type CoachPrefsView, type CoachSignals, type ReplyKind,
} from '@shared/coach';
import { ApiRequestError, api, type CoachBench } from '../api';
import { formatMoney } from '../format';
import type { StoreAccess } from '@shared/stores';
import { Icon } from './Icon';
import { ProBadge } from './Billing';
import '../styles/CoachExtras.css';

/**
 * The coach's helpers beyond its tips: fixes done in one tap after a
 * preview, messages written for the seller to send, when to post, the week's
 * report card, the month's goal, the streak, the daily brief, a photo check,
 * a what-if sum and shops like yours.
 *
 * Nothing here acts without the seller pressing the button that says what
 * will happen; every message is a draft they can change.
 */

const rupees = (minor: number) => formatMoney(Math.round(minor), 'INR');
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/* ── One-tap fixes ─────────────────────────────────────────────────────── */

const FIX_WORDS: Record<CoachFixKind, { title: string; button: string; done: string }> = {
  relist: { title: 'Put expired items back on sale', button: 'Put back on sale', done: 'back on sale' },
  reprice: { title: 'Drop prices by 10%', button: 'Drop prices', done: 'repriced' },
  remind: { title: 'Remind buyers to pay', button: 'Send reminders', done: 'reminded' },
};

/** A new price 10% lower, to a whole rupee, never under ₹1. */
const cut = (minor: number) => Math.max(100, Math.round((minor * 0.9) / 100) * 100);

/** The fixes this shop has something for, with how many each would touch. */
export function availableFixes(signals: CoachSignals): { kind: CoachFixKind; count: number }[] {
  const quick = signals.quick;
  if (!quick) return [];
  return ([
    { kind: 'remind', count: quick.unpaid.length },
    { kind: 'relist', count: quick.expired.length },
    { kind: 'reprice', count: quick.slow.length },
  ] as const).filter((entry) => entry.count > 0);
}

/** The row of fixes at the top of Needs attention. */
export function QuickFixes({ signals, onPick }: { signals: CoachSignals; onPick: (kind: CoachFixKind) => void }) {
  const fixes = availableFixes(signals);
  if (fixes.length === 0) return null;
  return (
    <section className="coachx__fixes" aria-label="Quick fixes">
      <h3 className="coachx__kicker">Quick fixes</h3>
      <div className="coachx__fixrow">
        {fixes.map((fix) => (
          <button key={fix.kind} type="button" className="coachx__fix" onClick={() => onPick(fix.kind)}>
            <Icon name={fix.kind === 'remind' ? 'bell' : fix.kind === 'relist' ? 'tag' : 'rising'} size={14} />
            <span>{FIX_WORDS[fix.kind].title}<b>{fix.count}</b></span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * What a fix will change, item by item, with a box to leave any out - and the
 * one button that does it. Nothing changes until that button is pressed.
 */
export function FixPreview({ kind, store, signals, onClose, onDone }: {
  kind: CoachFixKind; store: StoreAccess; signals: CoachSignals; onClose: () => void; onDone: () => void;
}) {
  const quick = signals.quick ?? { expired: [], slow: [], unpaid: [] };
  const rows = kind === 'remind'
    ? quick.unpaid.map((order) => ({ id: order.orderId, title: order.item, detail: order.buyerName }))
    : (kind === 'relist' ? quick.expired : quick.slow).map((item) => ({
      id: item.id, title: item.title,
      detail: kind === 'reprice' ? `${rupees(item.priceMinor)} → ${rupees(cut(item.priceMinor))}` : rupees(item.priceMinor),
    }));
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.map((row) => row.id)));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = (id: string) => setPicked((now) => {
    const next = new Set(now);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  async function apply() {
    const ids = rows.map((row) => row.id).filter((id) => picked.has(id));
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === 'remind') {
        let sent = 0;
        for (const orderId of ids) {
          // Already reminded today counts as reminded.
          await api.nudge({ kind: 'payment', orderId }, store.isOwner ? undefined : store.ownerId)
            .then(() => { sent += 1; })
            .catch((err: unknown) => { if (err instanceof ApiRequestError && err.status === 429) sent += 1; });
        }
        setNote(`${plural(sent, 'buyer')} ${FIX_WORDS.remind.done}.`);
      } else {
        const prices = new Map(quick.slow.map((item) => [item.id, item.priceMinor]));
        const answer = await api.batchListings(ids.map((id) => (kind === 'relist'
          ? { id, edit: { expiresAt: null } }
          : { id, edit: { priceMinor: cut(prices.get(id) ?? 0) } })));
        const refused = answer.results.filter((entry) => !entry.ok);
        setNote(`${plural(answer.done, 'item')} ${FIX_WORDS[kind].done}.`);
        if (refused.length > 0) {
          setError(refused.map((entry) => `${rows.find((row) => row.id === entry.id)?.title ?? 'One item'}: ${entry.message ?? 'not changed'}`).join(' '));
        }
      }
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not go through. Try again.');
    }
    setBusy(false);
  }

  return (
    <section className="coachx__sheet" aria-label={FIX_WORDS[kind].title}>
      <div className="coachx__sheethead">
        <b>{FIX_WORDS[kind].title}</b>
        <button type="button" className="coachx__close" aria-label="Close" onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      <p className="coachx__muted">
        {kind === 'remind' ? 'Each buyer gets a friendly reminder in their bell. Untick anyone you want to leave out.'
          : kind === 'relist' ? 'These go back on sale as they were. Untick any you do not want to sell.'
          : 'Each price drops by 10%, to a whole rupee. Untick any you want to keep as it is.'}
      </p>
      <ul className="coachx__picks">
        {rows.map((row) => (
          <li key={row.id}>
            <label>
              <input type="checkbox" checked={picked.has(row.id)} onChange={() => toggle(row.id)} disabled={busy || Boolean(note)} />
              <span className="coachx__picktext"><b>{row.title}</b><span>{row.detail}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {note && <p className="coachx__ok" role="status">{note}</p>}
      {error && <p className="coachx__err" role="alert">{error}</p>}
      <div className="coachx__sheetacts">
        {note ? (
          <button type="button" className="btn btn--sm" onClick={onClose}>Done</button>
        ) : (
          <button type="button" className="btn btn--sm" disabled={busy || picked.size === 0} onClick={() => void apply()}>
            {busy ? 'Working…' : `${FIX_WORDS[kind].button} (${picked.size})`}
          </button>
        )}
      </div>
    </section>
  );
}

/* ── Messages the coach writes ─────────────────────────────────────────── */

interface Recipient { key: string; name: string; handle: string | null; text: string }

/** Who a kind of message goes to, and the draft for each. */
function recipientsFor(kind: ReplyKind, signals: CoachSignals): Recipient[] {
  const shop = signals.shop.name;
  switch (kind) {
    case 'ask_review':
      return (signals.reviews?.toAsk ?? []).map((entry) => ({ key: entry.orderId, name: entry.buyerName, handle: entry.buyerHandle,
        text: replyText(kind, { shop, name: entry.buyerName, item: entry.item }) }));
    case 'low_review':
      return (signals.reviews?.low ?? []).map((entry) => ({ key: entry.orderId, name: entry.buyerName, handle: entry.buyerHandle,
        text: replyText(kind, { shop, name: entry.buyerName, item: entry.item }) }));
    case 'dispute':
      return (signals.disputes?.open ?? []).map((entry) => ({ key: entry.id, name: entry.buyerName, handle: entry.buyerHandle,
        text: replyText(kind, { shop, name: entry.buyerName, item: entry.item }) }));
    case 'late_lot':
      return (signals.lots?.late ?? []).flatMap((lot) => lot.people.map((person, index) => ({
        key: `${lot.id}:${index}`, name: person.name, handle: person.handle,
        text: replyText(kind, { shop, name: person.name, lot: lot.name, days: lot.daysLate }),
      })));
    case 'loyalty_near':
      return (signals.loyalty?.nearReward ?? []).map((entry, index) => ({ key: `${index}`, name: entry.buyerName, handle: entry.buyerHandle,
        text: replyText(kind, { shop, name: entry.buyerName, card: entry.cardName, reward: entry.reward }) }));
    case 'want_offer':
      return (signals.wants ?? []).filter((want) => want.match.kind === 'listing').map((want) => ({ key: want.id, name: 'the buyer', handle: null,
        text: replyText(kind, { shop, item: want.title }) }));
  }
}

const REPLY_TITLES: Record<ReplyKind, string> = {
  ask_review: 'Ask for reviews', low_review: 'Reply to a low review', dispute: 'Reply to a dispute',
  late_lot: 'Tell buyers about the delay', loyalty_near: 'Tell buyers about their reward', want_offer: 'Offer it to the buyer',
};

/** Ready-to-send messages, one per person, each editable, with copy and open-chat buttons. */
export function ReplyDrafts({ kind, signals, onClose }: { kind: ReplyKind; signals: CoachSignals; onClose: () => void }) {
  const people = useMemo(() => recipientsFor(kind, signals), [kind, signals]);
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(people.map((person) => [person.key, person.text])));
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string) => {
    void navigator.clipboard?.writeText(texts[key] ?? '').then(() => setCopied(key)).catch(() => setCopied(null));
  };
  return (
    <section className="coachx__sheet" aria-label={REPLY_TITLES[kind]}>
      <div className="coachx__sheethead">
        <b>{REPLY_TITLES[kind]}</b>
        <button type="button" className="coachx__close" aria-label="Close" onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      <p className="coachx__muted">The coach wrote these for you. Change anything, then copy it or open the chat.</p>
      {people.length === 0 ? <p className="coachx__muted">Nobody to write to right now.</p> : (
        <ul className="coachx__replies">
          {people.slice(0, 20).map((person) => (
            <li key={person.key}>
              <b>{person.name}</b>
              <textarea value={texts[person.key] ?? ''} rows={3} aria-label={`Message to ${person.name}`}
                onChange={(event) => setTexts((now) => ({ ...now, [person.key]: event.target.value }))} />
              <div className="coachx__replyacts">
                <button type="button" className="btn btn--sm btn--quiet" onClick={() => copy(person.key)}>
                  <Icon name="copy" size={13} /> {copied === person.key ? 'Copied' : 'Copy'}
                </button>
                {person.handle && (
                  <Link className="btn btn--sm" to={`/messages/${encodeURIComponent(person.handle)}`}
                    onClick={() => void navigator.clipboard?.writeText(texts[person.key] ?? '').catch(() => undefined)}>
                    <Icon name="message" size={13} /> Open chat
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {people.length > 0 && <p className="coachx__muted">Open chat copies the message too, so you can paste it straight in.</p>}
    </section>
  );
}

/* ── When to post ──────────────────────────────────────────────────────── */

/** The Indian hour and minute now. */
function indianNow(now = Date.now()) {
  const shifted = new Date(now + 330 * 60_000);
  return { hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes(), day: shifted.getUTCDay() };
}

/** Today's best time to post, how long until it, and the day that matters most. */
export function WhenToPost({ plan }: { plan: CoachPlan }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const at = indianNow(now);
  const post = plan.bestTime.postHour;
  const minutesLeft = (post - at.hour) * 60 - at.minute;
  const bigDay = at.day === plan.bestTime.peakDay;
  const line = minutesLeft > 60
    ? `Today at ${hourName(post)} · in ${Math.floor(minutesLeft / 60)}h ${minutesLeft % 60}m`
    : minutesLeft > 0
      ? `Today at ${hourName(post)} · in ${minutesLeft} min`
      : minutesLeft > -60
        ? 'Now is a great time to post'
        : `Tomorrow at ${hourName(post)}`;
  return (
    <section className="coachx__when" aria-label="Best time to post">
      <span className="coachx__whenmark" aria-hidden="true"><Icon name="megaphone" size={16} /></span>
      <div>
        <small>Best time to post</small>
        <b>{line}</b>
        <p>{bigDay ? `${plan.bestTime.dayName} is your busiest day. Post your best item today.` : `Your busiest day is ${plan.bestTime.dayName}.`}</p>
      </div>
    </section>
  );
}

/* ── This week's report card ───────────────────────────────────────────── */

function Change({ now, before, money = false }: { now: number; before: number; money?: boolean }) {
  const diff = now - before;
  const share = before > 0 ? Math.round((diff / before) * 100) : null;
  const tone = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  return (
    <span className={`coachx__change coachx__change--${tone}`}>
      {diff === 0 ? 'same as last week' : `${diff > 0 ? '▲' : '▼'} ${share !== null ? `${Math.abs(share)}%` : money ? rupees(Math.abs(diff)) : Math.abs(diff)}`}
    </span>
  );
}

/** Views, orders, sales, followers and health: this week beside last week. */
export function WeekReport({ signals, health }: { signals: CoachSignals; health: number }) {
  const week = signals.week;
  if (!week) return null;
  const healthBefore = signals.prefs?.healthLastWeek ?? null;
  const cells: { label: string; value: string; change: ReactNode }[] = [
    { label: 'Views', value: String(week.views), change: <Change now={week.views} before={week.viewsPrev} /> },
    { label: 'Orders', value: String(week.orders), change: <Change now={week.orders} before={week.ordersPrev} /> },
    ...(signals.money ? [{ label: 'Sales', value: rupees(week.salesMinor), change: <Change now={week.salesMinor} before={week.salesPrevMinor} money /> }] : []),
    { label: 'New followers', value: String(week.newFollowers), change: null },
    { label: 'Health', value: `${health}/100`, change: healthBefore !== null ? <Change now={health} before={healthBefore} /> : null },
  ];
  return (
    <section className="coachx__report" aria-label="This week">
      <h3 className="coachx__kicker">This week <span>vs last week</span></h3>
      <ul className="coachx__cells">
        {cells.map((cell) => (
          <li key={cell.label}>
            <small>{cell.label}</small>
            <b>{cell.value}</b>
            {cell.change}
          </li>
        ))}
      </ul>
      {signals.payouts && signals.payouts.heldMinor > 0 && (
        <p className="coachx__muted coachx__held">
          <b>{rupees(signals.payouts.heldMinor)}</b> is held under Buyer Protection
          {signals.payouts.nextReleaseAt ? `. The next payment is released by ${new Date(signals.payouts.nextReleaseAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.` : ' until buyers confirm delivery.'}
        </p>
      )}
    </section>
  );
}

/* ── The month's goal and the streak ───────────────────────────────────── */

/** A monthly sales goal with a progress bar; the owner sets or changes it here. */
export function GoalCard({ store, signals, onSaved }: { store: StoreAccess; signals: CoachSignals; onSaved: () => void }) {
  const goal = signals.prefs?.goalMinor ?? null;
  const month = signals.month;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(goal ? String(Math.round(goal / 100)) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!month) return null;

  async function save(value: number | null) {
    setBusy(true);
    setError(null);
    try {
      await api.coachPrefs(store.ownerId, { goalMinor: value });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'The goal did not save.');
    }
    setBusy(false);
  }

  const share = goal ? Math.min(1, month.salesMinor / goal) : 0;
  const pace = goal ? (goal * month.dayOfMonth) / month.daysInMonth : 0;
  const ahead = goal ? month.salesMinor >= pace : false;
  return (
    <section className="coachx__goal" aria-label="This month's goal">
      <div className="coachx__goalhead">
        <h3 className="coachx__kicker">This month's goal</h3>
        {store.isOwner && !editing && (
          <button type="button" className="linkbtn" onClick={() => setEditing(true)}>{goal ? 'Change' : 'Set a goal'}</button>
        )}
      </div>
      {editing ? (
        <form className="coachx__goalform" onSubmit={(event) => { event.preventDefault(); void save(Math.round(Number(text) * 100)); }}>
          <label>
            <span>Sales this month (₹)</span>
            <input inputMode="numeric" value={text} onChange={(event) => setText(event.target.value.replace(/[^\d]/g, ''))} placeholder="50000" />
          </label>
          <button type="submit" className="btn btn--sm" disabled={busy || !text}>Save</button>
          {goal && <button type="button" className="btn btn--sm btn--quiet" disabled={busy} onClick={() => void save(null)}>Remove</button>}
          <button type="button" className="linkbtn" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : goal ? (
        <>
          <div className="coachx__bar" role="meter" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={month.salesMinor} aria-label="Goal progress">
            <i style={{ width: `${Math.round(share * 100)}%` }} />
            <em style={{ left: `${Math.round((month.dayOfMonth / month.daysInMonth) * 100)}%` }} title="Where you should be today" />
          </div>
          <p className="coachx__muted">
            <b>{rupees(month.salesMinor)}</b> of {rupees(goal)} · {ahead ? 'on track' : `${rupees(Math.max(0, pace - month.salesMinor))} behind today's pace`}
            {' · '}{plural(month.daysInMonth - month.dayOfMonth + 1, 'day')} left
          </p>
        </>
      ) : (
        <p className="coachx__muted">
          {store.isOwner ? 'Set a sales goal for the month. The coach will tell you if you fall behind, and how to catch up.'
            : 'The shop owner can set a monthly sales goal here.'}
        </p>
      )}
      {error && <p className="coachx__err" role="alert">{error}</p>}
    </section>
  );
}

/** Days in a row with nothing urgent left. */
export function StreakChip({ prefs }: { prefs: CoachPrefsView | undefined }) {
  if (!prefs) return null;
  return (
    <span className={`coachx__streak${prefs.streak > 0 ? ' is-on' : ''}`}
      title="Days in a row you cleared everything urgent. Clear Needs attention to keep it going.">
      <Icon name="bolt" size={12} />
      {prefs.streak > 0 ? `${plural(prefs.streak, 'day')} streak` : 'Start a streak'}
      {prefs.bestStreak > prefs.streak && <span className="coachx__best"> · best {prefs.bestStreak}</span>}
    </span>
  );
}

/* ── Daily brief ───────────────────────────────────────────────────────── */

/** The daily brief as a notification at the shop's best hour; the owner's to switch. */
export function BriefSwitch({ store, signals, plan, onSaved }: {
  store: StoreAccess; signals: CoachSignals; plan: CoachPlan; onSaved: () => void;
}) {
  const [on, setOn] = useState(signals.prefs?.brief === true);
  const [error, setError] = useState<string | null>(null);
  if (!store.isOwner) return null;
  async function change(next: boolean) {
    setOn(next);
    setError(null);
    try {
      await api.coachPrefs(store.ownerId, { brief: next });
      onSaved();
    } catch (err) {
      setOn(!next);
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    }
  }
  return (
    <section className="coachx__brief" aria-label="Daily brief">
      <label className="coachx__switch">
        <input type="checkbox" role="switch" checked={on} onChange={(event) => void change(event.target.checked)} />
        <span className="coachx__track" aria-hidden="true"><i /></span>
        <span>
          <b>Daily brief at {hourName(plan.bestTime.postHour)}</b>
          <small>Your top 3 jobs and yesterday's orders, as a notification at your best time to post.</small>
        </span>
      </label>
      {error && <p className="coachx__err" role="alert">{error}</p>}
    </section>
  );
}

/* ── Hidden tips ───────────────────────────────────────────────────────── */

/** Tip kinds the seller hid, with a way to bring each back. */
export function HiddenTips({ store, prefs, onChanged }: { store: StoreAccess; prefs: CoachPrefsView | undefined; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const hidden = prefs?.dismissed ?? [];
  if (hidden.length === 0) return null;
  return (
    <div className="coachx__hidden">
      <button type="button" className="linkbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {plural(hidden.length, 'kind')} of tip hidden {open ? '▴' : '▾'}
      </button>
      {open && (
        <ul>
          {hidden.map((kind) => (
            <li key={kind}>
              <span>{TIP_KIND_NAMES[kind] ?? kind}</span>
              <button type="button" className="linkbtn" onClick={() => void api.coachPrefs(store.ownerId, { restore: kind }).then(onChanged).catch(() => undefined)}>
                Show again
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Plain names for the kinds of tip a seller may hide. */
const TIP_KIND_NAMES: Record<string, string> = {
  post: 'Channel posts', share: 'Sharing the shop', fresh: 'Listing something new', affiliate: 'Affiliate commission',
  best: 'Best seller', engage: 'Polls and games', repeat: 'Loyalty cards', setup: 'Shop page', thin: 'Better listings',
  unseen: 'Items nobody opens', browsed: 'Looked at, not bought', low: 'Low stock', ending: 'Ending soon', drafts: 'Drafts',
  importsnolot: 'Imports with no shipment', slump: 'Sales down', cancels: 'Cancelled orders', askreview: 'Asking for reviews',
  lowreview: 'Low reviews', want: 'Buyer requests', offersend: 'Offers ending', deals: 'Private deals', loyalnear: 'Loyalty rewards',
  topaffiliate: 'Top promoter', followersnobuy: 'Followers who do not buy', verify: 'Verification', price: 'Price checks',
  restock: 'Restocking', posthit: 'Posts that did well', trend: 'Trending topics', season: 'Festivals', goal: 'Monthly goal',
  expired: 'Expired items', unpaid: 'Unpaid orders', questready: 'Quests to collect', bumps: 'Bump points', quests: 'Shop quests',
};

/** Hide-able: every kind but the ones about money waiting or deadlines. */
export function canHide(kind: string): boolean {
  return !['answer', 'payment', 'first', 'nolot', 'dispute', 'late', 'unpaid'].includes(kind);
}

/* ── Photo check ───────────────────────────────────────────────────────── */

type PhotoProblem = 'dark' | 'blurry';

/** Light and sharpness of one photo, read on a small canvas in the browser. Null when it cannot be read. */
function checkPhoto(url: string): Promise<PhotoProblem | null | 'ok'> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 8_000);
    image.onerror = () => { window.clearTimeout(timer); resolve(null); };
    image.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, size, size);
        const { data } = context.getImageData(0, 0, size, size);
        const gray = new Float32Array(size * size);
        let sum = 0;
        for (let i = 0; i < size * size; i += 1) {
          const value = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
          gray[i] = value;
          sum += value;
        }
        const mean = sum / (size * size);
        if (mean < DARK_MEAN) return resolve('dark');
        // How much the edges change: a soft, out-of-focus photo has little.
        let lapSum = 0;
        let lapSq = 0;
        let n = 0;
        for (let y = 1; y < size - 1; y += 1) {
          for (let x = 1; x < size - 1; x += 1) {
            const i = y * size + x;
            const lap = gray[i - 1]! + gray[i + 1]! + gray[i - size]! + gray[i + size]! - 4 * gray[i]!;
            lapSum += lap;
            lapSq += lap * lap;
            n += 1;
          }
        }
        const variance = lapSq / n - (lapSum / n) ** 2;
        resolve(variance < BLUR_VARIANCE ? 'blurry' : 'ok');
      } catch {
        // A photo served without permission to read it: just not checked.
        resolve(null);
      }
    };
    image.src = url;
  });
}

/** Average brightness (0-255) under which a photo reads as too dark. */
const DARK_MEAN = 55;
/** Edge variance under which a photo reads as blurry, on a 64-pixel copy. */
const BLUR_VARIANCE = 30;

/** Live items whose lead photo looks too dark or blurry, checked once per visit. */
export function PhotoCheck({ signals }: { signals: CoachSignals }) {
  const photos = signals.photos ?? [];
  const key = photos.map((entry) => entry.id).join(',');
  const [found, setFound] = useState<{ id: string; title: string; photo: string; problem: PhotoProblem }[] | null>(null);
  useEffect(() => {
    let live = true;
    setFound(null);
    void (async () => {
      const out: { id: string; title: string; photo: string; problem: PhotoProblem }[] = [];
      for (const entry of photos) {
        const result = await checkPhoto(entry.photo);
        if (result === 'dark' || result === 'blurry') out.push({ ...entry, problem: result });
      }
      if (live) setFound(out);
    })();
    return () => { live = false; };
    // Only when the set of items changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!found || found.length === 0) return null;
  return (
    <section className="coachx__photos" aria-label="Photo check">
      <h3 className="coachx__kicker">Photo check</h3>
      <p className="coachx__muted">These lead photos look {found.every((entry) => entry.problem === 'dark') ? 'dark' : found.every((entry) => entry.problem === 'blurry') ? 'blurry' : 'dark or blurry'}. Retake them in daylight, and hold the phone still.</p>
      <ul className="coachx__photolist">
        {found.slice(0, 6).map((entry) => (
          <li key={entry.id}>
            <Link to={`/listing/${encodeURIComponent(entry.id)}`}>
              <img src={entry.photo} alt="" loading="lazy" />
              <span><b>{entry.title}</b><small>{entry.problem === 'dark' ? 'Too dark' : 'Blurry'}</small></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── What-if (Pro) ─────────────────────────────────────────────────────── */

/**
 * How buyers usually respond to price: a 10% cut brings about 15% more
 * orders, and a 10% rise about 15% fewer. A rule of thumb, said as one.
 */
const RESPONSE = 1.5;

/** A rough sum: what a price change or extra shipping might do to a month's orders and sales. */
export function WhatIf({ signals, locked }: { signals: CoachSignals; locked: boolean }) {
  const [pct, setPct] = useState(0);
  const [shipping, setShipping] = useState('');
  const money = signals.money;
  if (locked) return <ProTool title="What-if calculator" line="See what a price change or extra shipping might do to your orders and sales." />;
  if (!money || money.orders30 < 3) {
    return (
      <section className="coachx__tool" aria-label="What-if calculator">
        <h3 className="coachx__kicker">What-if calculator</h3>
        <p className="coachx__muted">You need at least 3 orders in the last 30 days for this. Come back after a few more sales.</p>
      </section>
    );
  }
  const average = money.revenue30Minor / money.orders30;
  const extra = Math.max(0, Number(shipping) || 0) * 100;
  // What the buyer pays changes by the price change plus any new shipping.
  const felt = pct / 100 + extra / average;
  const orders = Math.max(0, money.orders30 * (1 - RESPONSE * felt));
  const revenue = orders * average * (1 + pct / 100);
  return (
    <section className="coachx__tool" aria-label="What-if calculator">
      <h3 className="coachx__kicker">What-if calculator <ProBadge title="Part of Pro" /></h3>
      <label className="coachx__slider">
        <span>Change all prices by <b>{pct > 0 ? '+' : ''}{pct}%</b></span>
        <input type="range" min={-30} max={30} step={5} value={pct} onChange={(event) => setPct(Number(event.target.value))} />
      </label>
      <label className="coachx__field">
        <span>Add shipping per order (₹)</span>
        <input inputMode="numeric" value={shipping} placeholder="0" onChange={(event) => setShipping(event.target.value.replace(/[^\d]/g, ''))} />
      </label>
      <ul className="coachx__cells">
        <li><small>Orders a month</small><b>{Math.round(orders)}</b><Change now={Math.round(orders)} before={money.orders30} /></li>
        <li><small>Sales a month</small><b>{rupees(revenue)}</b><Change now={revenue} before={money.revenue30Minor} money /></li>
      </ul>
      <p className="coachx__muted">An estimate from your last 30 days and how buyers usually respond to price. Real results vary.</p>
    </section>
  );
}

/* ── Shops like yours (Pro) ────────────────────────────────────────────── */

/** The shop beside the middle shop of the same kind. Medians only, never another shop's name. */
export function ShopsLikeYours({ store, locked }: { store: StoreAccess; locked: boolean }) {
  const [data, setData] = useState<CoachBench | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (locked) return;
    let live = true;
    void api.coachBench(store.ownerId).then((next) => live && setData(next))
      .catch((err: unknown) => live && setError(err instanceof ApiRequestError ? err.message : 'Could not compare right now.'));
    return () => { live = false; };
  }, [store.ownerId, locked]);
  if (locked) return <ProTool title="Shops like yours" line="See how you compare with the middle shop that sells the same kind of thing. Anonymous: no shop is named." />;
  return (
    <section className="coachx__tool" aria-label="Shops like yours">
      <h3 className="coachx__kicker">Shops like yours <ProBadge title="Part of Pro" /></h3>
      {error ? <p className="coachx__err">{error}</p> : !data ? <p className="coachx__muted">Comparing…</p> : !data.shops || !data.you ? (
        <p className="coachx__muted">{data.reason}</p>
      ) : (
        <>
          <p className="coachx__muted">You beside the middle of {data.shops.shops} shops that mostly sell {data.you.category}. No shop is named.</p>
          <table className="coachx__bench">
            <thead><tr><th scope="col" /><th scope="col">You</th><th scope="col">Middle shop</th></tr></thead>
            <tbody>
              {([
                ['Items on sale', data.you.onSale, data.shops.onSale],
                ['Views per item (30 days)', data.you.viewsPerItem, data.shops.viewsPerItem],
                ['Saves per item', data.you.savesPerItem, data.shops.savesPerItem],
                ['Followers', data.you.followers, data.shops.followers],
              ] as const).map(([label, you, middle]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td className={you >= middle ? 'is-good' : 'is-low'}>{you}</td>
                  <td>{middle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function ProTool({ title, line }: { title: string; line: string }) {
  return (
    <section className="coachx__tool coachx__tool--locked" aria-label={title}>
      <h3 className="coachx__kicker">{title} <ProBadge title="Part of Pro" /></h3>
      <p className="coachx__muted">{line}</p>
      <Link className="btn btn--sm btn--quiet" to="/pro"><Icon name="lock" size={12} /> Unlock with Pro</Link>
    </section>
  );
}
