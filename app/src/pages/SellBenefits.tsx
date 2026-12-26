import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FILMS, type FilmId } from '../components/SellFilms';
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
 * Every line says something the app does today. Buyer Protection cannot be
 * paid into yet (see OrderPage), so nothing here promises it: a buyer pays
 * the seller directly, and Figmark does not hold the money.
 */

interface Feature { film: FilmId; title: string; text: string }
interface Chapter { id: string; short: string; title: string; sky: string; note?: string; features: Feature[] }

const HERO: Feature = {
  film: 'direct', title: 'Buyers pay you directly',
  text: 'The money goes straight to your own UPI or bank account. Figmark never holds it, so there is no payout to wait for.',
};

const CHAPTERS: Chapter[] = [
  {
    id: 'paid', short: 'Payments', title: 'Always know who has paid', sky: '#1D45D1',
    features: [
      { film: 'proof', title: 'Proof with the payment', text: 'Buyers add a reference and a screenshot when they pay. You check your own bank app, then confirm in one tap.' },
      { film: 'advance', title: 'Advances and balances', text: 'Take part of the price now and the rest later. Each order adds it up and shows what is left.' },
      { film: 'remind', title: 'One-tap reminders', text: 'See who still owes you, and send a polite reminder without typing a message.' },
      { film: 'free', title: 'Free to list', text: 'List as many items as you like for nothing. There is a small fee when something sells, and you see your rate up front.' },
      { film: 'refund', title: 'Refunds in one list', text: 'Everything you need to pay back is in one place, with where to send it and whether the buyer has received it.' },
    ],
  },
  {
    id: 'list', short: 'Listing', title: 'Put items up in minutes', sky: '#0C8F80',
    features: [
      { film: 'scan', title: 'One photo, many items', text: 'Photograph the whole shelf. Figmark picks out each item, and you give each one its own price.' },
      { film: 'quick', title: 'Quick fills', text: 'Save the details you type every time, like shipping and delivery days, and fill the form with a tap.' },
      { film: 'bulk', title: 'Bulk listing', text: 'Got a spreadsheet? Paste it, and each row becomes a draft. Add photos and publish.' },
      { film: 'preorder', title: 'Pre-orders', text: 'Let buyers book first, and order from your supplier once enough of them have. No guessing how many to bring.' },
      { film: 'offers', title: 'Twelve kinds of offer', text: 'Bundles, wholesale prices, early-bird prices, free shipping and more. The discount is worked out for you at checkout.' },
    ],
  },
  {
    id: 'deliver', short: 'Delivery', title: 'Bring it in and send it out', sky: '#3F1D8F',
    features: [
      { film: 'lots', title: 'Update a whole shipment at once', text: 'Put the orders from one import into a lot. Tick a step once, and every buyer in it is told.' },
      { film: 'track', title: 'Live tracking for buyers', text: 'Buyers follow each step from your supplier to their door, so they don’t need to message you to ask.' },
      { film: 'forwarder', title: 'Freight forwarders', text: 'Compare forwarders by rating and price per kg, and book space with them here.' },
    ],
  },
  {
    id: 'buyers', short: 'Buyers', title: 'Find people who want it', sky: '#B0286A',
    features: [
      { film: 'channel', title: 'Your own channel', text: 'Post new arrivals to your followers, who can comment, ask and buy from the post.' },
      { film: 'share', title: 'Ready-made share pictures', text: 'Tap Share and get a picture and a link, made for WhatsApp and Instagram.' },
      { film: 'wanted', title: 'Wanted posts', text: 'See what collectors are searching for, and offer it to them before you spend on stock.' },
      { film: 'affiliate', title: 'Others sell for you', text: 'Set a commission on an item. People share it with their own link, and earn only when it sells.' },
      { film: 'spread', title: 'Spread the word', text: 'Reward buyers with store credit for each new person they bring. They spend it in your shop.' },
      { film: 'poll', title: 'Polls and games', text: 'Ask what to bring next, or run a photo contest or a guess-the-price game.' },
    ],
  },
  {
    id: 'trust', short: 'Trust', title: 'Be the seller people trust', sky: '#2A55C9',
    features: [
      { film: 'tick', title: 'A blue tick', text: 'Verify your email, WhatsApp and Aadhaar once. New buyers see that you are a real person.' },
      { film: 'reviews', title: 'Reviews from real orders', text: 'Only a finished order earns the Verified mark on a review, so your good work counts.' },
      { film: 'dispute', title: 'A fair hearing', text: 'If something goes wrong, answer with your own proof. If you two can’t agree, Figmark decides.' },
    ],
  },
  {
    id: 'run', short: 'Your shop', title: 'Run it your way', sky: '#A8431C',
    features: [
      { film: 'coach', title: 'A shop coach', text: 'It tells you what to do next to sell more. Every 20 followers opens it for 15 days, and 100 opens it for good.' },
      { film: 'crew', title: 'Bring your crew', text: 'Add people to help you, and choose exactly what each of them can see and do.' },
      { film: 'pause', title: 'Take a break', text: 'Pause for up to 3 days and your shop reopens by itself, or close it until you are back.' },
    ],
  },
  {
    id: 'pro', short: 'Pro', title: 'Go further with Pro', sky: '#5B1A8C',
    note: 'Optional tools for bigger shops. You pay once for 3, 6 or 12 months, and it does not renew by itself.',
    features: [
      { film: 'power', title: 'Power sales and live drops', text: 'Line up your items and set a timer. All your followers hear when it opens.' },
      { film: 'loyalty', title: 'Loyalty cards', text: 'Buyers collect a stamp for each order and win rewards you choose, like cashback or a free item.' },
      { film: 'insights', title: 'Insights', text: 'See your profit, what is trending, your best time to post and what to buy next.' },
      { film: 'calculator', title: 'Profit calculator', text: 'Type what you paid. Shipping, customs and packing are added, and you see a good selling price.' },
      { film: 'signals', title: 'Message the right buyers', text: 'See who saved or asked for an item, and write to just those people when it arrives.' },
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
          <p>{HERO.text}</p>
          <div className="sellb__acts">
            <button type="button" className="btn btn--lg" onClick={join}>Start selling</button>
            <button type="button" className="btn btn--lg btn--ghost" onClick={() => promptAuth('Log in to open your shop.', 'signin')}>Log in</button>
          </div>
        </div>
        <FeatureFilm film={HERO.film} title={HERO.title} sky="#148A8F" />
      </section>

      <nav className="sellb__jump" aria-label="Selling features">
        {CHAPTERS.map(({ id, short }) => <button key={id} type="button" onClick={() => jump(id)}>{short}</button>)}
      </nav>

      {CHAPTERS.map((chapter) => (
        <section key={chapter.id} id={`sell-${chapter.id}`} tabIndex={-1} className="sellb__chapter" aria-labelledby={`sell-${chapter.id}-title`}>
          <h2 id={`sell-${chapter.id}-title`}>{chapter.title}</h2>
          {chapter.note && <p className="sellb__note">{chapter.note}</p>}
          <ul className="sellb__grid">
            {chapter.features.map(({ film, title, text }) => (
              <li key={film} className="sellb__item">
                <FeatureFilm film={film} title={title} sky={chapter.sky} />
                <h3>{title}</h3>
                <p>{text}</p>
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
