
/* The line drawings listing blocks and the feed's shelves share. */


export type Glyph = 'edit' | 'ban' | 'clock' | 'flame' | 'box' | 'views' | 'open' | 'heart' | 'spark' | 'coin' | 'home' | 'ship' | 'users' | 'tag' | 'bolt' | 'shield' | 'calendar' | 'cart' | 'reply' | 'smile' | 'pin' | 'star' | 'rocket' | 'eye' | 'chat';

const PATHS: Record<Glyph, string> = {
  edit: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4',
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.6 5.6l12.8 12.8',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  flame: 'M12 22c4 0 7-2.7 7-6.8C19 10 14 8 14 3c-3 1.5-5 4.5-5 7-1-.5-2-1.8-2-3.2C5.6 8.3 5 10.6 5 12.5 5 18.6 8 22 12 22Z',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9ZM3 7.5l9 4.5 9-4.5M12 12v9',
  views: 'M3 20h18M6 16v-4M10 16V8M14 16v-6M18 16V5',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z',
  open: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  heart: 'M12 20.4s-7.6-4.6-7.6-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.6 2.8c0 5.6-7.6 10.2-7.6 10.2Z',
  spark: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15 9h-4.5a1.75 1.75 0 0 0 0 3.5h3a1.75 1.75 0 0 1 0 3.5H9M12 7v2M12 16v2',
  home: 'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9Z',
  ship: 'M3 17l1.5 3h15L21 17M5 17V11l7-3 7 3v6M12 8V3M9 5h6',
  users: 'M16 20v-1.5A3.5 3.5 0 0 0 12.5 15h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9ZM7.5 7.5h.01',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  shield: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  cart: 'M3 4h2l2.4 11h10.8L21 7H6.2M9 20h.01M17 20h.01',
  reply: 'M10 8 5 12l5 4M5 12h9a5 5 0 0 1 5 5v1',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z',
  rocket: 'M12 2c3 2.5 4.5 6 4.5 10.5L14.5 16h-5l-2-3.5C7.5 8 9 4.5 12 2ZM12 10.5h.01M9.5 16l-3 1.5 1-4.5M14.5 16l3 1.5-1-4.5M10.5 19l1.5 3 1.5-3',
};

export function Svg({ name, size = 18 }: { name: Glyph; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/**
 * The fire along the bottom of the urgency strip: flames of different heights
 * licking up out of step with each other, and embers drifting off the top.
 * Pure decoration - it is hidden from screen readers and stands still for
 * anyone who has asked for less motion.
 */
const FLAMES = [
  [0, 0.9, 0], [9, 1.3, 0.4], [19, 1, 0.9], [28, 1.5, 0.2], [39, 1.1, 0.7], [49, 1.4, 0.1],
  [59, 1, 0.6], [69, 1.5, 0.3], [79, 1.2, 0.8], [90, 1, 0.5],
] as const;
const EMBERS = [8, 22, 35, 47, 61, 74, 86, 95];

export function Fire({ className = '' }: { className?: string }) {
  return (
    <span className={`fire ${className}`} aria-hidden="true" data-anim-host="">
      {FLAMES.map(([left, scale, delay], n) => (
        <svg key={n} className="fire__flame" viewBox="0 0 40 60"
          style={{ left: `${left}%`, ['--s' as string]: scale, animationDelay: `${-delay}s` }}>
          <path className="fire__outer" d="M20 60C8 60 1 52 3 41c2-9 9-13 8-26 7 6 10 13 9 19 3-3 5-8 4-14 9 8 14 18 13 28-1 9-8 12-17 12Z" />
          <path className="fire__inner" d="M20 60c-6 0-10-4-9-10 1-5 5-7 5-13 4 3 5 7 5 10 2-1 3-4 3-7 5 5 7 10 6 14-1 4-4 6-10 6Z" />
        </svg>
      ))}
      {EMBERS.map((left, n) => (
        <i key={n} className="fire__ember" style={{ left: `${left}%`, animationDelay: `${-(n * 0.37) % 2.6}s` }} />
      ))}
    </span>
  );
}

/**
 * The clock's look: speed streaks racing right to left and, now and then,
 * a lightning bolt cracking somewhere different. Each bolt keeps its own
 * slow beat, so they never strike together. Decoration only.
 */
const BOLTS = [[14, 8, 7.3, 1.2], [58, 30, 9.1, 4.6], [86, 4, 11.7, 8.1], [33, 46, 13.3, 10.4]] as const;

export function Rush({ streaks = 9, front, bolts = true, speed = 1 }: {
  streaks?: number | readonly number[]; front?: boolean; bolts?: boolean;
  /** How hard it races: 1 is the resting pace, higher as the clock runs down. */
  speed?: number;
}) {
  const lanes = typeof streaks === 'number' ? Array.from({ length: streaks }, (_, n) => n) : streaks;
  return (
    // data-anim-host: the off-screen pause (pauseOffscreen.ts) watches this whole
    // layer. Left to itself it watched each streak, and a streak starting past the
    // clipped edge counted as off screen - paused there for good, never seen.
    <span className={`rush${front ? ' rush--front' : ''}`} aria-hidden="true" data-anim-host="" style={{ ['--rush-speed' as string]: speed }}>
      {/* Each lane's pace, scaled by speed so the strip races harder near the end. */}
      {lanes.map((n) => (
        <i key={n} className="rush__streak" style={{
          ['--n' as string]: n,
          animationDuration: `${((front ? 1.6 : 0.9 + n * 0.13) / speed).toFixed(3)}s`,
          animationDelay: `${(-(n * 0.37) / speed).toFixed(3)}s`,
        }} />
      ))}
      {bolts && BOLTS.map(([left, top, beat, delay], n) => (
        <svg key={`b${n}`} className="rush__bolt" viewBox="0 0 24 64"
          style={{ left: `${left}%`, top: `${top}%`, animationDuration: `${beat / speed}s`, animationDelay: `${-delay / speed}s` }}>
          <path d="M14 0 3 30h8L6 64l15-38h-8l6-26Z" />
        </svg>
      ))}
    </span>
  );
}
