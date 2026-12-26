import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { ProBadge } from '../components/ProBadge';
import { SellLot } from '../components/SellLot';
import { FILMS, type FilmId } from '../components/SellFilms';
import { UPCOMING } from '../components/Trust';
import { useReducedMotion } from '../motion';
import { useSession } from '../session';
import '../styles/SellBenefits.css';

/**
 * Sell, opened by a guest: what selling here gets them, each thing shown
 * happening in a little film. Signing up is a button, not the page.
 *
 * The address is kept (/shop or /sell), so signing in lands them in the shop
 * they came to open.
 *
 * Every line says something the app does today, except Buyer Protection: it
 * is priced but cannot be paid into yet (see OrderPage), so wherever it is
 * named it says so. When it opens, drop UPCOMING from it here.
 */

interface Feature { film: FilmId; title: string; text: string }
interface Chapter { id: string; short: string; title: string; sky: string; note?: string; features: Feature[] }
/** One part of a main feature, and the film (or the stretch of one, in steps) that shows it. */
interface Point { name: string; text: string; film: FilmId; part?: [from: number, to: number]; pro?: boolean }
/** One of the main features, at more length: what it is, then each part of it. */
interface Spotlight { id: string; short: string; title: string; text: string; sky: string; pro?: boolean; points: Point[] }

/** What Figmark is to a seller: the answer to why, one demo each. */
const ROLES: { icon: IconName; film: FilmId; sky: string; name: string; text: string }[] = [
  { icon: 'layers', film: 'journey', sky: '#3F1D8F', name: 'A tool to run the business', text: 'Stock, orders, shipments, costs and payments, all organised.' },
  { icon: 'users', film: 'channel', sky: '#B23A12', name: 'A social marketplace', text: 'Collectors find you, follow you, talk to you and buy.' },
  { icon: 'megaphone', film: 'market', sky: '#0B6E63', name: 'A marketing tool', text: 'Share pictures, rewards and offers that bring people in.' },
  { icon: 'bolt', film: 'coach', sky: '#8A1C4E', name: 'An assistant', text: 'It looks at your shop and tells you what to do next.' },
  { icon: 'wallet', film: 'direct', sky: '#1D45D1', name: 'A direct way to get paid', text: 'Buyers pay straight to your own UPI or bank account.' },
];

