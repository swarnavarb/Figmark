import type { ReactNode } from 'react';
import { ExampleFace as Face } from './ExampleFace';

/**
 * The little films on the guest's Sell page, one per selling feature.
 *
 * Each is a drawing in a 320 x 190 box told in a few steps. The player
 * (FeatureFilm in pages/SellBenefits.tsx) counts the steps; a scene only says
 * what is on screen at each, and the stylesheet moves things between them. So
 * a paused film, and the still one shown under reduced motion, is always a
 * complete picture.
 *
 * Names, prices and counts are examples. What happens in a film is something
 * the app does today.
 */
export interface Film {
  /** How many steps after the opening picture. */
  steps: number;
  draw: (step: number) => ReactNode;
}

const INK = '#1C1438';
const GREEN = '#148A57';
const VIOLET = '#6D3BEB';
const GOLD = '#FFD166';
const PALE = '#ECE8F8';

type Spot = { x: number; y: number };

/** Something that arrives at a step, and leaves when `on` turns false. */
function In({ x = 0, y = 0, on, delay = 0, children }: Partial<Spot> & { on: boolean; delay?: number; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`sfilm-in${on ? ' is-on' : ''}`} style={{ transitionDelay: on ? `${delay}ms` : '0ms' }}>{children}</g>
    </g>
  );
}

/** Something that travels: it glides whenever its place changes. */
function Move({ x, y, on = true, children }: Spot & { on?: boolean; children: ReactNode }) {
  return <g className="sfilm-move" style={{ transform: `translate(${x}px, ${y}px)`, opacity: on ? 1 : 0 }}>{children}</g>;
}

