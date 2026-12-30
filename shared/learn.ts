import { clip } from './clip.js';

/**
 * The Learn guide: side tabs, each with sections, each with numbered steps.
 *
 * Written by the operators in the admin console and read by everyone. What
 * ships here is the default - the guide a fresh deployment shows until an
 * operator saves their own - and `cleanLearn` is the one gate every saved
 * version passes through, so a guide can never be stored in a shape the page
 * cannot draw.
 *
 * Text is plain, with three bits of formatting the page understands: a blank
 * line starts a new paragraph, a line starting "- " is a bullet, and
 * **double stars** make bold. Links are [text](/path) and only ever go to a
 * page inside the app or an https address.
 */

export interface LearnStep {
  title: string;
  body: string;
  /** A picture for the step: one shipped with the app, an uploaded photo, or an https link. */
  image: string | null;
  caption: string;
}

export interface LearnSection {
  id: string;
  title: string;
  body: string;
  steps: LearnStep[];
}

export interface LearnTab {
  id: string;
  title: string;
  /** One emoji or a short symbol, shown in the side rail. */
  icon: string;
  intro: string;
  sections: LearnSection[];
  /** Kept in the console but not shown to anybody, for a tab still being written. */
  hidden: boolean;
}

export interface LearnDoc {
  tabs: LearnTab[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export const LEARN_LIMITS = {
  tabs: 20,
  sections: 40,
  steps: 30,
  title: 80,
  icon: 8,
  intro: 1_200,
  body: 4_000,
  caption: 200,
} as const;

/** A picture the guide may show: one of the app's own, an uploaded photo, or https. */
export function learnImageOk(url: string): boolean {
  return /^\/learn\/[\w.-]+\.(png|jpe?g|webp|gif|svg)$/i.test(url)
    || /^\/api\/photos\/[\w.-]+$/.test(url)
    || /^https:\/\/[^\s"'<>]+$/.test(url);
}

function slug(text: string, fallback: string): string {
  const made = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return made || fallback;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? clip(value.replace(/\r\n/g, '\n').trim(), max) : '';
}

/**
 * A guide as it may be stored, or the reason it may not.
 *
 * Unknown fields are dropped, lengths are capped, ids are made unique, and a
 * picture that is not one of the allowed kinds is refused outright rather than
 * silently removed - an operator who pasted the wrong link should be told.
 */
export function cleanLearn(input: unknown): { doc: Omit<LearnDoc, 'updatedAt' | 'updatedBy'> } | { error: string } {
  const raw = (input ?? {}) as { tabs?: unknown };
  if (!Array.isArray(raw.tabs)) return { error: 'The guide needs a list of tabs.' };
  if (raw.tabs.length === 0) return { error: 'Keep at least one tab.' };
  if (raw.tabs.length > LEARN_LIMITS.tabs) return { error: `At most ${LEARN_LIMITS.tabs} tabs.` };

  const tabIds = new Set<string>();
  const tabs: LearnTab[] = [];
  for (const [tabIndex, entry] of raw.tabs.entries()) {
    const tab = (entry ?? {}) as Record<string, unknown>;
    const title = text(tab.title, LEARN_LIMITS.title);
    if (!title) return { error: `Tab ${tabIndex + 1} needs a title.` };
    let id = slug(text(tab.id, 40) || title, `tab-${tabIndex + 1}`);
    while (tabIds.has(id)) id = `${id}-${tabIndex + 1}`;
    tabIds.add(id);

    const rawSections = Array.isArray(tab.sections) ? tab.sections : [];
    if (rawSections.length > LEARN_LIMITS.sections) return { error: `"${title}" has more than ${LEARN_LIMITS.sections} sections.` };
    const sectionIds = new Set<string>();
    const sections: LearnSection[] = [];
    for (const [sectionIndex, sectionEntry] of rawSections.entries()) {
      const section = (sectionEntry ?? {}) as Record<string, unknown>;
      const sectionTitle = text(section.title, LEARN_LIMITS.title);
      if (!sectionTitle) return { error: `Section ${sectionIndex + 1} in "${title}" needs a title.` };
      let sectionId = slug(text(section.id, 40) || sectionTitle, `section-${sectionIndex + 1}`);
      while (sectionIds.has(sectionId)) sectionId = `${sectionId}-${sectionIndex + 1}`;
      sectionIds.add(sectionId);

      const rawSteps = Array.isArray(section.steps) ? section.steps : [];
      if (rawSteps.length > LEARN_LIMITS.steps) return { error: `"${sectionTitle}" has more than ${LEARN_LIMITS.steps} steps.` };
      const steps: LearnStep[] = [];
      for (const [stepIndex, stepEntry] of rawSteps.entries()) {
        const step = (stepEntry ?? {}) as Record<string, unknown>;
        const stepTitle = text(step.title, LEARN_LIMITS.title);
        if (!stepTitle) return { error: `Step ${stepIndex + 1} in "${sectionTitle}" needs a title.` };
        const image = text(step.image, 500) || null;
        if (image && !learnImageOk(image)) {
          return { error: `The picture for "${stepTitle}" must be an uploaded photo or an https link.` };
        }
        steps.push({ title: stepTitle, body: text(step.body, LEARN_LIMITS.body), image, caption: text(step.caption, LEARN_LIMITS.caption) });
      }
      sections.push({ id: sectionId, title: sectionTitle, body: text(section.body, LEARN_LIMITS.body), steps });
    }

    tabs.push({
      id,
      title,
      icon: text(tab.icon, LEARN_LIMITS.icon) || '📘',
      intro: text(tab.intro, LEARN_LIMITS.intro),
      sections,
      hidden: tab.hidden === true,
    });
  }
  if (tabs.every((tab) => tab.hidden)) return { error: 'At least one tab has to be visible.' };
  return { doc: { tabs } };
}

/* -------------------------------------------------------------------------- */
/* The guide that ships                                                       */
/* -------------------------------------------------------------------------- */

/*
 * How it is written: short sentences, everyday words, one idea at a time, and
 * button names exactly as they read on screen. Somebody reading English as a
 * second language, on a phone, should never need to read a line twice.
 *
 * Links elsewhere in the app open some of these sections by id (`buying`,
 * `protection` and `safety` under `buy`, and the `sell` tab - see Trust.tsx),
 * so rename those only together with the links.
 */

const step = (title: string, body: string, image: string | null = null, caption = ''): LearnStep => ({ title, body, image, caption });

const START: LearnTab = {
  id: 'start',
  title: 'Start',
  icon: '👋',
  hidden: false,
  intro: 'New here? Read this page first. It takes about three minutes.',
  sections: [
    {
      id: 'what-is-figmark',
      title: 'What is Figmark?',
      body: 'Figmark is a marketplace for collectors in India. People buy and sell figures, model kits, trading cards, sneakers and more.\n\n- **Shops sell the items.** Figmark is the place where you meet. It does not own the items.\n- **Some items are in India now.** Others come from abroad, and you can follow them on the way.\n- **One account does everything.** You can buy, sell and chat from the same account.\n\nLooking around is free. You do not need an account for that.',
      steps: [],
    },
    {
      id: 'find-your-way',
      title: 'Find your way around',
      body: 'The bar at the bottom of the screen has five buttons:\n\n- **Shop**: everything for sale.\n- **Discover**: new and popular things, when you do not know what you want.\n- **Create (+)**: post something, or list an item for sale.\n- **Sell**: your own shop.\n- **Social**: posts, forums and messages.\n\nAt the top you can search, open your cart and see your notifications.',
      steps: [
        step('Open your account menu', 'Tap your picture at the top right. Here you find **Purchases**, **Wallet**, **Saves**, **Collection**, **Quests**, **Services**, **Messages**, **Disputes** and **Settings**.', '/learn/start-menu.jpg', 'Your account menu.'),
      ],
    },
    {
      id: 'get-ready',
      title: 'Get ready to buy',
      body: 'You must be 18 or older. To buy, you need to confirm your email and your WhatsApp number. It takes about two minutes.',
      steps: [
        step('Make an account', 'Tap **Log in**, then **Continue with Google**. Check your name and agree to the Terms.'),
        step('Confirm your email', 'Open the [Verification page](/verify). We email you a 6-digit code. Type it in.', '/learn/start-verify.jpg', 'The three checks. Buyers need only the first two.'),
        step('Confirm your WhatsApp number', 'Tap the button and send us the message that opens in WhatsApp. That shows the number is yours.'),
        step('Add your address', 'Open [Shipping details](/shipping) and add where parcels should go. You can save up to five addresses.'),
        step('Want to sell too?', 'Then also verify your Aadhaar. See the [Sell guide](/learn?tab=sell).'),
      ],
    },
    {
      id: 'words',
      title: 'Words you will see',
      body: '- **In hand**: the seller has the item now and can send it.\n- **Import**: the item is coming from another country, so it takes longer.\n- **Pre-order**: you book now. The seller orders the item later, when enough people have booked.\n- **Lot**: one big shipment with many orders inside.\n- **Forwarder**: a company that brings shipments from abroad to India.\n- **Advance**: a part of the price that you pay first. You pay the rest later.\n- **Balance**: the money you still have to pay.\n- **Store credit**: money you can spend only at one shop.\n- **UTR**: the reference number your bank or UPI app gives a payment.\n- **AWB**: the courier\'s tracking number.\n- **Drop**: items that go on sale at a set time.',
      steps: [],
    },
    {
      id: 'conditions',
      title: 'What the condition labels mean',
      body: '- **MISB**: new and still sealed by the factory.\n- **MIB**: like new, in its box.\n- **BIB**: opened, but back in its box.\n- **LOOSE**: no box.\n\nNot sure? Ask the seller for more photos before you buy.',
      steps: [],
    },
  ],
};

const BUY: LearnTab = {
  id: 'buy',
  title: 'Buy',
  icon: '🛍️',
  hidden: false,
  intro: 'How to find an item, check the seller and pay.',
  sections: [
    {
      id: 'at-a-glance',
      title: 'Find something you like',
      body: '',
      steps: [
        step('Open Shop', 'Tap **Shop** at the bottom of the screen.', '/learn/buy-feed.jpg', 'The Shop page.'),
        step('Search', 'Tap the search icon at the top. Type a name, a series or a brand.'),
        step('Or search with a photo', 'Tap the camera in the search box and pick a photo. You see matching items and the shops that sell them. If there are many things in the photo, tap the one you want.'),
        step('Pick a type', 'Tap a picture like **Figures**, **Model kits** or **Cards** to see only those.', '/learn/buy-filters.jpg', 'Pick a type, then choose Pre-orders or In hand.'),
        step('Make the list shorter', 'Tap **In hand** or **Pre-orders**. Tap **Filters** for more choices, and **Newest** to change the order.'),
        step('Save it for later', 'Tap the heart on an item. You find it again under **Saves** in your account menu. We tell you if the price drops.'),
      ],
    },
    {
      id: 'reading-a-card',
      title: 'What an item card tells you',
      body: '- **The label on the photo**: the condition, like MISB or Loose.\n- **The price.** If an old price is crossed out, it costs less now.\n- **In hand or Import**: here now, or coming from abroad.\n- **How many are left.**\n- **LV bar**: on a pre-order, how many places are booked. "2/10" means 2 of 10.\n- **A clock**: the time left to buy.\n- **The shop\'s name** at the bottom. A blue tick means its identity was checked.',
      steps: [
        step('See more', 'Tap the card to see all photos, the description and the seller.', '/learn/buy-cards.jpg', 'Item cards on the Shop page.'),
      ],
    },
    {
      id: 'product-dna',
      title: 'Product DNA',
      body: 'Each product has one page with everything about it. Tap **Product DNA** on an item or under a photo.\n\n- **Who has it**: shops that sell it now, sold it before, or could get it.\n- **What it sells for**: the lowest, typical and highest price.\n- **What owners say**: reviews of the product.\n- **Follow**: we tell you when the price or stock changes.\n- **I want this**: shops can send you an offer.',
      steps: [],
    },
    {
      id: 'rarity',
      title: 'Legendary, Epic and New',
      body: 'These labels show how many people want an item. Sellers cannot choose them.\n\n- **Legendary**: very many people want it, or it is almost gone.\n- **Epic**: many people want it.\n- **New**: listed or back in stock in the last three days.\n\nA label can change from day to day. It does not tell you about quality.',
      steps: [],
    },
    {
      id: 'check-the-seller',
      title: 'Check the seller first',
      body: 'Scroll down on the item page to see the seller. Look at:\n\n- **Trust**: a score out of 100, from buyer reviews.\n- **On time**: how often orders came by the promised day.\n- **Repeat buyers**: how many people bought there again.\n- **Verification**: whether the seller\'s identity was checked.\n\nTap the shop\'s name to read its reviews. If something is not clear, tap **Ask a question**. Everyone can see the answer.',
      steps: [],
    },
    {
      id: 'buying',
      title: 'Buy an item, step by step',
      body: 'Tapping Buy does not take any money. You always see the total first.',
      steps: [
        step('Tap Buy now', 'Check the photos, condition, price and delivery time. Then tap **Buy now**. Want to keep looking? Add it to your cart.', '/learn/buy-listing.jpg', 'The Buy button and the delivery time.'),
        step('Check your address', 'Make sure the address is right. You can change it until the item is sent.'),
        step('Full price or advance', 'Some sellers let you pay a part now and the rest later. If so, you see **Pay advance** here.'),
        step('Choose how to buy', 'Tap **Buy directly** to pay the seller yourself. Buyer Protection is coming later, so you cannot pay with it yet.', '/learn/buy-checkout.jpg', 'The total is shown on each button.'),
        step('Send the money', 'You see the seller\'s UPI or bank details. Pay in your own UPI or bank app, and write the order number in the payment note. The item is kept for you for 8 minutes.', '/learn/buy-pay.jpg', 'Who to pay, how much, and the order number.'),
        step('Tell the seller you paid', 'Come back to Figmark and tick **I have sent the payment**. Add a screenshot of the payment. Then slide the button to tell the seller.'),
        step('Wait for the seller', 'The seller checks their account and confirms the money came. You get a notification. Your order is now in [My Purchases](/purchases).'),
      ],
    },
    {
      id: 'protection',
      title: 'Direct payment and Buyer Protection',
      body: '**Buy directly** (works now)\n\n- You pay the seller yourself.\n- Figmark does not hold the money and **cannot make the seller give it back**.\n- So check the seller well before you pay.\n\n**Buyer Protection** (coming soon)\n\n- Figmark will keep your money until you say the item came.\n- If something goes wrong, the money can come back to you.\n- There is a small fee. You see it before you pay.\n- You can see the price at checkout, but you cannot pay this way yet.',
      steps: [],
    },
    {
      id: 'pre-orders',
      title: 'Pre-orders',
      body: 'In a pre-order, many buyers join together. The seller orders the item from abroad when enough people have booked.',
      steps: [
        step('Look at the numbers', '"2 of 20 booked" means 18 more people are needed. You also see when booking closes and when the item should come.', '/learn/buy-preorder.jpg', 'How many places are booked.'),
        step('Buy a spot', 'Tap **Buy 1 spot** and pay like any other order. You can buy as many spots as you like. A spot is yours when the seller has your payment, and it cannot be cancelled after that.'),
        step('If it is full', 'The waitlist opens only when every spot is booked. Tap **Join the waitlist** if you see it. It is free. If the seller accepts you, pay before the date shown, or the next person gets the spot.'),
        step('If not enough people book', 'The seller may cancel and return your money in full, or go ahead anyway. The item page tells you which.'),
        step('If the date moves', 'We tell you the new date. If the seller allows it, you can tap **I\'d like a refund instead** on your order.'),
      ],
    },
    {
      id: 'safety',
      title: 'Buy safely',
      body: '- Read the reviews and look at the **On time** number before you pay.\n- Is this your first time with a seller? Start with something cheap.\n- Pay only to the details shown on your order page. If someone sends you other details in a chat, do not use them.\n- Write the order number in the payment note, and keep the screenshot.\n- Never share an OTP, PIN or password. Nobody at Figmark will ask for them.\n- Is the price too good to be true? Ask for more photos first.\n- Film yourself opening the parcel. It helps if something is broken or missing.',
      steps: [],
    },
  ],
};

const ORDERS: LearnTab = {
  id: 'orders',
  title: 'My orders',
  icon: '🚚',
  hidden: false,
  intro: 'What happens after you pay: tracking, delivery, refunds and reviews.',
  sections: [
    {
      id: 'tracking',
      title: 'Where is my order?',
      body: '',
      steps: [
        step('Open My Purchases', 'Tap your picture, then **Purchases**. You see every order and what happens next.', '/learn/buy-purchases.jpg', 'My Purchases.'),
        step('Tap an order', 'The **Tracking** part shows each step with its date. A green tick means the step is done.', '/learn/buy-tracking.jpg', 'Every step of an order from abroad.'),
        step('Know what is normal', 'Items from abroad can take weeks. They travel with other orders first. Then your parcel is sent to you on its own.'),
        step('Is it late?', 'Message the shop from its page and ask for a new date.'),
      ],
    },
    {
      id: 'balance',
      title: 'Pay the rest',
      body: 'Did you pay an advance? Then you still have a balance. Open the order in [My Purchases](/purchases) and pay the rest when the seller asks for it. You use the same way of paying as the first time.',
      steps: [],
    },
    {
      id: 'received',
      title: 'When your parcel comes',
      body: '',
      steps: [
        step('Open it and check', 'Film or photograph the parcel while you open it. Compare the item with the listing.'),
        step('Tap "I received it"', 'Do this only when the item is in your hands. It closes the order. If you do nothing, the order closes by itself after some days.'),
        step('Something is wrong?', 'Do not tap it yet. Message the seller first. If that does not help, see [Problems](/learn?tab=help).'),
      ],
    },
    {
      id: 'cancel-refund',
      title: 'Cancel an order or get a refund',
      body: '**Only the seller can cancel an order.** You cannot cancel it yourself after you place it. If you changed your mind, message the seller soon and ask.\n\nIf the seller cancels after you paid, they must send your money back.',
      steps: [
        step('Add your refund details', 'Open your [Wallet](/wallet) and add your UPI or bank details under **Payment reversal details**.'),
        step('Wait for the seller', 'The seller sends the money and adds the payment reference.'),
        step('Say if it came', 'Check your bank or UPI app. Then answer on the order whether the money reached you. If it did not, you can raise a dispute.'),
      ],
    },
    {
      id: 'wallet',
      title: 'Your Wallet',
      body: 'Your [Wallet](/wallet) shows money that shops owe you or gave you.\n\n- **Store credit** can be used only at the shop that gave it. It comes off your next order there by itself.\n- **Loyalty cards** collect a stamp for each order. A full card gives you a reward.\n- **Refunds** shows money that is coming back to you.\n- **Affiliate earnings** shows what you earned by sharing items.',
      steps: [],
    },
    {
      id: 'reviews',
      title: 'Write a review',
      body: 'When an order is finished, you can review the seller. The seller can also review you.\n\n- Give stars and write a few words.\n- Say if the item matched the listing, how it was packed, and if it came on time.\n- Your review shows at once. You can edit it later.\n\nReviews from a finished order are marked **Verified**. People can also review a shop or a person directly, without an order. Those are listed separately and are not marked Verified.',
      steps: [],
    },
    {
      id: 'collection',
      title: 'Show your collection',
      body: 'Your collection is a shelf on your profile with the things you bought here.',
      steps: [
        step('Add an item', 'Open **Collection** in your account menu. Items that came are under **Ready to add**. Tap **Add**.', '/learn/buy-collection.jpg', 'Items waiting to be added.'),
        step('Make shelves', 'Tap **+ Shelves** to group items, for example by series.'),
        step('Change it', 'Tap a card to move it to a shelf or choose its photo.'),
      ],
    },
  ],
};

const SELL: LearnTab = {
  id: 'sell',
  title: 'Sell',
  icon: '📦',
  hidden: false,
  intro: 'How to open a shop, list your first item and send your first order.',
  sections: [
    {
      id: 'overview',
      title: 'Selling in five steps',
      body: 'Any account can sell. The sections below explain each step.',
      steps: [
        step('Verify yourself', 'Confirm your email, WhatsApp number and Aadhaar.'),
        step('Set up your shop', 'Add a name, a photo and your UPI or bank details.'),
        step('List an item', 'Add photos, a price and a delivery time.'),
        step('Get an order', 'Check that the money is in your account, then confirm it.'),
        step('Send it', 'Pack it well, send it and update the tracking.'),
      ],
    },
    {
      id: 'verify',
      title: 'Verify your Aadhaar',
      body: 'This shows buyers that you are a real person. Figmark keeps only your name, date of birth, gender and the last 4 digits. It never keeps your full Aadhaar number.',
      steps: [
        step('Use the right number', 'Your WhatsApp number must be the same mobile number that is linked to your Aadhaar. If it is different, this check will fail.'),
        step('Scan the QR code', 'Open the [Verification page](/verify). Scan the big QR code on your Aadhaar letter, your e-Aadhaar PDF or the mAadhaar app.'),
        step('It does not work?', 'At the bottom of the same page you can ask our team to check it by hand.'),
      ],
    },
    {
      id: 'set-up',
      title: 'Set up your shop',
      body: '',
      steps: [
        step('Open your shop', 'Tap **Sell** at the bottom of the screen.', '/learn/sell-shop.jpg', 'Your shop. Settings are next to the shop name.'),
        step('Add a name and photos', 'Tap the settings icon next to your shop name. Under **Storefront**, add a name, a photo and a few lines about what you sell.'),
        step('Add how you get paid', 'Scroll to **Getting paid** and add your UPI ID or bank account. **Without this, nobody can buy from you.** Send yourself ₹1 to test it.', '/learn/sell-storefront.jpg', 'Your payment details. Only a buyer who is paying you sees them.'),
      ],
    },
    {
      id: 'list-an-item',
      title: 'List an item',
      body: '',
      steps: [
        step('Tap List an item', 'It is at the top of your shop.'),
        step('Add photos and a title', 'Add up to six photos: front, back, box and any damage. Write the title the way people search, like "Hot Toys Iron Man Mark 85 1/6".', '/learn/sell-form.jpg', 'Start with a photo and a title.'),
        step('Say where the item is', '- **In hand**: you have it now.\n- **Importing**: it is on the way from abroad.\n- **Pre-order**: buyers book first and you order later.'),
        step('Fill in the details', 'Add the category, condition, price, number of items, shipping charge and delivery time. Be honest about damage, and always say if it is a copy.'),
        step('Publish', 'Your item is now in the Shop. To change it later, open it and tap **Edit, quantity or delete**.'),
      ],
    },
    {
      id: 'handle-an-order',
      title: 'When you get an order',
      body: '',
      steps: [
        step('Open Orders', 'Go to your shop and tap **Orders**. New orders are waiting there.', '/learn/sell-orders.jpg', 'The Orders tab.'),
        step('Check the money', 'Look in your own bank or UPI app. **Do not trust a screenshot alone.** Confirm the payment only when you see the money.'),
        step('Cannot send it?', 'Reject the order and give a reason. If the buyer paid, send the money back.'),
        step('Pack it well', 'Use a strong box and bubble wrap. Take a photo of the item and of the closed parcel. The photos help you if there is a problem.'),
        step('Send it', 'Add the courier and tracking number (AWB), then mark the order as dispatched. The buyer is told at once.'),
        step('Ask for a review', 'When the parcel arrives, the buyer confirms it. Then ask them for a review.'),
      ],
    },
    {
      id: 'imports',
      title: 'Imports, lots and routes',
      body: 'Do you bring items from abroad? Then you can update many buyers with one tap.\n\n- A **lot** is one shipment. You put the orders in it.\n- A **route** is the list of steps the shipment goes through, like "Customs".',
      steps: [
        step('Make a route', 'Go to **Shipments**, then **Routes**. You can use the same route again and again.'),
        step('Create a lot', 'Go to **Shipments**, then **Lots**. Tap **Create a new lot** and pick your route.', '/learn/sell-lots.jpg', 'Your lots.'),
        step('Add the orders', 'Put every order from this shipment into the lot.'),
        step('Tick each step', 'When the shipment moves, tick the step. Every buyer in the lot gets the update.'),
      ],
    },
    {
      id: 'run-a-pre-order',
      title: 'Run a pre-order',
      body: 'A pre-order helps you to buy only what people want.',
      steps: [
        step('List it as a pre-order', 'Choose **Pre-order** in the form. Set how many bookings you need and when booking closes.'),
        step('Allow an advance', 'Buyers can pay a part now. More people join when the first payment is small.'),
        step('Share it', 'Send it to your WhatsApp and Instagram groups. The more people see it, the faster it fills.'),
        step('Order the items', 'When it is full, order from your supplier. Then add the orders to a lot.'),
        step('If it does not fill', 'If you cancel, return all the money that buyers paid.'),
      ],
    },
    {
      id: 'refunds',
      title: 'Give a refund',
      body: 'Open **Orders**, then **Refunds**. You see everything you need to pay back. Send the money, then add the payment reference. The buyer tells you when it comes.\n\nDo this quickly. A slow refund can become a dispute and hurt your score.',
      steps: [],
    },
    {
      id: 'grow',
      title: 'Get more buyers',
      body: '- **Share**: tap Share on an item. You get a picture and a link for WhatsApp or Instagram.\n- **Post in your channel**: your followers see new items first.\n- **Offers**: give a discount for a few days.\n- **Polls and games**: ask what people want, or run a small competition.\n- **Spread the word**: your buyers bring new people, and you give them store credit.\n- **Shop coach**: tells you what to do next. It opens for 15 days with every 20 followers, and for good at 100.',
      steps: [
        step('Open Grow', 'Go to your shop and tap **Grow**. Tap the small **i** on any card to see what it does.', '/learn/sell-grow.jpg', 'Ways to bring buyers.'),
      ],
    },
    {
      id: 'fees',
      title: 'Fees and Pro',
      body: '**Fees.** Figmark takes a small fee on each sale. Listing is free. See your rates, what you owe and the last day to pay on the [Platform fees page](/fees).\n\n**Pro.** Pro is optional. It adds tools like live drops, loyalty cards, a profit calculator and better reports. You pay once and it does not renew by itself. See [Pro](/pro).',
      steps: [],
    },
    {
      id: 'pause',
      title: 'Take a break, or get help',
      body: '- **Going away?** Tap **Open** at the top of your shop. You can pause for up to 3 days, or close until you open it again.\n- **Need help?** In the shop settings, tap **Crew** to add people. You choose what each person can do.\n- **Listing many items?** Use **Quick fills** to save details you use often, or **Bulk listing** to add many items at once.',
      steps: [],
    },
  ],
};

const SERVICES: LearnTab = {
  id: 'services',
  title: 'Services',
  icon: '🧭',
  hidden: false,
  intro: 'People who can help you: forwarders bring parcels to India, and artists paint or repair figures.',
  sections: [
    {
      id: 'overview',
      title: 'What you can find here',
      body: '- **Freight forwarders** take parcels from abroad, handle customs and bring them to India.\n- **Artists** repaint figures, make custom parts and repair broken pieces.\n\nEach one has a page with prices and reviews. Figmark checks them before they can open a page.',
      steps: [
        step('Open Services', 'Tap your picture, then **Services**. Tap **Explore** on the one you need.', '/learn/services-home.jpg', 'The Services page.'),
      ],
    },
    {
      id: 'use-a-forwarder',
      title: 'Bring a parcel with a forwarder',
      body: '',
      steps: [
        step('Pick a route', 'Choose where the parcel is and where it should go. You see each price per kg and how many days it takes.', '/learn/services-forwarders.jpg', 'Choose From and To, then compare.'),
        step('Read the details', 'Check the lowest weight they charge for, what they cannot carry, and if customs is included.'),
        step('Book', 'Some forwarders have fixed prices. Others send you a price first. Extra cover for damage or loss costs a little more.'),
        step('Send the parcel', 'Send it to the warehouse address on their page. Add the courier and tracking number so they can find it.'),
        step('Follow it and pay', 'You see each step on Figmark. If you pay on arrival, the bill comes after they weigh the parcel.'),
      ],
    },
    {
      id: 'use-an-artist',
      title: 'Order work from an artist',
      body: '',
      steps: [
        step('Look at their work', 'Open an artist\'s page to see finished pieces, prices and reviews. Some pieces are ready to buy now.'),
        step('Tell them your idea', 'Tap **Start a commission chat**. Send photos, the size and your budget.'),
        step('Pay from the chat', 'The artist sends a payment link with the price and time. Pay only when you agree with both.'),
        step('Changed your mind?', 'You can say no to a price you have not accepted. After that, only the artist can cancel, so message them. If they cancel after you paid, they must send your money back.'),
        step('Follow the work', 'You see each step until the piece comes to your door. Then you can write a review.'),
      ],
    },
    {
      id: 'offer-a-service',
      title: 'Offer your own service',
      body: 'Are you a forwarder or an artist? Open that page in **Services**, tap the three dots (⋯) and choose **Apply**. Our team looks at it before your page opens.\n\nSuppliers and people who hand out parcels in India do not apply here. A shop adds them to its lot. Your work then shows under **Sell**.',
      steps: [],
    },
  ],
};

const SOCIAL: LearnTab = {
  id: 'social',
  title: 'Social',
  icon: '💬',
  hidden: false,
  intro: 'Talk to other collectors, follow shops and ask for things you want.',
  sections: [
    {
      id: 'overview',
      title: 'What is in Social',
      body: '- **Following**: posts from people and shops.\n- **Channels**: news from shops, like new items and sales.\n- **Wanted**: things people are looking for.\n- **Forums**: groups about one topic. Everyone can join in.\n- **Messages**: private chats with a person or a shop.',
      steps: [
        step('Open Social', 'Tap **Social** at the bottom of the screen. Choose a part at the top.', '/learn/social-home.jpg', 'The Social page.'),
      ],
    },
    {
      id: 'post',
      title: 'Post something',
      body: '',
      steps: [
        step('Tap the + button', 'It is in the middle of the bottom bar.', '/learn/social-create.jpg', 'Choose what you want to make.'),
        step('Choose a type', 'Share a photo, start a poll or a debate, ask a question, or show a before and after.'),
        step('Post it', 'People can react, comment and share. Do not show phone numbers, addresses or order details in photos.'),
      ],
    },
    {
      id: 'wanted',
      title: 'Ask for an item you cannot find',
      body: '',
      steps: [
        step('Post a want', 'Go to **Social**, then **Wanted**. Tap **Post a want**.', '/learn/social-wanted.jpg', 'The Wanted page.'),
        step('Say what you need', 'Write the exact name, the condition and the most you want to pay.'),
        step('Get offers', 'Sellers who have it can send you an offer. Check the seller before you buy, like always.'),
        step('Want the same thing?', 'Tap **+Me** on someone else\'s want. Sellers then see that more people want it.'),
      ],
    },
    {
      id: 'messages',
      title: 'Messages and offers',
      body: '- Tap **Message** on a shop or a person to start a chat.\n- Tap **Make an offer** on an item to suggest a lower price. The seller can say yes or no.\n- Agreed on a price? Always place the order on Figmark. Then you have a record if something goes wrong.',
      steps: [],
    },
    {
      id: 'report-block',
      title: 'Report or block someone',
      body: '- **Report**: tap the three dots (⋯) on a post, comment or review, then **Report now**. It is free, and our team looks at it.\n- **Block**: a person you block cannot message you, and you cannot message them. Their shop is blocked too. See your list in **Settings**, under **Blocked people and shops**.',
      steps: [],
    },
  ],
};

const QUESTS: LearnTab = {
  id: 'quests',
  title: 'Quests',
  icon: '🏆',
  hidden: false,
  intro: 'Quests are small tasks that give you points. They are only for fun: you can buy and sell without them.',
  sections: [
    {
      id: 'quests',
      title: 'How quests work',
      body: '- Do a task, like saving an item or writing a review.\n- Tap **Claim** to get your points. The points are called **XP**.\n- More XP gives you a higher **level**. Your level shows on your profile.\n\nThere are **Start** tasks for new members, and new tasks every day, week and month. **Milestones** are bigger goals.',
      steps: [
        step('Open Quests', 'Tap your picture, then **Quests**. You can also tap **Quests** at the top of the Shop page.', '/learn/buy-quests.jpg', 'Your level and your tasks.'),
        step('Check in every day', 'Tap **Check in**. If you come back every day, your streak grows.'),
      ],
    },
    {
      id: 'loot',
      title: 'Loot of the day',
      body: 'At the top of the Shop page there is a hidden card. Tap **Reveal now** once a day to see a special item that is on sale, and get a few XP. It is free, and you do not have to buy it.',
      steps: [
        step('Tap Reveal now', 'A new item is hidden every day.', '/learn/buy-reveal.jpg', 'Today\'s item after it is revealed.'),
      ],
    },
    {
      id: 'levels',
      title: 'Levels, honours and leaderboards',
      body: '- **Levels**: you start as Newcomer. Good buying and selling moves you up.\n- **Honours**: awards for things you did well, like writing many reviews.\n- **Leaderboards**: join up to three hobbies and compete with others each month.\n- **Bump points**: weekly and monthly quests give you these. If you sell, one point puts an item back at the top of the feed.\n\nLow ratings and lost disputes take XP away.',
      steps: [],
    },
    {
      id: 'earn',
      title: 'Earn by sharing',
      body: '- **Spread the word**: some shops give store credit when a new person joins with your link and confirms their phone number.\n- **Affiliate links**: some items pay you when somebody buys with your link.\n\nThe page always shows how much you can get and until when. Store credit can be spent only at that shop.',
      steps: [],
    },
  ],
};

const HELP: LearnTab = {
  id: 'help',
  title: 'Problems',
  icon: '🛟',
  hidden: false,
  intro: 'Something went wrong? Start here. Most problems are solved by one calm message to the other person.',
  sections: [
    {
      id: 'first-steps',
      title: 'What to do first',
      body: '',
      steps: [
        step('Message the seller', 'Say what is wrong and what you want: a refund, a new item or an answer. Add photos.'),
        step('Give them some time', 'If you paid and nothing is sent yet, the seller has 3 days to act before you can raise a dispute.'),
        step('Keep everything', 'Save the payment screenshot, the photos and the chat. You may need them later.'),
        step('Still not solved?', 'Raise a dispute. The next section shows how.'),
      ],
    },
    {
      id: 'disputes',
      title: 'Raise a dispute',
      body: 'A dispute asks a **community manager** to look at the problem. This is a trusted member who is not the buyer and not the seller.\n\n**Good to know before you start:**\n\n- There can be a fee. You see it before you send. You do not get it back, even if you win.\n- If you paid the seller directly, nobody can force them to return the money. A lost dispute still shows on their page, and Figmark can act against the shop.',
      steps: [
        step('Open the order', 'Tap **Raise a dispute** on the order. You can also use the [Disputes page](/disputes).'),
        step('Explain it', 'Choose what went wrong. Write what happened and when, and add your photos and screenshots.'),
        step('Try to agree', 'You can both still find a solution, like a part refund. If you both accept it, the dispute ends.'),
        step('Get a decision', 'If you do not agree, the manager decides. If you think the decision is wrong, you can ask another manager to look, up to two times. This also has a fee.'),
      ],
    },
    {
      id: 'common-problems',
      title: 'Common problems',
      body: '**"I paid, but the seller says no money came."** Check in your bank or UPI app that the payment worked and went to the right person. Send the seller the UTR number.\n\n**"My 8 minutes ended while I was paying."** If you already sent the money, tell the seller on the order page straight away. If not, tap **Set it aside again** before you pay.\n\n**"The item is broken or wrong."** Take photos of the item and the box. Message the seller the same day.\n\n**"I cannot buy."** Confirm your email and WhatsApp number on the [Verification page](/verify). The shop may also be closed for a few days.\n\n**"The Buy directly button does not work."** Add a delivery address first. If it still does not work, the seller has not added payment details yet. Send them a message.',
      steps: [],
    },
    {
      id: 'scams',
      title: 'Stay away from scams',
      body: '- **Never share an OTP, PIN or password.**\n- You never need to enter a PIN or scan a QR code to **get** money.\n- Do not pay outside the order page, even for a discount.\n- Sellers: a payment screenshot can be fake. Look in your own bank app.\n- Does something feel wrong? Stop, and write to us first.',
      steps: [],
    },
    {
      id: 'account',
      title: 'Keep your account safe',
      body: 'Open your account menu and tap **Settings**.\n\n- **Two-factor sign-in**: asks for a code from an app when you sign in. We suggest that you turn it on.\n- **Lost your phone?** Tap **Sign out**, then **Sign out from everywhere**.\n- **Notifications**: choose what reaches your phone, and turn on quiet hours at night.\n- **Text size**: make the words bigger under **Display**.\n- **Your data**: download everything we hold about you, or delete your account. Deleting cannot be undone.',
      steps: [],
    },
    {
      id: 'contact',
      title: 'Talk to us',
      body: 'Write to **support@figmark.in**. Add your order number and a screenshot, so we can help you faster.\n\nYou can also read our [rules and policies](/legal).',
      steps: [],
    },
  ],
};

export const DEFAULT_LEARN: LearnDoc = {
  tabs: [START, BUY, ORDERS, SELL, SERVICES, SOCIAL, QUESTS, HELP],
  updatedAt: null,
  updatedBy: null,
};
