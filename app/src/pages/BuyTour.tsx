import { Link } from 'react-router-dom';
import { BUY_FILMS } from '../components/BuyFilms';
import { FILMS } from '../components/SellFilms';
import { SOCIAL_FILMS } from '../components/SocialFilms';
import { Tour, type Chapter, type Role, type Spotlight } from '../components/Tour';
import { UPCOMING } from '../components/Trust';
import { useSession } from '../session';

/** Buying, shown: opened from Learn. */

const ROLES: Role[] = [
  { icon: 'search', film: BUY_FILMS.find, sky: '#1D45D1', name: 'Find what you collect', text: 'Search by name or with a photo, across many shops at once.' },
  { icon: 'check', film: BUY_FILMS.trust, sky: '#0B6E63', name: 'Know the seller', text: 'See reviews, a trust score and how often orders come on time.' },
  { icon: 'truck', film: BUY_FILMS.follow, sky: '#3F1D8F', name: 'Follow every step', text: 'You are notified automatically as your order moves.' },
  { icon: 'target', film: BUY_FILMS.hunt, sky: '#B23A12', name: 'Ask for what you can’t find', text: 'Post what you want and let sellers come to you.' },
  { icon: 'scale', film: BUY_FILMS.both, sky: '#8A1C4E', name: 'Get help if it goes wrong', text: 'A community manager can hear both sides and decide.' },
];

const SPOTLIGHTS: Spotlight[] = [
  {
    id: 'find', short: 'Find items', sky: '#1D45D1', title: 'Find it, or let it find you',
    text: 'Search by name, series or brand. If it isn’t the right moment to buy, Figmark can watch the item for you.',
    points: [
      { film: BUY_FILMS.filter, name: 'See only what you want', text: 'Pick a type, like figures or cards. Then choose In hand to get it sooner, or Pre-orders to book something new.' },
      { film: BUY_FILMS.saved, name: 'Price drop alerts', text: 'Tap the heart to save an item. If the price goes down, you are notified automatically.' },
      { film: BUY_FILMS.restock, name: 'Back in stock alerts', text: 'Sold out? Ask to be told, and you are notified automatically when it comes back.' },
      { film: BUY_FILMS.haggle, name: 'Make an offer', text: 'Suggest a lower price on an item. The seller can say yes or no, and you place the order here at the price you agree.' },
    ],
  },
  {
    id: 'photo', short: 'Photo search', sky: '#8A1C4E', title: 'Take a photo and see who sells it',
    text: 'Don’t know the name? You don’t need it. Tap the camera in the search box, and Figmark looks for the item in every shop.',
    points: [
      { film: BUY_FILMS.snap, name: 'Search with your photo', text: 'Take a photo or pick one from your phone. You see matching items, their prices and the shops selling them. The photo you search with is not saved.' },
      { film: BUY_FILMS.pickone, name: 'Many things in one photo', text: 'A photo of a full shelf works too. Figmark automatically finds each item in it, and you tap the one you want.' },
      { film: SOCIAL_FILMS.spotted, name: 'Any photo on Figmark', text: 'See something good in a post? Tap Product DNA under the photo to see what is in it and where to get it.' },
      { film: BUY_FILMS.askposter, name: 'Ask whoever posted it', text: 'Send a ready-made question in one tap, like “Where did you get it?” or “Would you sell it?”' },
    ],
  },
  {
    id: 'dna', short: 'Product DNA', sky: '#5B1A8C', title: 'Product DNA: everything about one item',
    text: 'Each product gets one page that brings together every shop, post and review about it. Read it before you buy, and you know what a fair price is.',
    points: [
      { film: BUY_FILMS.dnashops, name: 'Who has it', text: 'See the shops selling it now, the ones that sold it before and the ones that could probably get it for you.' },
      { film: BUY_FILMS.dnaprice, name: 'What it really sells for', text: 'Compare the lowest, typical and highest price, and see what people paid week by week.' },
      { film: BUY_FILMS.dnaowners, name: 'What owners say', text: 'Read reviews of the product itself. People who bought it here are marked as owners. A score shows how many people want it.' },
      { film: BUY_FILMS.dnafollow, name: 'Follow the product', text: 'You are notified automatically when its lowest price changes, it comes back on sale or a new shop has it. Or tap “I want this” and let shops answer you.' },
    ],
  },
  {
    id: 'check', short: 'Check the seller', sky: '#0B6E63', title: 'Know who you are buying from',
    text: 'Every shop has a record you can read before you pay. It comes from real orders and real buyers.',
    points: [
      { film: BUY_FILMS.stars, name: 'Reviews from real orders', text: 'Reviews that come from a finished order are marked Verified, so you know that person bought from the shop.' },
      { film: BUY_FILMS.identity, name: 'The blue tick', text: 'It means the seller’s identity was checked. Look for it next to the shop’s name.' },
      { film: BUY_FILMS.ask, name: 'Ask before you buy', text: 'Ask a question on the item. Everyone can see the answer, so sellers answer with care.' },
      { film: FILMS.labels, name: 'No surprise about the wait', text: 'Each item says if it is in hand, an import or a pre-order, and how many days it should take.' },
    ],
  },
  {
    id: 'pay', short: 'Pay', sky: '#8F4A0B', title: 'Pay the seller directly',
    text: 'You pay from your own UPI or bank app. Figmark doesn’t hold this money and can’t make a seller return it, so check the seller first.',
    points: [
      { film: BUY_FILMS.total, name: 'See the full price first', text: 'Tapping Buy doesn’t take any money. You see the item, the shipping and the total before you pay.' },
      { film: BUY_FILMS.hold, name: 'Kept for you while you pay', text: 'The item is set aside for 8 minutes, so nobody can take it while you are in your payment app.' },
      { film: BUY_FILMS.ipaid, name: 'Proof on your order', text: 'Add a screenshot when you have paid. The seller checks their account, confirms, and you are notified.' },
      { film: FILMS.advance, name: 'Pay part now', text: 'Some sellers let you pay an advance and the rest later, which helps with pre-orders and expensive pieces.' },
      { film: BUY_FILMS.cover, name: `Buyer Protection ${UPCOMING}`, text: 'Figmark will hold your payment until you say the item came. There will be a small fee, shown before you pay.' },
    ],
  },
  {
    id: 'track', short: 'Track orders', sky: '#3F1D8F', title: 'Always know where your order is',
    text: 'Even an item from abroad has a clear path to your door. You see each step with its date, and you don’t have to ask.',
    points: [
      { film: BUY_FILMS.follow, name: 'Automatic updates', text: 'When the seller ticks a step, like customs or arrived in India, you are notified automatically.' },
      { film: BUY_FILMS.family, name: 'Share the tracking', text: 'Send the tracking page to someone at home, so they know when the parcel will come.' },
      { film: BUY_FILMS.book, name: 'Pre-order together', text: 'Book a spot with other buyers. You see how many have joined, when booking closes and when the item should come.' },
      { film: BUY_FILMS.received, name: 'Say when it arrives', text: 'Check your item, then tap “I received it”. After that you can rate the seller and help the next buyer.' },
    ],
  },
  {
    id: 'help', short: 'Get help', sky: '#A11D2B', title: 'You are not alone if something goes wrong',
    text: 'Most problems end with one message to the seller. When that isn’t enough, there are people who can step in.',
    points: [
      { film: BUY_FILMS.both, name: 'Community managers', text: 'Raise a dispute and a trusted member, who is neither you nor the seller, looks at the proof and decides. There can be a fee, and you see it before you send.' },
      { film: BUY_FILMS.moneyback, name: 'Refunds you can follow', text: 'If a seller cancels after you paid, they must send your money back. Your Wallet shows each step until it reaches you.' },
      { film: BUY_FILMS.watched, name: 'Automatic warnings for shops', text: 'Figmark watches for late refunds and payments that a shop keeps denying. Warnings are sent automatically, and our team can pause the shop.' },
      { film: BUY_FILMS.block, name: 'Block and report', text: 'Block anyone who bothers you, and they can’t message you again. Reporting is free, and our team looks at it.' },
    ],
  },
];

