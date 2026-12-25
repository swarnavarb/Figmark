import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FeeKind } from '@shared/billing';
import { api, type FeesView } from '../api';
import { daysUntil, formatDate, formatMoney } from '../format';
import { Icon } from './Icon';

/**
 * Platform fees in the shop coach, for the owner only - staff do not see the
 * shop's money. On the coach card it is one line, like the coach's other
 * lines, that pulses slowly with a ringing bell while something is owed.
 * Tapping it opens the coach, where the full block sits: what is owed, the day
 * it is due, and what happens if that day passes.
 */
export function useFeeDue(enabled: boolean): FeesView | null {
  const [view, setView] = useState<FeesView | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void api.myFees().then((next) => live && setView(next)).catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  return enabled ? view : null;
}

type FeeFacts = { tone: 'due' | 'warn' | 'bad'; overdue: boolean; amount: string; when: string; short: string };

const FEE_FROM: Record<FeeKind, string> = { shop: 'shop sales', forwarder: 'forwarder parcels', artist: 'studio work' };

/**
 * One bill covers every business the account runs. When fees came from more
 * than one, say which, so a forwarder's coach does not look like it is asking
 * for the shop's money without saying so.
 */
function sourcesOf(view: FeesView): string | null {
  const kinds = [...new Set(view.statement.lines.filter((line) => line.via === 'direct' && line.totalMinor > 0).map((line) => line.kind))];
  if (kinds.length < 2) return null;
  const words = kinds.map((kind) => FEE_FROM[kind]);
  return `One bill for all your businesses: ${words.slice(0, -1).join(', ')} and ${words.at(-1)}.`;
}

function facts(view: FeesView, noun = 'shop'): FeeFacts | null {
  const s = view.statement;
  if (s.owedMinor <= 0) return null;
  const overdue = s.overdueMinor > 0;
  const dueAt = s.nextDueAt;
  const days = dueAt ? daysUntil(dueAt) : null;
  const soon = !overdue && days !== null && days <= 7;
  const inDays = days === null ? '' : days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  const amount = formatMoney(overdue ? s.overdueMinor : s.owedMinor);
  const since = view.lockedSince ?? s.months.find((m) => Date.parse(m.dueAt) <= Date.now())?.dueAt ?? new Date().toISOString();
  return {
    tone: overdue ? 'bad' : soon ? 'warn' : 'due',
    overdue,
    amount,
    when: overdue ? `Overdue since ${formatDate(since)}` : dueAt ? `Due ${formatDate(dueAt)}${inDays ? ` · ${inDays}` : ''}` : 'Due soon',
    short: overdue
      ? `${amount} overdue · ${noun} paused`
      : dueAt ? `${amount} due ${formatDate(dueAt).replace(/ \d{4}$/, '')}${inDays ? ` · ${inDays}` : ''}` : `${amount} due soon`,
  };
}

/** The one line on the coach card. Nothing owed: no line at all. */
export function FeeDueLine({ view, onOpen, noun = 'shop', coach = 'shop coach' }: {
  view: FeesView | null; onOpen: () => void;
  /** What gets paused, in the line's words: "shop", "store", "studio". */
  noun?: string;
  coach?: string;
}) {
  const f = view && facts(view, noun);
  if (!f) return null;
  return (
    <li className={`coachglance__item feeline feeline--${f.tone}`}>
      <button type="button" className="coachglance__row" onClick={onOpen}
        aria-label={`${f.overdue ? 'Overdue' : 'Fees due'} ${f.short}. Platform fees - open the ${coach} to see more`}>
        <span className="coachglance__icon feeline__bell" aria-hidden="true"><Icon name="bell" size={12} /></span>
        <small>{f.overdue ? 'Overdue' : 'Fees due'}</small>
        <b>{f.short}</b>
        <Icon name="right" size={12} />
      </button>
    </li>
  );
}

/** The full block, inside the open coach. `onlyDue` leaves it out when nothing is owed. */
export function FeeDueCard({ view, noun = 'shop', onlyDue = false }: { view: FeesView | null; noun?: string; onlyDue?: boolean }) {
  if (!view) return null;
  const f = facts(view, noun);
  const sources = sourcesOf(view);
  if (!f) {
    if (onlyDue) return null;
    return (
      <Link to="/fees" className="feedue feedue--calm" aria-label="Platform fees: nothing due">
        <span className="feedue__icon" aria-hidden="true"><Icon name="receipt" size={15} /></span>
        <span className="feedue__text"><b>Platform fees</b><small>Nothing due right now</small></span>
        <Icon name="right" size={14} />
      </Link>
    );
  }
  return (
    <section className={`feedue feedue--${f.tone}`} role={f.overdue ? 'alert' : 'status'} aria-label="Platform fees">
      <div className="feedue__head">
        <span className="feedue__icon" aria-hidden="true"><Icon name="receipt" size={16} /></span>
        <span className="feedue__text">
          <span className="feedue__kicker">{f.overdue ? 'Overdue · important' : 'Platform fees · important'}</span>
          <b className="feedue__amount">{f.amount}</b>
          <small className="feedue__when"><Icon name="bell" size={11} /> {f.when}</small>
        </span>
        <Link to="/fees" className="btn btn--sm feedue__pay">Pay now</Link>
      </div>
      <p className="feedue__miss">
        {f.overdue
          ? `Your ${noun} is paused: listings and services are hidden and nobody can order until this is paid. It reopens the moment you pay.`
          : `If the due date passes, your ${noun} is paused - listings and services are hidden from buyers and new orders stop until the fees are paid.`}
      </p>
      {sources && <p className="feedue__miss">{sources}</p>}
    </section>
  );
}
