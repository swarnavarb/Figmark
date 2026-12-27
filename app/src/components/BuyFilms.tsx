import { ExampleFace as Face } from './ExampleFace';
import { Bar, Button, Card, GOLD, GREEN, INK, In, Move, PALE, Pill, Sheet, Stars, Thing, Tick, VIOLET, Words, list, type Film } from './FilmKit';

/** The films on the buying tour. In them "You" are the buyer, with face 1. See FilmKit. */

const RED = '#E11D48';

/* ── Finding something ──────────────────────────────────────────────────── */

const find: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={24} y={12} w={272} h={34}>
        <circle cx="19" cy="16" r="6" fill="none" stroke={INK} strokeWidth="2.4" /><path d="m23.5 20.5 5 5" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
        <Words x={38} y={22} big>{s >= 1 ? 'robot figure' : 'Search'}</Words>
      </Sheet>
      {([['robot', '₹3,450', 'In hand'], ['robot', '₹2,900', 'Import'], ['robot', '₹4,200', 'Pre-order']] as const).map(([kind, price, where], n) => (
        <In key={where} x={24 + n * 94} y={58} on={s >= 2} delay={n * 120}>
          <rect width="84" height="104" rx="13" fill={s >= 4 && n === 0 ? GOLD : '#FFFFFF'} className="sfilm-tint" />
          <g transform="translate(21 9)"><Thing kind={kind} size={42} /></g>
          <text x="42" y="72" textAnchor="middle" className="sfilm-t1">{price}</text><text x="42" y="90" textAnchor="middle" className="sfilm-t2">{where}</text>
        </In>
      ))}
      <g transform="translate(66 110)"><circle r="22" className={`sfilm-ring${s === 3 ? ' is-on' : ''}`} /></g>
    </>
  ),
};

const filter: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Pill x={16} y={12} w={92} text="Figures" fill={s >= 1 ? GOLD : '#FFFFFF'} ink={INK} />
      <Pill x={116} y={12} w={92} text="Cards" fill="#FFFFFF" ink={INK} />
      <Pill x={216} y={12} w={88} text="In hand" fill={s >= 2 ? GOLD : '#FFFFFF'} ink={INK} />
      <Card x={16} y={54} w={288} art={<Thing kind="robot" />} title="Robot figure" sub="In hand, ₹3,450" />
      <Card x={16} y={s >= 1 ? 104 : 154} w={288} art={<Thing kind="card" />} title="Card pack" sub="In hand, ₹400" on={s < 1} />
      <Card x={16} y={104} w={288} art={<Thing kind="robot" />} title="Mecha figure" sub="Import, ₹2,900" on={s === 1} />
      <Card x={16} y={104} w={288} art={<Thing kind="robot" />} title="Small robot" sub="In hand, ₹900" on={s >= 2} />
      <Pill x={60} y={154} w={200} text="Only what you want" on={s >= 3} />
    </>
  ),
};

const saved: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Sheet x={24} y={14} w={128} h={144}>
        <g transform="translate(34 14)"><Thing kind="shoe" size={60} /></g>
        <Words x={14} y={98} big>Sneakers</Words>
        <Words x={14} y={124} head fill={s >= 3 ? GREEN : INK}>{s >= 3 ? '₹3,900' : '₹4,500'}</Words>
        <circle cx="110" cy="18" r="14" fill={PALE} />
        <path transform="translate(110 18)" d="M0 7C-9 1-7-6-3.5-6-1.5-6 0-4 0-3 0-4 1.5-6 3.5-6 7-6 9 1 0 7Z" fill={s >= 1 ? RED : '#A79FC4'} className="sfilm-tint" />
      </Sheet>
      <g transform="translate(134 32)"><circle r="22" className={`sfilm-ring${s === 1 ? ' is-on' : ''}`} /></g>
      <Pill x={168} y={18} w={136} text="Saved" on={s >= 2} />
      <Card x={168} y={62} w={136} title="Price drop" sub="Now ₹3,900" on={s >= 3} end={<Tick x={0} y={0} />} />
      <Pill x={168} y={122} w={136} text="Told automatically" fill={GOLD} ink={INK} on={s >= 4} />
    </>
  ),
};