const SPOTLIGHTS: Spotlight[] = [
  {
    id: 'paid', short: 'Payments', sky: '#1D45D1', title: 'Two ways to get paid',
    text: 'Today, buyers pay you directly. Soon they will also be able to choose Buyer Protection, where Figmark holds the payment until the item arrives.',
    points: [
      { film: 'direct', name: 'Direct payment', text: 'The buyer pays your own UPI or bank account. The money is yours straight away, with no payout to wait for.' },
      { film: 'protect', name: `Buyer Protection ${UPCOMING}`, text: 'Figmark will hold the payment until the buyer has the item, then release it to you. It helps new buyers feel safe with a shop they don’t know yet.' },
      { film: 'advance', name: 'Every rupee on the order', text: 'Advances, balances, proof of payment and refunds all sit on the order, so neither of you has to search old chats.' },
    ],
  },
  {
    id: 'drops', short: 'Live drops', sky: '#8A1C4E', title: 'Launch it at one price, list it at a higher one', pro: true,
    text: 'Drop anything you sell to your followers at a special price for a set time. When the time is up, Figmark lists it in the Shop at the higher price for you.',
    points: [
      { film: 'drop', name: 'You set both prices', text: 'Choose the drop price, the price after it, and how many minutes the drop price lasts.' },
      { film: 'queue', name: 'Line up to 30 items', text: 'They go live one after another, on your timing. Schedule the sale once and get on with your day.' },
      { film: 'drop', part: [0, 4], name: 'Followers get there first', text: 'Every follower is told when the drop opens. While the drop price lasts, the item shows only in your channel and not in the Shop, which is a real reason to follow you.' },
      { film: 'drop', part: [4, 6], name: 'The price goes up by itself', text: 'Whatever is left becomes a normal public listing at the higher price. You don’t have to relist or edit anything.' },
    ],
  },
  {
    id: 'social', short: 'Social', sky: '#B23A12', title: 'Keep your customers coming back on Social',
    text: 'Figmark has its own social side, full of collectors. Your shop gets a channel there, so buyers can follow you, talk to you and hear about what is new.',
    points: [
      { film: 'channel', name: 'Post in your channel', text: 'Share new arrivals, unboxings and before-and-after photos. Followers react, comment and open the item from the post.' },
      { film: 'poll', name: 'Ask what to stock next', text: 'Run a poll. When you list the winner, the people who voted for it get the first 24 hours to buy it.' },
      { film: 'contest', name: 'Run a competition', text: 'Hold a photo contest, a guess-the-price game or a debate. Prizes are store credit, so winners come back to spend it with you.' },
      { film: 'talk', name: 'Talk to buyers', text: 'Answer questions on a listing, chat in private messages and join the forums for your hobby.' },
    ],
  },
  {
    id: 'marketing', short: 'Marketing', sky: '#0B6E63', title: 'Marketing, with most of the work done',
    text: 'You don’t need a designer or an ad budget. Figmark makes the pictures, gives other people a reason to share your items, and shows you what is working.',
    points: [
      { film: 'share', name: 'Pictures ready to post', text: 'Share any item or your whole shop as a finished picture with your link, for WhatsApp, Instagram and your groups.' },
      { film: 'affiliate', name: 'Buyers who bring buyers', text: 'Pay a commission only when somebody’s link makes a sale, or give store credit for each new person they bring.' },
      { film: 'bump', name: 'More eyes on Figmark', text: 'Your items show up in the Shop, in search and in photo search. Earn bump points and use them to put an item back at the top.' },
      { film: 'coach', name: 'A coach that plans it', text: 'It tells you what to post, where to share it and the best time to do it, based on your own shop.' },
      { film: 'insights', pro: true, name: 'See what worked', text: 'Insights shows whether visitors came from the feed, search or shared links, so you can do more of it.' },
    ],
  },
];

