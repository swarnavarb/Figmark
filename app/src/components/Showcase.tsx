import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useNow } from '../clock';
import { Link, useNavigate } from 'react-router-dom';
import { countryFlag } from '@shared/countries';
import { ApiRequestError, api, lastRead, type DropCardData, type FillingLot } from '../api';
import { watchOnScreen } from '../pauseOffscreen';
import { formatMoney } from '../format';
import { useSession } from '../session';
import { Svg } from './BlockIcons';
import { Thumb } from './ui';
import { useReducedMotion } from '../motion';

/**
 * The two Buy-tab shelves that sell an event, each telling its own story.
 *
 * Drops is a small stage: bulbs along a velvet valance, drapes drawn back at
 * the sides, footlights on the boards, each drop a ticket behind its own
 * curtain still shut, a clock counting down to the first item, and a bell to
 * be told when the curtain goes up. When it does, the curtain parts.
 *
 * Lots filling up is a packing line: open cartons riding a conveyor belt,
 * the shop's items dropping into them one after another, and the number of
 * people already in each on its side - the box is filling, and there is room.
 */

/* ── Shared clock ──────────────────────────────────────────────────────── */

function useTick(active: boolean): number {
  return useNow(active ? 1000 : null);
}

/** Hours, minutes, seconds until a time - zeros once it has passed. */
function parts(until: string | null, now: number) {
  const left = until ? Math.max(0, Math.floor((Date.parse(until) - now) / 1000)) : 0;
  return {
    left,
    h: String(Math.floor(left / 3600)).padStart(2, '0'),
    m: String(Math.floor((left % 3600) / 60)).padStart(2, '0'),
    s: String(left % 60).padStart(2, '0'),
  };
}

/** A wait in the fewest units that still say it: 2d 4h, 3h 12m, 4:05. */
function span(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}:${String(seconds % 60).padStart(2, '0')}`;
}

/* ── Drops: the stage ──────────────────────────────────────────────────── */

/** The bell: on, off, or off to a guest who is asked to sign in first. */
function useReminder(drop: DropCardData, onChange: (next: DropCardData) => void) {
  const { user, promptAuth } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rang, setRang] = useState(0);
  async function toggle() {
    if (!user) { promptAuth('Sign in to be reminded when this drop starts.'); return; }
    setBusy(true);
    setError(null);
    try {
      const { drop: next } = await api.remindDrop(drop.sellerId, drop.id, !drop.reminded);
      if (next.reminded) setRang((count) => count + 1);
      onChange(next);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not set that reminder.');
    } finally {
      setBusy(false);
    }
  }
  return { toggle, busy, error, rang };
}

function RemindButton({ drop, onChange, compact = false }: {
  drop: DropCardData;
  onChange: (next: DropCardData) => void;
  compact?: boolean;
}) {
  const { toggle, busy, error, rang } = useReminder(drop, onChange);
  return (
    <>
      <button type="button" className={`remind${drop.reminded ? ' is-on' : ''}${compact ? ' remind--sm' : ''}`}
        aria-pressed={drop.reminded} disabled={busy} onClick={(event) => { event.preventDefault(); void toggle(); }}>
        <span key={rang} className={`remind__bell${rang ? ' is-ringing' : ''}`} aria-hidden="true">🔔</span>
        {drop.reminded ? 'We will remind you' : 'Remind me'}
        {drop.reminders > 0 && <span className="remind__count">{drop.reminders}</span>}
      </button>
      {error && <span className="remind__err">{error}</span>}
    </>
  );
}

/** A calendar file for a drop: an hour blocked out from the first item, with a reminder 15 minutes before. */
function calendarFile(drop: { id: string; name: string; startsAt: string; shop: { name: string }; channel: string; itemCount: number }): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(Date.parse(drop.startsAt) + 60 * 60_000).toISOString();
  const text = (value: string) => value.replace(/[\\;,]/g, (match) => `\\${match}`).replace(/\n/g, '\\n');
  const url = `${window.location.origin}${drop.channel}`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Figmark//Live drop//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${drop.id}@figmark`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(drop.startsAt)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(`⚡ ${drop.name} - live drop at ${drop.shop.name}`)}`,
    `DESCRIPTION:${text(`${drop.itemCount} item${drop.itemCount === 1 ? '' : 's'}, one at a time. Be in the channel: ${url}`)}`,
    `URL:${url}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', `DESCRIPTION:${text(`${drop.name} starts in 15 minutes`)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

