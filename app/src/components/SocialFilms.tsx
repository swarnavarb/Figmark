import { ExampleFace as Face } from './ExampleFace';
import { Bar, Button, Card, GOLD, GREEN, INK, In, Move, PALE, Pill, Sheet, Thing, Tick, VIOLET, Words, list, type Film } from './FilmKit';

/** The films on the Discover and Social tour. "You" are face 1. See FilmKit. */

/* ── Discover ───────────────────────────────────────────────────────────── */

const stream: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {([[4, 'Best shelf this week', 'Loved by collectors'], [5, 'Repaint or original?', 'A debate taking off'], [2, 'My first model kit', 'New and rising'], [7, 'Rare card, last one', 'Almost gone']] as const).map(([face, title, why], n) => (
        <Move key={title} x={36} y={14 + (n - (s >= 3 ? 1 : 0)) * 52} on={n <= s && n >= (s >= 3 ? 1 : 0)}>
          <Card x={0} y={0} w={248} face={face} title={title} sub={why} />
        </Move>
      ))}
    </>
  ),
};

const live: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={130} text="Closing soon" fill={GOLD} ink={INK} />
      {([['Poll', 'Which one next?', 'Vote'], ['Guess the price', 'Closest wins', 'Guess'], ['Competition', 'Best shelf', 'Enter']] as const).map(([name, sub, act], n) => (
        <g key={name}>
          <Card x={16} y={46 + n * 46} w={204} title={name} sub={sub} />
          <Button x={230} y={52 + n * 46} w={74} text={s >= n + 2 ? 'Done' : act} down={s === n + 1} fill={s >= n + 2 ? GREEN : VIOLET} />
        </g>
      ))}
    </>
  ),
};

const finds: Film = {
  steps: 3,
  draw: (s) => (
    <>
      {([['robot', '₹2,900', 'Only 1 left'], ['shoe', '₹3,900', 'Price drop'], ['card', '₹400', 'In demand']] as const).map(([kind, price, why], n) => (
        <In key={why} x={14 + n * 100} y={18} on={s >= n + 1}>
          <rect width="92" height="140" rx="14" fill="#FFFFFF" /><g transform="translate(20 14)"><Thing kind={kind} size={52} /></g>
          <text x="46" y="90" textAnchor="middle" className="sfilm-t1">{price}</text>
          <rect x="5" y="104" width="82" height="24" rx="12" fill={GOLD} /><text x="46" y="120" textAnchor="middle" className="sfilm-t3" style={{ fill: INK }}>{why}</text>
        </In>
      ))}
    </>
  ),
};

const product: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={24} y={14} w={272} h={152}>
      <g transform="translate(14 14)"><Thing kind="robot" size={44} /></g><Words x={70} y={32} head>Robot figure</Words><Words x={70} y={49}>Everything in one place</Words>
      {([['Shops selling it', '3 shops'], ['Price', '₹2,900 to ₹3,450'], ['Owners say', '4.6 stars'], ['People looking for it', '12']] as const).map(([name, value], n) => (
        <In key={name} x={14} y={68 + n * 20} on={s >= n + 1}><Words x={0} y={12}>{name}</Words><Words x={244} y={12} big end>{value}</Words></In>
      ))}
    </Sheet>
  ),
};

const spotted: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <rect x="16" y="16" width="146" height="146" rx="14" fill="#F3E4C8" /><path d="M16 90h146M16 150h146" stroke="#C99B62" strokeWidth="6" />
      {([['robot', 32, 40], ['shoe', 98, 40], ['card', 32, 100], ['box', 98, 100]] as const).map(([kind, x, y]) => <g key={kind} transform={`translate(${x} ${y})`}><Thing kind={kind} size={44} /></g>)}
      <In x={27} y={35} on={s >= 1}><rect width="54" height="54" rx="10" fill="none" stroke="#FFFFFF" strokeWidth="4" /></In>
      <g transform="translate(54 62)"><circle r="22" className={`sfilm-ring${s === 2 ? ' is-on' : ''}`} /></g>
      <Card x={174} y={20} w={132} art={<Thing kind="robot" />} title="That robot" sub="In this photo" on={s >= 2} />
      <Card x={174} y={72} w={132} title="On sale now" sub="₹2,900, 2 shops" on={s >= 3} />
      <Pill x={174} y={126} w={132} text="Go and buy it" fill={GREEN} on={s >= 4} />
    </>
  ),
};

/* ── Joining in ─────────────────────────────────────────────────────────── */

