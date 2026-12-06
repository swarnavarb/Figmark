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

/**
 * Time left to pay for spots held off a pre-order's waitlist, ticking down.
 *
 * The same clock for both sides: the buyer sees how long they have, the
 * seller sees how long the spots stay held before they go back on their own.
 */
export function PayClock({ dueAt, who = 'buyer', compact = false }: {
  dueAt: string;
  /** `buyer`: "left to pay". `seller`: "left for them to pay". */
  who?: 'buyer' | 'seller';
  /** One short line, for a row in a list. */
  compact?: boolean;
}) {
  const due = Date.parse(dueAt);
  const now = useNow(1000);
  const left = Math.max(0, due - now);
  const text = payLeftText(left);
  const tail = who === 'buyer' ? 'to pay' : 'for them to pay';
  return (
    <span className={`payclock${left < URGENT_MS ? ' is-urgent' : ''}${left === 0 ? ' is-up' : ''}${compact ? ' payclock--compact' : ''}`}
      role="timer" aria-label={`${text}${left > 0 ? ' left' : ''} ${tail}, until ${formatDateTime(dueAt)}`}>
      <span aria-hidden="true">⏱</span> <b>{text}{left > 0 ? ' left' : ''}</b>
      {!compact && <span className="faint">{tail} · by {formatDateTime(dueAt)}</span>}
    </span>
  );
}
