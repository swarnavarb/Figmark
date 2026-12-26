import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../components/ui';
import { haptic } from '../haptics';
import { useReducedMotion } from '../motion';
import type { Stage } from '../welcome/stage';
import '../styles/WelcomeStory.css';

/**
 * The welcome tour: one story from first page to last.
 *
 * There is an empty spot on a shelf. The figure that belongs there is in
 * Tokyo. Each page is one step of getting it home, with one line on what that
 * step gives the person buying and one on what it gives the person selling.
 * On the seventh page the spot is filled, and the last four open the story up:
 * live drops, the forwarders and artists behind it, and joining.
 *
 * The pictures are 3D scenes (welcome/scenes.ts) drawn on one canvas behind
 * the pages. Three.js is only fetched here, after the words are on screen. The
 * labels over a scene are SVG, in the same 390 x 300 box the scene is built to.
 *
 * Every line says something the app does today. Buyer Protection is priced
 * but cannot be paid into yet (see OrderPage), so it is marked as coming; when
 * it opens, drop `soon` from the payment page and say it plainly.
 * Names, prices and counts in the pictures are examples.
 */

interface Page {
  id: string;
  kicker: string;
  title: string;
  /** The scene's own background: shown until the scene is drawn, and if it cannot be. */
  sky: string;
  lede?: string;
  /** Who it helps, and how: one short line each. */
  gains?: Array<{ who: 'buy' | 'sell' | 'ship' | 'make'; label: string; text: string }>;
  soon?: string;
  labels?: ReactNode;
}