const debate: Film = {
  steps: 4,
  draw: (s) => {
    const left = [0.5, 0.5, 0.58, 0.64, 0.64][s]!;
    return (
      <>
        {([['robot', 'Boxed', 24], ['shoe', 'On display', 174]] as const).map(([kind, name, x], n) => (
          <g key={name} transform={`translate(${x} 14)`}>
            <rect width="122" height="96" rx="14" fill={s >= 2 && n === 0 ? GOLD : '#FFFFFF'} className="sfilm-tint" /><g transform="translate(37 10)"><Thing kind={n ? 'robot' : 'box'} size={48} /></g>
            <text x="61" y="82" textAnchor="middle" className="sfilm-t1">{name}</text>
          </g>
        ))}
        <circle cx="160" cy="62" r="17" fill="#150F2E" /><text x="160" y="66" textAnchor="middle" className="sfilm-t3">vs</text>
        <g transform="translate(85 62)"><circle r="22" className={`sfilm-ring${s === 1 ? ' is-on' : ''}`} /></g>
        <Bar x={24} y={122} w={272} h={12} part={left} fill={GOLD} />
        <Pill x={50} y={146} w={220} text={s >= 4 ? 'Now tell them why' : `${Math.round(left * 100)}% agree with you`} on={s >= 2} />
      </>
    );
  },
};

const guess: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={24} y={14} w={112} h={142}>
        <g transform="translate(26 14)"><Thing kind="robot" size={60} /></g>
        <text x="56" y="98" textAnchor="middle" className="sfilm-t2">{s >= 3 ? 'The price was' : 'What does it cost?'}</text>
        <text x="56" y="124" textAnchor="middle" className="sfilm-head" style={{ fill: s >= 3 ? GREEN : INK }}>{s >= 3 ? '₹3,200' : '₹ ?'}</text>
      </Sheet>
      {([['You', 1, '₹3,150'], ['Dev', 2, '₹4,000'], ['Tara', 5, '₹2,400']] as const).map(([name, face, value], n) => (
        <Card key={name} x={150} y={14 + n * 48} w={154} face={face} title={name} sub={s >= 3 ? value : 'Sealed guess'} on={s >= 1} delay={n * 130} end={s >= 4 && n === 0 ? <Tick x={0} y={0} /> : undefined} />
      ))}
      <Pill x={150} y={156} w={154} text="Closest wins" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

/* ── Posting ────────────────────────────────────────────────────────────── */

const tagged: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <rect x="50" y="10" width="220" height="118" rx="14" fill="#F3E4C8" /><path d="M50 100h220" stroke="#C99B62" strokeWidth="7" />
      {(['robot', 'shoe', 'box'] as const).map((kind, n) => <g key={kind} transform={`translate(${68 + n * 66} 48)`}><Thing kind={kind} size={50} /></g>)}
      {['Robot', 'Shoes', 'Kit'].map((name, n) => <Pill key={name} x={63 + n * 66} y={16} w={60} text={name} on={s >= n + 1} />)}
      <Pill x={50} y={140} w={220} text="People can ask, or find one too" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

const compare: Film = {
  steps: 3,
  draw: (s) => {
    const x = [250, 90, 200, 160][s]!;
    return (
      <>
        <rect x="50" y="14" width="220" height="116" rx="14" fill="#FFFFFF" />
        <g opacity="0.35"><g transform="translate(118 30)"><Thing kind="robot" size={84} /></g></g>
        <clipPath id="tour-compare"><rect className="sfilm-move" width="220" height="116" style={{ transform: `translate(${x}px, 14px)` }} /></clipPath>
        <g clipPath="url(#tour-compare)"><rect x="50" y="14" width="220" height="116" rx="14" fill="#FFE7AE" /><g transform="translate(118 30)"><Thing kind="robot" size={84} /></g></g>
        <Move x={x} y={14}><rect x="-2" width="4" height="116" fill={INK} /><circle cy="58" r="12" fill={INK} /><path d="m-4 54-4 4 4 4M4 54l4 4-4 4" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" /></Move>
        <Pill x={50} y={142} w={104} text="Before" fill="#FFFFFF" ink={INK} /><Pill x={166} y={142} w={104} text="After" fill={GOLD} ink={INK} />
      </>
    );
  },
};

const question: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={16} y={12} w={200} face={1} title="Is this one real?" sub="You, with a photo" on={s >= 1} />
      <Card x={104} y={62} w={200} face={4} title="Yes, see the stamp" sub="Isha collects these" on={s >= 2} />
      <Card x={104} y={112} w={200} face={2} title="Mine has it as well" sub="Dev" on={s >= 3} />
      <In x={52} y={110} on={s >= 4}><Tick x={0} y={0} r={24} /></In>
    </>
  ),
};

const vote: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={36} y={14} w={248} h={150}>
      <Face x={26} y={26} r={13} n={1} /><Words x={46} y={31} big>Which goes on my desk?</Words>
      {([['robot', 'Robot', 0.4, 0.7], ['shoe', 'Sneakers', 0.6, 0.3]] as const).map(([kind, name, early, late], n) => {
        const part = s >= 3 ? late : s >= 1 ? early : 0;
        return (
          <g key={kind} transform={`translate(14 ${48 + n * 44})`}>
            <Thing kind={kind} size={34} /><Words x={44} y={13} big>{name}</Words><Words x={220} y={13} big end>{Math.round(part * 100)}%</Words><Bar x={44} y={21} w={176} h={10} part={part} fill={n ? '#3B82F6' : '#C026D3'} />
          </g>
        );
      })}
      <Words x={234} y={141} end>{[0, 5, 14, 30, 30][s]} votes</Words>
      <In x={14} y={131} on={s >= 4}><Words x={0} y={10} fill={GREEN}>The robot it is</Words></In>
    </Sheet>
  ),
};

