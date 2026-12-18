import type { PreOrderView } from '../api';
import { daysUntil, formatDate } from '../format';

/**
 * The fill meter, as a group rather than a progress bar.
 *
 * One bar: places booked against the number the seller needs. Somebody the
 * seller accepted off the waitlist counts as booked while they buy their place.
 */

export function FillMeter({ view, height = 8 }: { view: PreOrderView; height?: number }) {
  const { fillThreshold, committed, state } = view;
  const pct = Math.min(100, Math.round((committed / Math.max(1, fillThreshold)) * 100));
  const dead = state === 'closed';

  return (
    <div
      className="meter meter--social"
      style={{ height }}
      role="img"
      aria-label={dead ? `Closed at ${committed} of ${fillThreshold}` : `${committed} of ${fillThreshold} booked`}
    >
      <i
        className={`meter__fill meter__fill--booked${dead ? ' is-dead' : state === 'going' || state === 'called' ? ' is-done' : ''}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** What the bar means, and what happens next, under every bar. */
export function FillKey({ view }: { view: PreOrderView }) {
  const days = daysUntil(view.cutoffAt);
  return (
    <div className="fillkey">
      <span><u className="fillkey__booked" />{view.committed} booked</span>
      {view.state === 'closed' ? (
        <span>closed {Math.max(0, view.fillThreshold - view.committed)} short</span>
      ) : view.state === 'deciding' ? (
        <span>the seller is deciding</span>
      ) : view.state === 'going' || view.state === 'called' ? (
        <span>the seller orders now</span>
      ) : (
        <span>{days > 1 ? `closes in ${days} days` : `closes ${formatDate(view.cutoffAt)}`}</span>
      )}
    </div>
  );
}