/** Save the drop to the phone's own calendar - the reminder that works with the app closed. */
function CalendarButton({ drop, compact = false, iconOnly = false }: { drop: DropCardData; compact?: boolean; iconOnly?: boolean }) {
  return (
    <button type="button" className={`remind remind--cal${compact ? ' remind--sm' : ''}${iconOnly ? ' remind--icon' : ''}`}
      aria-label={iconOnly ? 'Add to calendar' : undefined}
      onClick={(event) => {
        event.preventDefault();
        const blob = new Blob([calendarFile(drop)], { type: 'text/calendar;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${drop.name.replace(/[^\w -]+/g, '').trim() || 'live-drop'}.ics`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }}>
      <span aria-hidden="true">📅</span>{!iconOnly && <> {compact ? 'Calendar' : 'Add to calendar'}</>}
    </button>
  );
}

/** Three flip tiles: hours, minutes, seconds. */
function FlipClock({ until, now }: { until: string; now: number }) {
  const { h, m, s } = parts(until, now);
  return (
    <span className="flip" role="timer" aria-label={`Starts in ${Number(h)} hours ${Number(m)} minutes ${Number(s)} seconds`}>
      {[h, m, s].map((value, index) => (
        <span key={index} className="flip__unit">
          <span key={value} className="flip__tile">{value}</span>
          <span className="flip__label">{['hrs', 'min', 'sec'][index]}</span>
        </span>
      ))}
    </span>
  );
}

/** One drop, as a small ticket on the stage, behind its own curtain until it goes live. */
function DropTicket({ drop: initial, index }: { drop: DropCardData; index: number }) {
  const [drop, setDrop] = useState(initial);
  useEffect(() => setDrop(initial), [initial]);
  const now = useTick(true);
  const startsIn = parts(drop.startsAt, now).left;
  // The curtain goes up the second the clock runs out, without waiting for
  // the server to say so - the channel is where the first item lands.
  const live = drop.live || startsIn === 0;
  const next = parts(drop.nextAt, now);
  const prices = drop.preview.map((item) => item.priceMinor).filter((price) => price > 0);
  const from = prices.length > 0 ? Math.min(...prices) : null;

  return (
    <article className={`ticket${live ? ' is-live' : ''}${drop.spread ? ' ticket--spread' : ''}`} style={{ ['--i' as string]: index }}>
      <span className="ticket__curtain ticket__curtain--l" aria-hidden="true" />
      <span className="ticket__curtain ticket__curtain--r" aria-hidden="true" />
      <div className="ticket__inner">
        <span className="ticket__top">
          {live
            ? <span className="ticket__live"><span className="ticket__dot" /> LIVE</span>
            : <span className="ticket__soon">⚡ Drop</span>}
          <span className="ticket__shop">{drop.shop.name}</span>
          {/* On the top line, so a drive adds no height to the ticket. */}
          {drop.spread && (
            <Link to={drop.spread.href} className="ticket__spread"
              title={`Spread the word: bring a friend who's new to Figmark and earn ${formatMoney(drop.spread.rewardMinor, 'INR')} store credit${drop.spread.open ? '' : ' (starts soon)'}`}>
              📣 Earn {formatMoney(drop.spread.rewardMinor, 'INR')}
            </Link>
          )}
        </span>
        <Link to={drop.channel} className="ticket__name">{drop.name}</Link>
        {live ? (
          <span className="ticket__when">
            Drop <b>{Math.max(1, drop.itemsOut)}/{drop.itemCount}</b>
            {next.left > 0 ? <> · next in <b>{span(next.left)}</b></> : ' · dropping now'}
          </span>
        ) : (
          <span className="ticket__clock">
            <span className="ticket__when">Curtain up in</span>
            <FlipClock until={drop.startsAt} now={now} />
          </span>
        )}
        <span className="ticket__when">
          <b>{drop.itemCount}</b> {drop.itemCount === 1 ? 'item' : 'items'}
          {from !== null && <> · from <b>{formatMoney(from, 'INR')}</b></>}
        </span>
        <span className="ticket__perf" aria-hidden="true" />
        <span className="ticket__acts">
          {live
            ? <Link to={drop.channel} className="ticket__go">Jump in →</Link>
            : <><RemindButton drop={drop} onChange={setDrop} compact /><CalendarButton drop={drop} compact iconOnly /></>}
        </span>
      </div>
    </article>
  );
}

/**
 * Drops: every sale whose opening message has gone out in its channel and
 * that is not over yet. Hidden entirely when there are none.
 */
/** The drops on now and coming up, kept fresh while the page is open; null until the first answer. */
export function useDrops(): DropCardData[] | null {
  // Last shown this visit, drawn at once on coming back while they are asked again.
  const [drops, setDrops] = useState<DropCardData[] | null>(() => lastRead<{ drops: DropCardData[] }>('/showcase/drops')?.drops ?? null);
  useEffect(() => {
    let alive = true;
    const load = () => api.drops().then((result) => alive && setDrops(result.drops)).catch(() => alive && setDrops((was) => was ?? []));
    void load();
    // A drop announced while the tab is open appears without a reload - but
    // only asked for while somebody can see it, and at once on coming back.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return drops;
}

export function DropsStage({ drops }: { drops: DropCardData[] | null }) {
  if (!drops || drops.length === 0) return null;
  const liveCount = drops.filter((drop) => drop.live).length;

  return (
    <section className="stage" aria-label="Drops">
      <span className="stage__valance" aria-hidden="true" />
      <span className="stage__drape stage__drape--l" aria-hidden="true" />
      <span className="stage__drape stage__drape--r" aria-hidden="true" />
      <span className="stage__bulbs" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => <span key={i} style={{ ['--b' as string]: i }} />)}
      </span>
      <span className="stage__spot" aria-hidden="true" />
      <div className="stage__head">
        <h2>⚡ Drops</h2>
        <span className="stage__tally">
          {liveCount > 0 && <span className="stage__live"><span className="ticket__dot" /> {liveCount} live</span>}
          {drops.length - liveCount > 0 && <span>{drops.length - liveCount} soon</span>}
        </span>
      </div>
      <div className="stage__row">
        {drops.map((drop, index) => <DropTicket key={drop.id} drop={drop} index={index} />)}
      </div>
      <span className="stage__floor" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => <i key={i} style={{ ['--f' as string]: i }} />)}
      </span>
    </section>
  );
}

/**
 * The same countdown and bell on the opening message in the channel itself,
 * so whoever reads the announcement there can be reminded too.
 */
export function OpeningCard({ sellerId, saleId, startsAt, saleName, itemCount }: {
  sellerId: string;
  saleId: string;
  startsAt: string;
  saleName: string;
  itemCount: number;
}) {
  const [drop, setDrop] = useState<DropCardData | null>(null);
  useEffect(() => {
    void api.drop(sellerId, saleId).then((result) => setDrop(result.drop)).catch(() => setDrop(null));
  }, [sellerId, saleId]);
  const now = useTick(true);
  const left = parts(startsAt, now).left;
  return (
    <span className={`opening${left === 0 ? ' is-live' : ''}`}>
      <span className="opening__top">
        <b>⚡ {saleName}</b>
        <span className="faint">{itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
      </span>
      {left > 0 ? (
        <>
          <span className="opening__when">First drop in</span>
          <FlipClock until={startsAt} now={now} />
          {drop && <span className="opening__acts"><RemindButton drop={drop} onChange={setDrop} compact /><CalendarButton drop={drop} compact /></span>}
        </>
      ) : (
        <span className="opening__when"><span className="ticket__dot" /> It has started — drops land right here.</span>
      )}
    </span>
  );
}

/* ── Lots filling up: a packing line ───────────────────────────────────── */

/** Where a lot travels, as a stamp: the two flags with a plane between. */
function lane(lot: FillingLot): string | null {
  if (!lot.originCountry && !lot.destinationCountry) return null;
  return `${countryFlag(lot.originCountry) || '🏳️'} ✈ ${countryFlag(lot.destinationCountry) || '🏳️'}`;
}

/** Flags scattered over the sky, each wandering on its own: [flag, left %, top %, seconds, delay s]. */
const DRIFT = [
  ['🇯🇵', 3, 10, 9, 0], ['🇮🇳', 13, 26, 11, 3], ['🇨🇳', 23, 5, 12, 8], ['🇺🇸', 33, 20, 13, 6], ['🇫🇷', 43, 8, 10, 1],
  ['🇲🇾', 53, 25, 14, 9], ['🇰🇷', 63, 4, 12, 5], ['🇬🇧', 73, 18, 9, 7], ['🇦🇪', 83, 8, 14, 2], ['🇹🇭', 93, 24, 11, 4],
] as const;
/**
 * One stretch of horizon, drawn so its two ends meet: hills, then a city of
 * landmarks from around the world. Two of these side by side slide by forever.
 */
function Scenery() {
  return (
    <svg className="scene" viewBox="0 0 1200 96" preserveAspectRatio="none" aria-hidden="true">
      <path className="scene__far" d="M0 70 C80 52 150 60 220 50 S360 40 430 56 S580 66 650 48 S800 38 880 54 S1060 64 1120 52 S1180 62 1200 70 V96 H0Z" />
      <g className="scene__city">
        {/* Paris */}
        <path d="M60 96 L71 58 L74 30 L76 8 L78 30 L81 58 L92 96 H85 L76 70 L67 96Z M68 60 H84 V63 H68Z M72 40 H80 V42 H72Z" />
        {/* Giza */}
        <path d="M130 96 L166 60 L202 96Z M180 96 L206 70 L232 96Z" />
        {/* London */}
        <path d="M262 96 V36 L270 22 L278 36 V96Z M258 40 H282 V44 H258Z" /><circle cx="270" cy="50" r="4" className="scene__lit" />
        <path d="M290 96 V66 H340 V96Z M296 66 V58 H304 V66 M326 66 V58 H334 V66" />
        {/* Kyoto */}
        <path d="M380 96 V84 H420 V96Z M372 84 L400 76 L428 84Z M384 76 V68 H416 V76Z M376 68 L400 60 L424 68Z M388 60 V52 H412 V60Z M380 52 L400 44 L420 52Z M398 44 V34 H402 V44Z" />
        {/* Agra */}
        <path d="M470 96 V70 H560 V96Z M488 70 C488 50 500 42 515 36 C530 42 542 50 542 70Z M514 36 V26 H516 V36Z M474 70 V44 H480 V70Z M550 70 V44 H556 V70Z M473 44 L477 38 L481 44Z M549 44 L553 38 L557 44Z" />
        {/* Dubai and New York */}
        <path d="M600 96 V60 H618 V96Z M622 96 V40 H636 V96Z M640 96 V54 L646 18 L648 4 L650 18 L656 54 V96Z M660 96 V48 H676 V96Z M680 96 V66 H700 V96Z M704 96 V30 L712 22 L720 30 V96Z M724 96 V58 H742 V96Z" />
        {/* Liberty */}
        <path d="M790 96 V82 H812 V96Z M795 82 L798 52 H804 L807 82Z M797 52 L801 44 L805 52Z M803 46 L810 28 L812 29 L806 47Z M809 26 L813 22 L815 27Z" />
        {/* Sydney */}
        <path d="M850 96 V88 H960 V96Z M856 88 C858 70 870 60 884 56 C878 66 878 78 880 88Z M884 88 C886 68 900 56 916 52 C908 64 908 78 912 88Z M914 88 C916 72 928 64 942 62 C936 70 936 80 940 88Z" />
        {/* Rome */}
        <path d="M990 96 V62 C1020 54 1070 54 1100 62 V96Z" />
        {/* Rio */}
        <path d="M1130 96 C1140 70 1150 54 1165 50 C1180 54 1190 72 1200 96Z M1164 50 V34 H1166 V50Z M1156 38 H1174 V41 H1156Z" />
      </g>
      <path className="scene__near" d="M0 90 C100 86 200 92 300 88 S500 84 600 90 S800 94 900 88 S1100 86 1200 90 V96 H0Z" />
    </svg>
  );
}

/** A little airliner, side on, nose to the right. */
function Plane() {
  return (
    <svg className="plane" viewBox="0 0 52 24" aria-hidden="true">
      <path className="plane__tail" d="M5 11 L2 1 H8 L15 11Z" />
      <path className="plane__body" d="M3 13 C3 10.5 5 10 8 10 H38 C44 10 48 11.5 50 13.5 C48 15.5 44 17 38 17 H8 C5 17 3 15.5 3 13Z" />
      <path className="plane__wing" d="M20 14 H31 L24 23 H19Z" />
      <path className="plane__tail" d="M4 14 H12 L9 18 H3Z" />
      <path className="plane__glass" d="M43 11.6 C45 11.8 47 12.4 48.4 13.2 H43Z" />
      {[14, 18, 22, 26, 30, 34, 38].map((x) => <circle key={x} cx={x} cy="12.6" r="0.9" className="plane__glass" />)}
      <path className="plane__stripe" d="M8 15 H40" />
    </svg>
  );
}

/** How often the next item drops into every box. */
const DROP_EVERY = 2600;
/** How fast the belt runs on its own, in px a second. */
const BELT_SPEED = 34;
/**
 * Lots filling up: shared shipments still taking orders, busiest first,
 * riding a conveyor past a skyline of far-off places. Every couple of seconds
 * the next of each lot's items drops into its box, the box bumps, and a +1
 * pops out of it. The belt can be pushed either way by hand and picks up
 * again when let go; a box opens its shop. Hidden when there are none.
 *
 * However few the lots, the belt moves: each run of them is spread over more
 * than the screen's width (.belt__lots), so a lot comes round again only once
 * it has left, and is never on screen twice.
 */
export function FillingBoxes({ lots }: { lots: FillingLot[] }) {
  const [tick, setTick] = useState(0);
  const run = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const hover = useRef(false);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  // Live, so flipping the switch in the profile menu stops or starts the belt at once.
  const reduced = useReducedMotion();
  const navigate = useNavigate();

  useEffect(() => {
    if (lots.length === 0 || reduced) return undefined;
    const timer = window.setInterval(() => setTick((n) => n + 1), DROP_EVERY);
    return () => window.clearInterval(timer);
  }, [lots.length, reduced]);

  useEffect(() => {
    const belt = run.current;
    if (!belt || reduced) return undefined;
    /* Back from reduced motion, where the belt was a row the finger scrolled:
       that scroll is taken up by the ride instead, or the cartons and the
       floor would stay pushed aside in a box that no longer scrolls. */
    const frame0 = belt.parentElement;
    if (frame0 && frame0.scrollLeft) {
      offset.current += frame0.scrollLeft;
      frame0.scrollLeft = 0;
    }
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const seconds = Math.min(now - last, 64) / 1000;
      last = now;
      if (!drag.current && !hover.current) offset.current += BELT_SPEED * seconds;
      const half = belt.scrollWidth / 2;
      if (half > 0) offset.current = ((offset.current % half) + half) % half;
      belt.style.transform = `translate3d(${-offset.current}px, 0, 0)`;
      frame = requestAnimationFrame(step);
    };
    // The belt runs only while it can be seen, and carries on from where it stopped.
    const stop = watchOnScreen(belt, (visible) => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (visible) {
        last = performance.now();
        frame = requestAnimationFrame(step);
      }
    });
    return () => { stop(); cancelAnimationFrame(frame); belt.style.transform = ''; };
  }, [lots.length, reduced]);

  if (lots.length === 0) return null;
  // A moving belt shows its lots twice over, so the loop has no seam; the
  // second run is only scenery, hidden from screen readers and the keyboard.
  const runs = reduced ? [false] : [false, true];

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (reduced || (event.pointerType === 'mouse' && event.button !== 0)) return;
    drag.current = { x: event.clientX, from: offset.current, moved: false };
  };
  const slide = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held) return;
    const dx = event.clientX - held.x;
    if (!held.moved && Math.abs(dx) > 6) {
      held.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (held.moved) offset.current = held.from - dx;
  };
  const letGo = () => {
    if (drag.current?.moved) dragged.current = true;
    drag.current = null;
  };

  return (
    <section className="rail rail--belt" aria-label="Lots filling up">
      <span className="belt__bg" aria-hidden="true">
        <span className="belt__sun" />
        <span className="belt__scene"><Scenery /><Scenery /></span>
      </span>
      {/* Apart from the backdrop, so its fade at the top does not take them too. */}
      <span className="belt__sky" aria-hidden="true">
        {DRIFT.map(([flag, left, top, seconds, delay]) => (
          <i key={flag} className="belt__flag" style={{ left: `${left}%`, top: `${top}%`, animationDuration: `${seconds}s`, animationDelay: `${-delay}s` }}>{flag}</i>
        ))}
        {/* Last, so it flies in front of the flags. */}
        <span className="belt__plane"><Plane /></span>
      </span>
      <header className="rail__head">
        <span className="rail__icon"><Svg name="box" size={18} /></span>
        <span className="rail__titles">
          <h2>Lots filling up</h2>
          <small>Open lots getting filled. Contact the store to include yours</small>
        </span>
      </header>
      <div className="belt" onPointerDown={grab} onPointerMove={slide} onPointerUp={letGo} onPointerCancel={letGo}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse') hover.current = true; }}
        onPointerLeave={(event) => { hover.current = false; if (event.pointerType === 'mouse') letGo(); }}
        onClickCapture={(event) => {
          if (!dragged.current) return;
          dragged.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
        onDragStart={(event) => event.preventDefault()}>
        <div className="belt__run" ref={run}>
          {runs.map((echo) => (
            <div key={String(echo)} className="belt__lots">
              {lots.map((lot, n) => {
                const item = lot.listings.length ? lot.listings[(tick + n) % lot.listings.length] : null;
                const route = lane(lot);
                const to = lot.shop.handle ? `/${lot.shop.handle}` : `/listing/${lot.listings[0]?.id ?? ''}`;
                const inside = (
                  <>
                    <span key={tick} className="crate__carton" style={{ ['--d' as string]: `${(n % 6) * 0.22}s` }}>
                      <span className="crate__mouth" />
                      {item && (
                        <Thumb seed={item.id} label={item.title} photo={item.photoUrl ? { url: item.photoUrl } : null}
                          className="thumb crate__drop" />
                      )}
                      <span className="crate__box">
                        <span className="crate__stamp">{route ?? `LOT ${lot.number}`}</span>
                        <span className="crate__label"><b>{lot.people}</b><small>{lot.people === 1 ? 'person in' : 'people in'}</small></span>
                        <span className="crate__plus">+1</span>
                      </span>
                    </span>
                    <span className="crate__shop">{lot.shop.name}</span>
                  </>
                );
                // The repeat is not a link: a pointer can still open it, but
                // nothing reads or tabs to it, so each lot is announced once.
                return echo ? (
                  <div key={n} className="crate" aria-hidden="true" onClick={() => navigate(to)}>{inside}</div>
                ) : (
                  <Link key={n} to={to} className="crate" draggable={false}
                    aria-label={`${lot.shop.name}: ${lot.name}, ${lot.people} ${lot.people === 1 ? 'person' : 'people'} in`}>
                    {inside}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
        <span className="belt__floor" aria-hidden="true" />
      </div>
    </section>
  );
}

/** The lots, loaded once for the feed; null until they answer. */
export function useFillingLots(): FillingLot[] | null {
  const [lots, setLots] = useState<FillingLot[] | null>(() => lastRead<{ lots: FillingLot[] }>('/showcase/lots')?.lots ?? null);
  useEffect(() => {
    void api.fillingLots().then((result) => setLots(result.lots)).catch(() => setLots([]));
  }, []);
  return lots;
}
