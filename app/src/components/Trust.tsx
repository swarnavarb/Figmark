import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../session';
import { Icon, LevelChip, Modal } from './ui';
import { BlueTick } from './BlueTick';
import { BUSINESS_TICK } from './businessTick';
import { isReturning } from '../onboarding';
import '../styles/Trust.css';

/**
 * The pieces that tell a newcomer this is a real place to spend money: who
 * runs it, how a payment is kept safe, and how a seller earned their mark.
 */

/** Where the guide explains paying directly and Buyer Protection. */
export const PROTECTION_HELP = '/learn?tab=buy#protection';
/** Where a buyer writes to a person. The same address the push service signs with. */
export const SUPPORT_EMAIL = 'support@figmark.in';

/** Buyer Protection is not live yet: everywhere it is promised, it says so. */
export const UPCOMING = '(Upcoming)';

export function ShieldCheck({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />
      <path d="m8.8 12.2 2.2 2.2 4.3-4.6" />
    </svg>
  );
}

const TICK_NOTES: Record<string, { label: string; note: string; business?: boolean }> = {
  verified: { label: 'Verified seller', note: 'Verified seller: Aadhaar and mobile number have been checked.' },
  pro: BUSINESS_TICK,
};

/**
 * The tick beside a shop's name: blue once its owner's identity has been
 * checked, green for a registered business as well. Nothing otherwise. A tap says what it stands for.
 */
export function SellerTick({ tier, size = 16 }: { tier?: string | null; size?: number }) {
  const what = tier ? TICK_NOTES[tier] : undefined;
  if (!what) return null;
  return <BlueTick size={size} {...what} />;
}

/**
 * The tagline under a shop's name on a card: its level, once that is a real
 * track record. "Lv 1 · New Shop" on every card read as "nobody here has
 * sold anything", so below level 3 there is none.
 */
export function SellerLevel({ seller }: { seller: { level?: { level: number; title: string; shop?: boolean } } }) {
  if (seller.level && seller.level.level >= 3) return <LevelChip tag={seller.level} />;
  return null;
}

/** Beside every Buy: what will keep the money safe, and where to read how. */
export function ProtectedNote() {
  return (
    <p className="protnote">
      <span className="protnote__mark"><ShieldCheck size={16} /></span>
      <span>
        <b>Pay with Buyer Protection {UPCOMING}</b> and your money is held until you confirm the item arrived.{' '}
        <Link to={PROTECTION_HELP}>How it works</Link>
      </span>
    </p>
  );
}

/** The way in from Home, for a guest: joining, or getting back to an account they had here. */
const GREETINGS = {
  new: { title: 'New to Figmark?', text: '', button: 'Join free', mode: 'signup' },
  back: { title: 'Welcome back', text: 'Log in to see your orders and saved items.', button: 'Log in', mode: 'signin' },
} as const;

/**
 * One slim line at the top of a guest's Home. What Figmark is has the welcome
 * tour (pages/WelcomeStory.tsx); by here they have seen it or skipped it.
 */
export function WelcomePanel() {
  const { user, promptAuth } = useSession();
  if (user) return null;
  // The build draws both, and the page shows the right one before the app is here (public/boot/loader.css).
  const shown = typeof window === 'undefined' ? (['new', 'back'] as const) : [isReturning() ? 'back' : 'new'] as const;
  return (
    <>
      {shown.map((who) => {
        const { title, text, button, mode } = GREETINGS[who];
        return (
          <section key={who} className={`fmintro ${who === 'back' ? 'fmintro--back' : 'fmintro--new'}`} aria-label={title}>
            <div className="fmintro__copy">
              <h2 className="fmintro__title">{title}</h2>
              {text && <p className="fmintro__text">{text}</p>}
            </div>
            {who === 'new' && (
              <Link to="/welcome" state={{ tour: true }} className="fmintro__tour" aria-label="Watch the welcome tour" title="Watch the welcome tour">
                <Icon name="play" size={18} />
              </Link>
            )}
            <button type="button" className="btn fmintro__cta" onClick={() => promptAuth(undefined, mode)}>{button}</button>
          </section>
        );
      })}
    </>
  );
}

/**
 * The footer's seals, and what each one does and does not promise. Selling
 * needs Aadhaar; buyers are asked for it at sign-up but can skip it (see
 * @shared/verification), so the first says which checks apply to whom.
 */