const restock: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={24} y={16} w={272} art={<Thing kind="box" />} title="Model kit" sub={s >= 3 ? 'Back in stock' : 'Sold out'} end={s >= 3 ? <Tick x={0} y={0} /> : undefined} />
      <Button x={85} y={76} w={150} text={s >= 2 ? 'We’ll tell you' : 'Tell me when it’s back'} down={s === 1} fill={s >= 2 ? '#6A6188' : VIOLET} />
      <Card x={60} y={122} w={200} face={1} title="It’s back in stock" sub="Sent to you automatically" on={s >= 4} />
    </>
  ),
};

const haggle: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={208} face={1} title="Would you take ₹3,000?" sub="You, on a ₹3,450 robot" on={s >= 1} />
      <Card x={124} y={68} w={180} face={3} title="Yes, that works" sub="The seller" on={s >= 2} />
      <Pill x={60} y={128} w={200} text="Buy it here at ₹3,000" fill={GREEN} on={s >= 3} />
    </>
  ),
};

/* ── Searching with a photo ─────────────────────────────────────────────── */

const snap: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <rect x="20" y="14" width="112" height="148" rx="18" fill="#150F2E" /><rect x="28" y="24" width="96" height="104" rx="8" fill="#F3E4C8" />
      <g transform="translate(48 46)"><Thing kind="robot" size={56} /></g>
      <circle cx="76" cy="145" r="11" fill="#FFFFFF" /><g transform="translate(76 145)"><circle r="22" className={`sfilm-ring${s === 1 ? ' is-on' : ''}`} /></g>
      <Move x={28} y={s >= 2 ? 122 : 26} on={s === 2 || s === 1}><rect width="96" height="4" rx="2" fill="#0C8F80" /></Move>
      <Pill x={146} y={14} w={158} text="2 shops sell it" fill={GOLD} ink={INK} on={s >= 3} />
      <Card x={146} y={52} w={158} face={3} title="Rohan’s shop" sub="₹3,450, in hand" on={s >= 3} />
      <Card x={146} y={102} w={158} face={5} title="Kit Corner" sub="₹2,900, import" on={s >= 4} />
    </>
  ),
};

const pickone: Film = {
  steps: 4,
  draw: (s) => {
    const at = s >= 4 ? 1 : 0;
    return (
      <>
        <rect x="16" y="14" width="150" height="148" rx="14" fill="#F3E4C8" /><path d="M16 88h150M16 150h150" stroke="#C99B62" strokeWidth="6" />
        {([['robot', 34, 38], ['shoe', 102, 38], ['card', 34, 100], ['box', 102, 100]] as const).map(([kind, x, y]) => (
          <g key={kind} transform={`translate(${x} ${y})`}><Thing kind={kind} size={44} /></g>
        ))}
        <Move x={at ? 97 : 29} y={33} on={s >= 2}><rect width="54" height="54" rx="10" fill="none" stroke={VIOLET} strokeWidth="4" /></Move>
        {[[78, 38], [146, 38], [78, 100], [146, 100]].map(([x, y], n) => (
          <In key={n} x={x!} y={y!} on={s >= 1} delay={n * 110}><circle r="9" fill="#150F2E" /><text y="4" textAnchor="middle" className="sfilm-t3">{n + 1}</text></In>
        ))}
        <Card x={178} y={34} w={126} art={<Thing kind={at ? 'shoe' : 'robot'} />} title={at ? 'Sneakers' : 'Robot'} sub={at ? '3 for sale' : '2 for sale'} on={s >= 2} />
        <Pill x={178} y={92} w={126} text="Tap another one" on={s >= 3} />
      </>
    );
  },
};

const askposter: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={12} w={176} face={2} title="Dev’s new shelf" sub="A photo you like" />
      <Card x={104} y={64} w={200} face={1} title="Where did you get it?" sub="You ask in one tap" on={s >= 1} />
      <Card x={16} y={116} w={200} face={2} title="From Rohan’s shop" sub="Dev answers" on={s >= 2} />
      <In x={262} y={138} on={s >= 3}><Tick x={0} y={0} r={22} /></In>
    </>
  ),
};

/* ── Product DNA ────────────────────────────────────────────────────────── */

