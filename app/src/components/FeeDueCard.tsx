import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type FeesView } from '../api';
import { daysUntil, formatDate, formatMoney } from '../format';
import { Icon } from './Icon';

/**
 * Platform fees, under the shop coach: what is owed, the day it is due, and
 * what happens if that day passes. Shown to the owner only - staff do not see
 * the shop's money. While something is owed the card pulses so it is not read
 * past; with nothing owed it is one calm line.
 */
export function FeeDueCard() {
  const [view, setView] = useState<FeesView | null>(null);
  useEffect(() => {
    let live = true;
    void api.myFees().then((next) => live && setView(next)).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!view) return null;

  const s = view.statement;
  const overdue = s.overdueMinor > 0;
  const owed = s.owedMinor > 0;
  const dueAt = s.nextDueAt;
  const days = dueAt ? daysUntil(dueAt) : null;
  const soon = !overdue && owed && days !== null && days <= 7;

  if (!owed) {
    return (
      <Link to="/fees" className="feedue feedue--calm" aria-label="Platform fees: nothing due">
        <span className="feedue__icon" aria-hidden="true"><Icon name="receipt" size={15} /></span>
        <span className="feedue__text"><b>Platform fees</b><small>Nothing due right now</small></span>
        <Icon name="right" size={14} />
      </Link>
    );
  }

  const tone = overdue ? 'bad' : soon ? 'warn' : 'due';
  const when = overdue
    ? `Overdue since ${formatDate(view.lockedSince ?? s.months.find((m) => Date.parse(m.dueAt) <= Date.now())?.dueAt ?? new Date().toISOString())}`
    : dueAt
      ? `Due ${formatDate(dueAt)}${days !== null ? ` · ${days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}` : ''}`
      : 'Due soon';

  return (
    <section className={`feedue feedue--${tone}`} role={overdue ? 'alert' : 'status'} aria-label="Platform fees">
      <div className="feedue__head">
        <span className="feedue__icon" aria-hidden="true"><Icon name="receipt" size={16} /></span>
        <span className="feedue__text">
          <span className="feedue__kicker">{overdue ? 'Overdue · important' : 'Platform fees · important'}</span>
          <b className="feedue__amount">{formatMoney(overdue ? s.overdueMinor : s.owedMinor)}</b>
          <small className="feedue__when"><Icon name="bell" size={11} /> {when}</small>
        </span>
        <Link to="/fees" className="btn btn--sm feedue__pay">Pay now</Link>
      </div>
      <p className="feedue__miss">
        {overdue
          ? 'Your shop is paused: listings and services are hidden and nobody can order until this is paid. It reopens the moment you pay.'
          : 'If the due date passes, your shop is paused - listings and services are hidden from buyers and new orders stop until the fees are paid.'}
      </p>
    </section>
  );
}
