import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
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
interface Chapter { id: string; title: string; sky: string; note?: string; features: Feature[] }
/** One of the main features, at more length: what it is, then each part of it. */
interface Spotlight extends Feature { id: string; short: string; sky: string; tag?: string; numbered?: boolean; points: { name: string; text: string }[] }

const SPOTLIGHTS: Spotlight[] = [
  {
    id: 'paid', short: 'Payments', film: 'protect', sky: '#1D45D1', title: 'Two ways to get paid',
    text: 'Today, buyers pay you directly. Soon they will also be able to choose Buyer Protection, where Figmark holds the payment until the item arrives.',
    points: [
      { name: 'Direct payment', text: 'The buyer pays your own UPI or bank account. The money is yours straight away, with no payout to wait for.' },
      { name: `Buyer Protection ${UPCOMING}`, text: 'Figmark will hold the payment until the buyer has the item, then release it to you. It helps new buyers feel safe with a shop they don’t know yet.' },
      { name: 'Every rupee on the order', text: 'Advances, balances, proof of payment and refunds all sit on the order, so neither of you has to search old chats.' },
    ],
  },
  {
    id: 'lots', short: 'Lots and routes', film: 'journey', sky: '#3F1D8F', title: 'Move a whole shipment with one tap', numbered: true,
    text: 'Importing thirty orders usually means thirty people asking where theirs is. Put them in one lot, send it along a route, and Figmark keeps every buyer up to date.',
    points: [
      { name: 'Build your route', text: 'Write the steps your shipments really take, like “Tokyo warehouse”, “In transit” and “Customs”, or start from a ready-made route. Use it again for every shipment.' },
      { name: 'Open a lot', text: 'A lot is one shipment. Name it and choose its route.' },
      { name: 'Add the orders', text: 'Put in every order that is travelling together. Each buyer sees only their own order and its tracking.' },
      { name: 'Tick each step', text: 'When the shipment moves, tick the step once and add a photo if you like. Every order in the lot moves with it, and every buyer is told.' },
      { name: 'Deliver', text: 'Send each parcel with its courier and tracking number, and the buyer follows it to their door.' },
    ],
  },
  {
    id: 'drops', short: 'Live drops', film: 'drop', sky: '#8A1C4E', title: 'Launch it at one price, list it at a higher one', tag: 'Part of Pro',
    text: 'Drop anything you sell to your followers at a special price for a set time. When the time is up, Figmark lists it in the Shop at the higher price for you.',
    points: [
      { name: 'You set both prices', text: 'Choose the drop price, the price after it, and how many minutes the drop price lasts.' },
      { name: 'Line up to 30 items', text: 'They go live one after another, on your timing. Schedule the sale once and get on with your day.' },
      { name: 'Followers get there first', text: 'Every follower is told when the drop opens. While the drop price lasts, the item shows only in your channel and not in the Shop, which is a real reason to follow you.' },
      { name: 'The price goes up by itself', text: 'Whatever is left becomes a normal public listing at the higher price. You don’t have to relist or edit anything.' },
    ],
  },
  {
    id: 'social', short: 'Social', film: 'channel', sky: '#B23A12', title: 'Keep your customers coming back on Social',
    text: 'Figmark has its own social side, full of collectors. Your shop gets a channel there, so buyers can follow you, talk to you and hear about what is new.',
    points: [
      { name: 'Post in your channel', text: 'Share new arrivals, unboxings and before-and-after photos. Followers react, comment and open the item from the post.' },
      { name: 'Ask what to stock next', text: 'Run a poll. When you list the winner, the people who voted for it get the first 24 hours to buy it.' },
      { name: 'Run a competition', text: 'Hold a photo contest, a guess-the-price game or a debate. Prizes are store credit, so winners come back to spend it with you.' },
      { name: 'Talk to buyers', text: 'Answer questions on a listing, chat in private messages and join the forums for your hobby.' },
    ],
  },
  {
    id: 'marketing', short: 'Marketing', film: 'market', sky: '#0B6E63', title: 'Marketing, with most of the work done',
    text: 'You don’t need a designer or an ad budget. Figmark makes the pictures, gives other people a reason to share your items, and shows you what is working.',
    points: [
      { name: 'Pictures ready to post', text: 'Share any item or your whole shop as a finished picture with your link, for WhatsApp, Instagram and your groups.' },
      { name: 'Buyers who bring buyers', text: 'Pay a commission only when somebody’s link makes a sale, or give store credit for each new person they bring.' },
      { name: 'More eyes on Figmark', text: 'Your items show up in the Shop, in search and in photo search. Earn bump points and use them to put an item back at the top.' },
      { name: 'A coach that plans it', text: 'It tells you what to post, where to share it and the best time to do it, based on your own shop.' },
      { name: 'See what worked', text: 'Insights shows whether visitors came from the feed, search or shared links, so you can do more of it. Part of Pro.' },
    ],
  },
];