const SEALS: { label: string; upcoming?: boolean; points: ReactNode[]; more: { to: string; text: string } }[] = [
  {
    label: 'Verified users',
    points: [
      <><b>Sellers</b> have their Aadhaar and mobile number checked before they can sell, and get a <b>blue tick</b>.</>,
      <><b>Registered businesses</b> can also send us their registration details. Once we have checked them, their shop gets a <b>green tick</b>.</>,
      <><b>Buyers</b> have their mobile number checked before they can buy. They get a <b>blue tick</b> when their Aadhaar is verified too.</>,
      <>Anyone can sell on Figmark, not only registered businesses. A shop without a green tick has not had a business registration checked.</>,
      <>A check tells you who the person is. It does not guarantee an item or an order, so read the reviews before you pay.</>,
    ],
    more: { to: '/learn?tab=buy#safety', text: 'How to buy safely' },
  },
  {
    label: 'Reviews from real orders',
    points: [
      <>The buyer and the seller of a completed order can review each other, once per order. These reviews are marked <b>Verified</b>.</>,
      <>People can also review a shop or a person directly, without an order. These are listed separately and are <b>not</b> marked Verified.</>,
    ],
    more: { to: '/learn?tab=orders#reviews', text: 'How reviews work' },
  },
  {
    label: 'Buyer Protection', upcoming: true,
    points: [
      <><b>Not available yet.</b> Today you pay the seller directly. Figmark does not hold that money and cannot make the seller return it.</>,
      <>Once it opens, Figmark will hold your payment until you confirm the item arrived.</>,
      <>If something goes wrong, the money can come back to you.</>,
      <>There will be a small fee, shown before you pay.</>,
    ],
    more: { to: PROTECTION_HELP, text: 'Direct payment and Buyer Protection' },
  },
];

/** The seals as buttons: a tap opens what that one means. */
function FooterSeals() {
  const [open, setOpen] = useState<(typeof SEALS)[number] | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <ul className="sitefoot__seals">
        {SEALS.map((seal) => (
          <li key={seal.label}>
            <button type="button" aria-haspopup="dialog" onClick={() => setOpen(seal)}>
              <ShieldCheck size={14} /> {seal.label} {seal.upcoming && <em>{UPCOMING}</em>}
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <Modal title={open.upcoming ? `${open.label} ${UPCOMING}` : open.label} onClose={close}>
          <ul className="sealinfo">
            {open.points.map((point, index) => <li key={index}>{point}</li>)}
          </ul>
          <Link className="sealinfo__more" to={open.more.to} onClick={close}>{open.more.text}</Link>
        </Modal>
      )}
    </>
  );
}

/** The bottom of every marketplace page: who runs this, and how to reach them. */
export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="sitefoot">
      <div className="sitefoot__glow" aria-hidden="true" />
      <div className="sitefoot__inner">
        <div className="sitefoot__brand">
          <Link to="/" className="brand" aria-label="Figmark home">
            <span className="brand__mark" aria-hidden="true" />
            <span className="brand__name">Figmark</span>
          </Link>
          <p className="sitefoot__tag">Import pre-orders, bought together, from sellers you can check.</p>
          <FooterSeals />
          <a className="sitefoot__mail" href={`mailto:${SUPPORT_EMAIL}`}>
            <span>Questions? Write to us</span>
            <b>{SUPPORT_EMAIL}</b>
          </a>
        </div>
        <nav className="sitefoot__cols" aria-label="Footer">
          <div>
            <h2>Buying</h2>
            <Link to={PROTECTION_HELP}>Buyer Protection {UPCOMING}</Link>
            <Link to="/learn?tab=buy#safety">Buying safely</Link>
            <Link to="/legal/refunds">Refunds</Link>
            <Link to="/legal/shipping">Shipping</Link>
          </div>
          <div>
            <h2>Selling</h2>
            <Link to="/learn?tab=sell">Start selling</Link>
            <Link to="/legal/prohibited">Prohibited items</Link>
            <Link to="/services">Forwarders and services</Link>
          </div>
          <div>
            <h2>Help</h2>
            <Link to="/learn">Guide</Link>
            <Link to="/legal/grievance">Grievance Officer</Link>
            <a href={`mailto:${SUPPORT_EMAIL}`}>Contact support</a>
          </div>
          <div>
            <h2>Legal</h2>
            <Link to="/legal/terms">Terms of Use</Link>
            <Link to="/legal/privacy">Privacy Policy</Link>
            <Link to="/legal">All policies</Link>
          </div>
        </nav>
      </div>
      <div className="sitefoot__base">
        <span>© {year} Figmark</span>
        <span className="sitefoot__dot" aria-hidden="true" />
        <span>Made in India</span>
      </div>
    </footer>
  );
}
