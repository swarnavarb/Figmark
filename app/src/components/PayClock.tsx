import type { ReactNode } from 'react';
import { useNow } from '../clock';
import { formatDateTime } from '../format';
import '../styles/PayClock.css';

/** Under this long left, the clock turns urgent. */
const URGENT_MS = 6 * 3_600_000;

/** "2d 4h 05m", "3h 05m 09s", "Time is up". */
export function payLeftText(left: number): string {
  if (left <= 0) return 'Time is up';
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const seconds = Math.floor((left % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return days > 0 ? `${days}d ${hours}h ${pad(minutes)}m` : `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
}

/** The tiles of a countdown: days only while there are any. */
function units(left: number): { value: string; label: string }[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const days = Math.floor(left / 86_400_000);
  const tiles = [
    { value: pad(Math.floor((left % 86_400_000) / 3_600_000)), label: 'hrs' },
    { value: pad(Math.floor((left % 3_600_000) / 60_000)), label: 'min' },
    { value: pad(Math.floor((left % 60_000) / 1000)), label: 'sec' },
  ];
  return days > 0 ? [{ value: pad(days), label: days === 1 ? 'day' : 'days' }, ...tiles] : tiles;
}

type Tone = 'calm' | 'urgent' | 'up';

function useCountdown(dueAt: string, fromAt?: string | null) {
  const now = useNow(1000);
  const due = Date.parse(dueAt);
  const left = Math.max(0, due - now);
  const from = fromAt ? Date.parse(fromAt) : NaN;
  // How much of the time to pay is gone, when we know when it began.
  const used = Number.isFinite(from) && due > from ? Math.min(1, Math.max(0, (now - from) / (due - from))) : null;
  const tone: Tone = left === 0 ? 'up' : left < URGENT_MS ? 'urgent' : 'calm';
  return { left, used, tone };
}

/**
 * Time left to pay for spots held off a pre-order's waitlist, ticking down:
 * a row of tiles and a bar of how much of the time is gone.
 *
 * The same clock for both sides: the buyer sees how long they have, the
 * seller sees how long the spots stay held before they go back on their own.
 */
export function PayClock({ dueAt, fromAt, who = 'buyer', size = 'md', compact = false }: {
  dueAt: string;
  /** When the time to pay began, for the bar. */
  fromAt?: string | null;
  /** `buyer`: "left to pay". `seller`: "left for them to pay". */
  who?: 'buyer' | 'seller';
  /** `sm`: smaller tiles, for a row in a list. */
  size?: 'md' | 'sm';
  /** One short pill, where there is no room for tiles. */
  compact?: boolean;
}) {
  const { left, used, tone } = useCountdown(dueAt, fromAt);
  const text = payLeftText(left);
  const tail = who === 'buyer' ? 'to pay' : 'for them to pay';
  const label = `${text}${left > 0 ? ' left' : ''} ${tail}, until ${formatDateTime(dueAt)}`;

  if (compact) {
    return (
      <span className={`payclock payclock--pill is-${tone}`} role="timer" aria-label={label}>
        <span className="payclock__dot" aria-hidden="true" /> <b>{text}{left > 0 ? ' left' : ''}</b>
      </span>
    );
  }
  return (
    <div className={`payclock payclock--${size} is-${tone}`} role="timer" aria-label={label}>
      <div className="payclock__top" aria-hidden="true">
        <span className="payclock__eyebrow"><span className="payclock__dot" />{left > 0 ? `Time left ${tail}` : 'Time is up'}</span>
        <span className="payclock__due">Due {formatDateTime(dueAt)}</span>
      </div>
      {left > 0 ? (
        <div className="payclock__tiles" aria-hidden="true">
          {units(left).map((tile, index) => (
            <span key={tile.label} className="payclock__unit">
              {index > 0 && <i className="payclock__sep">:</i>}
              <span className="payclock__tile">
                <b>{tile.value}</b>
                <small>{tile.label}</small>
              </span>
            </span>
          ))}
        </div>
      ) : (
        <p className="payclock__over" aria-hidden="true">
          {who === 'buyer' ? 'The spots go to the next buyer.' : 'Unpaid - the spots go back to the next buyer.'}
        </p>
      )}
      {used !== null && (
        <div className="payclock__bar" aria-hidden="true">
          <span style={{ ['--w' as string]: `${Math.round(used * 1000) / 10}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * A notice with the clock in it: what is held and what to do, over the
 * countdown - the one card for spots held off a waitlist, wherever it shows.
 */
export function PayCard({ dueAt, fromAt, who = 'buyer', badge = 'Spot held for you', title, children, size = 'md' }: {
  dueAt: string | null;
  fromAt?: string | null;
  who?: 'buyer' | 'seller';
  /** The small label at the top. */
  badge?: string;
  title: ReactNode;
  children?: ReactNode;
  size?: 'md' | 'sm';
}) {
  return (
    <div className={`paycard paycard--${size}`}>
      <span className="paycard__badge">🎟 {badge}</span>
      <p className="paycard__title">{title}</p>
      {children && <div className="paycard__body">{children}</div>}
      {dueAt && <PayClock dueAt={dueAt} fromAt={fromAt} who={who} size={size} />}
    </div>
  );
}