const dnashops: Film = {
  steps: 3,
  draw: (s) => (
    <>
      {([['Selling now', 3, 'Rohan’s shop', '₹3,450', GREEN], ['Sold it before', 5, 'Kit Corner', '4 sold', '#6A6188'], ['Could get it', 7, 'Tokyo Finds', 'Ask them', VIOLET]] as const).map(([label, face, name, sub, fill], n) => (
        <g key={label}>
          <Card x={16} y={14 + n * 50} w={162} face={face} title={name} sub={sub} on={s >= n + 1} />
          <Pill x={188} y={21 + n * 50} w={116} text={label} fill={fill} on={s >= n + 1} delay={160} />
        </g>
      ))}
    </>
  ),
};

const dnaprice: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={24} y={12} w={272} h={156}>
      <Words x={16} y={24} big>What it sells for</Words>
      <path d="M22 72h228" stroke={PALE} strokeWidth="9" strokeLinecap="round" />
      {[[22, GREEN], [130, INK], [250, '#E08A00']].map(([x, fill], n) => <In key={n} x={Number(x)} y={72} on={s >= 1} delay={n * 130}><circle r="8" fill={String(fill)} /></In>)}
      <In x={130} y={52} on={s >= 2}><text textAnchor="middle" className="sfilm-t2">Typical ₹3,300</text></In>
      <Words x={14} y={96} big>₹2,900</Words><Words x={258} y={96} big end>₹3,800</Words>
      <In x={14} y={106} on={s >= 3}><path d="M4 34 44 26 84 30 124 16 160 6" fill="none" stroke={VIOLET} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="160" cy="6" r="5" fill={VIOLET} /></In>
      <In x={186} y={112} on={s >= 4}><Words x={0} y={10}>Sold for,</Words><Words x={0} y={25}>by week</Words></In>
    </Sheet>
  ),
};

const dnaowners: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={288} face={4} title="“Joints are strong, paint is neat”" sub="Isha" on={s >= 1} />
      <In x={226} y={36} on={s >= 2}><rect width="68" height="18" rx="9" fill="#DDF5E9" /><text x="34" y="13" textAnchor="middle" className="sfilm-t3" style={{ fill: GREEN }}>Owner</text></In>
      <Sheet x={16} y={72} w={288} h={84}>
        <Words x={16} y={28} big>How wanted it is</Words><Words x={272} y={28} head end>{s >= 3 ? '82' : '0'}</Words>
        <Bar x={16} y={42} w={256} h={11} part={s >= 3 ? 0.82 : 0} fill="#EF5027" />
        <In x={16} y={58} on={s >= 4}><Words x={0} y={14}>From saves, views, sales and wants</Words></In>
      </Sheet>
    </>
  ),
};

const dnafollow: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={16} y={12} w={176} art={<Thing kind="robot" />} title="Robot figure" sub="Product DNA" />
      <Button x={204} y={18} w={100} text={s >= 2 ? 'Following' : 'Follow'} down={s === 1} fill={s >= 2 ? '#6A6188' : VIOLET} />
      <Card x={50} y={66} w={220} face={1} title="Now from ₹2,900" on={s >= 3} />
      <Card x={50} y={116} w={220} face={1} title="A new shop has it" sub="Both sent automatically" on={s >= 4} />
    </>
  ),
};

/* ── Checking the seller ────────────────────────────────────────────────── */

const trust: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={30} y={14} w={260} h={156}>
      <Face x={30} y={29} r={17} n={3} /><Words x={56} y={27} big>Rohan’s shop</Words><Words x={56} y={42}>Figures and kits</Words>
      <In x={236} y={28} on={s >= 1}><Tick x={0} y={0} r={11} fill="#1D74F5" /></In>
      {([['Trust', '94 of 100', 0.94], ['On time', '97%', 0.97], ['Repeat buyers', '38', 0.6]] as const).map(([name, value, part], n) => (
        <g key={name} transform={`translate(14 ${60 + n * 31})`}>
          <Words x={0} y={12}>{name}</Words>{s >= n + 2 && <Words x={232} y={12} big end>{value}</Words>}
          <Bar x={0} y={18} w={232} part={s >= n + 2 ? part : 0} />
        </g>
      ))}
    </Sheet>
  ),
};