/* ── Keeping up ─────────────────────────────────────────────────────────── */

const follows: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={176} face={3} title="Rohan’s shop" sub="Figures and kits" />
      <Button x={204} y={20} w={100} text={s >= 2 ? 'Following' : 'Follow'} down={s === 1} fill={s >= 2 ? '#6A6188' : VIOLET} />
      <Sheet x={50} y={70} w={220} h={92}>
        <rect x="12" y="12" width="68" height="68" rx="12" fill={PALE} />
        <In x={26} y={26} on={s >= 3}><Thing kind="shoe" size={40} /></In>
        <In x={92} y={18} on={s >= 3} delay={140}><Words x={0} y={12} big>Two pairs just in</Words><Words x={0} y={30}>In your Following</Words></In>
        <In x={92} y={56} on={s >= 4}><rect width="84" height="22" rx="11" fill={GOLD} /><text x="42" y="15.5" textAnchor="middle" className="sfilm-t3" style={{ fill: INK }}>You saw it</text></In>
      </Sheet>
    </>
  ),
};

const early: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={140} text="A shop’s channel" fill={GOLD} ink={INK} />
      <Card x={16} y={50} w={132} art={<Thing kind="robot" />} title="Drop, ₹2,900" sub="For followers" on={s >= 1} />
      <Card x={156} y={50} w={148} face={1} title="You" sub="Told automatically" on={s >= 2} />
      <Button x={96} y={106} w={128} text={s >= 4 ? 'You got it' : 'Buy now'} down={s === 3} fill={s >= 4 ? GREEN : VIOLET} />
      <Pill x={50} y={148} w={220} text="Later, ₹3,400 in the Shop" on={s >= 4} />
    </>
  ),
};

const react: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={50} y={12} w={220} h={100}>
        <rect x="12" y="12" width="196" height="52" rx="10" fill={PALE} /><g transform="translate(92 19)"><Thing kind="robot" size={38} /></g>
        <Words x={14} y={86} big>Finally painted it</Words>
      </Sheet>
      {[['#E11D48', 'M0 7C-9 1-7-6-3.5-6-1.5-6 0-4 0-3 0-4 1.5-6 3.5-6 7-6 9 1 0 7Z'], ['#E08A00', 'm0-8 2.4 5.1 5.5.7-4 3.8 1 5.500L0 4.400l-4.9 2.7 1-5.5-4-3.8 5.5-.7Z'], ['#148A57', 'm-5 0 3.5 3.700L6-4']].map(([fill, d], n) => (
        <In key={fill} x={194 + n * 26} y={110} on={s >= 1 + n * 0.5} delay={n * 130}><circle r="15" fill="#FFFFFF" /><path d={d} fill={n === 2 ? 'none' : fill} stroke={n === 2 ? fill : 'none'} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></In>
      ))}
      <Card x={16} y={130} w={184} face={5} title="Which paint is it?" sub="Tara comments" on={s >= 3} />
      <Pill x={212} y={137} w={92} text="+12 more" on={s >= 4} />
    </>
  ),
};

/* ── Talking ────────────────────────────────────────────────────────────── */

const forum: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Sheet x={24} y={12} w={272} h={150}>
        <Words x={14} y={25} head>Model kit builders</Words><Words x={14} y={41}>A forum anyone can join</Words>
        {([[2, 'Which glue do you use?', '9 replies'], [4, 'Show your last build', '24 replies'], [1, 'You: my first try', 'Just now']] as const).map(([face, title, sub], n) => (
          <In key={title} x={14} y={50 + n * 32} on={s >= n + 1}><Face x={13} y={14} r={12} n={face} /><Words x={34} y={12} big>{title}</Words><Words x={34} y={26}>{sub}</Words></In>
        ))}
      </Sheet>
    </>
  ),
};

const chat: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {([['Is it still there?', 1, false], ['Yes, want a photo?', 3, true], ['Please, of the back', 1, false]] as const).map(([words, face, theirs], n) => (
        <Card key={words} x={theirs ? 118 : 16} y={12 + n * 48} w={186} face={face} title={words} on={s >= n + 1} />
      ))}
      <In x={222} y={108} on={s >= 4}><rect width="82" height="66" rx="12" fill="#FFFFFF" /><g transform="translate(18 10)"><Thing kind="robot" size={46} /></g></In>
      {list(3).map((n) => <circle key={n} cx={238 + n * 12} cy="135" r="4" fill="#FFFFFF" className={`sfilm-fade${s === 3 ? ' is-on' : ''}`} />)}
    </>
  ),
};

export const SOCIAL_FILMS = {
  stream, live, finds, product, spotted, debate, guess, tagged, compare, question, vote, follows, early, react, forum, chat,
} satisfies Record<string, Film>;