const PAGES: Page[] = [
  {
    id: 'gap',
    kicker: 'Welcome to Figmark',
    title: 'There’s one empty spot on your shelf.',
    sky: '#3F1D8F',
    lede: 'Figmark is where collectors in India buy, sell and pre-order figures, cards, sneakers and art, from people they can trust. Here’s how that spot gets filled.',
    labels: <Note x={222} y={48} w={152} title="Only sold in Tokyo" sub="6,700 km from here" delay={2700} />,
  },
  {
    id: 'find',
    kicker: 'Photo search',
    title: 'You spot it on a friend’s desk. One photo finds who has it.',
    sky: '#0C8F80',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Figmark scans your photo and shows where to find it. Not for sale yet? Post it, and sellers reach out to you.' },
      { who: 'sell', label: 'Selling', text: 'See what people are asking for, and offer it before you spend on stock.' },
    ],
    labels: (
      <>
        <g className="wst__leave" style={after(3200)}><g className="wst__in" style={after(1300)}><Tag x={196} y={60} w={112} text="Scanning…" /></g></g>
        <g className="wst__in" style={after(3400)}><text x="192" y="28" className="wst__head">3 shops can get it</text></g>
        <Spot y={40} name="Toybox" line="Pre-order, ₹3,450" ink="#FF4B3E" delay={3600} />
        <Spot y={90} name="Retro Shelf" line="Sold it before" ink="#7C4DFF" delay={3850} />
        <Spot y={140} name="Tokyo Finds" line="Can get it for you" ink="#E08A00" delay={4100} />
        <Note x={188} y={204} w={192} title="“I can get this!”" sub="Reply to your post" face={1} delay={4900} />
      </>
    ),
  },
  {
    id: 'trust',
    kicker: 'Verified sellers',
    title: 'You can’t see the seller. You can see they’re verified.',
    sky: '#1D45D1',
    gains: [
      { who: 'buy', label: 'Buying', text: 'The blue tick means email, WhatsApp and Aadhaar are all checked. Reviews from finished orders are marked Verified.' },
      { who: 'sell', label: 'Selling', text: 'Earn your own tick, and new buyers can trust you from the first order.' },
    ],
    labels: (
      <>
        <Check x={18} w={84} text="Email" delay={300} />
        <Check x={110} w={112} text="WhatsApp" delay={650} />
        <Check x={230} w={104} text="Aadhaar" delay={1000} />
        <Note x={98} y={222} w={194} title="Toybox is verified" sub="97% on time, 128 orders" face={1} delay={2600} />
      </>
    ),
  },
  {
    id: 'fill',
    kicker: 'Pre-orders',
    title: 'Twenty people want one too. So the order goes in.',
    sky: '#EF5027',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Join others to bring in what no shop here stocks, and get a message the moment it fills.' },
      { who: 'sell', label: 'Selling', text: 'Order once enough people have committed, so you never guess how many to buy.' },
    ],
    labels: (
      <>
        <g className="wst__leave" style={after(3650)}><g className="wst__in" style={after(700)}><Tag x={125} y={6} w={140} text="Almost there…" /></g></g>
        <Note x={78} y={2} w={234} title="20 of 20. It’s going ahead!" sub="Toybox is ordering from Tokyo" icon delay={3800} />
      </>
    ),
  },
  {
    id: 'pay',
    kicker: 'Payments',
    title: 'Sunday morning, coffee in hand. You know who’s paid.',
    sky: '#F1AB38',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Every payment sits on your order, with what’s left to pay.' },
      { who: 'sell', label: 'Selling', text: 'See who has paid and who owes, and send a reminder in one tap.' },
    ],
    soon: 'Buyer Protection, which holds your payment until the item arrives',
    labels: <Note x={212} y={22} w={166} title="Dev just paid" sub="₹1,725, nothing left" face={3} delay={3700} />,
  },
  {
    id: 'track',
    kicker: 'Live tracking',
    title: 'Lunch break. Your phone buzzes: it’s landed in Mumbai.',
    sky: '#0D1B50',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Follow each step: packed, flying, customs, on its way to you.' },
      { who: 'sell', label: 'Selling', text: 'Update the whole lot once, and every buyer in it is told. No more “any update?”' },
    ],
    labels: (
      <>
        <g className="wst__in" style={after(1000)}><text x="306" y="150" textAnchor="middle" className="wst__place">Tokyo</text></g>
        <g className="wst__in" style={after(4200)}><text x="100" y="212" textAnchor="middle" className="wst__place">Mumbai</text></g>
        <Note x={98} y={4} w={194} title="Landed in Mumbai" sub="Next stop: customs" icon delay={4400} />
      </>
    ),
  },
  {
    id: 'home',
    kicker: 'It’s here',
    title: 'The doorbell rings. It’s your figure from Tokyo.',
    sky: '#3F1D8F',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Something wrong? Open a dispute with photos. If you can’t agree, Figmark decides.' },
      { who: 'sell', label: 'Selling', text: 'You’re heard too. Answer with proof, or raise a dispute yourself.' },
    ],
    labels: <Note x={236} y={50} w={136} title="It’s here!!" sub="Delivered today" icon delay={4500} />,
  },
  {
    id: 'drop',
    kicker: 'Power sales and live drops',
    title: '8:59 pm. Thumb hovering. Three, two, one.',
    sky: '#260659',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Follow a shop and tap “Remind me”. Its channel gets each drop first, before the price goes up or it goes public.' },
      { who: 'sell', label: 'Selling', text: 'Line up your items and set the timer. Every follower is told when your sale opens. Part of Figmark Pro.' },
    ],
    labels: (
      <>
        <g className="wst__leave" style={after(2800)}><g className="wst__in" style={after(200)}><Tag x={110} y={6} w={170} text="Drops at 9:00 pm" /></g></g>
        <Note x={8} y={14} w={150} title="₹2,900 for 10 min" sub="Then ₹3,400" delay={3500} />
        <Note x={236} y={48} w={146} title="You’re in!" sub="Number 3 of 8" face={2} delay={4100} />
      </>
    ),
  },
  {
    id: 'ship',
    kicker: 'Freight forwarders',
    title: 'Friday’s flight was half empty. By lunch, it’s full.',
    sky: '#5CBBEF',
    gains: [
      { who: 'ship', label: 'Forwarders', text: 'List your routes, days and price per kg, and sellers book space with you.' },
      { who: 'sell', label: 'Selling', text: 'Compare forwarders by rating or price, and book the one that suits you.' },
    ],
    labels: (
      <>
        <g className="wst__leave" style={after(3700)}><g className="wst__in" style={after(800)}><Tag x={214} y={8} w={164} text="Tokyo to Mumbai, Fri" /></g></g>
        <Note x={192} y={4} w={190} title="Friday’s flight is full" sub="Tokyo to Mumbai" icon delay={3850} />
      </>
    ),
  },
  {
    id: 'make',
    kicker: 'Artists',
    title: 'A commission from Pune. The advance is already in.',
    sky: '#F56286',
    gains: [
      { who: 'make', label: 'Artists', text: 'Show your work, take commissions, and keep each job and its payments in one place.' },
      { who: 'buy', label: 'Buying', text: 'Find someone to paint or finish the piece you love.' },
    ],
    labels: (
      <>
        <Note x={204} y={8} w={172} title="New commission" sub="₹2,000 advance paid" face={4} delay={500} />
        <Note x={14} y={8} w={150} title="“It’s perfect!”" sub="Meera, Pune" face={7} delay={5000} />
      </>
    ),
  },
  {
    id: 'join',
    kicker: 'Free to join',
    title: 'So, what’s missing from your shelf?',
    sky: '#3142E3',
    lede: 'Sign in with Google, then verify WhatsApp and Aadhaar. That earns your blue tick, and you’re ready to buy and sell.',
  },
];

