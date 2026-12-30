import { clip } from '@shared/clip';
import { HAS_KEYBOARD } from '../keyboard';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { Post } from '@shared/models';
import {
  BLUR_LABELS, COMPARE_DEFAULTS, COMPARE_LABEL_MAX, FLEX_MAX_HOTSPOTS, HOTSPOT_LABELS, HOTSPOT_LABEL_MAX_CHARS,
  HOTSPOT_STATUSES, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_OPTION_MAX_CHARS, POST_BLURS, SHELF_TOUR_MAX,
  type CompareKind, type HotspotStatus, type PollStyle, type PostBlur, type PostHotspot,
} from '@shared/social';
import type { CollectionItem } from '@shared/models';
import {
  CONTEST_MAX_PRIZES, CONTEST_RULES_MAX, CONTEST_TITLE_MAX, GUESS_MAX_WINNERS, JUDGING_LABELS, PLACE_MEDALS, PRIZE_MAX_MINOR,
  PRIZE_NOTE_MAX, PRIZE_TERMS_MAX, type ContestJudging,
} from '@shared/play';
import { ApiRequestError, api, type FeedListing, type NewPost } from '../api';
import { formatMoney } from '../format';
import { shrink } from './PhotoManager';
import { ErrorNotice, Modal, Thumb, leadPhoto } from './ui';
import { Icon } from './Icon';
import { InfoTip } from './InfoTip';
import { EngageHelp } from './EngageHelp';
import { PostPreview } from './PostPreview';
import { useSession } from '../session';
import { CREDIT_LIFE_DAYS } from '@shared/play';
import { PERK_IDEAS, REFERRAL_DEFAULT_PER_PERSON, REFERRAL_MAX_MILESTONES, REFERRAL_MAX_PER_PERSON, REFERRAL_PERK_MAX, TIMING_LABELS } from '@shared/referral';
import type { SpreadAbout } from './SpreadKit';
import { affiliateUnitMinor, linkDiscountMinor } from '@shared/affiliate';
import {
  KEEP_WARN_SHARE, driveImpact, driveOverlaps, listingPlanInput, suggestDrive,
  type DriveAction, type DriveAmounts, type DriveItem, type DriveSuggestion, type ItemPlan,
} from '@shared/offer-plan';
import type { LoyaltyCard } from '@shared/loyalty';
import type { Listing } from '@shared/models';
import type { PowerSaleView } from '../api';
import '../styles/PostStudio.css';

/**
 * A shop's prize terms carry over from its last post: most shops write them
 * once. Kept per voice in this browser.
 */
const termsKey = (storeId: string | null) => `figmark:prize-terms:${storeId ?? 'me'}`;
function lastTerms(storeId: string | null): string {
  try {
    return localStorage.getItem(termsKey(storeId)) ?? '';
  } catch {
    return '';
  }
}
function rememberTerms(storeId: string | null, terms: string) {
  try {
    if (terms.trim()) localStorage.setItem(termsKey(storeId), terms.trim());
  } catch {
    /* A private window: typed again next time. */
  }
}

/**
 * Every kind of post the + makes, in one form.
 *
 * A photo post (with its pieces tagged, which is a flex), a poll in any of its
 * four faces, a debate, a guess-the-price and a photo competition are all one
 * post underneath - words, photos, a poll - so they are one form with a mode
 * switch, not five forms that drift apart. What a shop can add - a prize, a
 * reward for voters, a stock poll, a competition - appears only when the post
 * is said as the shop, because the credit it promises is spent there.
 */

type Posted = (post: Pick<Post, 'channelId' | 'id'>) => void;

export type StudioMode = 'photo' | 'compare' | 'question' | 'poll' | 'debate' | 'guess' | 'contest' | 'spread';

const MODES: { id: StudioMode; emoji: string; label: string; hue: string; title: string; line: string }[] = [
  { id: 'photo', emoji: '📸', label: 'Photo tag', hue: 'violet', title: 'Tag what’s in the shot', line: 'Photos, with every piece tagged if you like.' },
  { id: 'compare', emoji: '🎨', label: 'Before/after', hue: 'pink', title: 'Before & after', line: 'People drag a line from one photo to the other.' },
  { id: 'question', emoji: '❓', label: 'Question', hue: 'blue', title: 'Ask the crowd', line: 'Legit or bootleg? What is it? Answers land below.' },
  { id: 'poll', emoji: '📊', label: 'Poll', hue: 'aqua', title: 'Put it to a vote', line: 'Text, photos, versus or a star rating.' },
  { id: 'debate', emoji: '⚔️', label: 'Debate', hue: 'coral', title: 'Pick a side', line: 'Two sides. Arguments land on the side they back.' },
  { id: 'guess', emoji: '🎯', label: 'Guess', hue: 'gold', title: 'Guess the price', line: 'Sealed until the reveal. Closest wins.' },
  { id: 'contest', emoji: '🏆', label: 'Competition', hue: 'lime', title: 'Run a competition', line: 'Entries, then a vote or your pick. You set the prizes.' },
  { id: 'spread', emoji: '📣', label: 'Spread', hue: 'gold', title: 'Spread the word', line: 'Credit for every new buyer people bring from outside Figmark.' },
];

/** How long a drive that is not tied to a drop's own times runs. */
const DRIVE_HOURS: { hours: number; label: string }[] = [
  { hours: 6, label: '6 hours' },
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '1 week' },
];

const STYLES: { id: PollStyle; label: string; line: string }[] = [
  { id: 'text', label: 'Text', line: 'Answers as bars' },
  { id: 'photo', label: 'Photos', line: 'A picture per answer' },
  { id: 'versus', label: 'Versus', line: 'Two sides, head to head' },
  { id: 'rating', label: 'Rating', line: 'One photo, out of five' },
];

const CLOSES: { hours: number; label: string }[] = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '1 week' },
  { hours: 0, label: 'No end' },
];
const PHASES: { hours: number; label: string }[] = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '1 week' },
  { hours: 336, label: '2 weeks' },
];

/** A Figmark item picked to point at, as much of it as a chip needs. */
interface Picked {
  id: string;
  title: string;
}

interface Answer {
  label: string;
  photo: string | null;
  item: Picked | null;
}

const blank = (): Answer => ({ label: '', photo: null, item: null });

/** Rupees typed, as paise; null when it is not a sensible amount. */
/**
 * The shop's items a drive covers, as the overlap check reads them: every item
 * for the whole shop (null), one item by id, nothing for a drop (undefined).
 */
function driveItems(items: readonly Listing[] | null, only: string | null | undefined): DriveItem[] {
  if (!items || only === undefined) return [];
  return items
    .filter((listing) => only === null || listing.id === only)
    .map((listing) => {
      const commissionMinor = affiliateUnitMinor(listing.affiliate, listing.priceMinor);
      return {
        title: listing.title,
        commissionMinor,
        linkOffMinor: commissionMinor > 0 ? linkDiscountMinor(listing.affiliate) : 0,
        firstOrder: (listing.offers ?? []).some((offer) => offer.kind === 'first_order'),
      };
    });
}

/**
 * The drive as typed, priced on every listed item with what each already
 * gives - the same sums as the item's Offers & rewards popup - and the
 * amounts the planner would suggest instead.
 */
function DriveCheck({ items, cards, amounts, target, onUse }: {
  items: Listing[] | null;
  cards: LoyaltyCard[];
  amounts: DriveAmounts;
  target: Parameters<typeof driveImpact>[1];
  onUse: (suggestion: DriveSuggestion) => void;
}) {
  if (!items || items.length === 0) return null;
  const plans: ItemPlan[] = items.map((listing) => ({ id: listing.id, title: listing.title, input: listingPlanInput(listing, cards) }));
  const impact = driveImpact(amounts, target, plans);
  const suggestion = suggestDrive(plans);
  const same = suggestion && suggestion.rewardMinor === amounts.rewardMinor && suggestion.welcomeMinor === amounts.welcomeMinor
    && (suggestion.target.kind === target.kind) && (suggestion.target.kind === 'shop' || (target.kind === 'listing' && suggestion.target.listingId === target.listingId));
  const covered = impact.rows.filter((row) => row.covered);
  const low = covered.filter((row) => row.worst.keptShare < KEEP_WARN_SHARE);
  const pct = (share: number) => `${Math.max(0, Math.round(share * 100))}%`;
  return (
    <div className="pstudio__check">
      <p className="pstudio__checkhead">
        <b>🧮 Checked on {covered.length === 1 ? 'the item' : `${covered.length} listed items`}</b>
        <span>Worst case per sale: a new buyer through a link, with your offers, commission and this drive.</span>
      </p>
      {covered.length === 0 ? null : low.length === 0 ? (
        <p className="pstudio__checkok">✓ Every item still keeps at least {pct(KEEP_WARN_SHARE)} of its price. Lowest: {covered[0]!.title} at {pct(covered[0]!.worst.keptShare)}.</p>
      ) : (
        <ul className="pstudio__checklow">
          {low.slice(0, 4).map((row) => (
            <li key={row.id} className={row.worst.keptMinor <= 0 ? 'is-loss' : undefined}>
              <span>{row.title}</span>
              <b>{row.worst.keptMinor <= 0 ? 'could lose money' : `keeps ${pct(row.worst.keptShare)}`}</b>
            </li>
          ))}
          {low.length > 4 && <li><span>and {low.length - 4} more under {pct(KEEP_WARN_SHARE)}</span></li>}
        </ul>
      )}
      {suggestion && !same && (
        <div className="pstudio__sug">
          <span>
            <b>Suggested: {suggestion.rewardMinor ? `${formatMoney(suggestion.rewardMinor, 'INR')} per new buyer` : 'no per-buyer credit'}
              {suggestion.welcomeMinor ? `, ${formatMoney(suggestion.welcomeMinor, 'INR')} welcome credit` : ', no welcome credit'}
              {suggestion.target.kind === 'listing' ? ` on "${suggestion.title}"` : ' on your whole shop'}</b>
            {suggestion.why.map((line) => <small key={line}>{line}</small>)}
          </span>
          <button type="button" className="btn btn--sm" onClick={() => onUse(suggestion)}>Use these</button>
        </div>
      )}
    </div>
  );
}