const stars: Film = {
  steps: 3,
  draw: (s) => (
    <>
      {([['Meera', 1, 5, '“Packed so well”'], ['Dev', 2, 4, '“Came in 4 days”']] as const).map(([name, face, on, words], n) => (
        <In key={name} x={24} y={14 + n * 72} on={s >= n + 1}>
          <rect width="272" height="62" rx="14" fill="#FFFFFF" /><Face x={27} y={31} r={15} n={face} />
          <Words x={52} y={24} big>{words}</Words><g transform="translate(52 34)"><Stars on={s >= n + 1 ? on : 0} /></g>
          <In x={186} y={34} on={s >= 3} delay={n * 140}><rect width="74" height="20" rx="10" fill="#DDF5E9" /><text x="37" y="14.5" textAnchor="middle" className="sfilm-t3" style={{ fill: GREEN }}>Verified</text></In>
        </In>
      ))}
    </>
  ),
};

const identity: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <circle cx="160" cy="62" r="46" fill="#FFFFFF" /><Face x={160} y={62} r={42} n={3} />
      <In x={196} y={94} on={s >= 2}><circle r="19" fill="#FFFFFF" /><Tick x={0} y={0} r={16} fill="#1D74F5" /></In>
      <Pill x={70} y={122} w={180} text={s >= 2 ? 'Identity checked' : 'Checking identity'} on={s >= 1} />
      <Pill x={70} y={154} w={180} text="Look for the blue tick" fill={GOLD} ink={INK} on={s >= 3} />
    </>
  ),
};

const ask: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={190} face={1} title="Any marks on the box?" sub="You ask on the item" on={s >= 1} />
      <Card x={114} y={68} w={190} face={3} title="One, here is a photo" sub="The seller answers" on={s >= 2} />
      <Pill x={50} y={128} w={220} text="Everyone can see the answer" on={s >= 3} />
    </>
  ),
};

/* ── Paying ─────────────────────────────────────────────────────────────── */

const total: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Sheet x={50} y={12} w={220} h={112}>
        {([['Robot', '₹3,450'], ['Shipping', '₹80']] as const).map(([name, price], n) => (
          <In key={name} x={16} y={12 + n * 26} on={s >= 1} delay={n * 150}><Words x={0} y={14}>{name}</Words><Words x={188} y={14} big end>{price}</Words></In>
        ))}
        <path d="M16 68h188" stroke={PALE} strokeWidth="2" />
        <In x={16} y={74} on={s >= 2}><Words x={0} y={20} head>Total</Words><Words x={188} y={20} head end>₹3,530</Words></In>
      </Sheet>
      <Pill x={50} y={140} w={220} text="Nothing is paid yet" fill={GOLD} ink={INK} on={s >= 3} />
    </>
  ),
};

const hold: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <text x="160" y="58" textAnchor="middle" className="sfilm-clock">{['8:00', '8:00', '6:30', '5:10', '5:10'][s]}</text>
      <Bar x={60} y={72} w={200} part={[1, 1, 0.81, 0.65, 0.65][s]!} fill={GOLD} />
      <Card x={60} y={94} w={200} art={<Thing kind="robot" />} title="Kept for you" sub="Nobody else can take it" on={s >= 1} />
      <Pill x={60} y={148} w={200} text={s >= 4 ? 'Paid in time' : 'You pay in your own app'} fill={s >= 4 ? GREEN : '#150F2E'} on={s >= 2} />
    </>
  ),
};

const ipaid: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <In x={24} y={16} on={s >= 1}>
        <rect width="78" height="116" rx="11" fill="#FFFFFF" /><Tick x={39} y={34} r={14} /><text x="39" y="70" textAnchor="middle" className="sfilm-t1">₹3,530</text>
        <rect x="16" y="82" width="46" height="6" rx="3" fill={PALE} /><rect x="22" y="94" width="34" height="6" rx="3" fill={PALE} />
      </In>
      <Card x={118} y={16} w={186} face={1} title="I have sent it" sub="With your screenshot" on={s >= 2} />
      <Card x={118} y={70} w={186} face={3} title="Got it, thank you" sub="The seller confirms" on={s >= 3} />
      <Pill x={118} y={126} w={186} text="Your order is on" fill={GREEN} on={s >= 4} />
    </>
  ),
};

