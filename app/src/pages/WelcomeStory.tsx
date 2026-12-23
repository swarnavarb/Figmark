import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../components/ui';
import { haptic } from '../haptics';
import '../styles/WelcomeStory.css';

/**
 * The welcome tour, ver 3 (/welcome?v=3): one story from first page to last.
 *
 * There is an empty spot on a shelf. The figure that belongs there is in
 * Tokyo. Each page is one step of getting it home, drawn as a picture, with
 * one line on what that step gives the person buying and one on what it gives
 * the person selling. On the seventh page the spot is filled.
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
  lede?: string;
  /** Who it helps, and how: one short line each. */
  gains?: Array<{ who: 'buy' | 'sell' | 'ship' | 'make'; label: string; text: string }>;
  soon?: string;
  scene: () => JSX.Element;
}

const PAGES: Page[] = [
  {
    id: 'gap',
    kicker: 'Welcome to Figmark',
    title: 'There’s one empty spot on your shelf.',
    lede: 'The figure that belongs there is only sold in Tokyo. Follow it home, and see how Figmark works for the person buying it and the person selling it.',
    scene: () => <ShelfScene filled={false} />,
  },
  {
    id: 'find',
    kicker: 'Finding it',
    title: 'You show one photo. A seller says, “I can get this.”',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Search with a photo, or post what you want and let sellers come to you.' },
      { who: 'sell', label: 'Selling', text: 'See what people are asking for before you spend on stock.' },
    ],
    scene: FindScene,
  },
  {
    id: 'trust',
    kicker: 'Knowing who it is',
    title: 'You’ve never met this seller. You already know they deliver.',
    gains: [
      { who: 'buy', label: 'Buying', text: 'See their verified ID, on-time rate, and reviews only finished orders can leave.' },
      { who: 'sell', label: 'Selling', text: 'Each order you finish builds a record that wins the next buyer.' },
    ],
    scene: ShopScene,
  },
  {
    id: 'fill',
    kicker: 'Pre-orders',
    title: 'Twenty people want one too. So the order goes in.',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Say “I’m in” for free. You’re only asked to pay once it fills.' },
      { who: 'sell', label: 'Selling', text: 'Order stock only when enough people have committed.' },
    ],
    scene: FillScene,
  },
  {
    id: 'pay',
    kicker: 'Payments',
    title: 'No one has to ask, “Did you get my payment?”',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Every payment sits on your order, with what’s left to pay.' },
      { who: 'sell', label: 'Selling', text: 'See who has paid and who owes, and send a reminder in one tap.' },
    ],
    soon: 'Buyer Protection, which holds your payment until the item arrives',
    scene: PayScene,
  },
  {
    id: 'track',
    kicker: 'Tracking',
    title: 'It takes off from Tokyo. Your phone buzzes at your desk.',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Follow each step: packed, flying, customs, on its way to you.' },
      { who: 'sell', label: 'Selling', text: 'Update the whole lot once, and every buyer in it is told.' },
    ],
    scene: FlightScene,
  },
  {
    id: 'home',
    kicker: 'It’s here',
    title: 'The doorbell rings. The empty spot is gone.',
    gains: [
      { who: 'buy', label: 'Buying', text: 'Something wrong? Open a dispute with photos. If you can’t agree, Figmark decides.' },
      { who: 'sell', label: 'Selling', text: 'You’re heard too. Answer with proof, or raise a dispute yourself.' },
    ],
    scene: () => <ShelfScene filled />,
  },
  {
    id: 'helpers',
    kicker: 'Along the way',
    title: 'Two more people helped it get home.',
    gains: [
      { who: 'ship', label: 'Freight forwarders', text: 'Show your routes and rates, and take bookings from sellers.' },
      { who: 'make', label: 'Artists', text: 'Take commissions to paint and finish the pieces collectors buy.' },
    ],
    scene: HelpersScene,
  },
  {
    id: 'join',
    kicker: 'Free to join',
    title: 'So, what’s missing from your shelf?',
    lede: 'Sign in with Google, then verify WhatsApp and Aadhaar. That earns your blue tick and lets you buy and sell.',
    scene: TickScene,
  },
];

