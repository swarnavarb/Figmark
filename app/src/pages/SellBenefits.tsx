import { Link } from 'react-router-dom';
import { ProBadge } from '../components/ProBadge';
import { SellInsights } from '../components/SellInsights';
import { SellLot } from '../components/SellLot';
import { BUY_FILMS } from '../components/BuyFilms';
import { FILMS } from '../components/SellFilms';
import { Tour, tint, type Chapter, type Role, type Spotlight } from '../components/Tour';
import { UPCOMING } from '../components/Trust';
import { useSession } from '../session';

/**
 * Selling, shown: what a guest sees on Sell, and what Learn opens for anybody.
 *
 * For a guest signing up is a button, not the page, and the address is kept
 * (/shop or /sell), so signing in lands them in the shop they came to open.
 */

/** What Figmark is to a seller: the answer to why, one demo each. */
const ROLES: Role[] = [
  { icon: 'layers', film: FILMS.journey, sky: '#3F1D8F', name: 'A tool to run the business', text: 'Stock, orders, shipments, costs and payments, all organised.' },
  { icon: 'users', film: FILMS.channel, sky: '#B23A12', name: 'A social marketplace', text: 'Collectors find you, follow you, talk to you and buy.' },
  { icon: 'megaphone', film: FILMS.market, sky: '#0B6E63', name: 'A marketing tool', text: 'Share pictures, rewards and offers that bring people in.' },
  { icon: 'bolt', film: FILMS.coach, sky: '#8A1C4E', name: 'An assistant', text: 'It looks at your shop and tells you what to do next.' },
  { icon: 'wallet', film: FILMS.direct, sky: '#1D45D1', name: 'A direct way to get paid', text: 'Buyers pay straight to your own UPI or bank account.' },
];