const CHAPTERS: Chapter[] = [
  {
    id: 'money', title: 'Always know who has paid', sky: '#1D45D1',
    features: [
      { film: 'proof', title: 'Proof with the payment', text: 'Buyers add a reference and a screenshot when they pay you directly. Check your own bank app, then confirm in one tap. The buyer is told straight away.' },
      { film: 'advance', title: 'Advances and balances', text: 'Take part of the price now and the rest later, which suits pre-orders and expensive pieces. Each order adds up what has come in and shows what is left.' },
      { film: 'remind', title: 'One-tap reminders', text: 'See who still owes you and send a polite reminder. You don’t have to write an awkward message or remember who you have already asked.' },
      { film: 'free', title: 'Free to list', text: 'List as many items as you like for nothing. There is a small fee when something sells, and you see it while you are listing.' },
      { film: 'refund', title: 'Refunds in one list', text: 'Everything you need to pay back is in one place, with where to send it. Add the reference, and the buyer says when it has reached them.' },
    ],
  },
  {
    id: 'list', title: 'Put items up in minutes', sky: '#0C8F80',
    features: [
      { film: 'scan', title: 'One photo, many items', text: 'Photograph the whole shelf. Figmark picks out each item, and you give each its own name and price. Sold ones are crossed off the photo.' },
      { film: 'quick', title: 'Quick fills', text: 'Save the details you type every time, like category, shipping and delivery days. Next time, one tap fills the form and you only add what is different.' },
      { film: 'bulk', title: 'Bulk listing', text: 'Got a spreadsheet? Paste it or upload the file, and each row becomes a draft. Add photos and publish when you are ready.' },
      { film: 'preorder', title: 'Pre-orders', text: 'Let buyers book first, and order from your supplier once enough of them have. You choose how many you need and when booking closes, so you never guess.' },
      { film: 'offers', title: 'Twelve kinds of offer', text: 'Bundles, wholesale prices, early-bird prices, buy two get one, free shipping and more. The discount is worked out for the buyer at checkout.' },
    ],
  },
  {
    id: 'deliver', title: 'Bring it in and send it out', sky: '#3F1D8F',
    features: [
      { film: 'track', title: 'Live tracking for buyers', text: 'Buyers follow each step from your supplier to their door, and can share the tracking page with someone at home. They don’t need to message you to ask.' },
      { film: 'costs', title: 'What each item really cost', text: 'Enter the freight, customs and packing for a lot. Figmark splits them across the items in it, so you can see the true cost and profit of each one.' },
      { film: 'forwarder', title: 'Freight forwarders', text: 'Compare forwarders by rating, days and price per kg, and book space with them here. Their updates stay with your shipment.' },
    ],
  },
  {
    id: 'buyers', title: 'Find people who want it', sky: '#B0286A',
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
    id: 'trust', title: 'Be the seller people trust', sky: '#2A55C9',
    features: [
      { film: 'tick', title: 'A blue tick', text: 'Verify your email, WhatsApp and Aadhaar once, and the tick shows beside your name. New buyers can see that you are a real person.' },
      { film: 'reviews', title: 'Reviews from real orders', text: 'Reviews from finished orders carry a Verified mark, so buyers know they are real. Your on-time record is there for them to see too.' },
      { film: 'dispute', title: 'A fair hearing', text: 'If something goes wrong, answer with your own photos and proof. If you and the buyer can’t agree, Figmark looks at both sides and decides.' },
    ],
  },
  {
    id: 'run', title: 'Run it your way', sky: '#A8431C',
    features: [
      { film: 'coach', title: 'A shop coach', text: 'It looks at your shop and tells you what to do next to sell more. Every 20 followers opens it for 15 days, and 100 opens it for good.' },
      { film: 'crew', title: 'Bring your crew', text: 'Add people to help with listings, shipments or posts, and choose exactly what each of them can see and do.' },
      { film: 'pause', title: 'Take a break', text: 'Pause for up to 3 days and your shop reopens by itself, or close it until you are back. Nobody can order while you are away.' },
    ],
  },
  {
    id: 'pro', title: 'Go further with Pro', sky: '#5B1A8C',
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
function FeatureFilm({ film: id, title, sky }: { film: FilmId; title: string; sky: string }) {
  const film = FILMS[id];
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(reduced ? film.steps : 0);
  const [seen, setSeen] = useState(false);
  /** What the reader chose with the button; until then, motion plays unless they ask for less. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const playing = chosen ?? !reduced;
  const running = playing && seen;

  useEffect(() => {
    if (chosen === null && reduced) setStep(film.steps);
  }, [reduced, chosen, film.steps]);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const watch = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1]!.isIntersecting), { threshold: 0.4 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const wait = step === 0 ? OPEN_MS : step === film.steps ? END_MS : STEP_MS;
  useEffect(() => {
    if (!running) return;
    const next = window.setTimeout(() => setStep(step === film.steps ? 0 : step + 1), wait);
    return () => window.clearTimeout(next);
  }, [running, step, wait, film.steps]);

  const toggle = useCallback(() => setChosen(!playing), [playing]);

  return (
    <div ref={box} className="sfilm" style={{ backgroundColor: sky }} data-step={step}>
      <svg viewBox="0 0 320 190" className="sfilm__svg" aria-hidden="true">{film.draw(step)}</svg>
      <span className="sfilm__line" aria-hidden="true">
        <span style={{ transform: `scaleX(${step / film.steps})` }} />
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

export function SellBenefits() {
  const { promptAuth } = useSession();
  const join = () => promptAuth('Create a free account to open your shop.', 'signup');
  const jump = (id: string) => {
    const chapter = document.getElementById(`sell-${id}`);
    chapter?.scrollIntoView({ block: 'start' });
    chapter?.focus({ preventScroll: true });
  };

  return (
    <main className="page sellb">
      <section className="sellb__hero">
        <div className="sellb__pitch">
          <h1>Sell to collectors. Get paid straight to your UPI.</h1>
          <p>Buyers can pay you directly, to your own UPI or bank account. With Buyer Protection {UPCOMING}, Figmark will hold the payment and release it to you once the item arrives.</p>
          <p>List your items, bring them in, keep every buyer updated and grow your following, all in one place.</p>
          <div className="sellb__acts">
            <button type="button" className="btn btn--lg" onClick={join}>Start selling</button>
            <button type="button" className="btn btn--lg btn--ghost" onClick={() => promptAuth('Log in to open your shop.', 'signin')}>Log in</button>
          </div>
        </div>
        <FeatureFilm film="direct" title="Buyers pay you directly" sky="#148A8F" />
      </section>

      <nav className="sellb__jump" aria-label="Selling features">
        {[...SPOTLIGHTS, { id: 'more', short: 'More features' }, { id: 'pro', short: 'Pro' }].map(({ id, short }) => (
          <button key={id} type="button" onClick={() => jump(id)}>{short}</button>
        ))}
      </nav>

      {SPOTLIGHTS.map(({ id, film, title, text, sky, tag, numbered, points }) => {
        const List = numbered ? 'ol' : 'ul';
        return (
          <section key={id} id={`sell-${id}`} tabIndex={-1} className="sellb__spot" style={tint(sky)} aria-labelledby={`sell-${id}-title`}>
            <FeatureFilm film={film} title={title} sky={sky} />
            <div className="sellb__spottext">
              {tag && <p className="sellb__tag">{tag}</p>}
              <h2 id={`sell-${id}-title`}>{title}</h2>
              <p className="sellb__lede">{text}</p>
            </div>
            <List className={`sellb__points${numbered ? ' sellb__points--steps' : ''}`}>
              {points.map((point) => <li key={point.name}><b>{point.name}</b><span>{point.text}</span></li>)}
            </List>
          </section>
        );
      })}

      <h2 id="sell-more" tabIndex={-1} className="sellb__more">Everything else you get</h2>

      {CHAPTERS.map((chapter) => (
        <section key={chapter.id} id={`sell-${chapter.id}`} tabIndex={-1} className="sellb__chapter" style={tint(chapter.sky)} aria-labelledby={`sell-${chapter.id}-title`}>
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