const cover: Film = {
  steps: 5,
  draw: (s) => (
    <>
      <path d="M50 76h220" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <circle cx="46" cy="76" r="27" fill="#FFFFFF" /><Face x={46} y={76} r={24} n={1} />
      <rect x="131" y="47" width="58" height="58" rx="18" fill="#FFFFFF" /><path d="m160 57-14 5.500v11c0 9 6 15.5 14 17.5 8-2 14-8.5 14-17.500v-11Z" fill={s >= 2 && s < 5 ? GREEN : VIOLET} className="sfilm-tint" /><path d="m154 74 4.5 4.5 8-8.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="274" cy="76" r="27" fill="#FFFFFF" /><Face x={274} y={76} r={24} n={3} />
      {([[46, 'You'], [160, 'Figmark'], [274, 'Seller']] as const).map(([x, name]) => <text key={name} x={x} y="121" textAnchor="middle" className="sfilm-t1 sfilm-white">{name}</text>)}
      <Move x={s >= 5 ? 274 : s >= 1 ? 160 : 46} y={36} on={s >= 1}><circle r="13" fill={GOLD} /><text y="4.5" textAnchor="middle" className="sfilm-t1">₹</text></Move>
      <Move x={s >= 4 ? 34 : 262} y={86} on={s === 3 || s === 4}><Thing kind="box" size={28} /></Move>
      <Pill x={58} y={129} w={204} text={['You pay', 'You pay', 'Figmark holds it', 'The seller sends it', 'You have the item', 'The seller is paid'][s]!} on={s >= 1} />
      <Pill x={64} y={160} w={192} text="Buyer Protection, upcoming" fill={GOLD} ink={INK} />
    </>
  ),
};

/* ── Following the order ────────────────────────────────────────────────── */

const follow: Film = {
  steps: 5,
  draw: (s) => {
    const at = Math.max(0, Math.min(3, s - 1));
    const stops = ['Tokyo', 'Flying', 'Customs', 'India'];
    return (
      <>
        <path d="M40 48h240" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" opacity="0.4" />
        <path d="M40 48h240" stroke={GOLD} strokeWidth="5" strokeLinecap="round" className="sfilm-bar" style={{ transform: `scaleX(${at / 3})`, opacity: at ? 1 : 0 }} />
        {stops.map((name, n) => <g key={name} transform={`translate(${40 + n * 80} 48)`}><circle r="8" fill={n <= at ? GOLD : '#FFFFFF'} /><text y="30" textAnchor="middle" className="sfilm-t1 sfilm-white">{name}</text></g>)}
        <Move x={40 + at * 80} y={46}><g transform="translate(-18 -18)"><Thing kind="robot" size={36} /></g></Move>
        <Card x={50} y={96} w={220} face={1} title={`Your robot: ${stops[at]}`} sub="Sent to you automatically" on={s >= 1} />
        <Pill x={70} y={150} w={180} text="Next, to your door" fill={GREEN} on={s >= 5} />
      </>
    );
  },
};

const family: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={16} y={14} w={180} face={1} title="Your parcel" sub="Out for delivery" />
      <Button x={208} y={20} w={96} text={s >= 2 ? 'Shared' : 'Share'} down={s === 1} fill={s >= 2 ? GREEN : VIOLET} />
      <Card x={96} y={74} w={208} face={4} title="Mum can follow it too" sub="From the link, no account" on={s >= 2} />
      <Pill x={70} y={134} w={180} text="Someone will be home" on={s >= 3} />
    </>
  ),
};

const book: Film = {
  steps: 4,
  draw: (s) => {
    const booked = [12, 13, 17, 20, 20][s]!;
    return (
      <>
        <Sheet x={24} y={14} w={272} h={112}>
          <g transform="translate(14 13)"><Thing kind="robot" size={36} /></g>
          <Words x={60} y={28} big>Mecha figure, pre-order</Words><Words x={60} y={44}>{booked} of 20 booked</Words>
          <Bar x={14} y={62} w={244} h={11} part={booked / 20} fill={booked === 20 ? GREEN : '#EF5027'} />
          <In x={14} y={82} on={s >= 1}><Face x={10} y={10} r={10} n={1} /><Words x={28} y={14} big>Your spot is in</Words></In>
        </Sheet>
        <Pill x={40} y={142} w={240} text="Full, so the seller orders it" on={s >= 4} />
      </>
    );
  },
};