/** Long enough after the start for every picture to have finished playing. */
const FINISHED = 1000;

/**
 * Draws the scenes behind the pages, and reports when they are on screen (or
 * never will be: no WebGL, or the chunk did not arrive - the words, the labels
 * and each page's colour are the whole tour then).
 */
function useScenes(index: number, still: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const page = useRef(index);
  page.current = index;
  const [state, setState] = useState<'waiting' | 'drawn' | 'flat'>('waiting');

  useEffect(() => {
    let over = false;
    let frame = 0;
    const started: number[] = [];
    let stop = () => {};

    async function begin() {
      // The scenes write on phones and boxes: wait for the letters, but not for long.
      const letters = Promise.all(["700 20px 'Bricolage Grotesque'", '600 20px Archivo'].map((font) => document.fonts?.load(font)));
      const [{ makeStage }] = await Promise.all([
        import('../welcome/stage'),
        Promise.race([letters.catch(() => null), new Promise((done) => { setTimeout(done, 1200); })]),
      ]);
      const el = track.current;
      if (over || !canvas.current || !el) return;
      const made = makeStage(canvas.current);
      stage.current = made;

      let slots: Array<{ w: number; h: number; pad: number }> = [];
      let dirty = true;
      const measure = () => {
        slots = [...el.querySelectorAll<HTMLElement>('.wst__art')].map((art) => ({
          w: art.clientWidth, h: art.clientHeight, pad: parseFloat(getComputedStyle(art).paddingTop) || 0,
        }));
        made.resize(el.clientWidth, Math.max(1, ...slots.map((slot) => slot.h)));
        dirty = true;
      };
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(el);
      el.querySelectorAll('.wst__art').forEach((art) => watch.observe(art));

      let offset = -1;
      let last = 0;
      let slow = 0;
      let odd = false;
      const draw = (ms: number) => {
        frame = requestAnimationFrame(draw);
        // Taken off the page but not cleaned up yet: with no width, every picture would draw at once.
        if (!el.clientWidth) return;
        const now = ms / 1000;
        const moved = el.scrollLeft !== offset;
        offset = el.scrollLeft;
        if (still) {
          if (moved || dirty) made.draw(offset, el.clientWidth, slots, () => FINISHED, 0);
          dirty = false;
          return;
        }
        started[page.current] ??= now;
        // Once a picture has played, only its idle sway is left: half the frames do.
        odd = !odd;
        const settled = !moved && !dirty && now - started[page.current]! > 9;
        if (settled && odd) return;
        const gap = ms - last;
        last = ms;
        if (!settled && gap > 26 && gap < 200) slow += 1; else if (slow > 0) slow -= 0.5;
        if (slow > 30 && made.ease()) { slow = 0; dirty = true; }
        made.draw(offset, el.clientWidth, slots, (n) => (started[n] === undefined ? 0 : now - started[n]!), now);
        dirty = false;
      };
      frame = requestAnimationFrame(draw);
      stop = () => { watch.disconnect(); stage.current = null; made.dispose(); };
      made.prepare(page.current);
      made.prepare(page.current + 1);
      setState('drawn');
    }
    begin().catch(() => { if (!over) setState('flat'); });
    return () => { over = true; cancelAnimationFrame(frame); stop(); };
  }, [still]);

  // Two pages ahead, once this one's swipe has come to rest.
  useEffect(() => {
    const wait = setTimeout(() => { stage.current?.prepare(index + 1); stage.current?.prepare(index + 2); }, 700);
    return () => clearTimeout(wait);
  }, [index]);

  return { canvas, track, state };
}