const SPOTLIGHTS: Spotlight[] = [
  {
    id: 'paid', short: 'Payments', sky: '#1D45D1', title: 'Two ways to get paid',
    text: 'Today, buyers pay you directly. Soon they will also be able to choose Buyer Protection, where Figmark holds the payment until the item arrives.',
    points: [
      { film: FILMS.direct, name: 'Direct payment', text: 'The buyer pays your own UPI or bank account. The money is yours straight away, with no payout to wait for.' },
      { film: FILMS.protect, name: `Buyer Protection ${UPCOMING}`, text: 'Figmark will hold the payment until the buyer has the item, then release it to you. It helps new buyers feel safe with a shop they don’t know yet.' },
      { film: FILMS.advance, name: 'Advances and balances', text: 'Take part of the price now and the rest later, which suits pre-orders and expensive pieces. Each order adds up what has come in and shows what is left.' },
    ],
  },
  {
    id: 'stock', short: 'In hand and import', sky: '#8F4A0B', title: 'Sell what you have, or what is on its way',
    text: 'You don’t need the item on your shelf to sell it. Say where it is when you list it, and Figmark handles each kind the right way.',
    points: [
      { film: FILMS.inhand, name: 'In hand', text: 'It is with you and ready to send. When it sells, book a courier and add the tracking number. It doesn’t need a shipment lot.' },
      { film: FILMS.importing, name: 'Import', text: 'It is coming from abroad. Sell it while it travels, put it in a shipment lot, and buyers follow it from your supplier to their door.' },
      { film: FILMS.preorder, name: 'Pre-order', text: 'You haven’t bought it yet. Buyers book first, and you order from your supplier once enough of them have. You choose how many you need and when booking closes.' },
      { film: FILMS.labels, name: 'Buyers know before they pay', text: 'Every item says which kind it is and how many days it should take, so nobody expects an import to arrive tomorrow.' },
    ],
  },
  {
    id: 'drops', short: 'Live drops', sky: '#8A1C4E', title: 'Launch it at one price, list it at a higher one', pro: true,
    text: 'Drop anything you sell to your followers at a special price for a set time. When the time is up, Figmark automatically lists it in the Shop at the higher price.',
    points: [
      { film: FILMS.prices, name: 'You set both prices', text: 'Choose the drop price, the price after it, and how many minutes the drop price lasts.' },
      { film: FILMS.queue, name: 'Line up to 30 items', text: 'They go live automatically, one after another, on your timing. Schedule the sale once and get on with your day.' },
      { film: FILMS.notify, name: 'Followers get there first', text: 'Every follower is notified automatically when the drop opens. While the drop price lasts, the item shows only in your channel and not in the Shop, which is a real reason to follow you.' },
      { film: FILMS.raise, name: 'The price goes up automatically', text: 'Whatever is left automatically becomes a normal public listing at the higher price. You don’t have to relist or edit anything.' },
    ],
  },
  {
    id: 'social', short: 'Social', sky: '#B23A12', title: 'Keep your customers coming back on Social',
    text: 'Figmark has its own social side, full of collectors. Your shop gets a channel there, so buyers can follow you, talk to you and hear about what is new.',
    points: [
      { film: FILMS.channel, name: 'Post in your channel', text: 'Share new arrivals, unboxings and before-and-after photos. Followers react, comment and open the item from the post.' },
      { film: FILMS.poll, name: 'Ask what to stock next', text: 'Run a poll. When you list the winner, the people who voted for it get the first 24 hours to buy it.' },
      { film: FILMS.contest, name: 'Run a competition', text: 'Hold a photo contest, a guess-the-price game or a debate. Prizes are store credit, so winners come back to spend it with you.' },
      { film: FILMS.talk, name: 'Talk to buyers', text: 'Answer questions on a listing, chat in private messages and join the forums for your hobby.' },
    ],
  },
  {
    id: 'marketing', short: 'Marketing', sky: '#0B6E63', title: 'Marketing, with most of the work done',
    text: 'You don’t need a designer or an ad budget. Figmark makes the pictures, gives other people a reason to share your items, and helps you get back to the top.',
    points: [
      { film: FILMS.share, name: 'Pictures ready to post', text: 'Share any item or your whole shop as a finished picture with your link, for WhatsApp, Instagram and your groups.' },
      { film: FILMS.affiliate, name: 'Others sell for you', text: 'Set a commission on an item. People share it with their own link and earn only when it sells. You can give their buyers a discount as well.' },
      { film: FILMS.spread, name: 'Buyers bring buyers', text: 'Give store credit for each new person who joins through a buyer’s link. They spend it in your shop, so it brings them back too.' },
      { film: FILMS.bump, name: 'Back to the top', text: 'Complete shop quests, like posting and earning good reviews, to collect bump points. Each one puts an item back at the top of the feed.' },
    ],
  },
  {
    id: 'safety', short: 'Safety', sky: '#A11D2B', title: 'People who misuse Figmark get stopped',
    text: 'Figmark watches for fake payment claims, unpaid orders and spam. Warnings are sent automatically, and our team acts on those who carry on.',
    points: [
      { film: FILMS.warned, name: 'Automatic warnings', text: 'If someone keeps saying they paid when they didn’t, holding items without paying, or sending spam, a warning is sent to them automatically. You don’t have to report it.' },
      { film: FILMS.paused, name: 'Our team takes action', text: 'If it goes on, our team checks the account. They can send a final warning, or pause that person’s buying, selling or both.' },
      { film: FILMS.ban, name: 'Your own ban list', text: 'Keep someone out of your shop yourself. Stop them from buying, messaging you or commenting, or all three.' },
      { film: FILMS.appeal, name: 'Fair to honest people', text: 'Mistakes happen, so anyone who is warned or paused can appeal and send screenshots. The first appeal is free. Sellers are held to the same rules as buyers.' },
    ],
  },
  {
    id: 'disputes', short: 'Disputes', sky: '#0A5F73', title: 'Disputes are settled by someone neutral',
    text: 'If an order goes wrong, a community manager hears both sides. They are a trusted member who is neither the buyer nor the seller. There can be a fee to raise a dispute, and you see it before you send.',
    points: [
      { film: FILMS.settle, name: 'Settle it yourselves', text: 'Make an offer, like giving part of the money back. If the other side accepts, the dispute closes, and nobody wins or loses.' },
      { film: FILMS.manager, name: 'A community manager decides', text: 'If you can’t agree, Figmark assigns a community manager. They read the messages and proof from both of you, then decide.' },
      { film: FILMS.rounds, name: 'Ask for another look', text: 'If a decision goes against you, you can escalate it to another manager. There are up to three rounds, and two decisions that agree are final.' },
      { film: FILMS.takedown, name: 'False reviews and comments', text: 'You can dispute a review, comment or post too. If the manager agrees that it is false or abusive, it comes down.' },
    ],
  },
];