const received: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Move x={s >= 1 ? 137 : 8} y={14}><Thing kind="box" size={46} /></Move>
      <Button x={85} y={74} w={150} text={s >= 3 ? 'Received' : 'I received it'} down={s === 2} fill={s >= 3 ? GREEN : VIOLET} />
      <In x={60} y={120} on={s >= 4}><rect width="200" height="48" rx="14" fill="#FFFFFF" /><Words x={16} y={20} big>Rate the seller</Words><g transform="translate(16 27)"><Stars on={s >= 4 ? 5 : 0} /></g></In>
    </>
  ),
};

/* ── When something goes wrong ──────────────────────────────────────────── */

const both: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={14} y={14} w={136} face={1} title="You" sub="Your photos" on={s >= 1} />
      <Card x={170} y={14} w={136} face={3} title="The seller" sub="Packing photo" on={s >= 2} />
      <path d="M82 66 142 88M238 66 178 88" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <circle cx="160" cy="98" r="23" fill={GOLD} /><Face x={160} y={98} r={20} n={4} />
      <Pill x={55} y={130} w={210} text={s >= 4 ? 'Decided on the proof' : 'Community manager'} fill={s >= 4 ? GREEN : '#150F2E'} on={s >= 3} />
    </>
  ),
};

const moneyback: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={30} y={16} w={260} h={152}>
      <Words x={16} y={26} head>Your refund</Words><Words x={244} y={26} head end>₹1,200</Words>
      {['Seller cancelled the order', 'Seller sent it, ref 882031', 'You say it came'].map((name, n) => (
        <In key={name} x={16} y={44 + n * 30} on={s >= n + 1}><Tick x={9} y={10} r={9} /><Words x={28} y={14} big>{name}</Words></In>
      ))}
      <In x={16} y={132} on={s >= 4}><Words x={0} y={10} fill={GREEN}>All in your Wallet, start to end</Words></In>
    </Sheet>
  ),
};

const watched: Film = {
  steps: 4,
  draw: (s) => (
    <>
      {['Buyer 1', 'Buyer 2', 'Buyer 3'].map((name, n) => (
        <Card key={name} x={16} y={12 + n * 50} w={138} face={[1, 2, 5][n]} title={name} sub="Shop says no" on={s >= n + 1} />
      ))}
      <In x={234} y={82} on={s >= 4}>
        <g transform="translate(-66 -56)">
          <Sheet x={0} y={0} w={132} h={112}>
            <path d="M66 14 88 52H44Z" fill={GOLD} stroke={GOLD} strokeWidth="6" strokeLinejoin="round" /><path d="M66 26v13M66 45.500v.5" stroke={INK} strokeWidth="4" strokeLinecap="round" />
            <text x="66" y="80" textAnchor="middle" className="sfilm-t1">Shop is warned</text><text x="66" y="97" textAnchor="middle" className="sfilm-t2">Automatically</text>
          </Sheet>
        </g>
      </In>
    </>
  ),
};

const block: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <Card x={30} y={14} w={260} face={6} title={s >= 3 ? 'Message blocked' : '“Pay me outside the app”'} sub={s >= 3 ? 'Our team will look at it' : 'A message you don’t want'} />
      <Button x={30} y={74} w={124} text={s >= 2 ? 'Blocked' : 'Block'} down={s === 1} fill={RED} />
      <Button x={166} y={74} w={124} text={s >= 2 ? 'Reported' : 'Report'} fill="#150F2E" />
      <Pill x={50} y={128} w={220} text="They can’t message you now" fill={GREEN} on={s >= 3} />
    </>
  ),
};

/* ── More for buyers ────────────────────────────────────────────────────── */

const credit: Film = {
  steps: 3,
  draw: (s) => (
    <Sheet x={50} y={16} w={220} h={150}>
      <Words x={16} y={28} big>Store credit</Words><Words x={204} y={28} big end fill={GREEN}>₹150</Words>
      <path d="M16 42h188" stroke={PALE} strokeWidth="2" />
      <Words x={16} y={66}>Card pack</Words><Words x={204} y={66} big end>₹400</Words>
      <In x={16} y={76} on={s >= 1}><Words x={0} y={14}>Credit, automatically</Words><Words x={188} y={14} big end fill={GREEN}>−₹150</Words></In>
      <In x={16} y={102} on={s >= 2}><Words x={0} y={24} head>You pay</Words><Words x={188} y={24} head end>₹250</Words></In>
    </Sheet>
  ),
};