const CHAPTERS: Chapter[] = [
  {
    id: 'money', short: 'Payments', title: 'Always know who has paid', sky: '#1D45D1',
    features: [
      { film: 'proof', title: 'Proof with the payment', text: 'Buyers add a reference and a screenshot when they pay you directly. Check your own bank app, then confirm in one tap. The buyer is told straight away.' },
      { film: 'advance', title: 'Advances and balances', text: 'Take part of the price now and the rest later, which suits pre-orders and expensive pieces. Each order adds up what has come in and shows what is left.' },
      { film: 'remind', title: 'One-tap reminders', text: 'See who still owes you and send a polite reminder. You don’t have to write an awkward message or remember who you have already asked.' },
      { film: 'free', title: 'Free to list', text: 'List as many items as you like for nothing. There is a small fee when something sells, and you see it while you are listing.' },
      { film: 'refund', title: 'Refunds in one list', text: 'Everything you need to pay back is in one place, with where to send it. Add the reference, and the buyer says when it has reached them.' },
    ],
  },
  {
    id: 'list', short: 'Listing', title: 'Put items up in minutes', sky: '#0C8F80',
    features: [
      { film: 'scan', title: 'One photo, many items', text: 'Photograph the whole shelf. Figmark picks out each item, and you give each its own name and price. Sold ones are crossed off the photo.' },
      { film: 'quick', title: 'Quick fills', text: 'Save the details you type every time, like category, shipping and delivery days. Next time, one tap fills the form and you only add what is different.' },
      { film: 'bulk', title: 'Bulk listing', text: 'Got a spreadsheet? Paste it or upload the file, and each row becomes a draft. Add photos and publish when you are ready.' },
      { film: 'preorder', title: 'Pre-orders', text: 'Let buyers book first, and order from your supplier once enough of them have. You choose how many you need and when booking closes, so you never guess.' },
      { film: 'offers', title: 'Twelve kinds of offer', text: 'Bundles, wholesale prices, early-bird prices, buy two get one, free shipping and more. The discount is worked out for the buyer at checkout.' },
    ],
  },
  {
    id: 'deliver', short: 'Shipping', title: 'Bring it in and send it out', sky: '#3F1D8F',
    features: [
      { film: 'track', title: 'Live tracking for buyers', text: 'Buyers follow each step from your supplier to their door, and can share the tracking page with someone at home. They don’t need to message you to ask.' },
      { film: 'costs', title: 'What each item really cost', text: 'Enter the freight, customs and packing for a lot. Figmark splits them across the items in it, so you can see the true cost and profit of each one.' },
      { film: 'forwarder', title: 'Freight forwarders', text: 'Compare forwarders by rating, days and price per kg, and book space with them here. Their updates stay with your shipment.' },
    ],
  },
  {
    id: 'buyers', short: 'Finding buyers', title: 'Find people who want it', sky: '#B0286A',
    features: [
      { film: 'share', title: 'Ready-made share pictures', text: 'Tap Share on an item and get a picture with its photo and price, plus a link. Send both to a chat or save the picture for your story.' },
      { film: 'wanted', title: 'Wanted posts', text: 'See what collectors are looking for and how much they will pay. Others can say “me too”, so you know the demand before you spend on stock.' },
      { film: 'affiliate', title: 'Others sell for you', text: 'Set a commission on an item. People share it with their own link and earn only when it sells. You can give their buyers a discount as well.' },
      { film: 'spread', title: 'Spread the word', text: 'Reward buyers with store credit for each new person who joins through their link. They spend it in your shop, so it brings them back too.' },
      { film: 'bump', title: 'Bump to the top', text: 'Complete shop quests, like posting and earning good reviews, to collect bump points. Each one puts an item back at the top of the feed.' },
      { film: 'poll', title: 'Polls', text: 'Ask buyers to choose between items, colours or photos. You can give a little store credit to everyone who picked the winner.' },
      { film: 'contest', title: 'Photo competitions', text: 'Buyers post photos of their collections and people vote for the best. You get fresh pictures of your items and a lot of people talking about your shop.' },
    ],
  },
  {
    id: 'trust', short: 'Trust', title: 'Be the seller people trust', sky: '#2A55C9',
    features: [
      { film: 'tick', title: 'A blue tick', text: 'Verify your email, WhatsApp and Aadhaar once, and the tick shows beside your name. New buyers can see that you are a real person.' },
      { film: 'reviews', title: 'Reviews from real orders', text: 'Reviews from finished orders carry a Verified mark, so buyers know they are real. Your on-time record is there for them to see too.' },
      { film: 'dispute', title: 'A fair hearing', text: 'If something goes wrong, answer with your own photos and proof. If you and the buyer can’t agree, Figmark looks at both sides and decides.' },
    ],
  },
  {
    id: 'run', short: 'Running the shop', title: 'Run it your way', sky: '#A8431C',
    features: [
      { film: 'coach', title: 'A shop coach', text: 'It looks at your shop and tells you what to do next to sell more. Every 20 followers opens it for 15 days, and 100 opens it for good.' },
      { film: 'crew', title: 'Bring your crew', text: 'Add people to help with listings, shipments or posts, and choose exactly what each of them can see and do.' },
      { film: 'pause', title: 'Take a break', text: 'Pause for up to 3 days and your shop reopens by itself, or close it until you are back. Nobody can order while you are away.' },
    ],
  },
  {
    id: 'pro', short: 'Pro', title: 'Go further with Pro', sky: '#5B1A8C',
    note: 'Optional tools for bigger shops, live drops included. You pay once for 3, 6 or 12 months, and it does not renew by itself.',
    features: [
      { film: 'loyalty', title: 'Loyalty cards', text: 'Buyers collect stamps as their orders arrive and win rewards you choose, like cashback, a free item or money off. The stamps are added for you.' },
      { film: 'insights', title: 'Insights', text: 'See your real profit, what is trending, who saved your items and who stopped before paying. Find your best time to post and what to buy next.' },
      { film: 'calculator', title: 'Profit calculator', text: 'Type what you paid. Shipping, customs and packing are added using your own rates, and you see a good selling price and what you would make.' },
      { film: 'signals', title: 'Message the right buyers', text: 'See who saved or asked for an item. When it arrives, write to just those people and leave everyone else alone.' },
    ],
  },
];