const CHAPTERS: Chapter[] = [
  {
    id: 'money', short: 'Payments', title: 'Always know who has paid', sky: '#1D45D1',
    features: [
      { film: FILMS.proof, title: 'Proof with the payment', text: 'Buyers add a reference and a screenshot when they pay you directly. Check your own bank app, then confirm in one tap. The buyer is told straight away.' },
      { film: FILMS.remind, title: 'One-tap reminders', text: 'See who still owes you and send a polite reminder. You don’t have to write an awkward message or remember who you have already asked.' },
      { film: FILMS.free, title: 'Free to list', text: 'List as many items as you like for nothing. There is a small fee when something sells, and you see it while you are listing.' },
      { film: FILMS.refund, title: 'Refunds in one list', text: 'Everything you need to pay back is in one place, with where to send it. Add the reference, and the buyer says when it has reached them.' },
    ],
  },
  {
    id: 'list', short: 'Listing', title: 'Put items up in minutes', sky: '#0C8F80',
    features: [
      { film: FILMS.scan, title: 'One photo, many items', text: 'Photograph the whole shelf. Figmark picks out each item, and you give each its own name and price. Sold ones are crossed off the photo.' },
      { film: FILMS.quick, title: 'Quick fills', text: 'Save the details you type every time, like category, shipping and delivery days. Next time, one tap fills the form and you only add what is different.' },
      { film: FILMS.bulk, title: 'Bulk listing', text: 'Got a spreadsheet? Paste it or upload the file, and each row becomes a draft. Add photos and publish when you are ready.' },
      { film: FILMS.offers, title: 'Twelve kinds of offer', text: 'Bundles, wholesale prices, early-bird prices, buy two get one, free shipping and more. The discount is worked out automatically at checkout.' },
    ],
  },
  {
    id: 'deliver', short: 'Shipping and costs', title: 'Bring it in and know your costs', sky: '#3F1D8F',
    features: [
      { film: FILMS.costs, title: 'What each item really cost', text: 'Enter the freight, customs and packing for a shipment lot. Figmark automatically splits them across the items in it, so you can see the true cost and profit of each one.' },
      { film: FILMS.forwarder, title: 'Freight forwarders', text: 'Compare forwarders by rating, days and price per kg, and book space with them here. Their updates stay with your shipment.' },
      { pro: true, film: FILMS.calculator, title: 'Profit calculator', text: 'Type what you paid. Shipping, customs and packing are added using your own rates, and you see a good selling price and what you would make.' },
    ],
  },
  {
    id: 'buyers', short: 'Buyers', title: 'Find buyers and keep them', sky: '#B0286A',
    features: [
      { film: BUY_FILMS.snap, title: 'Found by photo', text: 'Buyers can search with a photo when they don’t know a name. If you sell that item, your listing can show up with its price and your shop’s name.' },
      { film: BUY_FILMS.dnashops, title: 'Product DNA', text: 'Your listing is automatically matched to its product’s page, where buyers see every shop that has it. You also see what others charge and how many people want it.' },
      { film: FILMS.wanted, title: 'Wanted posts', text: 'See what collectors are looking for and how much they will pay. Others can say “me too”, so you know the demand before you spend on stock.' },
      { pro: true, film: FILMS.loyalty, title: 'Loyalty cards', text: 'Buyers collect stamps as their orders arrive and win rewards you choose, like cashback, a free item or money off. The stamps are added for you.' },
    ],
  },
  {
    id: 'trust', short: 'Trust', title: 'Be the seller people trust', sky: '#2A55C9',
    features: [
      { film: FILMS.tick, title: 'A blue tick', text: 'Verify your email, WhatsApp and Aadhaar once, and the tick shows beside your name. New buyers can see that you are a real person.' },
      { film: FILMS.reviews, title: 'Reviews from real orders', text: 'Reviews from finished orders carry a Verified mark, so buyers know they are real. Your on-time record is there for them to see too.' },
    ],
  },
  {
    id: 'run', short: 'Running the shop', title: 'Run it your way', sky: '#A8431C',
    features: [
      { film: FILMS.coach, title: 'A shop coach', text: 'It looks at your shop and tells you what to do next to sell more. Every 20 followers opens it for 15 days, and 100 opens it for good.' },
      { film: FILMS.crew, title: 'Bring your crew', text: 'Add people to help with listings, shipments or posts, and choose exactly what each of them can see and do.' },
      { film: FILMS.pause, title: 'Take a break', text: 'Pause for up to 3 days and your shop reopens automatically, or close it until you are back. Nobody can order while you are away.' },
    ],
  },
];