const shelf: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Pill x={16} y={10} w={150} text="Your collection" fill={GOLD} ink={INK} />
      <path d="M20 104h280M20 166h280" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" opacity="0.55" />
      {(['robot', 'shoe', 'card', 'box', 'robot', 'card'] as const).map((kind, n) => (
        <In key={n} x={42 + (n % 3) * 92} y={n < 3 ? 50 : 114} on={s >= 1 + Math.floor(n / 2)} delay={(n % 2) * 160}><Thing kind={kind} size={48} /></In>
      ))}
      <Pill x={178} y={10} w={126} text="6 pieces" on={s >= 4} />
    </>
  ),
};

const quest: Film = {
  steps: 4,
  draw: (s) => (
    <Sheet x={30} y={14} w={260} h={152}>
      <Words x={16} y={27} head>Today’s quests</Words>
      {['Save an item', 'Write a review', 'Check in'].map((name, n) => (
        <g key={name} transform={`translate(16 ${40 + n * 27})`}>
          <circle cx="10" cy="11" r="9" fill={PALE} /><In x={10} y={11} on={s >= n + 1}><Tick x={0} y={0} r={9} /></In>
          <Words x={28} y={15} big>{name}</Words>
        </g>
      ))}
      <Bar x={16} y={126} w={160} h={10} part={[0.2, 0.45, 0.7, 0.9, 1][s]!} fill={VIOLET} />
      <Words x={244} y={135} big end fill={s >= 4 ? GREEN : INK}>{s >= 4 ? 'Level up' : 'XP'}</Words>
    </Sheet>
  ),
};

const loot: Film = {
  steps: 3,
  draw: (s) => (
    <>
      <rect x="95" y="14" width="130" height="112" rx="18" fill={s >= 2 ? '#FFFFFF' : '#150F2E'} className="sfilm-tint" />
      {s < 2 && <text x="160" y="82" textAnchor="middle" className="sfilm-clock">?</text>}
      <In x={129} y={26} on={s >= 2}><Thing kind="robot" size={62} /></In>
      <In x={160} y={112} on={s >= 2}><text textAnchor="middle" className="sfilm-t1">Robot, ₹2,900</text></In>
      {s < 3 ? <Button x={95} y={138} w={130} text={s >= 2 ? 'Revealed' : 'Reveal now'} down={s === 1} fill={s >= 2 ? GREEN : VIOLET} /> : <Pill x={95} y={139} w={130} text="+ a few XP" fill={GOLD} ink={INK} />}
      {list(2).map((n) => <In key={n} x={n ? 262 : 58} y={60} on={s >= 2} delay={n * 120}><path d="m0-14 3.5 10.500L14 0 3.5 3.5 0 14l-3.5-10.500L-14 0l10.5-3.500Z" fill={GOLD} /></In>)}
    </>
  ),
};

/** Asking for something, and a shop that can bring it in. */
export const hunt: Film = {
  steps: 4,
  draw: (s) => (
    <>
      <Card x={18} y={14} w={228} face={1} title="Looking for this kit" sub="You, up to ₹5,000" on={s >= 1} />
      <Card x={18} y={64} w={228} face={7} title="Me too!" sub="2 people want it" on={s >= 2} />
      <In x={82} y={118} on={s >= 3}>
        <rect width="220" height="46" rx="14" fill={GOLD} /><g transform="translate(10 10)"><Thing kind="box" /></g><Words x={45} y={20} big>I can get this!</Words><Words x={45} y={35} fill="#5A4410">A shop, for ₹4,600</Words>
      </In>
      <In x={284} y={118} on={s >= 4}><Tick x={6} y={0} r={13} /></In>
    </>
  ),
};

export const BUY_FILMS = {
  snap, pickone, askposter, dnashops, dnaprice, dnaowners, dnafollow,
  find, filter, saved, restock, haggle, trust, stars, identity, ask, total, hold, ipaid, cover,
  follow, family, book, received, both, moneyback, watched, block, credit, shelf, quest, loot, hunt,
} satisfies Record<string, Film>;
