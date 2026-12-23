import { useEffect, useState } from 'react';
import { api, type FreedSpots, type SpotChoice } from '../api';

/** Days the people next on the waitlist get to pay for a freed spot. */
const PAY_DAYS = [2, 3] as const;

/**
 * Where the spots of a pre-order booking go when the seller cancels it.
 *
 * Asked only then, in the cancel form itself. With people waiting who fit, the
 * seller offers the spots to them - accepted and told to pay within the days
 * picked - or opens them to new buyers. With nobody waiting, the spots simply
 * open for booking again. When accepted waitlist buyers already keep it over
 * the number, there is nothing to open, so the choice is to offer or leave it.
 *
 * `value` is null until a choice is needed and made; `onLoaded` says how many
 * spots the booking held, so the form can drop the stock question for it.
 */
export function FreedSpotChoice({ orderId, value, onChange, onLoaded }: {
  orderId: string;
  value: SpotChoice | 'leave' | null;
  onChange: (next: SpotChoice | 'leave' | null) => void;
  onLoaded?: (freed: FreedSpots) => void;
}) {
  const [freed, setFreed] = useState<FreedSpots | null>(null);
  const [payDays, setPayDays] = useState<number>(PAY_DAYS[0]);

  useEffect(() => {
    let live = true;
    api.freedSpots(orderId)
      .then((found) => {
        if (!live) return;
        setFreed(found);
        onLoaded?.(found);
        // Nothing to choose: the spots open by themselves, or there is nowhere for them to go.
        if (found.spots > 0 && found.offerable === 0) onChange(found.canOpen ? { to: 'open' } : 'leave');
      })
      .catch(() => {
        // Without the answer the cancel goes ahead as before: the spots open for booking.
        if (!live) return;
        onLoaded?.({ spots: 0, waiting: 0, offerable: 0, canOpen: true });
        onChange({ to: 'open' });
      });
    return () => { live = false; };
    // Asked once per order; the callbacks are the form's own setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  if (!freed || freed.spots === 0) return null;
  const spot = freed.spots === 1 ? 'spot' : `${freed.spots} spots`;
  const theSpot = freed.spots === 1 ? 'The spot' : `The ${freed.spots} spots`;

  if (freed.offerable === 0) {
    return (
      <p className="notice" style={{ margin: 0 }}>
        {freed.canOpen
          ? <>{theSpot} {freed.spots === 1 ? 'opens' : 'open'} for booking again and the booked count goes down.</>
          : freed.waiting > 0
            ? <>Nobody on the waitlist fits {freed.spots === 1 ? 'one spot' : `${freed.spots} spots`}, and it is still full, so {freed.spots === 1 ? 'it stays' : 'they stay'} empty. You can still accept people by hand.</>
            : <>Nobody is on the waitlist and new bookings are not being taken, so {freed.spots === 1 ? 'the spot stays' : 'the spots stay'} empty.</>}
      </p>
    );
  }

  const people = freed.waiting === 1 ? '1 person is' : `${freed.waiting} people are`;
  const leftover = freed.spots - freed.offerable;
  const options: { id: 'waitlist' | 'open' | 'leave'; title: string; note: string }[] = [
    {
      id: 'waitlist',
      title: 'Offer it to the waitlist',
      note: `The next ${freed.offerable === 1 ? 'person' : 'people'} in line ${freed.offerable === 1 ? 'is' : 'are'} accepted and told to pay in time.`
        + (leftover > 0 && freed.canOpen ? ` ${leftover} ${leftover === 1 ? 'spot nobody fits opens' : 'spots nobody fits open'} for booking.` : '')
        + (freed.canOpen ? ' Anything not paid for in time opens for booking.' : ''),
    },
    freed.canOpen
      ? { id: 'open', title: 'Open it for booking', note: 'The booked count goes down and anyone can book it. The waitlist stays as it is.' }
      : { id: 'leave', title: 'Leave it empty', note: 'It is still full with the people you accepted, so nobody new can book it.' },
  ];
  const picked = value === null ? null : value === 'leave' ? 'leave' : value.to;

  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={{ padding: 0 }}>This frees a {spot}. {people} waiting.</legend>
      {options.map((option) => (
        <label key={option.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline' }}>
          <input type="radio" name="freed-spot" checked={picked === option.id}
            onChange={() => onChange(option.id === 'waitlist' ? { to: 'waitlist', payDays } : option.id === 'open' ? { to: 'open' } : 'leave')} />
          <span><b>{option.title}</b> <span className="muted">— {option.note}</span></span>
        </label>
      ))}
      {picked === 'waitlist' && (
        <div className="row" role="group" aria-label="Days to pay" style={{ gap: '0.5rem', alignItems: 'center', marginTop: '0.25rem' }}>
          <span className="muted">They pay within</span>
          {PAY_DAYS.map((days) => (
            <button key={days} type="button" aria-pressed={payDays === days}
              className={`btn btn--sm ${payDays === days ? '' : 'btn--quiet'}`}
              onClick={() => { setPayDays(days); onChange({ to: 'waitlist', payDays: days }); }}>
              {days} days
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** The cancel body's `spot`, from the form's answer: leaving it empty sends nothing. */
export function spotFor(choice: SpotChoice | 'leave' | null): SpotChoice | undefined {
  return choice && choice !== 'leave' ? choice : undefined;
}