const CHAPTERS: Chapter[] = [
  {
    id: 'save', short: 'Save money', title: 'Spend less', sky: '#0C8F80',
    features: [
      { film: FILMS.offers, title: 'Offers from shops', text: 'Bundles, early-bird prices, buy two get one, free shipping and more. The discount comes off automatically at checkout.' },
      { film: FILMS.loyalty, title: 'Loyalty cards', text: 'Some shops give you a stamp for each item you buy. Fill the card and you get a reward, like a free item.' },
      { film: BUY_FILMS.credit, title: 'Store credit', text: 'Win it or earn it from a shop, and it comes off your next order there automatically.' },
    ],
  },
  {
    id: 'fun', short: 'Collect and play', title: 'Enjoy the hobby', sky: '#5B1A8C',
    features: [
      { film: BUY_FILMS.shelf, title: 'Your collection', text: 'Put the things you bought here on a shelf on your profile. Group them the way you like, and show people what you have.' },
      { film: BUY_FILMS.quest, title: 'Quests and levels', text: 'Do small tasks, like saving an item or writing a review, to collect points and move up a level.' },
      { film: BUY_FILMS.loot, title: 'Loot of the day', text: 'Reveal a hidden item once a day at the top of the Shop. It’s free, and you don’t have to buy it.' },
    ],
  },
];

export function BuyTour() {
  const { user, promptAuth } = useSession();
  const shop = <Link to="/" className="btn btn--lg">Start shopping</Link>;
  return (
    <Tour
      prefix="buy"
      label="Buying features"
      title="Why buy on Figmark?"
      lead={<>
        Figmark brings many collector shops together in <b>one place</b>, with figures, model kits, cards, sneakers and more. You can <b>check the seller</b> before
        you pay, <b>follow your order</b> at every step, and <b>get help</b> if something goes wrong.
      </>}
      acts={<>{shop}{!user && <button type="button" className="btn btn--lg btn--ghost" onClick={() => promptAuth('Create a free account to start buying.', 'signup')}>Create an account</button>}</>}
      roles={ROLES}
      spots={SPOTLIGHTS}
      chapters={CHAPTERS}
      end={<>
        <h2>Looking around is free.</h2>
        <p>You don’t need an account to browse. To buy, confirm your email and WhatsApp number. It takes about two minutes.</p>
        <div className="sellb__acts">{shop}<Link to="/learn?tab=buy" className="btn btn--lg btn--ghost">Read the buying guide</Link></div>
      </>}
    />
  );
}
