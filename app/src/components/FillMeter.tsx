import type { ReactNode } from 'react';
import type { PreOrderMember, PreOrderView } from '../api';
import { brandHueFor, daysUntil, formatDate, initialsOf } from '../format';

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

/**
 * The gap, which is the only number on the card that asks for anything.
 *
 * "7 to go" is a request. "65%" is a status bar. The wording shifts with the
 * state rather than counting down against a clock: a real shortfall and a real
 * cutoff are reason enough, and manufactured urgency would cost more trust than
 * the extra unit is worth.
 */
export function FillGap({ view }: { view: PreOrderView }) {
  if (view.state === 'closed') {
    return <span className="gap gap--dead">{view.committed} of {view.fillThreshold}</span>;
  }
  // "Filled" for both of the states that met the threshold.
  if (view.state === 'going' || view.state === 'called') {
    return <span className="gap gap--ok">{view.proceededShort ? 'Going ahead' : 'Filled'}</span>;
  }
  if (view.state === 'deciding') {
    return <span className="gap gap--warn">{view.toGo} short</span>;
  }
  return (
    <span className={`gap${view.state === 'nearly' ? ' gap--warn' : ''}`}>
      {view.toGo} to go
    </span>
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

/**
 * Who is already in it.
 *
 * Faces rather than a number because a group you can see is a group you can
 * imagine joining. Who is named depends on who is reading; the rest are
 * counted in the "+n" and nowhere else.
 */
export function FacePile({ people, unlisted, max = 5 }: {
  people: PreOrderMember[];
  unlisted: number;
  max?: number;
}) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length + unlisted;
  if (shown.length === 0 && rest === 0) return null;

  return (
    <div className="pile">
      {shown.map((person, index) => (
        <b
          key={`${person.ref.name}-${index}`}
          className={`pledger pledger--${brandHueFor(person.ref.name)}${person.booked ? '' : ' pile__soft'}`}
          title={`${person.ref.name} · ${person.booked ? 'booked' : 'accepted, buying their place'}`}
        >
          {initialsOf(person.ref.name)}
        </b>
      ))}
      {rest > 0 && <b className="pile__more">+{rest}</b>}
    </div>
  );
}

/**
 * The whole block as a feed card shows it: who, how far, what it means.
 *
 * One component so the card, the listing page and anywhere this gets shared all
 * draw the same thing. A meter that looks different in two places is two
 * meters, and people only learn to read one.
 */
export function FillBlock({ view, people = [], unlisted = 0, children }: {
  view: PreOrderView;
  people?: PreOrderMember[];
  unlisted?: number;
  children?: ReactNode;
}) {
  return (
    <div className="fillblock">
      <div className="fillblock__head">
        <FacePile people={people} unlisted={unlisted} />
        <FillGap view={view} />
      </div>
      <FillMeter view={view} />
      <FillKey view={view} />
      {children}
    </div>
  );
}