export function WelcomeStory({ onSignIn }: { onSignIn: () => void }) {
  const [index, setIndex] = useState(0);
  // The furthest page reached: its picture has played, so it stays complete.
  const [seen, setSeen] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const last = index === PAGES.length - 1;

  const go = (next: number) => {
    const el = track.current;
    if (!el || next < 0 || next >= PAGES.length) return;
    haptic('tap');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    <section className="wst" aria-roledescription="carousel" aria-label="What Figmark is" onKeyDown={onKey}>
      <header className="wst__bar">
        <span className="wst__brand"><span className="brand__mark wst__mark" aria-hidden="true" />Figmark <span className="wst__ver">ver 3</span></span>
        {!last && <button type="button" className="wst__login" onClick={onSignIn}>{index === 0 ? 'Log in' : 'Join free'}</button>}
      </header>

      <div className="wst__track" ref={track} onScroll={onScroll} tabIndex={0} aria-label="Welcome pages">
        {PAGES.map((page, n) => (
          <article key={page.id} className={`wst__page${n === index ? ' is-on' : ''}${n <= seen ? ' is-seen' : ''}`}
            aria-roledescription="slide" aria-label={`${n + 1} of ${PAGES.length}`} aria-hidden={n !== index}>
            <div className="wst__art" aria-hidden="true"><page.scene /></div>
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
          <button type="button" className={`wst__next${last ? ' wst__next--join' : ''}`} onClick={last ? onSignIn : () => go(index + 1)}>
            {last ? 'Sign in and join free' : index === 0 ? 'Get started' : 'Next'} <Icon name="right" size={16} />
          </button>
        </div>
      </footer>
    </section>
  );
}

/* ── The pictures ────────────────────────────────────────────────────────────
 * Each is drawn in a 390 x 300 box that always fits; walls, skies and floors
 * run far past it, so any screen shape is filled edge to edge. Parts classed
 * `wst__in` arrive one after another when the page is first opened. */

function Scene({ sky, children }: { sky: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 390 300" className="wst__svg">
      <rect x="-800" y="-800" width="2000" height="2000" fill={sky} />
      {children}
    </svg>
  );
}

const after = (ms: number) => ({ animationDelay: `${ms}ms` });

/** The figure the whole story is about. `gap` is its outline, `raw` is unpainted. */
function Bot({ x, y, scale = 1, look = 'full' }: { x: number; y: number; scale?: number; look?: 'full' | 'gap' | 'raw' }) {
  const paint = look === 'raw'
    ? { body: '#C9C6D6', limb: '#DEDCE8', face: '#A9A5BC', eye: '#DEDCE8', heart: '#A9A5BC', shade: '#A9A5BC' }
    : { body: '#FF5A4F', limb: '#FFF4E4', face: '#241A4D', eye: '#5FF0E6', heart: '#FFC83D', shade: '#D93A3A' };
  const shape = (
    <>
      <path d="M40 13V5" strokeWidth="4" strokeLinecap="round" />
      <circle cx="40" cy="4" r="4" />
      <rect x="20" y="12" width="40" height="29" rx="13" />
      <rect x="17" y="43" width="46" height="37" rx="11" />
      <rect x="2" y="45" width="14" height="31" rx="7" /><circle cx="9" cy="80" r="7" />
      <rect x="64" y="45" width="14" height="31" rx="7" /><circle cx="71" cy="80" r="7" />
      <rect x="21" y="78" width="16" height="30" rx="5" /><rect x="43" y="78" width="16" height="30" rx="5" />
      <rect x="15" y="105" width="23" height="13" rx="6" /><rect x="42" y="105" width="23" height="13" rx="6" />
    </>
  );
  const place = `translate(${x} ${y}) scale(${scale})`;
  if (look === 'gap') {
    return (
      <g transform={place}>
        <g className="wst__glow" fill="#FFD98A" stroke="#FFD98A" strokeWidth="7" strokeLinejoin="round">{shape}</g>
        <g fill="#33246E" stroke="#33246E" strokeWidth="1">{shape}</g>
      </g>
    );
  }
  return (
    <g transform={place}>
      <path d="M40 13V5" stroke={paint.limb} strokeWidth="4" strokeLinecap="round" />
      <circle cx="40" cy="4" r="4" fill={paint.heart} />
      <rect x="21" y="78" width="16" height="30" rx="5" fill={paint.limb} /><rect x="43" y="78" width="16" height="30" rx="5" fill={paint.limb} />
      <path d="M31 80h6v28h-6zM53 80h6v28h-6z" fill="#241A4D" opacity="0.12" />
      <rect x="15" y="105" width="23" height="13" rx="6" fill={paint.body} /><rect x="42" y="105" width="23" height="13" rx="6" fill={paint.body} />
      <rect x="2" y="45" width="14" height="31" rx="7" fill={paint.limb} /><circle cx="9" cy="80" r="7" fill={paint.body} />
      <rect x="64" y="45" width="14" height="31" rx="7" fill={paint.limb} /><circle cx="71" cy="80" r="7" fill={paint.shade} />
      <rect x="17" y="43" width="46" height="37" rx="11" fill={paint.body} />
      <path d="M48 43h4a11 11 0 0 1 11 11v15a11 11 0 0 1-11 11h-9c6-9 8-24 5-37Z" fill={paint.shade} />
      <circle cx="37" cy="60" r="7.5" fill={paint.heart} /><circle cx="35" cy="58" r="2.4" fill="#FFFFFF" opacity="0.8" />
      <rect x="20" y="12" width="40" height="29" rx="13" fill={paint.limb} />
      <rect x="25" y="20" width="30" height="13" rx="6.5" fill={paint.face} />
      <circle cx="34" cy="26.5" r="3" fill={paint.eye} /><circle cx="46" cy="26.5" r="3" fill={paint.eye} />
    </g>
  );
}

function Tick({ x, y, r }: { x: number; y: number; r: number }) {
  const petals = Array.from({ length: 8 }, (_, n) => {
    const angle = (n * Math.PI) / 4;
    return <circle key={n} cx={Math.cos(angle) * 0.66} cy={Math.sin(angle) * 0.66} r="0.4" />;
  });
  return (
    <g transform={`translate(${x} ${y}) scale(${r})`}>
      <g fill="#1D9BF0">{petals}<circle r="0.8" /></g>
      <path d="m-.36 .02 .25 .26 .48-.52" fill="none" stroke="#FFFFFF" strokeWidth="0.2" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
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

/** The shelf at night with a gap on it; later, the same shelf with the figure home. */
function ShelfScene({ filled }: { filled: boolean }) {
  const wall = filled ? '#8E2F5C' : '#33246E';
  const books: Array<[number, number, number, string]> = [[18, 15, 74, '#F2A93B'], [34, 12, 84, '#E4572E'], [47, 18, 66, '#19A7A0'], [66, 13, 78, '#F6EBD8']];
  return (
    <Scene sky={wall}>
      <path d="M150-300h90l150 640H0Z" fill="#FFD98A" opacity={filled ? 0.24 : 0.12} />
      <path d="M176-300h38l70 640H106Z" fill="#FFD98A" opacity={filled ? 0.22 : 0.1} />
      {/* The shelf above, cropped */}
      <rect x="-600" y="52" width="1600" height="9" fill={filled ? '#6E1F45' : '#251A55'} />
      <rect x="-600" y="40" width="1600" height="13" fill="#A96B3F" /><rect x="-600" y="40" width="1600" height="3" fill="#D08F5B" />
      <g>
        <rect x="26" y="-30" width="60" height="70" rx="4" fill="#19A7A0" /><rect x="36" y="-12" width="40" height="30" rx="3" fill="#F6EBD8" />
        <path d="M112 40c-4-20-2-40 14-44 18 4 20 24 16 44Z" fill="#F2A93B" />
        <rect x="286" y="6" width="82" height="34" rx="4" fill="#E4572E" /><rect x="286" y="16" width="82" height="7" fill="#F6EBD8" />
      </g>
      {/* The shelf */}
      <rect x="-600" y="264" width="1600" height="16" fill={filled ? '#6E1F45' : '#251A55'} />
      <rect x="-600" y="248" width="1600" height="18" fill="#A96B3F" /><rect x="-600" y="248" width="1600" height="4" fill="#D08F5B" />
      {filled && (
        <g className="wst__rays" stroke="#FFE3A3" strokeWidth="5" strokeLinecap="round">
          {[7, 8, 9, 10, 11].map((n) => {
            const angle = (n * Math.PI) / 6;
            return <path key={n} d={`M${206 + Math.cos(angle) * 78} ${184 + Math.sin(angle) * 78}L${206 + Math.cos(angle) * 96} ${184 + Math.sin(angle) * 96}`} />;
          })}
        </g>
      )}
      {books.map(([x, w, h, fill]) => (
        <g key={x}><rect x={x} y={248 - h} width={w} height={h} rx="2" fill={fill} /><rect x={x + w - 4} y={248 - h} width="4" height={h} fill="#160F38" opacity="0.16" /><rect x={x + 3} y={260 - h} width={w - 8} height="4" fill="#160F38" opacity="0.3" /></g>
      ))}
      {/* A round vinyl bird */}
      <g>
        <path d="M94 248c-6-42 2-62 25-62s31 20 25 62Z" fill="#7BDFF2" /><path d="M126 187c14 5 23 24 18 61h-15c8-24 6-46-3-61Z" fill="#4CB9D6" />
        <ellipse cx="117" cy="226" rx="15" ry="17" fill="#F4FCFF" />
        <circle cx="110" cy="204" r="3" fill="#160F38" /><circle cx="126" cy="204" r="3" fill="#160F38" /><path d="m113 209 5 6 5-6Z" fill="#F2A93B" />
      </g>
      {/* A plant */}
      <g>
        <path d="M292 214c-20-6-28-28-26-48 18 6 27 22 26 48Zm2 0c-4-26 4-48 22-58 8 24-2 46-22 58Zm2 0c6-18 22-28 40-26-4 18-18 28-40 26Z" fill="#2FB380" />
        <path d="M294 214c-3-20 2-38 14-50M293 214c-6-14-12-26-20-36" fill="none" stroke="#1E8A60" strokeWidth="2" />
        <path d="M272 212h46l-6 36h-34Z" fill="#F6EBD8" /><path d="M300 212h18l-6 36h-16Z" fill="#DCC9A8" />
      </g>
      <g><rect x="334" y="184" width="44" height="64" rx="5" fill="#FFC83D" /><rect x="339" y="189" width="34" height="42" rx="3" fill="#D7263D" /><path d="m356 197 4 8 9 1-6 6 1 9-8-4-8 4 1-9-6-6 9-1Z" fill="#FFF4E4" /></g>
      <ellipse cx="206" cy="249" rx="44" ry="4" fill="#160F38" opacity="0.3" />
      {filled ? (
        <>
          <g className="wst__drop" style={after(250)}><Bot x={164} y={125} scale={1.05} /></g>
        </>
      ) : <Bot x={164} y={125} scale={1.05} look="gap" />}
    </Scene>
  );
}

/** A photo held up to the search, and the answers it brings. */
function FindScene() {
  return (
    <Scene sky="#FF6B5E">
      <circle cx="120" cy="150" r="210" fill="#FF8474" /><circle cx="120" cy="150" r="140" fill="#FF9D8B" />
      <g transform="rotate(-7 110 160)">
        <rect x="34" y="32" width="160" height="300" rx="26" fill="#A72C3C" opacity="0.45" />
        <rect x="26" y="22" width="160" height="300" rx="26" fill="#1C1438" />
        <rect x="34" y="30" width="144" height="284" rx="19" fill="#FFD166" />
        <path d="M34 200h144v95a19 19 0 0 1-19 19H53a19 19 0 0 1-19-19Z" fill="#F2A93B" />
        <Bot x={62} y={82} scale={1.1} />
        <path d="M50 88V74a8 8 0 0 1 8-8h14M140 66h14a8 8 0 0 1 8 8v14M162 208v14a8 8 0 0 1-8 8h-14M72 230H58a8 8 0 0 1-8-8v-14" fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
        <rect className="wst__scan" x="50" y="78" width="112" height="4" rx="2" fill="#FFFFFF" />
      </g>
      <Note x={190} y={52} w={194} face={5} title="Looking for this one!" sub="You, on Wanted" delay={500} />
      <Note x={212} y={120} w={164} face={2} title="I want it too" sub="3 more people" delay={1100} />
      <Note x={190} y={188} w={186} face={8} title="I can get this." sub="Arjun, from Tokyo" delay={1700} />
    </Scene>
  );
}

/** The seller's shop, with its record hung out front. */
function ShopScene() {
  return (
    <Scene sky="#0E8C88">
      <circle cx="318" cy="40" r="120" fill="#17A39B" />
      <path d="M-600 180c220-50 420-30 700-10s520 20 900-20v400H-600Z" fill="#0B7773" />
      <rect x="-600" y="262" width="1600" height="500" fill="#F6D9A8" /><rect x="-600" y="262" width="1600" height="6" fill="#DDB87E" />
      <rect x="28" y="78" width="214" height="184" fill="#FFF1DC" /><rect x="220" y="78" width="22" height="184" fill="#E8CFA8" />
      <rect x="44" y="136" width="116" height="92" rx="4" fill="#1C1438" /><rect x="44" y="136" width="116" height="92" rx="4" fill="#FFD166" opacity="0.9" />
      <Bot x={51} y={160} scale={0.5} /><Bot x={90} y={144} scale={0.63} /><rect x="138" y="180" width="17" height="40" rx="3" fill="#19A7A0" /><rect x="44" y="219" width="116" height="9" fill="#A96B3F" />
      <rect x="174" y="146" width="48" height="116" rx="3" fill="#E4572E" /><rect x="182" y="156" width="32" height="46" rx="2" fill="#BFF3EE" /><circle cx="214" cy="212" r="3" fill="#FFD166" />
      <g>
        {Array.from({ length: 8 }, (_, n) => (
          <path key={n} d={`M${16 + n * 30} 92h30v28a15 13 0 0 1-30 0Z`} fill={n % 2 ? '#FFF6E8' : '#E4572E'} />
        ))}
        <path d="M28 78h214l14 16H16Z" fill="#C8401F" />
      </g>
      <rect x="44" y="34" width="182" height="40" rx="9" fill="#1C1438" /><path d="M80 74v6M190 74v6" stroke="#1C1438" strokeWidth="4" />
      <text x="60" y="60" className="wst__sign">Arjun Imports</text>
      <g className="wst__in" style={after(300)}><Tick x={203} y={54} r={11} /></g>
      <g transform="translate(222 92)">
        <g className="wst__in" style={after(700)}>
          <rect x="3" y="6" width="158" height="138" rx="18" fill="#05403E" opacity="0.35" /><rect width="158" height="138" rx="18" fill="#FFFFFF" />
          <text x="16" y="42" className="wst__big">4.9</text>
          {[0, 1, 2, 3, 4].map((n) => (
            <g key={n} transform={`translate(${74 + n * 15} 31)`}><path className="wst__in" style={after(1000 + n * 130)} d="m0-7 2.1 4.4 4.900.6-3.6 3.4 1 4.8L0 3.9l-4.4 2.3 1-4.8L-7-2l4.9-.6Z" fill="#FFB400" /></g>
          ))}
          <path d="M16 56h126" stroke="#E9E4F5" strokeWidth="2" />
          {['212 finished orders', '96% on time', 'ID verified'].map((line, n) => (
            <g key={line} className="wst__in" style={after(1700 + n * 220)}>
              <circle cx="24" cy={74 + n * 23} r="7.5" fill="#12B886" /><path d={`m20.5 ${74 + n * 23} 2.6 2.7 4.7-5.2`} fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <text x="38" y={78.5 + n * 23} className="wst__t3">{line}</text>
            </g>
          ))}
        </g>
      </g>
    </Scene>
  );
}

/** Twenty places in one shipping box, taken one by one. */
function FillScene() {
  return (
    <Scene sky="#FFB62E">
      <circle cx="195" cy="150" r="230" fill="#FFC756" />
      <rect x="-600" y="270" width="1600" height="500" fill="#F08A24" />
      <path d="M52 78 24 46h112l28 32ZM338 78l28-32H254l-28 32Z" fill="#E0A868" /><path d="M52 78 24 46h112l28 32Z" fill="#EDBC83" />
      <rect x="52" y="78" width="286" height="198" rx="4" fill="#C98A4B" /><rect x="312" y="78" width="26" height="198" fill="#A96B3F" />
      <rect x="52" y="78" width="286" height="10" fill="#8E5530" opacity="0.45" />
      {Array.from({ length: 20 }, (_, n) => {
        const x = 88 + (n % 5) * 50;
        const y = 116 + Math.floor(n / 5) * 40;
        return (
          <g key={n}>
            <circle cx={x} cy={y} r="17.5" fill="#8E5530" />
            <g transform={`translate(${x} ${y})`}><g className="wst__in" style={after(250 + n * 95)}><Face x={0} y={0} r={17} n={n * 7 + 3} /></g></g>
          </g>
        );
      })}
      <g transform="translate(133 14)">
        <g className="wst__stampin" style={after(2350)}>
          <rect x="2" y="5" width="124" height="44" rx="22" fill="#A85B10" opacity="0.4" /><rect width="124" height="44" rx="22" fill="#1C1438" />
          <text x="62" y="28" textAnchor="middle" className="wst__badge">20 of 20 in</text>
        </g>
      </g>
    </Scene>
  );
}

/** The seller's list on the desk: a reminder goes out, and the last one pays. */
function PayScene() {
  const rows: Array<[string, string, number]> = [['Meera', '₹3,450', 1], ['Kabir', '₹3,450', 6], ['Zoya', '₹6,900', 10], ['Dev', '₹3,450', 4]];
  return (
    <Scene sky="#8B6CF6">
      <path d="M-600-300h1600v420L-600 420Z" fill="#9C80FA" />
      {/* Coffee, seen from above */}
      <g><circle cx="346" cy="66" r="46" fill="#5B3FD0" opacity="0.45" /><circle cx="342" cy="60" r="45" fill="#FFF6E8" /><circle cx="342" cy="60" r="31" fill="#E5D6C0" /><circle cx="342" cy="60" r="27" fill="#6B3E26" /><path d="M326 52c8-10 22-10 30-1" fill="none" stroke="#A06A46" strokeWidth="4" strokeLinecap="round" /></g>
      <g transform="rotate(-3 170 160)">
        <rect x="38" y="28" width="258" height="256" rx="20" fill="#4A2FB5" opacity="0.5" />
        <rect x="30" y="18" width="258" height="256" rx="20" fill="#FFFFFF" />
        <text x="50" y="50" className="wst__head">Lot 24</text>
        <text x="268" y="50" textAnchor="end" className="wst__t2">₹17,250 in all</text>
        {rows.map(([name, amount, face], n) => {
          const y = 66 + n * 49;
          const lastRow = n === 3;
          return (
            <g key={name}>
              <rect x="42" y={y} width="234" height="42" rx="13" fill={lastRow ? '#FFF3D6' : '#F4F1FC'} />
              <Face x={64} y={y + 21} r={14} n={face} />
              <text x="88" y={y + 18} className="wst__t1">{name}</text><text x="88" y={y + 33} className="wst__t2">{amount}</text>
              {lastRow && <g className="wst__leave" style={after(2000)}><rect x="204" y={y + 9} width="62" height="24" rx="12" fill="#FFB400" /><text x="235" y={y + 25.5} textAnchor="middle" className="wst__pill">Owes</text></g>}
              <g transform={`translate(204 ${y + 9})`}>
                <g className="wst__in" style={after(lastRow ? 2250 : 300 + n * 200)}><rect width="62" height="24" rx="12" fill="#12B886" /><text x="31" y="16.5" textAnchor="middle" className="wst__pill wst__pill--on">Paid</text></g>
              </g>
            </g>
          );
        })}
      </g>
      <Note x={204} y={250} w={172} icon title="Reminder sent" sub="to Dev, just now" delay={1200} />
    </Scene>
  );
}

/** Tokyo on one shore, home on the other, and the parcel in between. */
function FlightScene() {
  const steps = ['Packed', 'Flying', 'Customs', 'To you'];
  return (
    <Scene sky="#3FA9F5">
      <rect x="-600" y="-400" width="1600" height="520" fill="#2E8FE0" /><path d="M-600 120c260-26 500-26 800-6s500 10 800-12v120H-600Z" fill="#3FA9F5" />
      <circle cx="306" cy="66" r="30" fill="#FFE08A" /><circle cx="306" cy="66" r="44" fill="#FFE08A" opacity="0.25" />
      <g fill="#FFFFFF"><path d="M54 78a14 14 0 0 1 27-5 11 11 0 0 1 16 9 9 9 0 0 1-2 18H50a11 11 0 0 1 4-22Z" opacity="0.9" /><path d="M232 122a10 10 0 0 1 19-4 8 8 0 0 1 12 7 7 7 0 0 1-2 13h-32a8 8 0 0 1 3-16Z" opacity="0.75" /></g>
      <path d="M-600 208h1600v600H-600Z" fill="#1667B7" /><path d="M-600 208h1600v7H-600Z" fill="#6CC4FF" />
      {/* Far shore: a lattice tower and a pagoda */}
      <path d="M-600 208V190h640c30 0 60 6 92 18Z" fill="#1B3F78" />
      <path d="M36 98h4l5 48 15 46h-9l-13-32-13 32h-9l15-46Z" fill="#FF6B5E" /><path d="M28 146h20M23 164h30" stroke="#FFFFFF" strokeWidth="3" />
      <path d="M72 192v-12h-7l11-10h-7l11-11h-6l13-13 13 13h-6l11 11h-7l11 10h-7v12Z" fill="#E4572E" /><rect x="78" y="180" width="18" height="12" fill="#A72C3C" />
      {/* Home shore: domes and a palm */}
      <path d="M1000 208V186H352c-30 0-58 8-88 22Z" fill="#1E7F5C" />
      <path d="M302 188v-28c0-4 4-8 8-8-2-12 6-18 12-26 6 8 14 14 12 26 4 0 8 4 8 8v28Z" fill="#FFF1DC" /><path d="M326 130c5 7 10 12 8 22 4 0 8 4 8 8v28h-12c4-20 4-40-4-58Z" fill="#E5CBA0" /><path d="M315 188v-14a7 8 0 0 1 14 0v14Z" fill="#A96B3F" />
      <path d="M360 188c-1-18 0-32 5-46" fill="none" stroke="#8A5A3B" strokeWidth="5" strokeLinecap="round" /><path d="M365 142c-14-10-24-6-28 2 10-3 18-2 28-2Zm0 0c-6-14-18-16-24-12 10 2 16 6 24 12Zm0 0c4-14 16-18 24-14-10 3-16 7-24 14Zm0 0c12-8 24-4 28 5-10-5-18-6-28-5Z" fill="#2FB380" />
      <path d="M62 150C120 20 260 10 318 118" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="2 10" strokeLinecap="round" />
      <g className="wst__plane">
        <path d="M-34 0c0-8 10-10 22-10h26c12 0 22 5 24 10-4 5-12 8-24 8h-28c-12 0-20-3-20-8Z" fill="#FFFFFF" /><path d="M-34 1c2 5 10 7 20 7h28c12 0 20-3 24-8Z" fill="#C9DDF2" />
        <path d="M-32-4-42-24h10l14 15Z" fill="#6D3BEB" /><path d="M6 2-12 26H-1L22 3Z" fill="#6D3BEB" />
        <g fill="#2E8FE0"><circle cx="-10" cy="-2" r="2.2" /><circle cx="-1" cy="-2" r="2.2" /><circle cx="8" cy="-2" r="2.2" /><path d="M22-7c5 1 9 3 11 5H22Z" /></g>
      </g>
      <Note x={98} y={96} w={204} icon title="Lot 24 has left Tokyo" sub="All 20 buyers told" delay={900} />
      <path d="M54 246h282" stroke="#6CC4FF" strokeWidth="4" strokeLinecap="round" /><path className="wst__line" d="M54 246h94" stroke="#FFD166" strokeWidth="4" strokeLinecap="round" />
      {steps.map((step, n) => (
        <g key={step}>
          <circle cx={54 + n * 94} cy="246" r="9" fill={n < 2 ? '#FFD166' : '#1667B7'} stroke={n < 2 ? '#FFD166' : '#6CC4FF'} strokeWidth="3" />
          {n === 0 && <path d="m50 246 3 3 5-6" fill="none" stroke="#1C1438" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
          {n === 1 && <circle className="wst__glow" cx="148" cy="246" r="4" fill="#1C1438" />}
          <text x={54 + n * 94} y="274" textAnchor="middle" className="wst__step">{step}</text>
        </g>
      ))}
    </Scene>
  );
}

/** A forwarder with a loaded trolley, and an artist painting the figure. */
function HelpersScene() {
  return (
    <Scene sky="#2F6FED">
      <path d="M214-400h800V800H166Z" fill="#FF7BAC" />
      <path d="M-600 262h1600v600H-600Z" fill="#1C1438" opacity="0.22" />
      {/* Freight forwarder */}
      <g>
        <path d="M-600 40h760v12h-760z" fill="#1E54C4" /><path d="M30 52v210M130 52v210" stroke="#1E54C4" strokeWidth="6" />
        <g className="wst__in" style={after(900)}><rect x="96" y="124" width="52" height="42" rx="3" fill="#FFD166" /><path d="M116 124h12v14h-12z" fill="#F2A93B" /></g>
        <g className="wst__in" style={after(600)}><rect x="84" y="168" width="72" height="42" rx="3" fill="#E0A868" /><path d="M112 168h14v16h-14z" fill="#A96B3F" /></g>
        <rect x="78" y="212" width="84" height="38" rx="3" fill="#C98A4B" /><path d="M112 212h14v16h-14z" fill="#8E5530" />
        <path d="M70 252h98" stroke="#F4F1FF" strokeWidth="6" strokeLinecap="round" /><path d="M70 252 60 150" stroke="#F4F1FF" strokeWidth="5" strokeLinecap="round" /><circle cx="88" cy="260" r="8" fill="#1C1438" /><circle cx="152" cy="260" r="8" fill="#1C1438" />
        <path d="M14 262v-46h36v46H36v-30h-6v30Z" fill="#1C1438" />
        <path d="M8 222c-2-40 4-66 24-66s28 24 26 66Z" fill="#FF6B5E" /><path d="M12 176h44v9H10zM10 200h47v9H9z" fill="#FFE08A" />
        <path d="M44 172c10 4 16 0 20-12" fill="none" stroke="#A66E48" strokeWidth="10" strokeLinecap="round" />
        <circle cx="32" cy="134" r="18" fill="#A66E48" /><path d="M13 130a19 19 0 0 1 38-1l10 4H13Z" fill="#FFD166" /><circle cx="42" cy="138" r="2.2" fill="#1C1438" /><path d="M38 146c3 2 6 2 8 0" stroke="#1C1438" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
      {/* Artist */}
      <g>
        <rect x="206" y="226" width="700" height="12" rx="3" fill="#FFF1DC" /><rect x="206" y="238" width="700" height="5" fill="#D94F86" /><path d="M222 240v22M376 240v22" stroke="#D94F86" strokeWidth="7" />
        <Bot x={214} y={132} scale={0.8} look="raw" />
        <g className="wst__paint"><Bot x={214} y={132} scale={0.8} /></g>
        <path d="M306 226c-4-44 6-66 30-66s36 22 32 66Z" fill="#19A7A0" /><path d="M350 163c14 8 20 28 18 63h-12c4-22 4-44-6-63Z" fill="#0E7F7A" />
        <path d="M318 178c-8 14-20 14-30 4" fill="none" stroke="#C68A5E" strokeWidth="11" strokeLinecap="round" />
        <g className="wst__brush"><path d="m290 184-18-10" stroke="#8A5A3B" strokeWidth="4.5" strokeLinecap="round" /><path d="m274 175-9-9 13 4Z" fill="#FF5A4F" stroke="#FF5A4F" strokeWidth="3" strokeLinejoin="round" /></g>
        <path d="M314 140c-4-32 10-44 26-44s32 14 26 58c-10 10-20 12-28 8Z" fill="#2A1B1B" /><circle cx="334" cy="134" r="19" fill="#C68A5E" /><path d="M314 130c2-20 34-24 40-2-12 0-20-4-26-10-2 6-6 10-14 12Z" fill="#2A1B1B" /><circle cx="324" cy="137" r="2.2" fill="#1C1438" /><path d="M321 146c2 2 5 2 8 0" stroke="#1C1438" strokeWidth="2" fill="none" strokeLinecap="round" />
        <rect x="372" y="206" width="14" height="20" rx="2" fill="#FFD166" /><rect x="390" y="210" width="14" height="16" rx="2" fill="#2F6FED" />
      </g>
    </Scene>
  );
}

/** The blue tick, and everybody's treasures around it. */
function TickScene() {
  return (
    <Scene sky="#1B2A8F">
      <circle cx="195" cy="150" r="260" fill="#22359F" /><circle cx="195" cy="150" r="190" fill="#2A42B5" /><circle cx="195" cy="150" r="124" fill="#3553CC" />
      <g className="wst__stampin" style={after(200)}><Tick x={195} y={148} r={74} /></g>
      <g className="wst__in" style={after(900)}><g transform="rotate(-12 62 120)"><Bot x={24} y={62} scale={0.9} /></g></g>
      <g className="wst__in" style={after(1100)}><g transform="rotate(10 326 82)"><rect x="296" y="34" width="66" height="92" rx="8" fill="#FFC83D" /><rect x="303" y="41" width="52" height="62" rx="4" fill="#D7263D" /><path d="m329 52 6 13 14 1-10 10 3 14-13-7-13 7 3-14-10-10 14-1Z" fill="#FFF4E4" /></g></g>
      <g className="wst__in" style={after(1300)}><g transform="rotate(8 320 220)"><path d="M288 262c-8-54 4-76 32-76s40 24 34 76Z" fill="#7BDFF2" /><ellipse cx="319" cy="236" rx="18" ry="19" fill="#F4FCFF" /><circle cx="310" cy="208" r="3.6" fill="#160F38" /><circle cx="330" cy="208" r="3.6" fill="#160F38" /><path d="m314 214 6 7 6-7Z" fill="#F2A93B" /></g></g>
      <g className="wst__in" style={after(1500)}><g transform="rotate(-8 74 234)"><rect x="40" y="202" width="74" height="62" rx="5" fill="#FF7BAC" /><rect x="47" y="209" width="60" height="48" rx="2" fill="#FFF1DC" /><path d="M47 257v-14l16-18 14 15 10-9 20 26Z" fill="#6D3BEB" /><circle cx="92" cy="222" r="6" fill="#FFB400" /></g></g>
    </Scene>
  );
}