export function WelcomeStory({ onSignIn, onBrowse }: { onSignIn: (mode: 'signin' | 'signup') => void; onBrowse: () => void }) {
  const [index, setIndex] = useState(0);
  // The furthest page reached: its picture has played, so it stays complete.
  const [seen, setSeen] = useState(0);
  const still = useReducedMotion();
  const { canvas, track, state } = useScenes(index, still);
  const last = index === PAGES.length - 1;

  const go = (next: number) => {
    const el = track.current;
    if (!el || next < 0 || next >= PAGES.length) return;
    haptic('tap');
    el.scrollTo({ left: next * el.clientWidth, behavior: still ? 'auto' : 'smooth' });
  };

  function onScroll() {
    const el = track.current;
    if (!el || el.clientWidth === 0) return;
    const at = Math.min(PAGES.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    if (at !== index) setIndex(at);
  }
  useEffect(() => { setSeen((far) => Math.max(far, index)); }, [index]);

  // Turning the phone changes the page width; stay on the same page.
  const at = useRef(0);
  at.current = index;
  useEffect(() => {
    const keep = () => {
      const el = track.current;
      if (el) el.scrollTo({ left: at.current * el.clientWidth });
    };
    window.addEventListener('resize', keep);
    return () => window.removeEventListener('resize', keep);
  }, []);

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    go(index + (event.key === 'ArrowRight' ? 1 : -1));
  }

  return (
    <section className={`wst wst--${state}`} aria-roledescription="carousel" aria-label="What Figmark is" onKeyDown={onKey}>
      <canvas ref={canvas} className="wst__canvas" aria-hidden="true" />
      <header className="wst__bar">
        <span className="wst__brand"><span className="brand__mark wst__mark" aria-hidden="true" />Figmark</span>
        {!last && <button type="button" className="wst__login" onClick={() => onSignIn(index === 0 ? 'signin' : 'signup')}>{index === 0 ? 'Log in' : 'Join free'}</button>}
      </header>

      <div className="wst__track" ref={track} onScroll={onScroll} tabIndex={0} aria-label="Welcome pages">
        {PAGES.map((page, n) => (
          <article key={page.id} className={`wst__page${n === index ? ' is-on' : ''}${n <= seen && state !== 'waiting' ? ' is-seen' : ''}`}
            aria-roledescription="slide" aria-label={`${n + 1} of ${PAGES.length}`} aria-hidden={n !== index}>
            <div className="wst__art" aria-hidden="true" style={{ backgroundColor: page.sky }}>
              <svg viewBox="0 0 390 300" className="wst__svg">{page.labels}</svg>
            </div>
            <div className="wst__copy">
              <p className="wst__kicker">{page.kicker}</p>
              <h1 className="wst__title">{page.title}</h1>
              {page.lede && <p className="wst__lede">{page.lede}</p>}
              {page.gains && (
                <dl className="wst__gains">
                  {page.gains.map((gain) => (
                    <div key={gain.who} className={`wst__gain wst__gain--${gain.who}`}>
                      <dt>{gain.label}</dt>
                      <dd>{gain.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {page.soon && <p className="wst__soon"><b>Coming soon:</b> {page.soon}.</p>}
            </div>
          </article>
        ))}
      </div>

      <footer className="wst__foot">
        <div className="wst__route">
          <span className="wst__done" style={{ width: `${(index / (PAGES.length - 1)) * 100}%` }} aria-hidden="true" />
          {PAGES.map((page, n) => (
            <button key={page.id} type="button" className={`wst__stop${n <= index ? ' is-past' : ''}`} style={{ left: `${(n / (PAGES.length - 1)) * 100}%` }}
              aria-label={`Go to ${page.kicker}`} aria-current={n === index} onClick={() => go(n)} />
          ))}
          <span className="wst__parcel" style={{ left: `${(index / (PAGES.length - 1)) * 100}%` }} aria-hidden="true"><Icon name="box" size={15} /></span>
        </div>
        <div className="wst__nav">
          {index > 0 && (
            <button type="button" className="wst__back" onClick={() => go(index - 1)} aria-label="Previous"><Icon name="left" size={18} /></button>
          )}
          <button type="button" className={`wst__next${last ? ' wst__next--join' : ''}`} onClick={() => (last ? onSignIn('signup') : go(index + 1))}>
            {last ? 'Sign in and join free' : index === 0 ? 'Get started' : 'Next'} <Icon name="right" size={16} />
          </button>
        </div>
        <button type="button" className="wst__browse" onClick={onBrowse}>Just browse</button>
      </footer>
    </section>
  );
}

/* ── Labels over the scenes ─────────────────────────────────────────────────
 * Drawn in a 390 x 300 box that always fits; the scene behind is lined up to
 * the same box. Parts classed `wst__in` arrive after their delay, timed to
 * what happens in the scene. */

function after(ms: number) {
  return { animationDelay: `${ms}ms` };
}

/** A head and shoulders in a circle. */
function Face({ x, y, r, n }: { x: number; y: number; r: number; n: number }) {
  const back = ['#FFD166', '#7BDFF2', '#FF8FA3', '#B8F2C8', '#C7B6FF'][n % 5]!;
  const skin = ['#8D5A3B', '#C68A5E', '#A66E48', '#E0AC7E'][n % 4]!;
  const top = ['#3D2C8D', '#E4572E', '#0B7A75', '#F5F0FF', '#D7263D', '#1B4965'][n % 6]!;
  const long = n % 3 === 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 20})`}>
      <circle r="20" fill={back} />
      {long && <path d="M-10-4a10 11 0 0 1 20 0v13h-20z" fill="#2A1B1B" />}
      <path d="M-13.5 14.8a13.5 10 0 0 1 27 0A20 20 0 0 1-13.5 14.8Z" fill={top} />
      <rect x="-3.4" y="2" width="6.8" height="7" rx="3" fill={skin} />
      <circle cy="-2.5" r="8" fill={skin} />
      <path d="M-8.6-2.4a8.6 9 0 0 1 17.2 0c-3-1-5-3.4-6-5.2-2 3-6 5-11.2 5.2Z" fill="#2A1B1B" />
    </g>
  );
}

/** A speech or notification card with one or two lines. */
function Note({ x, y, w, title, sub, delay, face, icon = false }: { x: number; y: number; w: number; title: string; sub?: string; delay: number; face?: number; icon?: boolean }) {
  const h = sub ? 46 : 34;
  const inset = face !== undefined || icon ? 42 : 14;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="wst__in" style={after(delay)}>
        <rect x="2" y="4" width={w} height={h} rx="15" fill="#160F38" opacity="0.25" />
        <rect width={w} height={h} rx="15" fill="#FFFFFF" />
        {face !== undefined && <Face x={23} y={h / 2} r={13} n={face} />}
        {icon && <><rect x="10" y={h / 2 - 13} width="26" height="26" rx="8" fill="#6D3BEB" /><path d={`M23 ${h / 2 - 7.5}l7 3.5v8l-7 3.5-7-3.5v-8zm-7 3.5 7 3.5 7-3.5m-7 3.5v8`} fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" /></>}
        <text x={inset} y={sub ? 20 : 22} className="wst__t1">{title}</text>
        {sub && <text x={inset} y="36" className="wst__t2">{sub}</text>}
      </g>
    </g>
  );
}

/** One line on a dark pill. */
function Tag({ x, y, w, text }: { x: number; y: number; w: number; text: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height="34" rx="17" fill="#150F2E" />
      <text x={w / 2} y="22" textAnchor="middle" className="wst__step">{text}</text>
    </g>
  );
}

/** A place the photo was matched to, with a map pin. */
function Spot({ y, name, line, ink, delay }: { y: number; name: string; line: string; ink: string; delay: number }) {
  return (
    <g transform={`translate(188 ${y})`}>
      <g className="wst__in" style={after(delay)}>
        <rect x="2" y="3" width="192" height="44" rx="14" fill="#160F38" opacity="0.22" />
        <rect width="192" height="44" rx="14" fill="#FFFFFF" />
        <path d="M23 35c-6-7-10-11-10-16a10 10 0 0 1 20 0c0 5-4 9-10 16Z" fill={ink} /><circle cx="23" cy="19" r="4" fill="#FFFFFF" />
        <text x="44" y="19" className="wst__t1">{name}</text>
        <text x="44" y="35" className="wst__t2">{line}</text>
      </g>
    </g>
  );
}

/** One of the three checks behind the tick. */
function Check({ x, w, text, delay }: { x: number; w: number; text: string; delay: number }) {
  return (
    <g transform={`translate(${x + 18} 14)`}>
      <g className="wst__in" style={after(delay)}>
        <rect width={w} height="36" rx="18" fill="#FFFFFF" />
        <circle cx="19" cy="18" r="10" fill="#148A57" />
        <path d="m14.6 18.2 3 3.2 5.8-6.2" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="35" y="23" className="wst__t1">{text}</text>
      </g>
    </g>
  );
}