/** Lots and routes: the idea in three steps, then the thing itself to try. */
const LOT_STEPS = [
  { name: 'Create a route', text: 'Add each step your shipment lot travels through, like warehouse, flight and customs.' },
  { name: 'Add the route to a shipment lot', text: 'Then put your import orders in the lot.' },
  { name: 'Tick a step when it’s done', text: 'Every buyer in the lot is notified automatically.' },
];
function Lots() {
  return (
    <section id="sell-lots" tabIndex={-1} className="sellb__lots" style={tint('#3F1D8F')} aria-labelledby="sell-lots-title">
      <div className="sellb__spottext">
        <h2 id="sell-lots-title">Your import moves. Every buyer is notified automatically.</h2>
        <p className="sellb__lede">Put all the import orders that travel together in one shipment lot, as many as you like. Nobody has to ask “where is my order?”</p>
      </div>
      <ol className="sellb__steps">
        {LOT_STEPS.map(({ name, text }) => <li key={name}><b>{name}</b><span>{text}</span></li>)}
      </ol>
      <SellLot />
      <p className="sellb__after">Each buyer sees only their own order. When the shipment lot arrives, send each parcel with its courier and tracking number, and they follow it to their door. They can share the tracking page with someone at home too.</p>
    </section>
  );
}

function Insights() {
  return (
    <section id="sell-insights" tabIndex={-1} className="sellb__dig" style={tint('#5B1A8C')} aria-labelledby="sell-insights-title">
      <div className="sellb__spottext">
        <p className="sellb__pro"><ProBadge size="md" title="Part of Pro" /></p>
        <h2 id="sell-insights-title">Dig into your shop with Insights</h2>
        <p className="sellb__lede">Power Analytics that helps you take predictive decisions.</p>
      </div>
      <SellInsights />
      <p className="sellb__after">The first page also lists what needs you today, like an item about to sell out, and a weekly digest sums up what went well and what to watch.</p>
    </section>
  );
}

export function SellBenefits() {
  const { user, promptAuth } = useSession();
  const start = user
    ? <Link to="/shop" className="btn btn--lg">Open your shop</Link>
    : <button type="button" className="btn btn--lg" onClick={() => promptAuth('Create a free account to open your shop.', 'signup')}>Start selling</button>;
  const guide = <Link to="/learn?tab=sell" className="btn btn--lg btn--ghost">Read the selling guide</Link>;
  return (
    <Tour
      prefix="sell"
      label="Selling features"
      title="Why sell on Figmark?"
      lead={<>
        Figmark is <b>a tool</b> that keeps your business organised, whether your items are in hand or coming from abroad. It is <b>a social marketplace</b> where
        collectors find you, follow you and buy, <b>a marketing tool</b> that helps you bring more people in, and <b>an assistant</b> that tells you what to do next.
        And buyers can <b>pay you directly</b>, to your own UPI or bank account.
      </>}
      acts={<>{start}{user ? guide : <button type="button" className="btn btn--lg btn--ghost" onClick={() => promptAuth('Log in to open your shop.', 'signin')}>Log in</button>}</>}
      roles={ROLES}
      spots={SPOTLIGHTS}
      before={{ drops: { id: 'lots', short: 'Shipment lots', section: <Lots /> } }}
      after={[{ id: 'insights', short: 'Insights', section: <Insights /> }]}
      chapters={CHAPTERS}
      note={<>Anything marked <ProBadge title="Pro" />{' '} comes with Pro, an optional plan for bigger shops. You pay once for 3, 6 or 12 months, and it does not renew automatically.</>}
      end={<>
        <h2>Listing is always free. List as many items as you like.</h2>
        <p>You pay a small fee only when something sells. Create an account, verify yourself, add your UPI ID and start listing.</p>
        <div className="sellb__acts">{start}{guide}</div>
      </>}
    />
  );
}
