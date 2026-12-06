import { useState } from 'react';
import { WAITLIST_ACCEPT_DAY_CHOICES } from '@shared/preorder';
import type { WaitlistEntry } from '../api';
import { Icon } from './ui';
import { PayClock } from './PayClock';
import { WaitlistMessage, type WaitlistMessageAbout } from './WaitlistMessage';
import '../styles/WaitlistDecide.css';

/** What the seller sends for one person on the waitlist. */
export type WaitlistDecision =
  | { action: 'admit'; entryId: string; payDays?: number; units?: number }
  | { action: 'dismiss'; entryId: string }
  | { action: 'adjust'; entryId: string; units?: number; payDays?: number };

const daysLabel = (days: number) => (days === 1 ? '1 day' : days === 7 ? '1 week' : days === 14 ? '2 weeks' : `${days} days`);

/**
 * One person on a pre-order's waitlist, for the seller: accept them for as many
 * spots as they asked for or fewer, with a number of days to pay; and once
 * accepted, change either until they pay - with the clock on what is left.
 *
 * `standardPay` says what "the usual time" is for this pre-order, so leaving
 * the days alone still says what the buyer gets.
 */
export function WaitlistDecide({ entry, name, standardPay, busy, onDecide, message }: {
  entry: WaitlistEntry;
  /** Who, for the buttons' labels. */
  name: string;
  /** The pre-order's own payment window, in words: "until bookings close". */
  standardPay: string;
  busy: boolean;
  onDecide: (decision: WaitlistDecision) => void;
  /** What a message to them is about: offers a Message button with ready-made texts. */
  message?: WaitlistMessageAbout;
}) {
  const asked = Math.max(entry.units, entry.requestedUnits ?? entry.units);
  const accepted = Boolean(entry.acceptedAt);
  // Accepting, or changing what was asked (waiting) or held (accepted).
  const [mode, setMode] = useState<'accept' | 'change' | 'message' | null>(null);
  const open = mode === 'accept' || mode === 'change';
  const canMessage = Boolean(message && entry.ref.handle);
  // Days to pay is part of accepting, and of changing somebody already accepted.
  const withDays = mode === 'accept' || accepted;
  const [units, setUnits] = useState(entry.units);
  // 0: the pre-order's usual window (accepting) or the deadline as it is (changing).
  const [days, setDays] = useState(0);

  const begin = (next: 'accept' | 'change') => {
    setUnits(entry.units);
    setDays(next === 'accept' ? 2 : 0);
    setMode(next);
  };
  const send = () => {
    const changedUnits = units !== entry.units ? units : undefined;
    const payDays = withDays && days ? days : undefined;
    setMode(null);
    if (mode === 'accept') {
      onDecide({ action: 'admit', entryId: entry.id, ...(changedUnits !== undefined ? { units: changedUnits } : {}), ...(payDays ? { payDays } : {}) });
      return;
    }
    if (changedUnits === undefined && !payDays) return;
    onDecide({ action: 'adjust', entryId: entry.id, ...(changedUnits !== undefined ? { units: changedUnits } : {}), ...(payDays ? { payDays } : {}) });
  };

  return (
    <div className="wldec">
      <div className="wldec__facts">
        <span className="wldec__spots">
          <b>{entry.units} spot{entry.units === 1 ? '' : 's'}</b>
          {entry.units < asked && <span className="faint"> · asked for {asked}</span>}
          {entry.unitsWas != null && entry.unitsWas !== entry.units && entry.unitsWas !== asked && <span className="faint"> · was {entry.unitsWas}</span>}
        </span>
        {accepted && entry.dueAt && <PayClock dueAt={entry.dueAt} who="seller" />}
      </div>

      {mode === 'message' && message ? (
        <WaitlistMessage entry={entry} about={message} onClose={() => setMode(null)} />
      ) : open ? (
        <div className="wldec__panel" role="group" aria-label={mode === 'accept' ? `Accept ${name}` : `Change ${name}'s request`}>
          {asked > 1 && (
            <label className="wldec__field">
              <span>Spots</span>
              <span className="wldec__step" role="group" aria-label="Spots">
                <button type="button" onClick={() => setUnits(Math.max(1, units - 1))} disabled={busy || units <= 1} aria-label="One fewer spot">−</button>
                <b aria-live="polite">{units}</b>
                <button type="button" onClick={() => setUnits(Math.min(asked, units + 1))} disabled={busy || units >= asked} aria-label="One more spot">+</button>
              </span>
              <small className="faint">They asked for {asked}. You can accept fewer, never more.</small>
            </label>
          )}
          {withDays && <label className="wldec__field">
            <span>{accepted ? 'Time to pay' : 'Days to pay'}</span>
            <select value={days} onChange={(event) => setDays(Number(event.target.value))} disabled={busy}>
              <option value={0}>{accepted ? 'Keep the current deadline' : `Standard - ${standardPay}`}</option>
              {WAITLIST_ACCEPT_DAY_CHOICES.map((choice) => (
                <option key={choice} value={choice}>{accepted ? `${daysLabel(choice)} from now` : daysLabel(choice)}</option>
              ))}
            </select>
            <small className="faint">
              {accepted ? 'A new deadline counts from now.' : 'Counted from the moment you accept.'} Unpaid spots go to the next buyer on their own.
            </small>
          </label>}
          <div className="wldec__acts">
            <button type="button" className="btn btn--sm" disabled={busy} onClick={send}>
              <Icon name="check" size={13} /> {mode === 'accept' ? `Accept for ${units}` : 'Save'}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setMode(null)}>Back</button>
          </div>
        </div>
      ) : (
        <div className="wldec__acts">
          {accepted ? (
            <>
              <span className="badge badge--ok">Awaiting payment</span>
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => begin('change')} aria-label={`Change ${name}'s spots or time to pay`}>
                Change
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => begin('accept')} aria-label={`Accept ${name}`}>
              <Icon name="check" size={13} /> Accept
            </button>
          )}
          {!accepted && asked > 1 && (
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => begin('change')}
              aria-label={`Change how many spots ${name} waits for`}>
              Spots
            </button>
          )}
          {canMessage && (
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setMode('message')}
              aria-label={`Message ${name}`}>
              <Icon name="message" size={13} /> Message
            </button>
          )}
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} aria-label={`Reject ${name}`}
            onClick={() => onDecide({ action: 'dismiss', entryId: entry.id })}>
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