/** The opening picture is short, each step long enough to read, and the ending longest. */
const OPEN_MS = 500;
const STEP_MS = 1300;
const END_MS = 3200;

/**
 * One film. It plays round and round while it is on screen, and rests when it
 * is not. Under reduced motion it stands still on its last picture until
 * somebody presses play.
 */
function FeatureFilm({ film: id, title, sky, part, onEnd }: {
  film: FilmId; title: string; sky: string;
  /** Only this stretch of the film, for a screen that several points share. */
  part?: [from: number, to: number];
  /** Called when it has played through, instead of starting over. */
  onEnd?: () => void;
}) {
  const film = FILMS[id];
  const [from, to] = part ?? [0, film.steps];
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(reduced ? to : from);
  const [seen, setSeen] = useState(false);
  /** What the reader chose with the button; until then, motion plays unless they ask for less. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const playing = chosen ?? !reduced;
  const running = playing && seen;

  // Another film or stretch on the same screen starts from its own beginning.
  useEffect(() => { setStep(playing ? from : to); }, [id, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (chosen === null && reduced) setStep(to);
  }, [reduced, chosen, to]);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const watch = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1]!.isIntersecting), { threshold: 0.4 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const wait = step === from ? OPEN_MS : step >= to ? END_MS : STEP_MS;
  useEffect(() => {
    if (!running) return;
    const next = window.setTimeout(() => {
      if (step < to) setStep(step + 1);
      else if (onEnd) onEnd();
      else setStep(from);
    }, wait);
    return () => window.clearTimeout(next);
  }, [running, step, wait, from, to, onEnd]);

  const toggle = useCallback(() => setChosen(!playing), [playing]);

  return (
    <div ref={box} className="sfilm" style={{ backgroundColor: sky }} data-step={step}>
      <svg key={id} viewBox="0 0 320 190" className="sfilm__svg" aria-hidden="true">{film.draw(step)}</svg>
      <span className="sfilm__line" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.min(1, Math.max(0, (step - from) / (to - from)))})` }} />
      </span>
      <button type="button" className="sfilm__play" onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} demo: ${title}`}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5v14l11-7z" />}
        </svg>
      </button>
    </div>
  );
}

/** A block's own colour, which the stylesheet mixes into its ground. */
const tint = (sky: string) => ({ '--sky': sky }) as CSSProperties;

/**
 * Why sell here. The whole block takes the colour of the reason being shown,
 * so its demo sits straight on the ground. Reasons play one after another
 * until somebody picks one.
 */
function Why({ join, login }: { join: () => void; login: () => void }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const next = useCallback(() => setAt((now) => (now + 1) % ROLES.length), []);
  const role = ROLES[at]!;
  return (
    <section className="sellb__hero" style={{ backgroundColor: role.sky }}>
      <div className="sellb__pitch">
        <h1>{['Why', 'sell', 'on', 'Figmark?'].map((word, n) => <span key={word} style={{ animationDelay: `${n * 70}ms` }}>{word} </span>)}</h1>
        <p>
          Because it does the work around the selling. Figmark is <b>a tool</b> that keeps your business organised, from stock and orders to shipments and payments.
          It is <b>a social marketplace</b> where collectors find you, follow you and buy. It is <b>a marketing tool</b> that helps you bring more people in, and <b>an assistant</b> that
          tells you what to do next. And buyers can <b>pay you directly</b>, to your own UPI or bank account.
        </p>
        <div className="sellb__acts">
          <button type="button" className="btn btn--lg" onClick={join}>Start selling</button>
          <button type="button" className="btn btn--lg btn--ghost" onClick={login}>Log in</button>
        </div>
      </div>
      <FeatureFilm film={role.film} title={role.name} sky={role.sky} onEnd={picked ? undefined : next} />
      <ul className="sellb__roles">
        {ROLES.map(({ icon, name, text }, n) => (
          <li key={name}>
            <button type="button" className="sellb__role" aria-pressed={n === at} onClick={() => { setAt(n); setPicked(true); }}>
              <Icon name={icon} size={24} /><b>{name}</b><span>{text}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A main feature. Its screen stays put while its points scroll past, and
 * shows whichever point is being read; pressing a point shows it at once.
 */
function Spot({ id, title, text, sky, pro, points }: Spotlight) {
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!list.current || typeof IntersectionObserver === 'undefined') return;
    const items = Array.from(list.current.children);
    // A line across the screen: on a phone it has to be below the resting film.
    const line = window.matchMedia('(min-width: 720px)').matches ? 42 : 64;
    const watch = new IntersectionObserver((entries) => {
      const on = entries.find((entry) => entry.isIntersecting);
      if (on) setAt(items.indexOf(on.target));
    }, { rootMargin: `-${line}% 0px -${100 - line}%` });
    items.forEach((item) => watch.observe(item));
    return () => watch.disconnect();
  }, []);

  const point = points[at]!;
  return (
    <section id={`sell-${id}`} tabIndex={-1} className="sellb__spot" style={tint(sky)} aria-labelledby={`sell-${id}-title`}>
      <div className="sellb__side">
        <div className="sellb__spottext">
          {pro && <p className="sellb__pro"><ProBadge size="md" title="Part of Pro" /></p>}
          <h2 id={`sell-${id}-title`}>{title}</h2>
          <p className="sellb__lede">{text}</p>
        </div>
        <div className="sellb__screen"><FeatureFilm film={point.film} part={point.part} title={point.name} sky={sky} /></div>
      </div>
      <ul className="sellb__points" ref={list}>
        {points.map((each, n) => (
          <li key={each.name}>
            <button type="button" className="sellb__pick" aria-pressed={n === at} onClick={() => setAt(n)}>
              <b>{each.name}{each.pro && <> <ProBadge title="Part of Pro" /></>}</b><span>{each.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Lots and routes: the idea in three steps, then the thing itself to try. */
const LOT_STEPS = [
  { name: 'Make your route', text: 'List the stops your parcels pass through. Start from a ready-made route if you like, and use it again next time.' },
  { name: 'Put the orders in a lot', text: 'A lot is one shipment. Add every order that is travelling in it.' },
  { name: 'Tick each stop', text: 'When the shipment gets there, tick it once, with a photo if you like. Every order in the lot moves together.' },
];
function Lots() {
  return (
    <section id="sell-lots" tabIndex={-1} className="sellb__lots" style={tint('#3F1D8F')} aria-labelledby="sell-lots-title">
      <div className="sellb__spottext">
        <h2 id="sell-lots-title">30 orders in one shipment. One tap updates them all.</h2>
        <p className="sellb__lede">No more answering “where is my order?” thirty times. Tick a stop once and every buyer knows.</p>
      </div>
      <ol className="sellb__steps">
        {LOT_STEPS.map(({ name, text }) => <li key={name}><b>{name}</b><span>{text}</span></li>)}
      </ol>
      <SellLot />
      <p className="sellb__after">Each buyer sees only their own order. When the lot arrives, send each parcel with its courier and tracking number, and they follow it to their door.</p>
    </section>
  );
}

/** Every feature's name in two rows that slide apart as the page scrolls. Said again below, so not read out. */
const NAMES = CHAPTERS.flatMap((chapter) => chapter.features.map(({ title }) => ({ title, sky: chapter.sky })));
function Drift() {
  const half = Math.ceil(NAMES.length / 2);
  return (
    <div className="sellb__drift" aria-hidden="true">
      {[NAMES.slice(0, half), NAMES.slice(half)].map((row, n) => (
        <div key={n} className="sellb__driftrow">
          {row.map(({ title, sky }) => <span key={title} style={tint(sky)}>{title}</span>)}
        </div>
      ))}
    </div>
  );
}

/** Which part of the page is being read, for the bar at the top. */
function useReading(ids: string[]) {
  const [reading, setReading] = useState('');
  const key = ids.join();
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target.id.replace('sell-', '');
        setReading((now) => (entry.isIntersecting ? id : now === id ? '' : now));
      }
    }, { rootMargin: '-40% 0px -60%' });
    key.split(',').forEach((id) => { const el = document.getElementById(`sell-${id}`); if (el) watch.observe(el); });
    return () => watch.disconnect();
  }, [key]);
  return reading;
}

const PARTS = [...SPOTLIGHTS.flatMap(({ id, short }) => (id === 'drops' ? [{ id: 'lots', short: 'Lots and routes' }, { id, short }] : [{ id, short }])), { id: 'all', short: 'All features' }];
const PART_IDS = PARTS.map(({ id }) => id);

export function SellBenefits() {
  const { promptAuth } = useSession();
  const reduced = useReducedMotion();
  const reading = useReading(PART_IDS);
  const bar = useRef<HTMLElement>(null);
  const [group, setGroup] = useState('');
  const join = () => promptAuth('Create a free account to open your shop.', 'signup');
  const jump = (id: string) => {
    const part = document.getElementById(`sell-${id}`);
    part?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    part?.focus({ preventScroll: true });
  };

  // Keep the part being read in view on the bar, which scrolls sideways on a phone.
  useEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-current]');
    if (on && bar.current) bar.current.scrollTo({ left: on.offsetLeft - 60, behavior: reduced ? 'auto' : 'smooth' });
  }, [reading, reduced]);

  return (
    <main className="page sellb">
      <Why join={join} login={() => promptAuth('Log in to open your shop.', 'signin')} />

      <div className="sellb__bar">
        <nav ref={bar} className="sellb__jump" aria-label="Selling features">
          {PARTS.map(({ id, short }) => (
            <button key={id} type="button" aria-current={reading === id ? 'true' : undefined} onClick={() => jump(id)}>{short}</button>
          ))}
        </nav>
        <span className="sellb__read" aria-hidden="true" />
      </div>

      {SPOTLIGHTS.map((spot) => <Fragment key={spot.id}>{spot.id === 'drops' && <Lots />}<Spot {...spot} /></Fragment>)}

      <Drift />

      <section id="sell-all" tabIndex={-1} className="sellb__all" aria-labelledby="sell-all-title">
        <h2 id="sell-all-title" className="sellb__more">All the features</h2>
        <div className="sellb__filter" role="group" aria-label="Show features about">
          {[{ id: '', short: 'Everything' }, ...CHAPTERS].map(({ id, short }) => (
            <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(id)}>{short}</button>
          ))}
        </div>
        {CHAPTERS.filter((chapter) => !group || chapter.id === group).map((chapter) => (
          <section key={chapter.id} className="sellb__chapter" style={tint(chapter.sky)} aria-labelledby={`sell-${chapter.id}-title`}>
            <h3 id={`sell-${chapter.id}-title`} className="sellb__chapterhead">{chapter.title}</h3>
            {chapter.note && <p className="sellb__note">{chapter.note}</p>}
            <ul className="sellb__grid" data-over={chapter.features.length % 3}>
              {chapter.features.map(({ film, title, text }) => (
                <li key={film} className="sellb__item">
                  <FeatureFilm film={film} title={title} sky={chapter.sky} />
                  <div className="sellb__itemtext">
                    <h4>{title}</h4>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <section className="sellb__end">
        <h2>Your first listing is free. So is the next one.</h2>
        <p>Create an account, verify yourself, add your UPI ID and list an item.</p>
        <div className="sellb__acts">
          <button type="button" className="btn btn--lg" onClick={join}>Start selling</button>
          <Link to="/learn?tab=sell" className="btn btn--lg btn--ghost">Read the selling guide</Link>
        </div>
      </section>
    </main>
  );
}