/** Where a drive doubles up on the shop's item offers, with the shop's choice for each. */
function DriveOverlapNotes({ overlaps, onPick }: {
  overlaps: ReturnType<typeof driveOverlaps>;
  onPick: (id: string, action: DriveAction) => void;
}) {
  if (overlaps.length === 0) return null;
  return (
    <div className="pstudio__clashes">
      {overlaps.map((overlap) => (
        <div key={overlap.id} className="pstudio__clash" role="status">
          <b>⚠️ {overlap.title}</b>
          <p>{overlap.body}</p>
          <div className="pstudio__clashpick">
            {overlap.choices.map((choice) => (
              <button key={choice.id} type="button" className="pstudio__clashbtn" onClick={() => onPick(overlap.id, choice.id)}>
                <b>{choice.label}</b>
                {choice.hint && <span>{choice.hint}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function paise(text: string): number | null {
  const value = Number(text.replace(/[,\s₹]/g, ''));
  if (!text.trim() || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/**
 * Photos uploaded for a post that has not been made yet.
 *
 * Whatever is still here when the studio closes without posting is thrown
 * away, so a change of mind does not leave orphans in the photo store.
 */
function useDraftPhotos() {
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const kept = useRef(false);
  const all = useRef(new Set<string>());

  useEffect(() => () => {
    if (!kept.current) for (const url of all.current) void api.discardPhoto(url);
  }, []);

  async function upload(file: File): Promise<string> {
    setUploading(true);
    try {
      const { url } = await api.uploadPhoto(await shrink(file));
      all.current.add(url);
      return url;
    } finally {
      setUploading(false);
    }
  }

  return {
    photos,
    setPhotos,
    uploading,
    upload,
    /** Called once the post is made: the photos it carries are its own now; the rest go. */
    keep: (used: string[]) => {
      kept.current = true;
      for (const url of all.current) if (!used.includes(url)) void api.discardPhoto(url);
    },
    discard: (url: string) => {
      all.current.delete(url);
      void api.discardPhoto(url);
    },
  };
}

/**
 * Point at an item on Figmark: search, tap, done. Anybody's item - a debate
 * is usually about two things somebody else sells.
 */
function ItemPicker({ value, onChange, label = 'Link a Figmark item' }: {
  value: Picked | null;
  onChange: (item: Picked | null) => void;
  label?: string;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FeedListing[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound(null);
      return;
    }
    let live = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      api.feed({ q: term, sort: 'popular' })
        .then((result) => live && setFound(result.listings.slice(0, 5)))
        .catch(() => live && setFound([]))
        .finally(() => live && setBusy(false));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [q]);

  if (value) {
    return (
      <div className="itempick itempick--set">
        <Icon name="tag" size={13} />
        <span className="itempick__name">{value.title}</span>
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }

  return (
    <div className="itempick">
      <label className="field">
        <span>{label} <span className="faint">(optional)</span></span>
        <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search the catalogue" />
      </label>
      {busy && <span className="faint itempick__note">Searching…</span>}
      {!busy && found?.length === 0 && <span className="faint itempick__note">Nothing listed by that name.</span>}
      {found && found.length > 0 && (
        <ul className="itempick__list">
          {found.map((listing) => (
            <li key={listing.id}>
              <button type="button" className="itempick__row" onClick={() => {
                onChange({ id: listing.id, title: listing.title });
                setQ('');
              }}>
                <Thumb seed={listing.id} label={listing.title} photo={leadPhoto(listing)} className="thumb itempick__photo" />
                <span className="itempick__name">{listing.title}</span>
                <span className="faint">{formatMoney(listing.priceMinor, listing.currency)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A row of choices, one on. */
function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="chips chips--tight" role="radiogroup" aria-label={label}>
        {options.map((entry) => (
          <button key={String(entry.id)} type="button" role="radio" aria-checked={value === entry.id}
            className={`chip${value === entry.id ? ' is-on' : ''}`} onClick={() => onChange(entry.id)}>
            {entry.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A switch with a line under it, and what it opens when on. */
function Toggle({ on, onChange, title, line, children }: {
  on: boolean;
  onChange: (on: boolean) => void;
  title: string;
  line: string;
  children?: ReactNode;
}) {
  return (
    <div className={`pstudio__toggle${on ? ' is-on' : ''}`}>
      <label className="pstudio__toggleline">
        <input type="checkbox" checked={on} onChange={(event) => onChange(event.target.checked)} />
        <span className="pstudio__switch" aria-hidden="true" />
        <span className="pstudio__togglecopy">
          <strong>{title}</strong>
          <span>{line}</span>
        </span>
      </label>
      {on && children && <div className="pstudio__toggleopen">{children}</div>}
    </div>
  );
}

/** A rupee amount field. */
function Rupees({ label, value, onChange, placeholder = '500' }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="pstudio__moneybox">
        <span aria-hidden="true">₹</span>
        <input inputMode="decimal" value={value} placeholder={placeholder}
          onChange={(event) => onChange(event.target.value.replace(/[^\d.]/g, ''))} />
      </span>
    </label>
  );
}

/** A prize's terms and conditions: optional, the same text for every prize on the post. */
function TermsField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="field pstudio__terms">
      <span>Prize T&amp;C <span className="faint">(optional{value ? ', kept from your last post' : ''})</span></span>
      <textarea rows={2} value={value} maxLength={PRIZE_TERMS_MAX} onChange={(event) => onChange(event.target.value)}
        placeholder="Credit valid 30 days. One prize per person. Not exchangeable for cash." />
    </label>
  );
}

/** What a studio can open already set up with. */
export type StudioPresets = {
  stock?: boolean; prize?: boolean; spread?: SpreadAbout; spreadAmounts?: DriveAmounts;
  /** Words already typed somewhere else - the feed's post box - to start the text from. */
  text?: string;
  /** An item not yet published: the drive is handed back rather than posted, and started once the item is live. */
  spreadLater?: (body: NewPost) => void;
};

export function PostStudio({
  mode: start, storeId = null, storeName = null, forumId = null, figmark = false, presets = {}, onClose, onPosted,
}: {
  mode: StudioMode;
  /**
   * Switches already on, for the shortcuts that name them: "What should we
   * stock next?", "Debate with a prize" - and what a Spread the word started
   * from a live drop or an item is about.
   */
  presets?: StudioPresets;
  /** Said as this shop; null for the person. */
  storeId?: string | null;
  storeName?: string | null;
  /** Posting into a forum: people only, no prizes. */
  forumId?: string | null;
  /** Figmark's weekly theme challenge: a competition with no credit. */
  figmark?: boolean;
  onClose: () => void;
  onPosted: Posted;
}) {
  // A freight forwarder or artist (`kind:ownerId`) posts as its company, but
  // runs none of a shop's games: no prizes, no guesses, no competitions.
  const asService = Boolean(storeId?.includes(':'));
  const asShop = Boolean(storeId) && !forumId && !asService;
  const [mode, setMode] = useState<StudioMode>(figmark ? 'contest' : (start === 'contest' || start === 'guess' || start === 'spread') && !asShop ? 'photo' : start);
  const draft = useDraftPhotos();
  const { photos } = draft;
  const [text, setText] = useState(presets.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<HTMLInputElement | null>(null);
  const { user } = useSession();
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [terms, setTerms] = useState(() => lastTerms(storeId));
  // How long credit won on this post lasts, in days; 0 for never. The shop's call.
  const [creditDays, setCreditDays] = useState(0);
  // The help sheet the i in the header opens.
  const [helpOpen, setHelpOpen] = useState(false);

  // Photo / flex
  const [at, setAt] = useState(0);
  const [spots, setSpots] = useState<PostHotspot[]>([]);
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);
  const [spotLabel, setSpotLabel] = useState('');
  const [spotStatus, setSpotStatus] = useState<HotspotStatus>('owned');
  const [spotItem, setSpotItem] = useState<Picked | null>(null);

  // Polls and debates
  const [style, setStyle] = useState<PollStyle>(start === 'debate' ? 'versus' : 'text');
  const [answers, setAnswers] = useState<Answer[]>([blank(), blank()]);
  const [closes, setCloses] = useState(72);
  const [stock, setStock] = useState(Boolean(presets.stock));
  const [rewardOn, setRewardOn] = useState(false);
  const [reward, setReward] = useState('50');
  const [rewardCap, setRewardCap] = useState('50');
  const [prizeOn, setPrizeOn] = useState(Boolean(presets.prize));
  const [prize, setPrize] = useState('500');
  const [judge, setJudge] = useState<'likes' | 'store'>('likes');
  const answerFiles = useRef<HTMLInputElement | null>(null);
  const [answerAt, setAnswerAt] = useState(0);

  // Before and after
  const [compareKind, setCompareKind] = useState<CompareKind>('before_after');
  const [compareLabels, setCompareLabels] = useState<[string, string]>(['', '']);

  // Any post: blurred until tapped
  const [blur, setBlur] = useState<PostBlur | null>(null);

  // A shelf tour from the collection: its photos are not uploads, so never thrown away
  const [shelf, setShelf] = useState<CollectionItem[] | null>(null);
  const [touring, setTouring] = useState(false);
  const [tourPick, setTourPick] = useState<string[]>([]);
  const fromShelf = useRef(new Set<string>());

  // Guess
  const [answerPrice, setAnswerPrice] = useState('');
  const [reveal, setReveal] = useState(72);
  const [guessItem, setGuessItem] = useState<Picked | null>(null);
  const [guessPrizeOn, setGuessPrizeOn] = useState(false);
  const [guessPrize, setGuessPrize] = useState('250');
  const [guessJudge, setGuessJudge] = useState<'closest' | 'store'>('closest');
  const [guessWinners, setGuessWinners] = useState('1');

  // Competition
  const [title, setTitle] = useState('');
  const [entriesHours, setEntriesHours] = useState(168);
  const [votingHours, setVotingHours] = useState(72);
  const [judging, setJudging] = useState<ContestJudging>('audience');
  const [prizes, setPrizes] = useState<{ amount: string; note: string }[]>([{ amount: '', note: '' }]);

  // Spread the word
  const about = presets.spread ?? null;
  const [spreadOn, setSpreadOn] = useState<'shop' | 'drop' | 'listing'>(about?.kind ?? 'shop');
  const [saleId, setSaleId] = useState<string>(about?.kind === 'drop' ? about.saleId : '');
  const [timing, setTiming] = useState<'before' | 'during' | 'after'>(about?.kind === 'drop' ? about.timing : 'before');
  const [spreadItem, setSpreadItem] = useState<string>(about?.kind === 'listing' ? about.listingId : '');
  const [driveHours, setDriveHours] = useState(72);
  const amounts = presets.spreadAmounts;
  const [perJoin, setPerJoin] = useState(amounts ? (amounts.rewardMinor ? String(amounts.rewardMinor / 100) : '') : '100');
  const [perPerson, setPerPerson] = useState(String(REFERRAL_DEFAULT_PER_PERSON));
  const [topOn, setTopOn] = useState(false);
  // Goals the whole drive unlocks together, and the welcome a new buyer gets: the shop sets each.
  const [goals, setGoals] = useState<{ at: string; credit: string; perk: string }[]>(() => [
    { at: '10', credit: '50', perk: about?.kind === 'drop' ? PERK_IDEAS[0] : '' },
    { at: '25', credit: '', perk: about?.kind === 'drop' ? PERK_IDEAS[1] : PERK_IDEAS[2] },
  ]);
  const [welcomeOn, setWelcomeOn] = useState(amounts ? amounts.welcomeMinor > 0 : true);
  const [welcome, setWelcome] = useState(amounts?.welcomeMinor ? String(amounts.welcomeMinor / 100) : '50');
  const [topPrize, setTopPrize] = useState('500');
  const [drops, setDrops] = useState<PowerSaleView[] | null>(null);
  const [ownItems, setOwnItems] = useState<Listing[] | null>(null);
  /** Overlaps with the shop's item offers that the shop chose to keep. */
  const [keptOverlaps, setKeptOverlaps] = useState<string[]>([]);
  /** The shop's loyalty cards, so the item check counts their rewards too. */
  const [cards, setCards] = useState<LoyaltyCard[]>([]);

  useEffect(() => {
    if (mode !== 'spread' || !storeId || !asShop) return;
    let live = true;
    if (!drops) {
      api.powerSales(storeId).then((result) => live && setDrops(result.sales.filter((sale) => sale.status === 'scheduled' || sale.status === 'running' || sale.status === 'done')))
        .catch(() => live && setDrops([]));
    }
    if (!ownItems) {
      api.myLoyaltyCards().then((result) => live && setCards(result.cards)).catch(() => undefined);
      api.myListings(storeId).then((result) => live && setOwnItems(result.listings.filter((listing) => listing.status === 'active' && !listing.privateFor)))
        .catch(() => live && setOwnItems([]));
    }
    return () => {
      live = false;
    };
  }, [mode, storeId, asShop, drops, ownItems]);

  const pickedDrop = (drops ?? []).find((sale) => sale.id === saleId) ?? null;
  // Before and During only make sense for a drop that has not ended, and
  // Before only for one that has not started.
  const dropDone = pickedDrop?.status === 'done';
  useEffect(() => {
    if (pickedDrop?.status === 'done') setTiming('after');
    else if (pickedDrop?.status === 'running') setTiming((now) => (now === 'before' ? 'during' : now));
  }, [pickedDrop?.status]);

  const voting = mode === 'poll' || mode === 'debate';
  const faceOf: PollStyle = mode === 'debate' ? 'versus' : style;

  function switchMode(next: StudioMode) {
    setMode(next);
    setError(null);
    setPending(null);
    if (next === 'debate') setAnswers((all) => [all[0] ?? blank(), all[1] ?? blank()]);
  }

  function chooseStyle(next: PollStyle) {
    setStyle(next);
    if (next === 'versus') setAnswers((all) => [all[0] ?? blank(), all[1] ?? blank()]);
  }

  async function addPhotos(list: FileList | null, max: number) {
    const picked = Array.from(list ?? []).slice(0, Math.max(0, max - photos.length));
    setError(null);
    let next = photos.length;
    try {
      for (const file of picked) {
        const url = await draft.upload(file);
        draft.setPhotos((all) => [...all, url]);
        setAt(next++);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not upload that photo.');
    }
  }

  function removePhoto(index: number) {
    if (!fromShelf.current.has(photos[index]!)) draft.discard(photos[index]!);
    draft.setPhotos((all) => all.filter((_, i) => i !== index));
    setSpots((all) => all.filter((spot) => spot.photo !== index)
      .map((spot) => (spot.photo > index ? { ...spot, photo: spot.photo - 1 } : spot)));
    setAt((current) => Math.max(0, Math.min(current, photos.length - 2)));
    setPending(null);
  }

  async function answerPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const url = await draft.upload(file);
      setAnswers((all) => all.map((entry, index) => {
        if (index !== answerAt) return entry;
        if (entry.photo) draft.discard(entry.photo);
        return { ...entry, photo: url };
      }));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not upload that photo.');
    }
  }

  const setAnswer = (index: number, change: Partial<Answer>) =>
    setAnswers((all) => all.map((entry, at) => (at === index ? { ...entry, ...change } : entry)));

  function place(event: PointerEvent<HTMLDivElement>) {
    if (spots.length >= FLEX_MAX_HOTSPOTS) {
      setError(`Up to ${FLEX_MAX_HOTSPOTS} tags on one post.`);
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    setPending({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
    setSpotLabel('');
    setSpotStatus('owned');
    setSpotItem(null);
  }

  function saveSpot() {
    if (!pending || !spotLabel.trim()) return;
    setSpots((all) => [...all, { photo: at, x: pending.x, y: pending.y, label: spotLabel.trim(), status: spotStatus, listingId: spotItem?.id ?? null }]);
    setPending(null);
  }

  async function openShelf() {
    setTouring(true);
    setError(null);
    if (shelf) return;
    try {
      setShelf((await api.myCollection()).items.filter((item) => item.photos.length > 0));
    } catch (err) {
      setShelf([]);
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your collection.');
    }
  }

  /** The picked pieces become the post: a photo each, each tagged as in the collection. */
  function useShelf() {
    const picked = (shelf ?? []).filter((item) => tourPick.includes(item.orderId)).slice(0, SHELF_TOUR_MAX);
    if (picked.length === 0) return;
    for (const url of photos) if (!fromShelf.current.has(url)) draft.discard(url);
    const urls = picked.map((item) => item.photos[0]!);
    urls.forEach((url) => fromShelf.current.add(url));
    draft.setPhotos(urls);
    setSpots(picked.map((item, index) => ({
      photo: index, x: 0.5, y: 0.5, label: clip(item.name, HOTSPOT_LABEL_MAX_CHARS), status: 'owned', listingId: item.listingId,
    })));
    setAt(0);
    setPending(null);
    if (!text.trim()) setText(`Shelf tour: ${picked.length} piece${picked.length === 1 ? '' : 's'} from my collection.`);
    setTouring(false);
  }

  /** What is still missing, in a few words, or null when it can go. */
  function missing(): string | null {
    const words = text.trim();
    if (mode === 'photo') return photos.length === 0 && words.length < 2 ? 'Add a photo or say something' : null;
    if (mode === 'compare') return photos.length !== 2 ? 'Add both photos: before, then after' : null;
    if (mode === 'question') return words.length < 5 ? 'Ask the question' : null;
    if (mode === 'spread') {
      if (words.length < 2) return 'Say what people are sharing';
      if (perJoin.trim() && paise(perJoin) === null) return 'Set the credit per new buyer, or leave it empty';
      if ((paise(perJoin) ?? 0) > PRIZE_MAX_MINOR || (topOn && (paise(topPrize) ?? 0) > PRIZE_MAX_MINOR)
        || (welcomeOn && (paise(welcome) ?? 0) > PRIZE_MAX_MINOR)) return `A prize is up to ${formatMoney(PRIZE_MAX_MINOR, 'INR')}`;
      const steps = goals.map((goal) => Number(goal.at));
      if (goals.some((goal) => !Number.isInteger(Number(goal.at)) || Number(goal.at) < 1)) return 'Give every goal a number of new buyers';
      if (new Set(steps).size !== steps.length) return 'Two goals ask for the same number';
      if (goals.some((goal) => !paise(goal.credit) && !goal.perk.trim())) return 'Give every goal credit, a perk or both';
      if (!paise(perJoin) && !(topOn && paise(topPrize)) && goals.length === 0) return 'Pay per new buyer, a bonus, or add a goal';
      if (welcomeOn && !paise(welcome)) return 'Set the welcome credit, or turn it off';
      const most = Number(perPerson);
      if (!Number.isInteger(most) || most < 1 || most > REFERRAL_MAX_PER_PERSON) return `Pay each person for 1 to ${REFERRAL_MAX_PER_PERSON} people`;
      if (topOn && !paise(topPrize)) return 'Set the bonus, or turn it off';
      if (spreadOn === 'drop' && !pickedDrop) return 'Pick the live drop';
      if (spreadOn === 'drop' && dropDone && timing !== 'after') return 'That drop has ended: pick After';
      if (spreadOn === 'listing' && !spreadItem && !presets.spreadLater) return 'Pick the item';
      return null;
    }
    if (voting) {
      if (words.length < 2) return 'Ask the question';
      if (faceOf === 'rating') return photos.length === 0 ? 'Add the photo to rate' : null;
      const filled = answers.filter((entry) => entry.label.trim());
      if (filled.length < answers.length) return 'Name every answer';
      if ((faceOf === 'photo' || faceOf === 'versus') && answers.some((entry) => !entry.photo)) return 'Add a photo to every answer';
      if (new Set(filled.map((entry) => entry.label.trim().toLowerCase())).size !== filled.length) return 'Two answers say the same thing';
      if (asShop && rewardOn && (!paise(reward) || !closes)) return closes ? 'Set the reward' : 'A rewarded poll needs an end';
      if (asShop && mode === 'debate' && prizeOn && !paise(prize)) return 'Set the prize';
      if (asShop && ((rewardOn && (paise(reward) ?? 0) > PRIZE_MAX_MINOR) || (mode === 'debate' && prizeOn && (paise(prize) ?? 0) > PRIZE_MAX_MINOR))) {
        return `A prize is up to ${formatMoney(PRIZE_MAX_MINOR, 'INR')}`;
      }
      return null;
    }
    if (mode === 'guess') {
      if (words.length < 2) return 'Say what it is';
      if ((paise(answerPrice) ?? 0) < 100) return 'Set the real price';
      if (guessPrizeOn) {
        if (!paise(guessPrize)) return 'Set the prize';
        if ((paise(guessPrize) ?? 0) > PRIZE_MAX_MINOR) return `A prize is up to ${formatMoney(PRIZE_MAX_MINOR, 'INR')}`;
        const most = Number(guessWinners);
        if (guessJudge === 'closest' && (!Number.isInteger(most) || most < 1 || most > GUESS_MAX_WINNERS)) {
          return `Between 1 and ${GUESS_MAX_WINNERS} winners`;
        }
      }
      return null;
    }
    if (!title.trim()) return 'Name the competition';
    if (words.length < 2) return 'Say what to enter';
    return prizes.some((entry) => (paise(entry.amount) ?? 0) > PRIZE_MAX_MINOR)
      ? `A prize is up to ${formatMoney(PRIZE_MAX_MINOR, 'INR')} a place` : null;
  }

  async function submit() {
    const blocked = missing();
    if (blocked) {
      setError(blocked);
      return;
    }
    setBusy(true);
    setError(null);
    const words = text.trim();
    const tc = terms.trim() || null;
    const base: NewPost = {
      body: words,
      ...(storeId ? { storeId } : {}),
      ...(forumId ? { forumId } : {}),
      ...(blur ? { blur } : {}),
      ...(prizeUsed && creditDays ? { creditDays } : {}),
    };
    let body: NewPost;
    if (mode === 'photo') {
      body = { ...base, photoUrls: photos, ...(spots.length ? { flex: { hotspots: spots } } : {}) };
    } else if (mode === 'compare') {
      const fallback = COMPARE_DEFAULTS[compareKind];
      body = {
        ...base, photoUrls: photos.slice(0, 2),
        compare: { kind: compareKind, labels: [compareLabels[0].trim() || fallback[0], compareLabels[1].trim() || fallback[1]] },
      };
    } else if (mode === 'question') {
      body = { ...base, photoUrls: photos, question: true };
    } else if (mode === 'spread') {
      const onDrop = spreadOn === 'drop';
      body = {
        ...base, photoUrls: photos.slice(0, 1),
        referral: {
          rewardMinor: paise(perJoin) ?? 0,
          maxPerPerson: Number(perPerson),
          topPrizeMinor: topOn ? paise(topPrize) ?? 0 : 0,
          welcomeMinor: welcomeOn ? paise(welcome) ?? 0 : 0,
          milestones: goals.map((goal) => ({ at: Number(goal.at), creditMinor: paise(goal.credit) ?? 0, perk: goal.perk.trim() })),
          timing: onDrop ? timing : 'now',
          ...(!onDrop || timing === 'after' ? { hours: driveHours } : {}),
          target: onDrop ? { kind: 'drop', saleId } : spreadOn === 'listing' ? { kind: 'listing', listingId: spreadItem } : { kind: 'shop' },
          terms: tc,
        },
      };
    } else if (voting) {
      const options = faceOf === 'rating' ? ['1', '2', '3', '4', '5']
        : answers.map((entry) => ({ label: entry.label.trim(), photoUrl: entry.photo, listingId: entry.item?.id ?? null }));
      body = {
        ...base,
        ...(faceOf === 'rating' ? { photoUrls: photos.slice(0, 1) } : {}),
        poll: {
          options,
          style: faceOf,
          closesInHours: closes || undefined,
          ...(asShop && stock && mode === 'poll' ? { stock: true } : {}),
          ...(asShop && rewardOn ? { reward: { amountMinor: paise(reward)!, maxVoters: Math.max(1, Math.round(Number(rewardCap) || 1)), terms: tc } } : {}),
        },
        ...(mode === 'debate'
          ? { debate: { ...(asShop && prizeOn ? { prize: { amountMinor: paise(prize)!, judge, terms: tc } } : {}) } }
          : {}),
      };
    } else if (mode === 'guess') {
      body = {
        ...base, photoUrls: photos,
        guess: {
          answerMinor: paise(answerPrice)!, revealInHours: reveal, listingId: guessItem?.id ?? null,
          ...(asShop && guessPrizeOn
            ? { prize: { amountMinor: paise(guessPrize)!, judge: guessJudge, winners: guessJudge === 'store' ? 1 : Number(guessWinners), terms: tc } }
            : {}),
        },
      };
    } else {
      body = {
        ...base,
        photoUrls: photos.slice(0, 1),
        contest: {
          title: title.trim(),
          rules: words,
          entriesHours,
          votingHours,
          judging: figmark ? 'audience' : judging,
          prizes: prizes.map((entry) => ({ amountMinor: figmark ? 0 : paise(entry.amount) ?? 0, note: entry.note.trim() })),
          ...(figmark ? { host: 'figmark' as const } : { terms: tc }),
        },
      };
    }
    // For an item still being listed: kept with its form, and posted the moment it is live.
    if (mode === 'spread' && presets.spreadLater) {
      draft.keep(body.photoUrls ?? []);
      presets.spreadLater(body);
      setBusy(false);
      return;
    }
    try {
      const { post } = await api.createPost(body);
      if (tc && prizeUsed) rememberTerms(storeId, tc);
      draft.keep([...(body.photoUrls ?? []), ...answers.map((entry) => entry.photo).filter((url): url is string => Boolean(url))]);
      onPosted(post);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not post that.');
      setBusy(false);
    }
  }

  const here = spots.map((spot, index) => ({ spot, index })).filter(({ spot }) => spot.photo === at);
  const fromCollection = photos.some((url) => fromShelf.current.has(url));
  const maxPhotos = mode === 'photo' ? (fromCollection ? SHELF_TOUR_MAX : 4)
    : mode === 'compare' ? 2 : mode === 'guess' || mode === 'question' ? 4 : 1;
  const needsPostPhotos = mode === 'photo' || mode === 'compare' || mode === 'question' || mode === 'guess'
    || mode === 'contest' || mode === 'spread' || (voting && faceOf === 'rating');
  const modes = figmark ? MODES.filter((entry) => entry.id === 'contest')
    : MODES.filter((entry) => ((entry.id !== 'contest' && entry.id !== 'guess' && entry.id !== 'spread') || asShop) && !(asService && entry.id === 'debate'));
  const heading = figmark ? '🌟 Weekly theme challenge'
    : asShop || asService ? `Post as ${storeName ?? 'your store'}` : 'Create a post';
  const blocked = missing();
  const meta = MODES.find((entry) => entry.id === mode) ?? MODES[0]!;
  const contestPrized = mode === 'contest' && !figmark && prizes.some((entry) => paise(entry.amount) || entry.note.trim());
  // Whether anything on this post is a prize, so its terms go with it.
  const prizeUsed = asShop && ((voting && rewardOn) || (mode === 'debate' && prizeOn) || (mode === 'guess' && guessPrizeOn) || contestPrized || mode === 'spread');
  const label = (list: { hours: number; label: string }[], hours: number) => list.find((entry) => entry.hours === hours)?.label ?? null;
  const prizeLine = !asShop ? null
    : mode === 'debate' && prizeOn && paise(prize) ? `${formatMoney(paise(prize)!, 'INR')} store credit for the best argument · ${judge === 'store' ? 'the shop picks' : 'most liked wins'}`
      : voting && rewardOn && paise(reward) ? `${formatMoney(paise(reward)!, 'INR')} credit for the winning side · first ${rewardCap || 1}`
        : mode === 'guess' && guessPrizeOn && paise(guessPrize)
          ? `${formatMoney(paise(guessPrize)!, 'INR')} store credit · ${guessJudge === 'store' ? 'the shop picks a winner' : Number(guessWinners) > 1 ? `the ${guessWinners} closest win` : 'the closest wins'}`
          : null;

  const photoStrip = (
    <>
      {photos.length === 0 ? (
        <button type="button" className="flexup" disabled={draft.uploading} onClick={() => files.current?.click()}>
          <Icon name="camera" size={26} />
          <strong>{draft.uploading ? 'Uploading…' : mode === 'photo' ? 'Add photos'
            : mode === 'compare' ? `Add the ${COMPARE_DEFAULTS[compareKind][0].toLowerCase()} photo, then the ${COMPARE_DEFAULTS[compareKind][1].toLowerCase()}`
              : mode === 'question' ? 'Add a photo (optional)'
                : mode === 'contest' || mode === 'spread' ? 'Add a cover photo' : 'Add the photo'}</strong>
          <span className="faint">
            {mode === 'compare' ? 'Readers drag a line across to see one become the other.'
              : mode === 'question' ? 'What is this? Is it legit? A photo helps people answer.'
              : mode === 'photo' ? 'Tap a piece in a photo to tag it — that makes it a collection flex.'
              : mode === 'contest' ? 'Optional. A good example of what you want to see.'
              : mode === 'spread' ? 'Optional. The drop, the item or the shop people are sharing.'
                : mode === 'guess' ? 'What people are pricing.' : 'Everybody rates this one.'}
          </span>
        </button>
      ) : (
        <>
          {mode === 'photo' ? (
            <div className="flexedit" onPointerUp={place} role="button" tabIndex={-1} aria-label="Tap where a piece is to tag it">
              <img loading="lazy" decoding="async" src={photos[at]} alt="Your photo" draggable={false} />
              {here.map(({ spot, index }) => (
                <span key={index} className={`hotdot hotdot--${spot.status}`}
                  style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }} aria-hidden="true">{index + 1}</span>
              ))}
              {pending && (
                <span className="hotdot hotdot--pending" style={{ left: `${pending.x * 100}%`, top: `${pending.y * 100}%` }} aria-hidden="true">+</span>
              )}
            </div>
          ) : (
            <div className="pstudio__cover"><img src={photos[at]} alt="" loading="lazy" decoding="async" /></div>
          )}
          <div className="flexstrip">
            {photos.map((url, index) => (
              <span key={url} className={`flexstrip__tile${index === at ? ' is-on' : ''}`}>
                <button type="button" className="flexstrip__pick" aria-label={`Photo ${index + 1}`}
                  onClick={() => { setAt(index); setPending(null); }}>
                  <img loading="lazy" decoding="async" src={url} alt="" />
                </button>
                <button type="button" className="flexstrip__remove" aria-label="Remove photo" onClick={() => removePhoto(index)}>
                  <Icon name="close" size={11} />
                </button>
              </span>
            ))}
            {photos.length < maxPhotos && (
              <button type="button" className="flexstrip__add" disabled={draft.uploading}
                onClick={() => files.current?.click()} aria-label="Add another photo">
                {draft.uploading ? '…' : <Icon name="plus" size={16} />}
              </button>
            )}
          </div>
          {mode === 'photo' && !pending && <p className="faint flexhint">Tap a piece in the photo to tag it.</p>}
        </>
      )}
      {mode === 'photo' && !forumId && !asShop && !asService && (
        <button type="button" className="btn btn--quiet btn--sm pstudio__shelfbtn" onClick={() => void openShelf()}>
          🗂️ {fromCollection ? 'Pick again from my collection' : 'Shelf tour from my collection'}
        </button>
      )}
    </>
  );

  const shelfPicker = touring && (
    <div className="shelfpick" role="group" aria-label="Pieces from your collection">
      <p className="shelfpick__head">
        <strong>Pick pieces for the tour</strong>
        <span className="faint">{tourPick.length}/{SHELF_TOUR_MAX}</span>
      </p>
      {!shelf ? <p className="faint">Loading your collection…</p> : shelf.length === 0 ? (
        <p className="faint">Nothing on your shelves yet. Pieces you buy here land in your collection once delivered.</p>
      ) : (
        <div className="shelfpick__grid">
          {shelf.map((item) => {
            const on = tourPick.includes(item.orderId);
            return (
              <button key={item.orderId} type="button" aria-pressed={on}
                className={`shelfpick__item${on ? ' is-on' : ''}`}
                disabled={!on && tourPick.length >= SHELF_TOUR_MAX}
                onClick={() => setTourPick((all) => (on ? all.filter((id) => id !== item.orderId) : [...all, item.orderId]))}>
                <img src={item.photos[0]} alt="" loading="lazy" decoding="async" />
                <span>{item.name}</span>
                {on && <span className="shelfpick__tick" aria-hidden="true"><Icon name="check" size={12} /></span>}
              </button>
            );
          })}
        </div>
      )}
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setTouring(false)}>Cancel</button>
        <button type="button" className="btn btn--sm" disabled={tourPick.length === 0} onClick={useShelf}>
          Use {tourPick.length || ''} piece{tourPick.length === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title={heading} onClose={onClose} layout="panel">
      <div className="pstudio">
        {modes.length > 1 && (
          <div className="pstudio__modes" role="tablist" aria-label="Kind of post">
            {modes.map((entry) => (
              <button key={entry.id} type="button" role="tab" aria-selected={mode === entry.id}
                className={`pstudio__mode${mode === entry.id ? ' is-on' : ''}`} onClick={() => switchMode(entry.id)}>
                <span aria-hidden="true">{entry.emoji}</span> {entry.label}
              </button>
            ))}
          </div>
        )}

        {view === 'edit' && (
        <div className={`pstudio__hero pstudio__hero--${meta.hue}`} key={`hero-${mode}`}>
          {/* The Grow page's cards outnumber these tabs: "What to stock next" is a
              poll and "Debate with a prize" a debate. Named as the card was, so the
              seller sees the thing they tapped, not a different-sounding tab. */}
          <span className="pstudio__heroemoji" aria-hidden="true">{mode === 'poll' && stock ? '📦' : meta.emoji}</span>
          <span className="pstudio__herocopy">
            <strong>{figmark ? 'Weekly theme challenge'
              : mode === 'poll' && stock ? 'What to stock next'
              : mode === 'debate' && prizeOn && asShop ? 'Debate with a prize' : meta.title}</strong>
            <span>{mode === 'poll' && stock
              ? 'A poll of what to bring in next. Voters get first dibs when you list it.'
              : mode === 'debate' && prizeOn && asShop ? 'Two sides, and store credit for the best argument.' : meta.line}</span>
          </span>
          {asShop && !figmark && (
            <button type="button" className="pstudio__info" aria-label={`What is ${meta.title} and when to use it`}
              onClick={() => setHelpOpen(true)}>i</button>
          )}
        </div>
        )}
        {helpOpen && (() => {
          // A stock poll and a debate with or without a prize each have their own help.
          const key = mode === 'poll' && stock ? 'stock' : mode === 'debate' ? (prizeOn && asShop ? 'debate' : 'versus') : mode;
          const title = key === 'stock' ? 'What to stock next' : key === 'debate' ? 'Debate with a prize' : key === 'versus' ? 'Debate' : meta.title;
          return <EngageHelp id={key} title={title} emoji={meta.emoji} onClose={() => setHelpOpen(false)} />;
        })()}

        <div className="pstudio__view" role="tablist" aria-label="Edit or preview">
          {(['edit', 'preview'] as const).map((entry) => (
            <button key={entry} type="button" role="tab" aria-selected={view === entry}
              className={`pstudio__viewbtn${view === entry ? ' is-on' : ''}`} onClick={() => setView(entry)}>
              <Icon name={entry === 'edit' ? 'compose' : 'eye'} size={14} /> {entry === 'edit' ? 'Edit' : 'Preview'}
            </button>
          ))}
          <span className={`pstudio__viewthumb pstudio__viewthumb--${view}`} aria-hidden="true" />
        </div>

        {view === 'preview' && (
          <div className="pstudio__preview">
            <PostPreview draft={{
              mode, text, photos, style, answers, blur, spots,
              author: asShop || asService ? storeName ?? 'Your store' : figmark ? 'Figmark' : user?.displayName ?? 'You',
              asStore: asShop || asService,
              closesLabel: closes ? label(CLOSES, closes) : null,
              compareLabels: [compareLabels[0] || COMPARE_DEFAULTS[compareKind][0], compareLabels[1] || COMPARE_DEFAULTS[compareKind][1]],
              title,
              prizes: prizes.map((entry) => ({ amountMinor: figmark ? 0 : paise(entry.amount) ?? 0, note: entry.note })),
              prizeLine,
              terms: prizeUsed ? terms.trim() || null : null,
              revealLabel: label(PHASES, reveal),
              spread: mode === 'spread' ? {
                rewardMinor: paise(perJoin) ?? 0,
                perPerson: Math.max(1, Number(perPerson) || 1),
                topMinor: topOn ? paise(topPrize) ?? 0 : 0,
                welcomeMinor: welcomeOn ? paise(welcome) ?? 0 : 0,
                goals: goals.filter((goal) => Number(goal.at) > 0)
                  .map((goal) => ({ at: Number(goal.at), creditMinor: paise(goal.credit) ?? 0, perk: goal.perk.trim() }))
                  .sort((a, b) => a.at - b.at),
                when: spreadOn === 'drop' && timing !== 'after' ? TIMING_LABELS[timing]
                  : `${label(DRIVE_HOURS, driveHours) ?? ''} left`,
                about: spreadOn === 'drop' ? (pickedDrop?.name ?? 'your live drop')
                  : spreadOn === 'listing' ? ((ownItems ?? []).find((item) => item.id === spreadItem)?.title ?? (about?.kind === 'listing' ? about.title : 'this item'))
                    : (storeName ?? 'your shop'),
              } : null,
            }} />
          </div>
        )}

        <div className="pstudio__body" key={mode} hidden={view !== 'edit'}>
          {mode === 'contest' && (
            <label className="field">
              <span>Competition name</span>
              <input value={title} maxLength={CONTEST_TITLE_MAX} onChange={(event) => setTitle(event.target.value)}
                placeholder={figmark ? 'This week: your rarest piece' : 'Best custom paint job'} />
            </label>
          )}

          <label className="field">
            <span>
              {voting || mode === 'question' ? 'The question' : mode === 'guess' ? 'What are people guessing?' : mode === 'contest' ? 'What to enter, and the rules'
                : mode === 'spread' ? 'What to tell people' : 'Say something'}
              {mode === 'photo' && <span className="faint"> (optional with a photo)</span>}
            </span>
            <textarea value={text} rows={mode === 'contest' ? 3 : 2}
              maxLength={mode === 'contest' ? CONTEST_RULES_MAX : 2000}
              onChange={(event) => setText(event.target.value)}
              placeholder={voting ? (mode === 'debate' ? 'Original or reissue: which is better?' : 'Which should I paint next?')
                : mode === 'guess' ? 'Guess the launch price for xyz action figure?'
                  : mode === 'spread' ? 'Bring a friend to Saturday’s drop - every new buyer you bring earns you credit here.'
                  : mode === 'contest' ? 'One photo of a figure you painted yourself. Judged on finish and creativity.'
                    : mode === 'question' ? 'Is this box a bootleg? The seal looks off to me.'
                      : mode === 'compare' ? 'Six hours of repaint later…'
                        : 'The grail shelf is finally complete.'} />
          </label>

          {voting && mode === 'poll' && (
            <div className="field">
              <span>How it looks</span>
              <div className="pstudio__styles" role="radiogroup" aria-label="Poll style">
                {STYLES.map((entry) => (
                  <button key={entry.id} type="button" role="radio" aria-checked={style === entry.id}
                    className={`pstudio__style pstudio__style--${entry.id}${style === entry.id ? ' is-on' : ''}`}
                    onClick={() => chooseStyle(entry.id)}>
                    <span className="pstudio__stylemark" aria-hidden="true" />
                    <strong>{entry.label}</strong>
                    <span>{entry.line}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'compare' && (
            <>
              <Choice label="What is it" value={compareKind} onChange={(kind) => setCompareKind(kind)}
                options={[{ id: 'before_after', label: '🎨 Before & after' }, { id: 'unboxing', label: '📦 Unboxing' }]} />
              <div className="pstudio__pair">
                {[0, 1].map((side) => (
                  <label key={side} className="field">
                    <span>{side === 0 ? 'First photo is' : 'Second photo is'}</span>
                    <input value={compareLabels[side]} maxLength={COMPARE_LABEL_MAX} placeholder={COMPARE_DEFAULTS[compareKind][side]}
                      onChange={(event) => setCompareLabels((all) => (side === 0 ? [event.target.value, all[1]] : [all[0], event.target.value]))} />
                  </label>
                ))}
              </div>
            </>
          )}

          {needsPostPhotos && photoStrip}
          {shelfPicker}
          <input ref={files} type="file" accept="image/*" multiple={maxPhotos > 1} hidden
            onChange={(event) => { void addPhotos(event.target.files, maxPhotos); event.target.value = ''; }} />

          {mode === 'photo' && pending && (
            <div className="hotform">
              <label className="field">
                <span>What is it?</span>
                <input autoFocus={HAS_KEYBOARD} value={spotLabel} maxLength={HOTSPOT_LABEL_MAX_CHARS}
                  onChange={(event) => setSpotLabel(event.target.value)} placeholder="Nendoroid Frieren #2367" />
              </label>
              <div className="hotform__status" role="radiogroup" aria-label="This piece is">
                {HOTSPOT_STATUSES.map((entry) => (
                  <button key={entry} type="button" role="radio" aria-checked={spotStatus === entry}
                    className={`hotchip hotchip--${entry}${spotStatus === entry ? ' is-on' : ''}`} onClick={() => setSpotStatus(entry)}>
                    {HOTSPOT_LABELS[entry]}
                  </button>
                ))}
              </div>
              <ItemPicker value={spotItem} onChange={setSpotItem} />
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn--quiet btn--sm" onClick={() => setPending(null)}>Cancel</button>
                <button type="button" className="btn btn--sm" disabled={!spotLabel.trim()} onClick={saveSpot}>Tag it</button>
              </div>
            </div>
          )}

          {mode === 'photo' && spots.length > 0 && (
            <ol className="hotlist">
              {spots.map((spot, index) => (
                <li key={index} className="hotlist__row">
                  <span className={`hotdot hotdot--${spot.status}`} aria-hidden="true">{index + 1}</span>
                  <span className="hotlist__name">{spot.label}</span>
                  <span className={`hotchip hotchip--${spot.status} is-on`}>{HOTSPOT_LABELS[spot.status]}</span>
                  <button type="button" className="iconbtn" aria-label={`Remove the tag on ${spot.label}`}
                    onClick={() => setSpots((all) => all.filter((_, i) => i !== index))}>
                    <Icon name="close" size={13} />
                  </button>
                </li>
              ))}
            </ol>
          )}

          {voting && faceOf !== 'rating' && (
            <div className={`pstudio__answers pstudio__answers--${faceOf}`}>
              {answers.map((entry, index) => (
                <div key={index} className={`pstudio__answer${faceOf === 'versus' ? ` pstudio__answer--${index === 0 ? 'a' : 'b'}` : ''}`}>
                  {(faceOf === 'photo' || faceOf === 'versus') && (
                    <button type="button" className="pstudio__answerphoto" disabled={draft.uploading}
                      onClick={() => { setAnswerAt(index); answerFiles.current?.click(); }}
                      aria-label={entry.photo ? `Change the photo for answer ${index + 1}` : `Add a photo for answer ${index + 1}`}>
                      {entry.photo ? <img src={entry.photo} alt="" loading="lazy" decoding="async" /> : (
                        <span className="debedit__empty"><Icon name="image" size={20} />{draft.uploading && answerAt === index ? 'Uploading…' : 'Add photo'}</span>
                      )}
                      {faceOf === 'versus' && <span className="debedit__tag">{index === 0 ? 'A' : 'B'}</span>}
                    </button>
                  )}
                  <div className="pstudio__answerrow">
                    <input value={entry.label} maxLength={POLL_OPTION_MAX_CHARS} aria-label={`Answer ${index + 1}`}
                      placeholder={faceOf === 'versus' ? (index === 0 ? 'Side A' : 'Side B') : `Answer ${index + 1}`}
                      onChange={(event) => setAnswer(index, { label: event.target.value })} />
                    {faceOf !== 'versus' && answers.length > POLL_MIN_OPTIONS && (
                      <button type="button" className="iconbtn iconbtn--sm" aria-label={`Remove answer ${index + 1}`}
                        onClick={() => {
                          if (entry.photo) draft.discard(entry.photo);
                          setAnswers((all) => all.filter((_, at) => at !== index));
                        }}>
                        <Icon name="close" size={12} />
                      </button>
                    )}
                  </div>
                  {(faceOf === 'photo' || faceOf === 'versus') && (
                    <ItemPicker value={entry.item} onChange={(item) => setAnswer(index, { item })} label="Linked item" />
                  )}
                </div>
              ))}
              {faceOf !== 'versus' && answers.length < POLL_MAX_OPTIONS && (
                <button type="button" className="pstudio__addanswer" onClick={() => setAnswers((all) => [...all, blank()])}>
                  <Icon name="plus" size={14} /> Add an answer
                </button>
              )}
              <input ref={answerFiles} type="file" accept="image/*" hidden
                onChange={(event) => { void answerPhoto(event.target.files?.[0]); event.target.value = ''; }} />
            </div>
          )}

          {voting && (
            <Choice label="Voting closes" value={closes} onChange={setCloses}
              options={CLOSES.filter((entry) => entry.hours > 0 || !(rewardOn && asShop)).map((entry) => ({ id: entry.hours, label: entry.label }))} />
          )}

          {mode === 'debate' && (
            <p className="pstudio__note">
              <Icon name="forum" size={14} /> Comments land on the side their writer voted for, and the most-liked argument wins a badge.
            </p>
          )}

          {voting && asShop && (
            <div className="pstudio__store">
              <p className="pstudio__storehead"><Icon name="spark" size={13} /> As {storeName ?? 'your store'}</p>
              {mode === 'debate' && (
                <Toggle on={prizeOn} onChange={setPrizeOn} title="Prize for the best argument"
                  line="Store credit at your shop. Never for picking a side — that is luck.">
                  <Rupees label="Store credit" value={prize} onChange={setPrize} />
                  <Choice label="Who decides" value={judge} onChange={setJudge}
                    options={[{ id: 'likes', label: 'Most liked' }, { id: 'store', label: 'You pick' }]} />
                  <TermsField value={terms} onChange={setTerms} />
                </Toggle>
              )}
              {mode === 'poll' && (
                <Toggle on={stock} onChange={setStock} title="Ask what to stock next"
                  line="The results show on your shop's Grow tab, under What buyers want you to stock." />
              )}
              <Toggle on={rewardOn} onChange={(on) => { setRewardOn(on); if (on && !closes) setCloses(72); }}
                title="Reward the winning voters" line="Store credit for whoever picked the winner, earliest first.">
                <div className="pstudio__pair">
                  <Rupees label="Each gets" value={reward} onChange={setReward} placeholder="50" />
                  <label className="field">
                    <span>Up to</span>
                    <input inputMode="numeric" value={rewardCap} onChange={(event) => setRewardCap(event.target.value.replace(/\D/g, ''))} />
                  </label>
                </div>
                {paise(reward) && Number(rewardCap) > 0 && (
                  <p className="faint pstudio__cost">At most {formatMoney(paise(reward)! * Number(rewardCap), 'INR')} in credit, spent at your shop.</p>
                )}
                {!(mode === 'debate' && prizeOn) && <TermsField value={terms} onChange={setTerms} />}
              </Toggle>
            </div>
          )}

          {mode === 'guess' && (
            <>
              <div className="pstudio__pair">
                <Rupees label="The real price (kept secret)" value={answerPrice} onChange={setAnswerPrice} placeholder="4500" />
                <Choice label="Reveal in" value={reveal} onChange={setReveal}
                  options={PHASES.slice(0, 3).map((entry) => ({ id: entry.hours, label: entry.label }))} />
              </div>
              <ItemPicker value={guessItem} onChange={setGuessItem} label="The item, if it is on Figmark" />
              <p className="pstudio__note"><Icon name="lock" size={14} /> Nobody sees the price or anybody&apos;s guesses until the reveal. Closest wins a badge.</p>
              {asShop && (
                <div className="pstudio__store">
                  <p className="pstudio__storehead"><Icon name="spark" size={13} /> As {storeName ?? 'your store'}</p>
                  <Toggle on={guessPrizeOn} onChange={setGuessPrizeOn} title="Reward the closest guess"
                    line="Store credit at your shop, paid when the price is out.">
                    <Rupees label="Each winner gets" value={guessPrize} onChange={setGuessPrize} placeholder="250" />
                    <Choice label="Who wins" value={guessJudge} onChange={setGuessJudge}
                      options={[{ id: 'closest', label: '🎯 The closest' }, { id: 'store', label: '🏪 You pick one' }]} />
                    {guessJudge === 'closest' ? (
                      <label className="field">
                        <span>How many winners <span className="faint">(closest first, up to {GUESS_MAX_WINNERS})</span></span>
                        <input inputMode="numeric" value={guessWinners} onChange={(event) => setGuessWinners(event.target.value.replace(/\D/g, '').slice(0, 2))} />
                      </label>
                    ) : (
                      <p className="faint pstudio__cost">Once the price is out you see the closest guesses and pick one.</p>
                    )}
                    {paise(guessPrize) && (
                      <p className="faint pstudio__cost">
                        At most {formatMoney(paise(guessPrize)! * (guessJudge === 'store' ? 1 : Math.max(1, Number(guessWinners) || 1)), 'INR')} in credit, spent at your shop.
                      </p>
                    )}
                    <TermsField value={terms} onChange={setTerms} />
                  </Toggle>
                </div>
              )}
            </>
          )}

          {mode === 'spread' && (
            <>
              <p className="pstudio__note">
                <Icon name="megaphone" size={14} /> You pay store credit for each <b>new person who joins Figmark</b> through a sharer&apos;s link. They do not need to buy.
                Use it to get new followers or fill a live drop.{' '}
                <InfoTip label="How is this different from affiliate commission?">
                  <p><b>Spread the word</b> pays for new people who join. No purchase is needed. It runs for a short time, and the reward is store credit for your shop.</p>
                  <p><b>Affiliate commission</b> pays for a sale of one item, from any buyer. It is always on, and the reward is money in the sharer&apos;s wallet. You set it on the item.</p>
                  <p>Want more people? Spread the word. Want more sales of an item? Affiliate.</p>
                </InfoTip>
              </p>
              {/* Opened from an item: it is about that item, so there is nothing to choose. */}
              {about?.kind === 'listing' ? (
                <p className="pstudio__note">
                  <span>🏷️ People share <b>{about.title || 'this item'}</b>{presets.spreadLater ? ' - it starts the moment the item is live.' : '.'}</span>
                </p>
              ) : (
                <Choice label="What are people sharing" value={spreadOn} onChange={setSpreadOn}
                  options={[{ id: 'shop', label: '🏪 Your shop' }, { id: 'drop', label: '⚡ A live drop' }, { id: 'listing', label: '🏷️ An item' }]} />
              )}
              {spreadOn === 'drop' && (
                drops === null ? <p className="faint">Loading your live drops…</p>
                  : drops.length === 0 ? <p className="pstudio__note"><Icon name="bolt" size={14} /> No live drops coming up. Plan one first, then spread the word about it.</p>
                    : (
                      <>
                        <label className="field">
                          <span>The drop</span>
                          <select value={saleId} onChange={(event) => setSaleId(event.target.value)}>
                            <option value="">Pick a live drop</option>
                            {drops.map((sale) => (
                              <option key={sale.id} value={sale.id}>
                                {sale.name} · {sale.status === 'running' ? 'running now' : sale.status === 'done' ? 'ended' : new Date(sale.openingAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                              </option>
                            ))}
                          </select>
                        </label>
                        <Choice label="When it runs" value={timing} onChange={setTiming}
                          options={(['before', 'during', 'after'] as const)
                            .filter((entry) => !(dropDone && entry !== 'after') && !(pickedDrop?.status === 'running' && entry === 'before'))
                            .map((entry) => ({ id: entry, label: TIMING_LABELS[entry] }))} />
                        <p className="faint pstudio__cost">
                          {timing === 'before' ? 'From now until the first item goes out - fill the room before it starts.'
                            : timing === 'during' ? 'From the first item until the last one goes public.'
                              : 'From when the drop ends, for as long as you pick below.'}
                        </p>
                      </>
                    )
              )}
              {spreadOn === 'listing' && about?.kind !== 'listing' && (
                <label className="field">
                  <span>The item</span>
                  <select value={spreadItem} onChange={(event) => setSpreadItem(event.target.value)}>
                    <option value="">{ownItems === null ? 'Loading your items…' : ownItems.length ? 'Pick an item' : 'Nothing up for sale'}</option>
                    {(ownItems ?? []).map((listing) => <option key={listing.id} value={listing.id}>{listing.title}</option>)}
                  </select>
                </label>
              )}
              {(spreadOn !== 'drop' || timing === 'after') && (
                <Choice label="Runs for" value={driveHours} onChange={setDriveHours}
                  options={DRIVE_HOURS.map((entry) => ({ id: entry.hours, label: entry.label }))} />
              )}
              <div className="pstudio__store">
                <p className="pstudio__storehead"><Icon name="spark" size={13} /> As {storeName ?? 'your store'}</p>
                <div className="pstudio__goals">
                  <p className="pstudio__goalshead">
                    <strong>🎯 Goals everyone unlocks together</strong>
                    <span>When the whole drive brings this many new buyers, everyone who brought someone gets it.</span>
                  </p>
                  {goals.map((goal, index) => (
                    <div key={index} className="pstudio__goal">
                      <label className="pstudio__goalat">
                        <span>At</span>
                        <input inputMode="numeric" value={goal.at} aria-label={`Goal ${index + 1}: new buyers`}
                          onChange={(event) => setGoals((all) => all.map((row, at) => (at === index ? { ...row, at: event.target.value.replace(/\D/g, '').slice(0, 4) } : row)))} />
                        <span>new buyers</span>
                      </label>
                      <span className="pstudio__moneybox pstudio__moneybox--sm">
                        <span aria-hidden="true">₹</span>
                        <input inputMode="decimal" value={goal.credit} placeholder="Credit each" aria-label={`Goal ${index + 1}: credit for each person who helped`}
                          onChange={(event) => setGoals((all) => all.map((row, at) => (at === index ? { ...row, credit: event.target.value.replace(/[^\d.]/g, '') } : row)))} />
                      </span>
                      <input className="pstudio__goalperk" value={goal.perk} maxLength={REFERRAL_PERK_MAX} placeholder="And/or a perk: mystery item, early access…"
                        aria-label={`Goal ${index + 1}: what else unlocks`}
                        onChange={(event) => setGoals((all) => all.map((row, at) => (at === index ? { ...row, perk: event.target.value } : row)))} />
                      <button type="button" className="pstudio__goalx" aria-label={`Remove goal ${index + 1}`}
                        onClick={() => setGoals((all) => all.filter((_, at) => at !== index))}>×</button>
                    </div>
                  ))}
                  <div className="pstudio__perkideas" aria-label="Perk ideas">
                    {PERK_IDEAS.map((idea) => (
                      <button key={idea} type="button" className="chip"
                        onClick={() => setGoals((all) => {
                          const empty = all.findIndex((row) => !row.perk.trim());
                          if (empty >= 0) return all.map((row, at) => (at === empty ? { ...row, perk: idea } : row));
                          if (all.length >= REFERRAL_MAX_MILESTONES) return all;
                          const last = Number(all[all.length - 1]?.at) || 0;
                          return [...all, { at: String(last ? last * 2 : 10), credit: '', perk: idea }];
                        })}>
                        + {idea}
                      </button>
                    ))}
                  </div>
                  {goals.length < REFERRAL_MAX_MILESTONES && (
                    <button type="button" className="pstudio__addanswer"
                      onClick={() => setGoals((all) => [...all, { at: String((Number(all[all.length - 1]?.at) || 5) * 2), credit: '', perk: '' }])}>
                      <Icon name="plus" size={14} /> Add a goal
                    </button>
                  )}
                </div>
                <Toggle on={welcomeOn} onChange={setWelcomeOn} title="Welcome credit for each new buyer"
                  line="The friend who joins gets it too, to spend at your shop.">
                  <Rupees label="Each new buyer gets" value={welcome} onChange={setWelcome} placeholder="50" />
                </Toggle>
                <div className="pstudio__pair">
                  <Rupees label="Credit per new buyer (optional)" value={perJoin} onChange={setPerJoin} placeholder="100" />
                  <label className="field">
                    <span>Most people per sharer</span>
                    <input inputMode="numeric" value={perPerson} onChange={(event) => setPerPerson(event.target.value.replace(/\D/g, '').slice(0, 2))} />
                  </label>
                </div>
                <Toggle on={topOn} onChange={setTopOn} title="Bonus for whoever brings the most"
                  line="Paid on top, when the timer ends.">
                  <Rupees label="Bonus" value={topPrize} onChange={setTopPrize} placeholder="500" />
                </Toggle>
                <DriveCheck items={ownItems} cards={cards}
                  amounts={{ rewardMinor: paise(perJoin) ?? 0, welcomeMinor: welcomeOn ? (paise(welcome) ?? 0) : 0 }}
                  target={spreadOn === 'listing' && spreadItem ? { kind: 'listing', listingId: spreadItem } : { kind: 'shop' }}
                  onUse={(suggestion) => {
                    setPerJoin(suggestion.rewardMinor ? String(suggestion.rewardMinor / 100) : '');
                    setWelcomeOn(suggestion.welcomeMinor > 0);
                    if (suggestion.welcomeMinor > 0) setWelcome(String(suggestion.welcomeMinor / 100));
                    if (suggestion.target.kind === 'listing') { setSpreadOn('listing'); setSpreadItem(suggestion.target.listingId); }
                    else if (spreadOn === 'listing') setSpreadOn('shop');
                  }} />
                <DriveOverlapNotes
                  overlaps={driveOverlaps(
                    { rewardMinor: paise(perJoin) ?? 0, welcomeMinor: welcomeOn ? (paise(welcome) ?? 0) : 0 },
                    driveItems(ownItems, spreadOn === 'listing' ? spreadItem : spreadOn === 'shop' ? null : undefined),
                  ).filter((overlap) => !keptOverlaps.includes(overlap.id))}
                  onPick={(id, action) => {
                    if (action === 'no_welcome') setWelcomeOn(false);
                    else if (action === 'no_per_buyer') setPerJoin('');
                    else setKeptOverlaps((all) => [...all, id]);
                  }} />
                <p className="faint pstudio__cost">
                  At most {formatMoney((paise(perJoin) ?? 0) * Math.max(1, Number(perPerson) || 1)
                    + goals.reduce((sum, goal) => sum + (paise(goal.credit) ?? 0), 0), 'INR')} per sharer
                  {topOn && paise(topPrize) ? `, ${formatMoney(paise(topPrize)!, 'INR')} once to the top sharer` : ''}
                  {welcomeOn && paise(welcome) ? `, and ${formatMoney(paise(welcome)!, 'INR')} to each new buyer` : ''}. All store credit, spent at your shop only, paid when the timer ends.
                </p>
                <TermsField value={terms} onChange={setTerms} />
              </div>
              <p className="pstudio__note">
                <Icon name="share" size={14} /> Everyone gets their own link for WhatsApp, Instagram and anywhere else. A brand-new account made through it while the timer runs counts once it verifies a phone. Followers hear it started.
              </p>
            </>
          )}

          {mode === 'contest' && (
            <>
              <Choice label="Entries open for" value={entriesHours} onChange={setEntriesHours}
                options={PHASES.map((entry) => ({ id: entry.hours, label: entry.label }))} />
              {!figmark && (
                <div className="field">
                  <span>Who picks the winners</span>
                  <div className="pstudio__judging" role="radiogroup" aria-label="Who picks the winners">
                    {(['audience', 'store', 'mixed'] as const).map((entry) => (
                      <button key={entry} type="button" role="radio" aria-checked={judging === entry}
                        className={`pstudio__judge${judging === entry ? ' is-on' : ''}`} onClick={() => setJudging(entry)}>
                        <span aria-hidden="true">{entry === 'audience' ? '🗳️' : entry === 'store' ? '🏪' : '✂️'}</span>
                        <strong>{JUDGING_LABELS[entry]}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {judging !== 'store' && (
                <Choice label="Then voting runs for" value={votingHours} onChange={setVotingHours}
                  options={PHASES.slice(0, 3).map((entry) => ({ id: entry.hours, label: entry.label }))} />
              )}
              <div className="field">
                <span>Prizes</span>
                <div className="pstudio__prizes">
                  {prizes.map((entry, index) => (
                    <div key={index} className="pstudio__prize">
                      <span className="pstudio__medal" aria-hidden="true">{PLACE_MEDALS[(index + 1) as 1 | 2 | 3]}</span>
                      {!figmark && (
                        <span className="pstudio__moneybox pstudio__moneybox--sm">
                          <span aria-hidden="true">₹</span>
                          <input inputMode="decimal" value={entry.amount} placeholder="Credit" aria-label={`Store credit for place ${index + 1}`}
                            onChange={(event) => setPrizes((all) => all.map((row, at) => (at === index ? { ...row, amount: event.target.value.replace(/[^\d.]/g, '') } : row)))} />
                        </span>
                      )}
                      <input value={entry.note} maxLength={PRIZE_NOTE_MAX} aria-label={`Anything else for place ${index + 1}`}
                        placeholder={figmark ? 'A badge, and the front of Discover' : 'Anything else? Signed print…'}
                        onChange={(event) => setPrizes((all) => all.map((row, at) => (at === index ? { ...row, note: event.target.value } : row)))} />
                    </div>
                  ))}
                  {prizes.length < CONTEST_MAX_PRIZES && (
                    <button type="button" className="pstudio__addanswer" onClick={() => setPrizes((all) => [...all, { amount: '', note: '' }])}>
                      <Icon name="plus" size={14} /> Add {prizes.length === 1 ? '2nd' : '3rd'} place
                    </button>
                  )}
                </div>
                {!figmark && (
                  <span className="faint pstudio__cost">
                    Credit goes to the winners&apos; wallets, spendable at your shop only. Up to {formatMoney(PRIZE_MAX_MINOR, 'INR')} a place.
                  </span>
                )}
              </div>
              {!figmark && contestPrized && <TermsField value={terms} onChange={setTerms} />}
              <p className="pstudio__note">
                <Icon name="users" size={14} /> One photo each, from verified phones. Copied photos are turned away. Every winner gets a badge on their page.
              </p>
            </>
          )}

          {mode !== 'contest' && mode !== 'spread' && (
            <Choice label="Blur until tapped" value={blur ?? 'none'} onChange={(value) => setBlur(value === 'none' ? null : value as PostBlur)}
              options={[{ id: 'none', label: 'No' }, ...POST_BLURS.map((kind) => ({ id: kind, label: BLUR_LABELS[kind] }))]} />
          )}
          {mode === 'question' && (
            <p className="pstudio__note"><Icon name="check" size={14} /> Mark the comment that answers it. That answer shows first, and its writer is credited.</p>
          )}

          {prizeUsed && (
            <div className="pstudio__life">
              <Choice label="Credit won here lasts" value={creditDays} onChange={setCreditDays}
                options={[{ id: 0, label: 'Never lapses' }, ...CREDIT_LIFE_DAYS.map((days) => ({ id: days, label: days % 365 === 0 ? `${days / 365} year` : `${days} days` }))]} />
              <p className="faint pstudio__cost">
                {creditDays
                  ? `Counted from when it is won. Whatever is unspent after ${creditDays} days lapses on its own.`
                  : 'Credit stays in their wallet until they spend it.'}
              </p>
            </div>
          )}

          {error && <ErrorNotice message={error} />}
        </div>

        <div className="pstudio__foot">
          <button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn--quiet pstudio__peek" onClick={() => setView(view === 'edit' ? 'preview' : 'edit')}>
            <Icon name={view === 'edit' ? 'eye' : 'compose'} size={15} /> {view === 'edit' ? 'Preview' : 'Edit'}
          </button>
          <button type="button" className="btn pstudio__go" disabled={busy || draft.uploading}
            title={blocked ?? undefined} onClick={() => void submit()}>
            {busy ? 'Posting…' : mode === 'photo' ? (spots.length ? `Post flex · ${spots.length} tagged` : 'Post')
              : mode === 'compare' ? 'Post before & after' : mode === 'question' ? 'Ask'
              : mode === 'debate' ? 'Start the debate' : mode === 'poll' ? 'Start the poll'
                : mode === 'guess' ? 'Start guessing' : mode === 'spread' ? (presets.spreadLater ? 'Start when live' : 'Start spreading') : 'Launch competition'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