function Tick({ x, y, r = 9, fill = GREEN }: Spot & { r?: number; fill?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 10})`}>
      <circle r="10" fill={fill} />
      <path d="m-4.6.2 3 3.2 6-6.4" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/** A white card: a face or picture, one or two lines, and something at its right end. */
function Card({ x, y, w, title, sub, on = true, delay, face, art, end }: Spot & {
  w: number; title: string; sub?: string; on?: boolean; delay?: number; face?: number; art?: ReactNode; end?: ReactNode;
}) {
  const inset = face !== undefined || art ? 42 : 13;
  return (
    <In x={x} y={y} on={on} delay={delay}>
      <rect x="1" y="3" width={w} height="42" rx="12" fill="#160F38" opacity="0.22" />
      <rect width={w} height="42" rx="12" fill="#FFFFFF" />
      {face !== undefined && <Face x={23} y={21} r={12} n={face} />}
      {art && <g transform="translate(9 8)">{art}</g>}
      <text x={inset} y={sub ? 18 : 25.5} className="sfilm-t1">{title}</text>
      {sub && <text x={inset} y="32" className="sfilm-t2">{sub}</text>}
      {end && <g transform={`translate(${w - 20} 21)`}>{end}</g>}
    </In>
  );
}

function Pill({ x, y, w, text, on = true, delay, fill = '#150F2E', ink = '#FFFFFF' }: Spot & {
  w: number; text: string; on?: boolean; delay?: number; fill?: string; ink?: string;
}) {
  return (
    <In x={x} y={y} on={on} delay={delay}>
      <rect width={w} height="28" rx="14" fill={fill} />
      <text x={w / 2} y="18.5" textAnchor="middle" className="sfilm-t3" style={{ fill: ink }}>{text}</text>
    </In>
  );
}

/** A button, squashed while `down`, with the ring a finger leaves. */
function Button({ x, y, w, text, down = false, fill = VIOLET, ink = '#FFFFFF' }: Spot & { w: number; text: string; down?: boolean; fill?: string; ink?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`sfilm-btn${down ? ' is-down' : ''}`}>
        <rect width={w} height="30" rx="15" fill={fill} />
        <text x={w / 2} y="19.5" textAnchor="middle" className="sfilm-t3" style={{ fill: ink }}>{text}</text>
      </g>
      <g transform={`translate(${w / 2} 15)`}><circle r="22" className={`sfilm-ring${down ? ' is-on' : ''}`} /></g>
    </g>
  );
}

/** A white sheet things are written on. */
function Sheet({ x, y, w, h, children }: Spot & { w: number; h: number; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="1" y="3" width={w} height={h} rx="14" fill="#160F38" opacity="0.2" />
      <rect width={w} height={h} rx="14" fill="#FFFFFF" />
      {children}
    </g>
  );
}

function Words({ x, y, children, big = false, head = false, end = false, fill }: Spot & { children: ReactNode; big?: boolean; head?: boolean; end?: boolean; fill?: string }) {
  return (
    <text x={x} y={y} textAnchor={end ? 'end' : 'start'} className={head ? 'sfilm-head' : big ? 'sfilm-t1' : 'sfilm-t2'} style={fill ? { fill } : undefined}>{children}</text>
  );
}

/** A bar that fills to `part` of its width. */
function Bar({ x, y, w, part, fill = GREEN, h = 8 }: Spot & { w: number; part: number; fill?: string; h?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={h} rx={h / 2} fill={PALE} />
      <rect width={w} height={h} rx={h / 2} fill={fill} className="sfilm-bar" style={{ transform: `scaleX(${part})` }} />
    </g>
  );
}

const THINGS = {
  robot: ['#FF8FA3', <><rect x="7" y="8" width="12" height="9" rx="2.5" fill="#FFFFFF" /><rect x="9" y="18" width="8" height="5" rx="1.5" fill="#FFFFFF" /><path d="M13 8V5" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" /><circle cx="10.6" cy="12.4" r="1.4" fill={INK} /><circle cx="15.4" cy="12.4" r="1.4" fill={INK} /></>],
  shoe: ['#3B82F6', <><path d="M4 17V10l3-1.5c1.8 3 5 4 8 4.3 4 .5 7 1.6 7 4.2Z" fill="#FFFFFF" /><path d="M4 18.5h18" stroke={GOLD} strokeWidth="2.4" strokeLinecap="round" /></>],
  card: ['#E08A00', <><rect x="8" y="5" width="11" height="16" rx="2" fill="#FFFFFF" /><path d="m13.5 8.5 1.4 2.9 3 .4-2.2 2.1.6 3-2.8-1.5-2.7 1.5.5-3-2.2-2.1 3-.4Z" fill={VIOLET} /></>],
  box: ['#0C8F80', <path d="m13 5 7.5 4v8L13 21l-7.5-4V9ZM5.5 9 13 13l7.5-4M13 13v8" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />],
} as const;

/** A thing for sale, on its own coloured tile. */
export function Thing({ kind, size = 26 }: { kind: keyof typeof THINGS; size?: number }) {
  const [back, drawing] = THINGS[kind];
  return <g transform={`scale(${size / 26})`}><rect width="26" height="26" rx="7" fill={back} />{drawing}</g>;
}

function Stars({ on }: { on: number }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((n) => (
        <In key={n} x={n * 17} on={n < on} delay={n * 90}>
          <path d="m7 0 2.1 4.5 4.9.6-3.6 3.4.9 4.9L7 11l-4.3 2.4.9-4.9L0 5.1l4.9-.6Z" fill="#E08A00" />
        </In>
      ))}
    </>
  );
}

const list = (n: number) => Array.from({ length: n }, (_, i) => i);

/* ── Getting paid ───────────────────────────────────────────────────────── */

const direct: Film = {
  steps: 5,
  draw: (s) => (
    <>
      <Sheet x={16} y={10} w={118} h={138}>
        <Face x={24} y={24} r={13} n={1} />
        <Words x={43} y={22} big>Meera</Words><Words x={43} y={35}>Your buyer</Words>
        <g transform="translate(12 49)"><Thing kind="robot" size={34} /></g>
        <Words x={54} y={63}>Robot</Words><Words x={54} y={79} big>₹3,450</Words>
        <Button x={12} y={96} w={94} text={s >= 2 ? 'Paid' : 'Pay seller'} down={s === 1} fill={s >= 2 ? GREEN : VIOLET} />
      </Sheet>
      <path d="M140 79h40" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <Sheet x={186} y={10} w={118} h={138}>
        <Face x={24} y={24} r={13} n={3} />
        <Words x={43} y={22} big>You</Words><Words x={43} y={35}>Your own UPI</Words>
        <Words x={13} y={65}>Money in</Words>
        <Words x={13} y={86} head fill={s >= 3 ? GREEN : INK}>{s >= 3 ? '₹3,450' : '₹0'}</Words>
        <In x={12} y={101} on={s >= 4}><rect width="94" height="26" rx="13" fill="#DDF5E9" /><Tick x={14} y={13} r={7} /><text x="26" y="17" className="sfilm-t3" style={{ fill: GREEN }}>Confirmed</text></In>
      </Sheet>
      <Move x={s >= 3 ? 212 : s >= 2 ? 160 : 100} y={79} on={s === 2}>
        <circle r="17" fill={GOLD} /><text y="6" textAnchor="middle" className="sfilm-head">₹</text>
      </Move>
      <Pill x={62} y={156} w={196} text="Straight to your account" on={s >= 5} />
    </>
  ),
};

const proof: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={16} w={208} face={2} title="Dev says he has paid" sub="₹1,725, ref 447188" on={s >= 1} />
      <In x={236} y={16} on={s >= 1} delay={160}>
        <rect width="62" height="88" rx="9" fill="#FFFFFF" /><Tick x={31} y={27} r={11} />
        <text x="31" y="56" textAnchor="middle" className="sfilm-t1">₹1,725</text><rect x="14" y="66" width="34" height="5" rx="2.5" fill={PALE} /><rect x="19" y="75" width="24" height="5" rx="2.5" fill={PALE} />
      </In>
      <Card x={18} y={70} w={208} title="Is it in your bank app?" sub="Check there, then confirm here" on={s >= 2} />
      <Button x={18} y={134} w={150} text={s >= 4 ? 'Payment confirmed' : 'Yes, I got it'} down={s === 3} fill={s >= 4 ? GREEN : VIOLET} />
      <Pill x={180} y={135} w={118} text="Dev is told" on={s >= 4} delay={200} />
    </>
  ),
};

const advance: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={36} y={18} w={248} h={154}>
      <g transform="translate(14 14)"><Thing kind="box" size={36} /></g>
      <Words x={60} y={29} big>Model kit, pre-order</Words><Words x={60} y={45}>Total ₹4,000</Words>
      <Bar x={14} y={64} w={220} h={11} part={s >= 3 ? 1 : s >= 1 ? 0.3 : 0} />
      <In x={14} y={86} on={s >= 1}><Tick x={9} y={10} r={8} /><Words x={25} y={14} big>Advance</Words><Words x={220} y={14} big end>₹1,200</Words></In>
      <In x={14} y={110} on={s >= 3}><Tick x={9} y={10} r={8} /><Words x={25} y={14} big>Balance</Words><Words x={220} y={14} big end>₹2,800</Words></In>
      <In x={14} y={112} on={s === 2}><Words x={0} y={13}>Kit arrives. Left to pay: ₹2,800</Words></In>
      <In x={14} y={134} on={s >= 4}><Words x={0} y={10} fill={GREEN}>Fully paid</Words></In>
    </Sheet>
  ),
};

const remind: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={14} w={284} face={0} title="Kabir" sub="Paid in full" end={<Tick x={0} y={0} />} />
      <Card x={18} y={64} w={284} face={3} title="Rohan" sub={s >= 4 ? 'Paid in full' : 'Owes ₹900'} />
      {s >= 4 ? <Tick x={282} y={85} /> : <Button x={204} y={70} w={88} text={s >= 2 ? 'Reminded' : 'Remind'} down={s === 1} fill={s >= 2 ? '#6A6188' : VIOLET} />}
      <Card x={62} y={128} w={200} face={3} title="Rohan just paid" sub="₹900, nothing left" on={s >= 3} />
    </>
  ),
};

const free: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {list(3).map((n) => (
        <In key={n} x={24 + n * 96} y={18} on={s >= 1} delay={n * 120}>
          <rect width="80" height="98" rx="13" fill="#FFFFFF" /><g transform="translate(19 10)"><Thing kind={(['robot', 'shoe', 'card'] as const)[n]!} size={42} /></g>
          <text x="40" y="69" textAnchor="middle" className="sfilm-t2">To list</text><text x="40" y="87" textAnchor="middle" className="sfilm-t1">₹0</text>
        </In>
      ))}
      <In x={24 + 96} y={18} on={s >= 3}><rect width="80" height="98" rx="13" fill={GREEN} opacity="0.92" /><text x="40" y="55" textAnchor="middle" className="sfilm-head" style={{ fill: '#FFFFFF' }}>Sold</text></In>
      <Pill x={70} y={134} w={180} text="No sale, no fee" on={s === 2} />
      <Pill x={42} y={134} w={236} text="A small fee, only on this one" on={s >= 4} />
    </>
  ),
};

const refund: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={30} y={16} w={260} h={158}>
      <Words x={14} y={24} big>To pay back</Words>
      <Words x={246} y={24} big end>{s >= 2 ? '₹650' : '₹1,850'}</Words>
      <g transform="translate(0 36)"><Face x={27} y={18} r={12} n={4} /><Words x={47} y={15} big>Isha</Words><Words x={47} y={30}>{s >= 3 ? 'Says she received it' : s >= 2 ? 'Sent, ref 882031' : '₹1,200 to her UPI'}</Words></g>
      {s >= 3 ? <Tick x={233} y={54} /> : <Button x={166} y={39} w={80} text={s >= 2 ? 'Sent' : 'I sent it'} down={s === 1} fill={s >= 2 ? '#6A6188' : VIOLET} />}
      <path d="M14 82h232" stroke={PALE} strokeWidth="1.5" />
      <g transform="translate(0 88)"><Face x={27} y={18} r={12} n={5} /><Words x={47} y={15} big>Arnav</Words><Words x={47} y={30}>₹650 to his bank</Words></g>
      <In x={14} y={131} on={s >= 4}><Words x={0} y={12} fill={GREEN}>One done, one to go</Words></In>
    </Sheet>
  ),
};

/* ── Listing ────────────────────────────────────────────────────────────── */

const scan: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <rect x="16" y="18" width="150" height="154" rx="14" fill="#F3E4C8" /><path d="M16 96h150M16 160h150" stroke="#C99B62" strokeWidth="6" />
      {([['robot', 32, 48], ['shoe', 98, 48], ['card', 32, 112], ['box', 98, 112]] as const).map(([kind, x, y], n) => (
        <g key={kind}>
          <g transform={`translate(${x} ${y})`}><Thing kind={kind} size={44} /></g>
          <In x={x - 5} y={y - 5} on={s >= 2} delay={n * 110}><rect width="54" height="54" rx="10" fill="none" stroke="#FFFFFF" strokeWidth="3" /><circle cx="50" cy="4" r="9" fill={VIOLET} /><text x="50" y="8" textAnchor="middle" className="sfilm-t3">{n + 1}</text></In>
        </g>
      ))}
      <Move x={16} y={s >= 1 ? 168 : 20} on={s === 1}><rect width="150" height="4" rx="2" fill="#7BDFF2" /></Move>
      {([['Robot', '₹900'], ['Shoes', '₹2,400'], ['Card', '₹350'], ['Kit', '₹1,600']] as const).map(([name, price], n) => (
        <In key={name} x={180} y={18 + n * 39} on={s >= 3} delay={n * 110}>
          <rect width="124" height="33" rx="10" fill="#FFFFFF" /><Words x={11} y={21} big>{name}</Words>{s >= 4 && <Words x={114} y={21} big end fill={GREEN}>{price}</Words>}
        </In>
      ))}
    </>
  ),
};

const quick: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={24} y={10} w={128} text="Boxed figures" fill={s >= 1 ? GOLD : '#FFFFFF'} ink={INK} /><Pill x={162} y={10} w={128} text="Loose cards" fill="#FFFFFF" ink={INK} />
      <g transform="translate(88 24)"><circle r="22" className={`sfilm-ring${s === 1 ? ' is-on' : ''}`} /></g>
      <Sheet x={24} y={48} w={272} h={104}>
        {([['Category', 'Action figures'], ['Condition', 'New, sealed'], ['Shipping', '₹80'], ['Delivery', '3 to 5 days']] as const).map(([label, value], n) => (
          <g key={label} transform={`translate(14 ${8 + n * 23})`}>
            <Words x={0} y={15}>{label}</Words><rect x="74" y="0" width="170" height="21" rx="6" fill={PALE} />
            <In x={74} on={s >= 2} delay={n * 130}><Words x={10} y={15} big>{value}</Words></In>
          </g>
        ))}
      </Sheet>
      <Pill x={76} y={158} w={168} text="Just add a photo" on={s >= 4} />
    </>
  ),
};

const bulk: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Sheet x={16} y={20} w={128} h={150}>
        <rect width="128" height="26" rx="13" fill={GREEN} /><text x="12" y="17.5" className="sfilm-t3">Your sheet</text>
        {list(5).map((n) => <g key={n} transform={`translate(0 ${36 + n * 22})`}><rect x="12" width={[62, 48, 70, 54, 60][n]} height="8" rx="4" fill="#C9C1E4" /><rect x="92" width="24" height="8" rx="4" fill={GOLD} /></g>)}
      </Sheet>
      <Pill x={106} y={80} w={76} text="Paste" on={s === 1} />
      {list(4).map((n) => (
        <In key={n} x={164 + (n % 2) * 72} y={20 + Math.floor(n / 2) * 52} on={s >= 2} delay={n * 110}>
          <rect width="64" height="46" rx="11" fill="#FFFFFF" /><g transform="translate(8 8)"><Thing kind={(['robot', 'shoe', 'card', 'box'] as const)[n]!} size={30} /></g>{s >= 3 && <Tick x={52} y={23} r={7} />}
        </In>
      ))}
      <Pill x={164} y={132} w={136} text="Add photos, publish" on={s >= 3} delay={350} />
    </>
  ),
};

const preorder: Film = {
  steps: 5,
  draw: (s) => {
    const booked = [4, 8, 13, 17, 20, 20][s]!;
    return (
      <>
        <Sheet x={24} y={14} w={272} h={128}>
          <g transform="translate(14 13)"><Thing kind="robot" size={36} /></g>
          <Words x={60} y={28} big>Mecha figure, pre-order</Words><Words x={60} y={44}>{booked} of 20 booked</Words>
          <Bar x={14} y={60} w={244} h={9} part={booked / 20} fill={booked === 20 ? GREEN : '#EF5027'} />
          {list(10).map((n) => <In key={n} x={27 + n * 24.2} y={97} on={n < booked / 2} delay={(n % 3) * 80}><Face x={0} y={0} r={10} n={n} /></In>)}
        </Sheet>
        <Pill x={48} y={152} w={224} text="It’s full. Now place the order" on={s >= 5} />
      </>
    );
  },
};

const offers: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={16} w={176} art={<Thing kind="card" />} title="Card pack" sub="₹400" />
      <Card x={18} y={66} w={176} art={<Thing kind="card" />} title="Card pack" sub="₹400" on={s >= 1} />
      <Card x={18} y={116} w={176} art={<Thing kind="card" />} title="Card pack" sub={s >= 3 ? 'Free' : '₹400'} on={s >= 2} />
      <Pill x={206} y={22} w={98} text="Buy 2, get 1" fill={GOLD} ink={INK} on={s >= 3} />
      <Pill x={206} y={60} w={98} text="Free shipping" fill="#FFFFFF" ink={INK} on={s >= 4} />
      <Pill x={206} y={98} w={98} text="Early bird" fill="#FFFFFF" ink={INK} on={s >= 4} delay={120} />
      <Pill x={206} y={136} w={98} text="+ 9 more" on={s >= 4} delay={240} />
    </>
  ),
};

/* ── Importing and delivering ───────────────────────────────────────────── */

const forwarder: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {([['Sky Cargo', '₹620 a kg, 9 days', 4.8], ['Blue Freight', '₹480 a kg, 14 days', 4.6], ['Nova Lines', '₹550 a kg, 11 days', 4.2]] as const).map(([name, line, stars], n) => (
        <Card key={name} x={18} y={14 + n * 48} w={212} title={name} sub={line} on={s >= 1} delay={n * 120} art={<g><rect width="26" height="26" rx="7" fill={['#3B82F6', '#0C8F80', '#EF5027'][n]} /><path d="m5 15 16-7-5 13-3-5Z" fill="#FFFFFF" /></g>} end={<text textAnchor="middle" y="4" className="sfilm-t1">{stars.toFixed(1)}</text>} />
      ))}
      <Button x={240} y={68} w={64} text={s >= 3 ? 'Booked' : 'Book'} down={s === 2} fill={s >= 3 ? GREEN : VIOLET} />
      <Pill x={66} y={158} w={188} text="Space booked, 12 kg" on={s >= 4} />
    </>
  ),
};

/* ── Finding buyers ─────────────────────────────────────────────────────── */

const channel: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={18} y={12} w={150} h={150}>
        <Face x={26} y={25} r={13} n={3} /><Words x={46} y={23} big>Your channel</Words><Words x={46} y={37}>248 followers</Words>
        <In x={12} y={48} on={s >= 1}><rect width="126" height="70" rx="10" fill={PALE} /><g transform="translate(43 15)"><Thing kind="shoe" size={40} /></g></In>
        <In x={12} y={124} on={s >= 1} delay={120}><Words x={0} y={14} big>Two pairs just in</Words></In>
      </Sheet>
      {list(3).map((n) => <Card key={n} x={182} y={12 + n * 47} w={122} face={n + 5} title={['Tara', 'Neel', 'Zoya'][n]!} sub={['Is it size 9?', 'Mine please!', 'Saved it'][n]} on={s >= 2 + n * 0.5} delay={n * 160} />)}
      <Pill x={196} y={156} w={108} text="Both sold" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

const share: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Move x={s >= 2 ? 24 : 96} y={18}>
        <rect width="128" height="154" rx="14" fill="#FFFFFF" /><rect x="10" y="10" width="108" height="78" rx="9" fill="#FFD9E2" /><g transform="translate(36 21)"><Thing kind="robot" size={56} /></g>
        <Words x={12} y={108} big>Robot figure</Words><Words x={12} y={130} head>₹3,450</Words><Words x={12} y={145}>figmark.in</Words>
      </Move>
      {([['WhatsApp', '#148A57'], ['Instagram', '#C2266E'], ['Copy link', '#150F2E']] as const).map(([name, fill], n) => (
        <Pill key={name} x={176} y={18 + n * 36} w={120} text={name} fill={fill} on={s >= 2} delay={n * 110} />
      ))}
      <Card x={164} y={128} w={142} face={6} title="New visitor" sub="From your link" on={s >= 4} />
      <g transform="translate(236 32)"><circle r="22" className={`sfilm-ring${s === 3 ? ' is-on' : ''}`} /></g>
    </>
  ),
};

const wanted: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={18} w={228} face={4} title="Looking for this kit" sub="Budget ₹5,000" on={s >= 1} />
      <Card x={18} y={68} w={228} face={7} title="Me too!" sub="2 people want it" on={s >= 2} />
      <In x={96} y={122} on={s >= 3}>
        <rect width="206" height="46" rx="14" fill={GOLD} /><g transform="translate(10 10)"><Thing kind="box" /></g><Words x={45} y={20} big>I can get this!</Words><Words x={45} y={35} fill="#5A4410">You, ₹4,600</Words>
      </In>
      <In x={284} y={122} on={s >= 4}><Tick x={6} y={0} r={13} /></In>
    </>
  ),
};

const affiliate: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={16} w={148} face={2} title="Dev" sub="Shares your item" on={s >= 1} />
      <path d="M92 64v30h90" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <Move x={s >= 2 ? 186 : 92} y={s >= 2 ? 94 : 72} on={s === 2 || s === 1}><circle r="6" fill={GOLD} /></Move>
      <Card x={160} y={74} w={144} face={5} title="Aarav buys" sub="₹2,000 to you" on={s >= 3} />
      <Pill x={18} y={134} w={168} text="Dev earns ₹100" fill={GOLD} ink={INK} on={s >= 4} />
      <Pill x={196} y={134} w={108} text="No sale, ₹0" on={s >= 4} delay={160} />
    </>
  ),
};

const spread: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {([[160, 62, 1, 0], [82, 104, 2, 1], [160, 118, 3, 1], [238, 104, 5, 1], [40, 54, 6, 2], [280, 54, 7, 2]] as const).map(([x, y, n, ring]) => (
        <g key={n}>
          {ring === 1 && <path d={`M160 62 ${x} ${y}`} stroke="#FFFFFF" strokeWidth="2.5" className={`sfilm-fade${s >= 1 ? ' is-on' : ''}`} />}
          {ring === 2 && <path d={`M160 62 ${x} ${y}`} stroke="#FFFFFF" strokeWidth="2.5" className={`sfilm-fade${s >= 2 ? ' is-on' : ''}`} />}
        </g>
      ))}
      {([[160, 62, 1, 0], [82, 104, 2, 1], [160, 118, 3, 1], [238, 104, 5, 1], [40, 54, 6, 2], [280, 54, 7, 2]] as const).map(([x, y, n, ring]) => (
        <In key={n} x={x} y={y} on={s >= ring} delay={(n % 3) * 90}><circle r={ring ? 20 : 27} fill="#FFFFFF" /><Face x={0} y={0} r={ring ? 17 : 24} n={n} /></In>
      ))}
      <Pill x={92} y={8} w={136} text="+5 new people" on={s >= 3} />
      <Pill x={54} y={150} w={212} text="Meera gets ₹150 store credit" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

const poll: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={36} y={16} w={248} h={158}>
      <Words x={14} y={26} big>What should I bring next?</Words>
      {([['shoe', 'Sneakers', 0.34, 0.28], ['robot', 'Figures', 0.42, 0.72]] as const).map(([kind, name, early, late], n) => {
        const part = s >= 3 ? late : s >= 1 ? early : 0;
        return (
          <g key={kind} transform={`translate(14 ${42 + n * 48})`}>
            <Thing kind={kind} size={36} /><Words x={46} y={14} big>{name}</Words><Words x={220} y={14} big end>{Math.round(part * 100)}%</Words><Bar x={46} y={23} w={174} part={part} h={10} fill={n ? '#C026D3' : '#3B82F6'} />
          </g>
        );
      })}
      <In x={14} y={136} on={s >= 4}><Words x={0} y={10} fill={GREEN}>Figures it is</Words></In>
      <Words x={234} y={146} end>{[0, 12, 27, 50, 50][s]} votes</Words>
    </Sheet>
  ),
};

/* ── Trust ──────────────────────────────────────────────────────────────── */

const tick: Film = {
  steps: 5,
  draw: (s) => (
    <>
      {['Email', 'WhatsApp', 'Aadhaar'].map((name, n) => <Card key={name} x={18} y={16 + n * 54} w={128} title={name} end={<In x={0} y={0} on={s >= n + 1}><Tick x={0} y={0} /></In>} />)}
      <Sheet x={164} y={16} w={140} h={150}>
        <Face x={70} y={46} r={30} n={3} /><text x="70" y="102" textAnchor="middle" className="sfilm-t1">Your shop</text>
        <In x={98} y={68} on={s >= 4}><circle r="14" fill="#FFFFFF" /><Tick x={0} y={0} r={12} fill="#1D74F5" /></In>
        <In x={14} y={114} on={s >= 5}><rect width="112" height="24" rx="12" fill="#DCE9FF" /><text x="56" y="16" textAnchor="middle" className="sfilm-t3" style={{ fill: '#1D45D1' }}>Verified seller</text></In>
      </Sheet>
    </>
  ),
};

const reviews: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={16} w={176} art={<Thing kind="shoe" />} title="Delivered" sub="Order complete" on={s >= 1} />
      <In x={18} y={72} on={s >= 2}>
        <rect width="284" height="96" rx="14" fill="#FFFFFF" /><Face x={26} y={27} r={14} n={1} /><Words x={48} y={24} big>Meera</Words>
        <In x={186} y={12} on={s >= 4}><rect width="86" height="24" rx="12" fill="#DDF5E9" /><text x="43" y="16" textAnchor="middle" className="sfilm-t3" style={{ fill: GREEN }}>Verified</text></In>
        <g transform="translate(48 31)"><Stars on={s >= 3 ? 5 : 0} /></g><Words x={16} y={72} big>“Packed so well. Will buy again.”</Words>
      </In>
    </>
  ),
};

/* ── Running the shop ───────────────────────────────────────────────────── */

const coach: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={16} w={232} title="8 people saved your robot" sub="Nobody has bought it yet" on={s >= 1} art={<Thing kind="robot" />} />
      <In x={18} y={68} on={s >= 2}><rect width="284" height="56" rx="14" fill={GOLD} /><Words x={16} y={23} big>Next: a 2-day offer</Words><Words x={16} y={41} fill="#5A4410">Tell the people who saved it</Words><Button x={204} y={13} w={68} text={s >= 4 ? 'Done' : 'Do it'} down={s === 3} fill={s >= 4 ? GREEN : '#150F2E'} /></In>
      <Pill x={102} y={140} w={116} text="2 sold today" fill="#FFFFFF" ink={GREEN} on={s >= 4} delay={260} />
    </>
  ),
};

const crew: Film = {
  steps: 3,
  draw: (s) => (
    <Sheet x={30} y={16} w={260} h={158}>
      <Face x={28} y={28} r={15} n={2} /><Words x={52} y={25} big>Dev joined your crew</Words><Words x={52} y={40}>Choose what he can do</Words>
      {['List and edit items', 'Post as the shop', 'See the numbers'].map((name, n) => {
        const on = n < 2 && s >= n + 1;
        return (
          <g key={name} transform={`translate(14 ${58 + n * 32})`}>
            <Words x={0} y={15} big>{name}</Words><rect x="194" y="0" width="38" height="22" rx="11" fill={on ? GREEN : '#C9C1E4'} className="sfilm-tint" /><Move x={on ? 221 : 205} y={11}><circle r="8" fill="#FFFFFF" /></Move>
          </g>
        );
      })}
    </Sheet>
  ),
};

const pause: Film = {
  steps: 4,
  draw: (s) => {
    const shut = s === 1 || s === 2;
    return (
      <>
        <path d="M70 72h180v96H70z" fill="#FFFFFF" /><rect x="84" y="104" width="62" height="46" rx="5" fill="#BFE6F7" /><rect x="176" y="100" width="42" height="68" rx="5" fill="#8B5CF6" />
        {list(6).map((n) => <path key={n} d={`M${64 + n * 32} 44h32v26a16 16 0 0 1-32 0z`} fill={n % 2 ? '#FFFFFF' : '#EF5027'} />)}
        <Pill x={100} y={8} w={120} text={shut ? 'Paused' : 'Open'} fill={shut ? '#150F2E' : GREEN} />
        <rect x="70" y="72" width="180" height="96" fill="#150F2E" className={`sfilm-fade${shut ? ' is-dim' : ''}`} />
        <Pill x={82} y={112} w={156} text="Back in 3 days" fill={GOLD} ink={INK} on={s === 2} />
        <Pill x={70} y={112} w={180} text="Reopened automatically" on={s >= 4} />
      </>
    );
  },
};

/* ── Pro ────────────────────────────────────────────────────────────────── */

const loyalty: Film = {
  steps: 5,
  draw: (s) => (
    <Sheet x={30} y={18} w={260} h={154}>
      <Face x={27} y={27} r={14} n={1} /><Words x={49} y={24} big>Meera’s card</Words><Words x={49} y={38}>A stamp for every order</Words>
      {list(8).map((n) => (
        <g key={n} transform={`translate(${41 + (n % 4) * 59} ${70 + Math.floor(n / 4) * 42})`}>
          <circle r="17" fill={PALE} /><text y="4" textAnchor="middle" className="sfilm-t2">{n === 7 ? 'Gift' : n + 1}</text>
          <In on={n < 3 + s}><circle r="17" fill={n === 7 ? '#E08A00' : '#C026D3'} /><path d="m0-9 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L0 5l-5.6 3 1.2-6.2L-9-2.5l6.3-.8Z" fill="#FFFFFF" /></In>
        </g>
      ))}
      <In x={12} y={134} on={s >= 5}><Words x={0} y={10} fill={GREEN}>Card full: free item on the next order</Words></In>
    </Sheet>
  ),
};

const calculator: Film = {
  steps: 5,
  draw: (s) => (
    <Sheet x={36} y={14} w={248} h={162}>
      {([['You paid', '¥3,000 = ₹1,700'], ['Shipping', '₹320'], ['Customs', '₹180'], ['Packing', '₹50']] as const).map(([label, value], n) => (
        <In key={label} x={14} y={10 + n * 21} on={s >= n * 0.7 + 0.5}><Words x={0} y={14}>{label}</Words><Words x={220} y={14} big end>{value}</Words></In>
      ))}
      <path d="M14 99h220" stroke={PALE} strokeWidth="2" />
      <In x={14} y={102} on={s >= 4}><Words x={0} y={17} big>Real cost</Words><Words x={220} y={17} big end>₹2,250</Words></In>
      <In x={8} y={126} on={s >= 5}><rect width="232" height="29" rx="10" fill="#DDF5E9" /><Words x={10} y={19} big>Sell at ₹2,900</Words><Words x={222} y={19} big end fill={GREEN}>You make ₹650</Words></In>
    </Sheet>
  ),
};

/* ── The main features, told at more length ─────────────────────────────── */

const protect: Film = {
  steps: 6,
  draw: (s) => (
    <>
      <path d="M50 76h220" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <circle cx="46" cy="76" r="27" fill="#FFFFFF" /><Face x={46} y={76} r={24} n={1} />
      <rect x="131" y="47" width="58" height="58" rx="18" fill="#FFFFFF" /><path d="m160 57-14 5.5v11c0 9 6 15.5 14 17.5 8-2 14-8.5 14-17.5v-11Z" fill={s >= 2 && s < 5 ? GREEN : VIOLET} className="sfilm-tint" /><path d="m154 74 4.5 4.5 8-8.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="274" cy="76" r="27" fill="#FFFFFF" /><Face x={274} y={76} r={24} n={3} />
      {([[46, 'Buyer'], [160, 'Figmark'], [274, 'You']] as const).map(([x, name]) => <text key={name} x={x} y="121" textAnchor="middle" className="sfilm-t1 sfilm-white">{name}</text>)}
      <Move x={s >= 5 ? 274 : s >= 1 ? 160 : 46} y={36} on={s >= 1}><circle r="13" fill={GOLD} /><text y="4.5" textAnchor="middle" className="sfilm-t1">₹</text></Move>
      <Move x={s >= 3 ? 34 : 262} y={86} on={s === 2 || s === 3 || s === 4}><Thing kind="box" size={28} /></Move>
      <In x={66} y={60} on={s >= 4}><Tick x={0} y={0} r={9} /></In>
      <Pill x={64} y={160} w={192} text="Buyer Protection, upcoming" fill={GOLD} ink={INK} />
      <Pill x={58} y={129} w={204} text={['', 'Buyer pays', 'Figmark holds the payment', 'You send the item', 'It arrives safely', 'Payment released to you', 'Payment released to you'][s] || 'Buyer pays'} on={s >= 1} />
    </>
  ),
};

const journey: Film = {
  steps: 7,
  draw: (s) => {
    const at = Math.max(0, Math.min(3, s - 3));
    const stops = ['Tokyo', 'Flying', 'Customs', 'India'];
    return (
      <>
        <Pill x={14} y={10} w={146} text={s >= 4 ? '4. Tick each step' : s === 3 ? '3. Add the orders' : s === 2 ? '2. Open a lot' : '1. Build a route'} fill={GOLD} ink={INK} />
        <Pill x={170} y={10} w={136} text="Every buyer told" on={s >= 7} />
        <path d="M40 76h240" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" className={`sfilm-fade${s >= 1 ? ' is-on' : ''}`} style={{ strokeOpacity: 0.45 }} />
        <path d="M40 76h240" stroke={GOLD} strokeWidth="5" strokeLinecap="round" className="sfilm-bar" style={{ transform: `scaleX(${at / 3})`, opacity: at ? 1 : 0 }} />
        {stops.map((name, n) => (
          <In key={name} x={40 + n * 80} y={76} on={s >= 1} delay={n * 130}>
            <circle r="8" fill={s >= 4 && n <= at ? GOLD : '#FFFFFF'} /><text y="29" textAnchor="middle" className="sfilm-t1 sfilm-white">{name}</text>
          </In>
        ))}
        <Move x={40 + at * 80} y={74} on={s >= 2}><g transform="translate(-18 -18)"><Thing kind="box" size={36} /></g></Move>
        {['Meera', 'Dev', 'Tara'].map((name, n) => (
          <Card key={name} x={14 + n * 99} y={128} w={94} face={[1, 2, 5][n]} title={name} sub={s >= 4 ? stops[at] : 'In the lot'} on={s >= 3} delay={n * 130} />
        ))}
      </>
    );
  },
};

/** An item on the shelf: sold, handed to a courier, delivered in days. */
const inhand: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={110} text="In hand" fill={GOLD} ink={INK} />
      <Card x={16} y={48} w={140} art={<Thing kind="shoe" />} title="Sneakers" sub="On your shelf" />
      <Card x={172} y={48} w={132} face={1} title="Meera" sub="Bought it" on={s >= 1} />
      <path d="M46 128h228" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" opacity="0.45" />
      <circle cx="46" cy="128" r="7" fill="#FFFFFF" /><circle cx="274" cy="128" r="7" fill="#FFFFFF" />
      <text x="46" y="156" textAnchor="middle" className="sfilm-t1 sfilm-white">You</text>
      <text x="274" y="156" textAnchor="middle" className="sfilm-t1 sfilm-white">Meera</text>
      <Move x={s >= 3 ? 274 : 46} y={128} on={s >= 2}><g transform="translate(-15 -15)"><Thing kind="box" size={30} /></g></Move>
      <Pill x={85} y={142} w={150} text={s >= 4 ? 'There in 4 days' : 'With the courier'} on={s >= 2} fill={s >= 4 ? GREEN : '#150F2E'} />
    </>
  ),
};

/** An item still abroad: sold while it travels, then sent on from India. */
const importing: Film = {
  steps: 5,
  draw: (s) => {
    const at = s >= 5 ? 2 : s >= 3 ? 1 : 0;
    return (
      <>
        <Pill x={16} y={12} w={110} text="Import" fill={GOLD} ink={INK} />
        <Card x={16} y={48} w={140} art={<Thing kind="robot" />} title="Robot" sub={at === 2 ? 'Arrived' : at === 1 ? 'On its way' : 'Still in Japan'} />
        <Card x={172} y={48} w={132} face={2} title="Dev" sub="Bought it" on={s >= 1} />
        <path d="M46 124h228" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" opacity="0.45" />
        {['Japan', 'You', 'Dev'].map((name, n) => (
          <g key={name} transform={`translate(${46 + n * 114} 124)`}><circle r="7" fill="#FFFFFF" /><text y="28" textAnchor="middle" className="sfilm-t1 sfilm-white">{name}</text></g>
        ))}
        <Move x={46 + at * 114} y={124} on={s >= 2}><g transform="translate(-15 -15)"><Thing kind="box" size={30} /></g></Move>
        <Pill x={138} y={12} w={166} text={s >= 5 ? 'Delivered' : 'Dev follows each step'} on={s >= 4} fill={s >= 5 ? GREEN : '#150F2E'} />
      </>
    );
  },
};

/** What a buyer reads on each item before paying. */
const labels: Film = {
  steps: 3,
  draw: (s) => (
    <>
      {([['shoe', 'Sneakers', 'In hand', '3 to 5 days'], ['robot', 'Robot', 'Import', '41 to 48 days'], ['box', 'Kit', 'Pre-order', '60 to 70 days']] as const).map(([kind, name, state, days], n) => (
        <g key={name} transform={`translate(${12 + n * 100} 18)`}>
          <Sheet x={0} y={0} w={94} h={138}>
            <g transform="translate(25 12)"><Thing kind={kind} size={44} /></g>
            <text x="47" y="76" textAnchor="middle" className="sfilm-t1">{name}</text>
            <Pill x={8} y={84} w={78} text={state} fill={GOLD} ink={INK} on={s >= n + 1} />
            <In x={47} y={125} on={s >= n + 1}><text textAnchor="middle" className="sfilm-t2">{days}</text></In>
          </Sheet>
        </g>
      ))}
    </>
  ),
};

/** Setting a drop up: two prices and how long the first one lasts. */
const prices: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={50} y={12} w={220} h={122}>
        <Words x={14} y={24} head>Robot figure</Words>
        {([['Drop price', '₹2,900'], ['Price after', '₹3,400'], ['Lasts for', '10 minutes']] as const).map(([label, value], n) => (
          <g key={label} transform={`translate(14 ${36 + n * 27})`}>
            <rect width="192" height="23" rx="7" fill={PALE} /><text x="9" y="16" className="sfilm-t2">{label}</text>
            <In x={138} y={16} on={s >= n + 1}><text textAnchor="middle" className="sfilm-t1">{value}</text></In>
          </g>
        ))}
      </Sheet>
      <Button x={80} y={146} w={160} text={s >= 4 ? 'Drop is set' : 'Set the drop'} down={s === 3} fill={s >= 4 ? GREEN : '#150F2E'} />
    </>
  ),
};

/** The drop opening: followers are told, and it is in the channel but not the Shop. */
const notify: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={140} text="In your channel" fill={GOLD} ink={INK} />
      <Card x={16} y={48} w={140} art={<Thing kind="robot" />} title="₹2,900" sub="Drop is open" on={s >= 1} />
      <Pill x={16} y={104} w={140} text="Not in the Shop yet" on={s >= 4} />
      {([[5, 'Tara'], [6, 'Neel'], [4, 'Isha']] as const).map(([face, name], n) => (
        <Card key={name} x={172} y={12 + n * 50} w={132} face={face} title={name} sub="Told it’s open" on={s >= 2} delay={n * 160} />
      ))}
      <Card x={172} y={12} w={132} face={5} title="Tara" sub="Got it, ₹2,900" on={s >= 3} />
    </>
  ),
};

/** Time running out, and the price going up by itself. */
const raise: Film = {
  steps: 4,
  draw: (s) => {
    const over = s >= 3;
    return (
      <>
        <text x="160" y="76" textAnchor="middle" className="sfilm-clock">{['2:00', '1:00', '0:10', '0:00', '0:00'][s]}</text>
        <Bar x={60} y={88} w={200} h={8} part={[1, 0.5, 0.1, 0, 0][s]!} fill={GOLD} />
        <Sheet x={36} y={110} w={112} h={46}><Words x={12} y={18}>Drop price</Words><Words x={12} y={37} head fill={over ? '#8B83A6' : INK}>₹2,900</Words></Sheet>
        <path d="m154 127 8 6-8 6" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <In x={226} y={133} on={over}><g transform="translate(-56 -23)"><Sheet x={0} y={0} w={112} h={46}><Words x={12} y={18}>Now in the Shop</Words><Words x={12} y={37} head fill={GREEN}>₹3,400</Words></Sheet></g></In>
        <Pill x={60} y={12} w={200} text={s >= 4 ? 'It went up automatically' : 'Time left at the drop price'} />
      </>
    );
  },
};

/** A sale's items going live one after another, each at its own time. */
const queue: Film = {
  steps: 5,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={150} text="Tonight’s sale" fill={GOLD} ink={INK} />
      <Pill x={178} y={12} w={126} text={s >= 5 ? 'All live' : s === 0 ? 'Scheduled' : `${s - 1} of 4 live`} />
      {([['robot', 'Robot', '9:00 pm'], ['shoe', 'Shoes', '9:05 pm'], ['card', 'Cards', '9:10 pm'], ['box', 'Kit', '9:15 pm']] as const).map(([kind, name, time], n) => (
        <g key={name} transform={`translate(${16 + (n % 2) * 148} ${54 + Math.floor(n / 2) * 62})`}>
          <Sheet x={0} y={0} w={140} h={54}>
            <g transform="translate(9 10)"><Thing kind={kind} size={34} /></g>
            <Words x={52} y={24}>{name}</Words>
            <text x="52" y="41" className="sfilm-t1">{time}</text>
          </Sheet>
          <In x={124} y={14} on={s >= n + 2}><Tick x={0} y={0} r={8} /></In>
        </g>
      ))}
    </>
  ),
};

/** A buyer's question, answered, and the sale it leads to. */
const talk: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={16} w={186} face={1} title="Is the box sealed?" sub="Meera, on your robot" on={s >= 1} />
      <Card x={118} y={70} w={186} face={3} title="Yes, never opened" sub="You, a minute later" on={s >= 2} />
      <Pill x={60} y={130} w={200} text="Meera bought it" fill={GREEN} on={s >= 3} />
    </>
  ),
};

/** Somebody keeps saying they paid when they did not, and is warned without anybody asking. */
const warned: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {['Order 1', 'Order 2', 'Order 3'].map((name, n) => (
        <Card key={name} x={16} y={12 + n * 50} w={138} face={6} title="“I paid”" sub={`${name}, no money`} on={s >= n + 1} />
      ))}
      <In x={234} y={82} on={s >= 4}>
        <g transform="translate(-66 -56)">
          <Sheet x={0} y={0} w={132} h={112}>
            <path d="M66 14 88 52H44Z" fill={GOLD} stroke={GOLD} strokeWidth="6" strokeLinejoin="round" /><path d="M66 26v13M66 45.5v.5" stroke={INK} strokeWidth="4" strokeLinecap="round" />
            <text x="66" y="80" textAnchor="middle" className="sfilm-t1">Warning sent</text><text x="66" y="97" textAnchor="middle" className="sfilm-t2">Automatically</text>
          </Sheet>
        </g>
      </In>
    </>
  ),
};

/** The team looks at an account that carried on, and pauses it. */
const paused: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={288} text="Figmark’s team" fill={GOLD} ink={INK} />
      <Card x={16} y={50} w={288} face={6} title="This person kept going" sub={s >= 2 ? 'Checked by our team' : 'Waiting to be checked'} on={s >= 1} end={s >= 2 ? <Tick x={0} y={0} r={9} /> : undefined} />
      <Pill x={16} y={108} w={138} text="Buying paused" on={s >= 3} fill="#E11D48" />
      <Pill x={166} y={108} w={138} text="Selling paused" on={s >= 4} fill="#E11D48" />
    </>
  ),
};

/** A shop keeping one person out. */
const ban: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={50} y={10} w={220} face={6} title="Keep out of your shop" sub="You choose from what" />
      {['Buying', 'Messaging', 'Comments'].map((name, n) => (
        <g key={name} transform={`translate(50 ${62 + n * 28})`}>
          <rect width="220" height="24" rx="8" fill="#FFFFFF" /><text x="12" y="16.5" className="sfilm-t1">{name}</text>
          <In x={204} y={12} on={s >= n + 1}><Tick x={0} y={0} r={8} fill="#E11D48" /></In>
        </g>
      ))}
      <Pill x={80} y={146} w={160} text="They’re out" on={s >= 4} />
    </>
  ),
};

/** Somebody paused by mistake, heard and handed back. */
const appeal: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={190} face={2} title="“This was a mistake”" sub="Dev sends screenshots" on={s >= 1} />
      <Card x={114} y={68} w={190} face={3} title="We looked into it" sub="Figmark’s team" on={s >= 2} />
      <Pill x={60} y={126} w={200} text="Dev can trade again" fill={GREEN} on={s >= 3} />
    </>
  ),
};

/** Two sides ending it between themselves. */
const settle: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={190} face={1} title="The box is torn" sub="Meera adds a photo" on={s >= 1} />
      <Card x={114} y={68} w={190} face={3} title="₹500 back?" sub="Your offer" on={s >= 2} />
      <Pill x={60} y={126} w={200} text="Accepted, all settled" fill={GREEN} on={s >= 3} />
    </>
  ),
};

/** Somebody from neither side reading both, then deciding. */
const manager: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={14} y={14} w={136} face={1} title="Meera" sub="Her photos" on={s >= 1} />
      <Card x={170} y={14} w={136} face={3} title="You" sub="Packing photo" on={s >= 2} />
      <path d="M82 66 142 88M238 66 178 88" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <circle cx="160" cy="98" r="23" fill={GOLD} /><Face x={160} y={98} r={20} n={4} />
      <Pill x={55} y={130} w={210} text={s >= 4 ? 'Decided on the proof' : 'Community manager'} fill={s >= 4 ? GREEN : '#150F2E'} on={s >= 3} />
    </>
  ),
};

/** Another manager each time, and two that agree stand. */
const rounds: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {([[4, 'Round 1', 'For the buyer'], [2, 'Round 2', 'For you'], [5, 'Round 3', 'For you']] as const).map(([face, title, sub], n) => (
        <Card key={title} x={50} y={8 + n * 46} w={220} face={face} title={title} sub={sub} on={s >= n + 1} end={n > 0 && s >= 4 ? <Tick x={0} y={0} r={9} /> : undefined} />
      ))}
      <Pill x={50} y={147} w={220} text="Two agree, so that stands" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

/** A false review disputed and taken down. */
const takedown: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={40} y={14} w={240} face={6} title="“Never sent it!”" sub={s >= 3 ? 'Taken down' : 'A review of your shop'} on={s < 3} />
      <Card x={40} y={68} w={240} face={3} title="Here is the delivery proof" sub="You dispute it" on={s >= 1} />
      <Pill x={60} y={126} w={200} text={s >= 3 ? 'Review taken down' : 'Manager is checking'} fill={s >= 3 ? GREEN : '#150F2E'} on={s >= 2} />
    </>
  ),
};

const market: Film = {
  steps: 5,
  draw: (s) => (
    <>
      <Card x={16} y={12} w={132} title="Share at 7" sub="Buyers look at 8" on={s >= 1} art={<g><rect width="26" height="26" rx="13" fill={GOLD} /><path d="M13 7v6.5l4 2.5" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></g>} />
      <In x={16} y={64} on={s >= 2}>
        <rect width="132" height="108" rx="13" fill="#FFFFFF" /><rect x="9" y="9" width="114" height="54" rx="8" fill="#DCE9FF" /><g transform="translate(47 17)"><Thing kind="shoe" size={38} /></g>
        <Words x={12} y={82} big>Sneakers</Words><Words x={12} y={98}>Your picture and link</Words>
      </In>
      <Sheet x={160} y={12} w={146} h={160}>
        <Words x={13} y={22}>Visitors</Words><Words x={13} y={45} head>{[0, 0, 0, 96, 240, 240][s]}</Words>
        {([['WhatsApp', 1, GREEN], ['Instagram', 0.64, '#C2266E'], ['Figmark', 0.42, VIOLET]] as const).map(([name, part, fill], n) => (
          <g key={name} transform={`translate(13 ${57 + n * 25})`}><Words x={0} y={9}>{name}</Words><Bar x={0} y={13} w={120} h={7} part={s >= 4 ? part : s >= 3 ? part * 0.4 : 0} fill={fill} /></g>
        ))}
        <In x={10} y={131} on={s >= 5}><rect width="126" height="23" rx="11.5" fill="#DDF5E9" /><text x="63" y="15.5" textAnchor="middle" className="sfilm-t3" style={{ fill: GREEN }}>6 new orders</text></In>
      </Sheet>
    </>
  ),
};

const costs: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={16} y={16} w={126} h={154}>
        <Words x={13} y={24} big>Whole lot</Words>
        {([['Freight', '₹6,000'], ['Customs', '₹2,400'], ['Packing', '₹600']] as const).map(([name, value], n) => <In key={name} x={13} y={38 + n * 24} on={s >= 1} delay={n * 130}><Words x={0} y={14}>{name}</Words><Words x={100} y={14} big end>{value}</Words></In>)}
        <path d="M13 114h100" stroke={PALE} strokeWidth="2" /><In x={13} y={118} on={s >= 2}><Words x={0} y={18} big>Total</Words><Words x={100} y={18} big end>₹9,000</Words></In>
      </Sheet>
      {([['robot', 'Robot', '₹4,500'], ['shoe', 'Shoes', '₹3,000'], ['card', 'Cards', '₹1,500']] as const).map(([kind, name, share], n) => (
        <Card key={name} x={158} y={10 + n * 47} w={146} art={<Thing kind={kind} />} title={name} sub={s >= 3 ? `${share} of the costs` : 'In this lot'} />
      ))}
      <Pill x={158} y={156} w={146} text="Split for you" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

const contest: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={190} text="Show us your best shelf" fill="#FFFFFF" ink={INK} />
      {([['Zoya', 'robot', 18, 7], ['Kabir', 'shoe', 42, 3], ['Isha', 'card', 25, 4]] as const).map(([name, kind, votes, face], n) => (
        <In key={name} x={16 + n * 99} y={50} on={s >= 1} delay={n * 130}>
          <rect width="90" height="98" rx="13" fill={s >= 3 && n === 1 ? GOLD : '#FFFFFF'} className="sfilm-tint" /><g transform="translate(25 9)"><Thing kind={kind} size={40} /></g>
          <Face x={18} y={76} r={10} n={face} /><Words x={33} y={73} big>{name}</Words><Words x={33} y={87}>{s >= 2 ? votes : 0} votes</Words>
        </In>
      ))}
      <Pill x={56} y={157} w={208} text="Kabir wins ₹500 store credit" on={s >= 4} />
    </>
  ),
};

const bump: Film = {
  steps: 3,
  draw: (s) => {
    const up = s >= 2;
    const rows = [['card', 'Card pack', '₹400', up ? 1 : 0], ['box', 'Model kit', '₹1,600', up ? 2 : 1], ['robot', 'Your robot', '₹3,450', up ? 0 : 2]] as const;
    return (
      <>
        {rows.map(([kind, name, price, row], n) => (
          <Move key={name} x={16} y={14 + row * 50}><Card x={0} y={0} w={186} art={<Thing kind={kind} />} title={name} sub={price} end={n === 2 && up ? <Tick x={0} y={0} /> : undefined} /></Move>
        ))}
        <Button x={216} y={120} w={88} text={up ? 'Bumped' : 'Bump'} down={s === 1} fill={up ? GREEN : VIOLET} />
        <Pill x={212} y={22} w={94} text="Top of feed" fill={GOLD} ink={INK} on={s >= 3} />
      </>
    );
  },
};

export const FILMS = {
  protect, journey, inhand, importing, labels, prices, queue, notify, raise, warned, paused, ban, appeal, settle, manager, rounds, takedown, talk, market, costs, contest, bump,
  direct, proof, advance, remind, free, refund,
  scan, quick, bulk, preorder, offers,
  forwarder,
  channel, share, wanted, affiliate, spread, poll,
  tick, reviews,
  coach, crew, pause,
  loyalty, calculator, 
} satisfies Record<string, Film>;
export type FilmId = keyof typeof FILMS;
