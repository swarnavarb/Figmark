import { LOCK_AFTER_SALE_NOTE } from '@shared/listing-lock';
import { FeeHint } from '../components/Billing';
import { ServiceNudge } from '../components/ServiceCards';
import { haptic } from '../haptics';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { TagInput } from '../components/PageFields';
import { PageLoading } from '../components/Feedback';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { tagKey } from '@shared/shop-tags';
import { SOURCING_LABELS, type Sourcing } from '@shared/enums';
import { hasPaymentDetails } from '@shared/payments';
import {
  CATEGORIES, MAX_PRICE_MINOR, MIN_PRICE_MINOR, MIXED, canonicalCategory, conditionTagFor, conditionValueForTag, factsOf,
  MIXABLE_FIELDS, missingFields, mixedFields, optionsOf, visibleFields, pruneAttributes, specFor, type Attributes,
} from '@shared/catalog';
import type { SavedCalc } from '@shared/profit';
import type { RouteStep } from '@shared/routes';
import type { Listing, PreOrderFullRule, PreOrderShortRule } from '@shared/models';
import { MAX_LISTING_DRAFTS, draftExpiryWords, fillFrom, type PostTemplate } from '@shared/templates';
import { PhotoManager } from '../components/PhotoManager';
import {
  PhotoGroupBox, emptyGroup, groupBody, groupPriceMinor, groupProblems, mixedProblems, type BulkFact, type MixedFact, type PhotoGroup,
} from '../components/PieceEditor';
import { CategoryFields } from '../components/CategoryFields';
import { ApiRequestError, api, type DraftCard, type PhotoDraft } from '../api';
import { ErrorNotice, Icon, Modal, Thumb, leadPhoto } from '../components/ui';
import { formatMoney } from '../format';
import { useSession } from '../session';
import { useShopDays } from '../components/StepDays';
import {
  DealClock, EtaFields, TermsFields, type TermsDraft, etaOf, shippingMinorOf, termsBody, termsDraft, termsFromTemplate, termsProblem, thenPriceProblem,
} from '../components/Buy';
import { AdvanceStrip } from '../components/MoneyParts';
import { NOT_ON_PRE_ORDER, PRE_ORDER_REFUSES, shippingOfferClash } from '@shared/offers';
import { monthIso, releaseProblem } from '@shared/preorder';
import { etaLabel } from '@shared/delivery-eta';
import { DEAL_DEFAULT_HOURS } from '@shared/deals';
import {
  LBox, OptionTiles, PreOrderBox, ToggleRow, isoInDays, showOffers, type Shape,
} from '../components/ListingForm';
import { RarityRibbon } from '../components/Quest';
import { CostSheetField, type CostSheetDraft } from '../components/CostSheetField';
import { BackBar, useGoBack } from '../components/ScrollManager';
import { OpenBusinessChooser } from '../components/OpenBusiness';
import { QuickFillPicker } from '../components/QuickFillPicker';
import { ListingCoach, type CoachInput } from '../components/ListingCoach';
import { cardBody } from '../components/OfferCenter';
import '../styles/SellPage.css';
import { Select } from '../components/Select';

/**
 * The template this browser used last.
 *
 * A convenience for one person at one keyboard, so it lives in their browser
 * rather than on their account: nothing else needs to know, and a shop's two
 * people may well list different things. Wrapped because storage throws in a
 * private window rather than returning null, and a listing screen that will
 * not open is a worse outcome than a dropdown that starts at the top.
 */
const LAST_TEMPLATE_KEY = 'figmark.lastTemplate';

function lastTemplate(): string | null {
  try {
    return window.localStorage.getItem(LAST_TEMPLATE_KEY);
  } catch {
    return null;
  }
}

function rememberTemplate(id: string): void {
  try {
    window.localStorage.setItem(LAST_TEMPLATE_KEY, id);
  } catch {
    /* A private window. The dropdown just starts at the top next time. */
  }
}

/**
 * How the item is being sold, which is the same question as where it is.
 *
 * Every import travels in a lot: the lot is what carries the stages a buyer
 * waits on, so an imported item outside one has no tracking to give them.
 * Anything not in a lot is stock already on the shelf.
 */
/**
 * What kind of thing is being listed.
 *
 * `waiting` is the one that was missing, and it is the common case in this
 * trade: an import sold before the run that will carry it has been opened. The
 * API has accepted it since routes landed - the form simply had no way to say
 * it, so every such item went up as a domestic sale and its buyer was shown a
 * three-step timeline for something crossing an ocean.
 */

/**
 * List something.
 *
 * Deliberately one screen rather than a wizard: the whole point of the Xianyu
 * pattern is that listing is a two-minute job, not a form to be endured. The
 * live preview on the right is the same card the feed renders.
 */
const DRAFT_KEY = 'figmark:sell-draft';

type SellDraft = {
  title: string; description: string; category: string; attributes?: Attributes; price: string;
  costSheet: CostSheetDraft | null; terms: ReturnType<typeof termsDraft>;
  shareToChannel: boolean; shareToFeed: boolean; preOrderMode: boolean; fillThreshold: string; preOrderDays: string;
  whenShort?: PreOrderShortRule; whenFull?: PreOrderFullRule; allowMultiple?: boolean;
  waitlistPayHours?: number; slipRefund?: boolean;
  /** Tentative release month ("2026-11"), or already released, for a pre-order. */
  release?: string; released?: boolean;
  tags: string; calc: SavedCalc | null; templateId: string; photos: PhotoDraft[];
  preLot: RouteStep[] | null; shape: Shape;
  /** Kept so older drafts still read; the form no longer files a listing into a lot. */
  lotId?: string;
  /** The listing already made from this form, when only the step after it failed. */
  createdListingId?: string | null;
  /** When it was last written, so old visits' drafts can be let go. */
  savedAt?: number;
  /** The copy of this form kept with the shop, once it has been saved as a draft. */
  serverDraftId?: string | null;
  /** A photo of several things: sold separately, as a lot, or as one item. */
  group?: PhotoGroup;
  /** Started from another item: where it is and its delivery time are asked again, never filled in. */
  askAgain?: boolean;
  /** Whether "Where is it?" has been answered since. */
  wherePicked?: boolean;
  /** Past the first step - the photo, the title, and how it is sold. */
  started?: boolean;
};

/** How many visits' drafts are kept. Each visit has its own key, and nothing else ever removed them. */
const KEEP_DRAFTS = 5;

function readDraft(key: string): SellDraft | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as SellDraft | null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: SellDraft) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    /* A private window: the form just is not kept. */
  }
}

/** Drop all but the newest few drafts, keeping the one this visit is using. */
function pruneDrafts(current: string) {
  try {
    const drafts: { key: string; at: number }[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (!key?.startsWith(`${DRAFT_KEY}:`) || key === current) continue;
      drafts.push({ key, at: readDraft(key)?.savedAt ?? 0 });
    }
    drafts.sort((a, b) => b.at - a.at)
      .slice(KEEP_DRAFTS - 1)
      .forEach(({ key }) => sessionStorage.removeItem(key));
  } catch {
    /* Storage unavailable: there is nothing kept to prune. */
  }
}

function clearDraft(key: string) {
  try {
    sessionStorage.removeItem(key);
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* Nothing kept, nothing to clear. */
  }
}

/**
 * A listing filled in before its seller was verified.
 *
 * Kept in this browser rather than this visit, because verifying is a trip
 * out to WhatsApp and an Aadhaar QR that can take a day: the form should be
 * waiting, as it was left, whenever they come back to publish it.
 */
const PENDING_KEY = 'figmark:sell-draft:pending';

function readPending(): SellDraft | null {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as SellDraft | null;
  } catch {
    return null;
  }
}

function writePending(draft: SellDraft) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    /* A private window: nothing outlives the visit. */
  }
}

/** Where the item is, which decides whether it travels in a lot at all. */
type Where = 'in_hand' | 'import' | 'preorder';
const WHERE_OPTIONS: { id: Where; icon: string; title: string; note: string }[] = [
  { id: 'in_hand', icon: '🏠', title: 'In hand', note: 'On your shelf, ready to ship' },
  { id: 'import', icon: '✈️', title: 'Importing', note: 'Coming in from abroad' },
  { id: 'preorder', icon: '📅', title: 'Pre-order', note: 'Buyers book before you import' },
];

/** The delivery time to start from when nothing better is known, by how the item comes in. */
const ETA_FALLBACK: Record<'in_hand' | 'import', { low: number; high: number }> = {
  in_hand: { low: 3, high: 5 },
  import: { low: 41, high: 48 },
};



const ETA_KEY = 'figmark:last-eta';

/** The delivery time this browser last listed with, to start the next listing from. */
function lastEta(): { minDays: number; maxDays: number } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(ETA_KEY) ?? 'null') as { minDays?: number; maxDays?: number } | null;
    return raw && Number.isInteger(raw.minDays) && Number.isInteger(raw.maxDays) ? { minDays: raw.minDays!, maxDays: raw.maxDays! } : null;
  } catch {
    return null;
  }
}

function rememberEta(eta: { minDays: number; maxDays: number }): void {
  try {
    localStorage.setItem(ETA_KEY, JSON.stringify(eta));
  } catch {
    /* Private window: the next form starts blank, which is still correct. */
  }
}

/** Comma-typed tags as a list. */
const splitTags = (text: string) => text.split(',').map((tag) => tag.trim()).filter(Boolean);

/**
 * List something - or pick up a draft where it was left.
 *
 * `?draft=` names a draft kept with the shop: it is read before the form is
 * drawn, so every field starts from it. Each visit is its own form, so
 * "publish and list another" lands on a clean one.
 */
export function SellPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const draftId = params.get('draft');
  const storeId = params.get('store') ?? undefined;
  const [kept, setKept] = useState<{ id: string; form: SellDraft; updatedAt: string } | null | 'missing'>(null);

  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    setKept(null);
    void api.draft(draftId, storeId)
      .then((result) => { if (!cancelled) setKept({ id: result.draft.id, form: result.draft.form as unknown as SellDraft, updatedAt: result.draft.updatedAt }); })
      .catch(() => { if (!cancelled) setKept('missing'); });
    return () => { cancelled = true; };
  }, [draftId, storeId]);

  if (draftId && kept === null) return <PageLoading />;
  return <SellForm key={location.key} serverDraft={draftId && kept && kept !== 'missing' ? kept : null}
    draftMissing={Boolean(draftId) && kept === 'missing'} />;
}

function SellForm({ serverDraft, draftMissing }: {
  serverDraft: { id: string; form: SellDraft; updatedAt: string } | null;
  /** The link named a draft that is gone - published, or deleted on another device. */
  draftMissing: boolean;
}) {
  const { user } = useSession();
  const navigate = useNavigate();
  // Which shop this goes into. The sell tab passes it when a store is open, so
  // a manager lists into the shop they were looking at rather than their own.
  const [params] = useSearchParams();
  const storeId = params.get('store') ?? undefined;
  // A shop somebody else owns is run from My services; your own, from the Sell tab.
  const shopHome = storeId && user && storeId !== user.id ? `/services/manage/${encodeURIComponent(storeId)}` : '/shop';
  const goBack = useGoBack(shopHome);
  // Arriving from the profit calculator's "List a new item": its selling price
  // and the costs it worked out come along.
  // A saved calculation also brings its name, where it should be shared, and
  // itself - marked with the item it became once this is published.
  const prefill = useLocation().state as {
    priceMinor?: number; costSheet?: CostSheetDraft; title?: string;
    share?: { channel: boolean; feed: boolean }; calc?: SavedCalc;
    quantity?: number; description?: string;
    /** A private deal, made from a chat: who it is for, and the chat to go back to. */
    privateDeal?: { userId: string; handle: string; displayName: string; as: string };
    /** The shop's own item a private deal starts from - sold out and expired ones too. */
    fromItem?: { id: string; title: string; priceMinor: number; state: string };
    /** The rest of the item a deal or a copy starts from (itemPrefill): shipping, advance, offers, and its steps before a lot. */
    terms?: Parameters<typeof termsDraft>[0]; preLot?: RouteStep[]; lotRouteId?: string | null;
    affiliate?: Listing['affiliate'];
    /** "List another like this": the shop's own item this new listing starts as a copy of. */
    copyOf?: { id: string; title: string };
    attributes?: Attributes;
    category?: string; condition?: string; tags?: string[]; photos?: PhotoDraft[];
    /** Stocked because a stock poll asked: its voters get first dibs. */
    fromPoll?: { channelId: string; postId: string; optionId: string | null; label: string; voters: number };
    /** "Publish and list another": the listing that just went live from the form before this one. */
    listed?: { id: string; title: string };
  } | null;
  const justListed = prefill?.listed ?? null;
  const deal = prefill?.privateDeal ?? null;
  const fromPoll = deal ? null : prefill?.fromPoll ?? null;

  // What was typed here, kept against this visit - so leaving for the
  // calculator and coming back finds the form exactly as it was left.
  const location = useLocation();
  const draftKey = `${DRAFT_KEY}:${location.key}`;
  // This visit's draft; failing that, one saved while waiting on verification -
  // unless this visit came with something of its own to list.
  const [restored] = useState(() => {
    const visit = readDraft(draftKey);
    // A draft kept with the shop, unless this visit has typed past it since.
    if (serverDraft) {
      return visit && (visit.savedAt ?? 0) > Date.parse(serverDraft.updatedAt) ? visit : { ...serverDraft.form, serverDraftId: serverDraft.id };
    }
    const pending = location.state ? null : readPending();
    // A fresh page load reuses the same visit key, so the newer of the two wins.
    return (pending?.savedAt ?? 0) > (visit?.savedAt ?? 0) ? pending : visit ?? pending;
  });

  const [title, setTitle] = useState(restored?.title ?? prefill?.title ?? '');
  const [description, setDescription] = useState(restored?.description ?? prefill?.description ?? '');
  // A draft or template may carry a category from before a rename; it is shown
  // under its current name.
  const [category, setCategory] = useState<string>(
    canonicalCategory(restored?.category ?? prefill?.category) ?? CATEGORIES[0]!);
  // Until the seller picks one, the category follows what the title says it is:
  // a "booster box" is trading cards, not the first category in the list.
  const categoryPicked = useRef(Boolean(restored?.category ?? prefill?.category));
  useEffect(() => {
    if (categoryPicked.current) return;
    const guess = categoryFromTitle(title);
    if (guess && guess !== category) {
      setCategory(guess);
      setAttributes((current) => pruneAttributes(guess, current));
    }
    // Follows the title only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);
  // What this category asks - kind, condition, original or copy, size - kept as
  // one map so a new question is an edit to the category definition and not
  // another piece of state here. A grade ("MISB") from a prefill becomes this
  // category's own wording where one stands for it.
  const [attributes, setAttributes] = useState<Attributes>(() => {
    if (restored?.attributes) return restored.attributes;
    // "Mixed" is an answer for a photo of several items; a deal is one, so it is asked again.
    if (prefill?.attributes) {
      return Object.fromEntries(Object.entries(prefill.attributes).filter(([, answer]) => !prefill.fromItem || answer !== MIXED));
    }
    const condition = conditionValueForTag(
      canonicalCategory(prefill?.category) ?? CATEGORIES[0]!, prefill?.condition);
    return condition ? { condition } : {};
  });
  // Only after a first attempt to publish, so the form does not open covered in
  // red before anybody has done anything.
  const [triedPublish, setTriedPublish] = useState(false);
  const [price, setPrice] = useState(() => restored?.price ?? (prefill?.priceMinor ? String(prefill.priceMinor / 100) : ''));
  const [costSheet, setCostSheet] = useState<CostSheetDraft | null>(restored ? restored.costSheet : prefill?.costSheet ?? null);
  /* A deal or a copy made from another item says for itself where it is and when
     it arrives: the last one's answers may not be true of this one, so neither
     is filled in, and it does not go out until both are answered. */
  const [askAgain] = useState(() => (restored ? restored.askAgain ?? false : Boolean(prefill?.fromItem || prefill?.copyOf)));
  const [wherePicked, setWherePicked] = useState(() => (restored ? restored.wherePicked ?? true : !askAgain));
  const [terms, setTerms] = useState(() => {
    const draft = restored?.terms ? { ...termsDraft(), ...restored.terms }
      : termsDraft(prefill?.terms || prefill?.quantity
        ? { ...prefill.terms, affiliate: prefill.affiliate, priceMinor: prefill.priceMinor, quantityAvailable: prefill.quantity } : undefined);
    // A shop ships most things the same way: the last delivery time it gave is the likeliest answer.
    if (!draft.etaMin && !draft.etaMax && !askAgain) {
      const last = lastEta();
      if (last) return { ...draft, etaMin: String(last.minDays), etaMax: String(last.maxDays) };
    }
    return draft;
  });
  /* The delivery time follows "Where is it?", unless the seller typed their own
     (or a quick fill set one): an import left at "3 to 5 days" promises buyers the wrong date. */
  const etaTyped = useRef(askAgain || Boolean(restored?.terms?.etaMin));
  const [etaMoved, setEtaMoved] = useState<string | null>(null);
  const [shareToChannel, setShareToChannel] = useState(restored?.shareToChannel ?? prefill?.share?.channel ?? true);
  const [shareToFeed, setShareToFeed] = useState(restored?.shareToFeed ?? prefill?.share?.feed ?? true);
  // The Create sheet's "Pre-order" opens this form already set to take them.
  const askedPreOrder = params.get('preorder') === '1';
  const [preOrderMode, setPreOrderMode] = useState(restored?.preOrderMode ?? askedPreOrder);
  const [whenShort, setWhenShort] = useState<PreOrderShortRule>(restored?.whenShort ?? 'ask');
  const [whenFull, setWhenFull] = useState<PreOrderFullRule>(restored?.whenFull ?? 'waitlist');
  const [allowMultiple, setAllowMultiple] = useState(restored?.allowMultiple ?? true);
  const [waitlistPayHours, setWaitlistPayHours] = useState(restored?.waitlistPayHours ?? 0);
  const [slipRefund, setSlipRefund] = useState(restored?.slipRefund ?? true);
  const [fillThreshold, setFillThreshold] = useState(restored?.fillThreshold ?? '20');
  /** Days until bookings close - also the item's expiry, so a pre-order has one date, not two. */
  const [preOrderDays, setPreOrderDays] = useState(restored?.preOrderDays ?? '14');
  // A month, "2026-11": an older draft may hold a day, which keeps its month.
  const [release, setRelease] = useState((restored?.release ?? '').slice(0, 7));
  const [released, setReleased] = useState(restored?.released ?? false);
  const [tags, setTags] = useState(restored?.tags ?? prefill?.tags?.join(', ') ?? '');
  /** A private deal's clock, in hours. */
  const [dealHours, setDealHours] = useState<number>(DEAL_DEFAULT_HOURS);
  const fromItem = deal ? prefill?.fromItem ?? null : null;
  const copyOf = deal ? null : prefill?.copyOf ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The saved calculation this listing is made from, marked with the item once it is published. */
  const [calc, setCalc] = useState<SavedCalc | null>(restored?.calc ?? prefill?.calc ?? null);
  const [calcs, setCalcs] = useState<SavedCalc[]>([]);

  /* Quick Fill starts on the last template used, because a shop lists forty of
     the same kind of thing a month and typing the same category, tags and two
     lines each time is how a listing screen becomes a chore. Everything it
     fills in stays editable, and "None" lets it go. */
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  // None when the form starts from an existing item: that item is the template.
  const [templateId, setTemplateId] = useState<string>(() => restored?.templateId ?? (prefill?.fromItem || prefill?.copyOf ? '' : lastTemplate() ?? ''));
  const [photos, setPhotos] = useState<PhotoDraft[]>(restored?.photos ?? prefill?.photos ?? []);
  /** What the lead photo holds, and how the seller chose to sell it. */
  const [group, setGroup] = useState<PhotoGroup>(() => {
    const kept = restored?.group;
    return kept ? { ...kept, reading: false } : emptyGroup();
  });
  /** Past the first step: a photo and a title, read, and a way of selling chosen. */
  const [started, setStarted] = useState(() => Boolean(restored && (restored.started || restored.price
    || restored.group?.mode === 'pieces' || restored.group?.mode === 'lot')));
  const [preLot, setPreLot] = useState<RouteStep[] | null>(restored ? restored.preLot ?? null : prefill?.preLot ?? null);
  /* A lot is filled from orders, never from the listing form: an older draft
     that had picked one comes back as an import waiting for its orders. */
  const [shape, setShape] = useState<Shape>(restored?.shape === 'lot' ? 'waiting' : restored?.shape ?? 'single');
  /** Everything past the basics, folded until asked for. */
  const [more, setMore] = useState(() => Boolean(prefill?.costSheet || prefill?.quantity || prefill?.terms));
  /* The listing this form already made, when publishing got that far and the
     private-deal message after it did not. Publishing again then only retries
     the message, rather than making a second copy of the item. */
  const [createdListingId, setCreatedListingId] = useState<string | null>(restored?.createdListingId ?? null);
  /** This form's copy kept with the shop, once Save draft has been pressed. */
  const [serverDraftId, setServerDraftId] = useState<string | null>(restored?.serverDraftId ?? serverDraft?.id ?? null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  /** The buyer's-eye card, opened over the form on a phone. */
  const [peek, setPeek] = useState(false);
  /** The publish bar's list of what is left, opened from its one-line summary. */
  const [needsOpen, setNeedsOpen] = useState(false);
  /** Which publish button was pressed: back to a fresh form, or on to the listing. */
  const another = useRef(false);

  useEffect(() => { pruneDrafts(draftKey); }, [draftKey]);

  /* Written a moment after typing stops rather than on every keystroke: the
     draft carries the photos too, and serialising all of it per character
     was work the form paid for while being typed into. Leaving the page
     writes whatever is still waiting, so nothing typed is lost - unless it
     was published, when there is nothing left to keep. */
  const latest = useRef<SellDraft | null>(null);
  const published = useRef(false);
  latest.current = {
    title, description, category, attributes, price, costSheet, terms, shareToChannel, shareToFeed,
    preOrderMode, fillThreshold, preOrderDays, whenShort, whenFull, allowMultiple, waitlistPayHours, slipRefund, release, released, tags, calc, templateId, photos, preLot, shape,
    createdListingId, serverDraftId, group, started, askAgain, wherePicked,
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!published.current && latest.current) writeDraft(draftKey, latest.current);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, title, description, category, attributes, price, costSheet, terms, shareToChannel, shareToFeed,
    preOrderMode, fillThreshold, preOrderDays, whenShort, whenFull, allowMultiple, waitlistPayHours, slipRefund, release, released, tags, calc, templateId, photos, preLot, shape,
    createdListingId, group, wherePicked]);
  useEffect(() => () => {
    if (!published.current && latest.current) writeDraft(draftKey, latest.current);
  }, [draftKey]);

  /* Auto save: a moment after typing stops, the form is kept with the shop
     too - on the Drafts shelf, on every device - without pressing Save. One
     save at a time; a change made while one is on its way is saved after it.
     A private deal is never a draft, and a published form has nothing to keep. */
  const [autoSave, setAutoSave] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'full'>('idle');
  const autoRef = useRef<{ running: boolean; again: boolean; last: string | null; id: string | null; full: boolean }>({
    running: false, again: false, last: null, id: restored?.serverDraftId ?? serverDraft?.id ?? null, full: false,
  });
  const busyRef = useRef(false);
  busyRef.current = busy;
  if (serverDraftId) autoRef.current.id = serverDraftId;
  const autoSaveNow = useCallback(() => {
    const auto = autoRef.current;
    if (deal || published.current || busyRef.current || !latest.current) return;
    // All the shop's draft places are taken: a new one is not kept until one is freed.
    if (auto.full && !auto.id) return;
    const form = latest.current;
    if (!form.title.trim() && form.photos.length === 0) return;
    const snapshot = JSON.stringify({ ...form, serverDraftId: null });
    if (snapshot === auto.last) return;
    if (auto.running) { auto.again = true; return; }
    auto.running = true;
    setAutoSave('saving');
    void api.saveDraft(form, auto.id, storeId)
      .then((result) => {
        // Published while this was on its way: it is no longer a draft anywhere.
        if (published.current) {
          if (result.draft.id !== auto.id) void api.deleteDraft(result.draft.id, storeId).catch(() => undefined);
          return;
        }
        auto.id = result.draft.id;
        auto.last = snapshot;
        setServerDraftId(result.draft.id);
        setAutoSave('saved');
      })
      .catch((err: unknown) => {
        if (published.current) return;
        if (err instanceof ApiRequestError && err.code === 'too_many_drafts') {
          auto.full = true;
          setAutoSave('full');
        } else setAutoSave('failed');
      })
      .finally(() => {
        auto.running = false;
        if (auto.again) { auto.again = false; autoSaveNow(); }
      });
  }, [deal, storeId]);
  useEffect(() => {
    // The form as it came back from the shop is already saved there.
    if (autoRef.current.last === null && serverDraft && latest.current) {
      autoRef.current.last = JSON.stringify({ ...latest.current, serverDraftId: null });
    }
    setAutoSave((now) => (now === 'saved' ? 'idle' : now));
    if (autoRef.current.full && !autoRef.current.id) return;
    const timer = window.setTimeout(autoSaveNow, 2500);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a draft coming back from the shop is not an edit
  }, [autoSaveNow, title, description, category, attributes, price, costSheet, terms, shareToChannel, shareToFeed,
    preOrderMode, fillThreshold, preOrderDays, whenShort, whenFull, allowMultiple, waitlistPayHours, slipRefund, release, released, tags, calc, templateId, photos, preLot, shape, group, wherePicked]);

  // Saved calculations, lots and templates are a verified seller's: an
  // unverified one is not allowed to read them, so the form does not ask.
  const canSell = Boolean(user?.capabilities.canSell);
  useEffect(() => {
    if (!canSell) return;
    void api.savedCalcs(storeId).then((result) => setCalcs(result.calcs)).catch(() => setCalcs([]));
  }, [storeId, canSell]);

  /** The tags this shop is known for, offered while listing. */
  const [shopTags, setShopTags] = useState<string[]>([]);
  const shopId = storeId ?? user?.id;
  /* How long this shop's orders really take to arrive - or the market's,
     where it has no record yet - offered as the delivery time to give. */
  const shopDays = useShopDays(shopId ?? null);
  useEffect(() => {
    if (!shopId) return;
    void api.shopTags(shopId).then((result) => setShopTags(result.tags)).catch(() => setShopTags([]));
  }, [shopId]);
  const typedTags = new Set(splitTags(tags).map(tagKey));
  const tagIdeas = shopTags.filter((tag) => !typedTags.has(tagKey(tag))).slice(0, 6);

  /** Fill the form from a saved calculation: its name, price and costs. */
  function fillFromSaved(id: string) {
    const picked = calcs.find((entry) => entry.id === id);
    if (!picked) return;
    setCalc(picked);
    setTitle(picked.title);
    if (picked.sellingPriceMinor) setPrice(String(picked.sellingPriceMinor / 100));
    setCostSheet(picked.steps.length ? { templateId: picked.templateId, templateName: picked.templateName, steps: picked.steps } : null);
  }

  useEffect(() => {
    if (!canSell) return;
    let cancelled = false;
    void api
      .templates(storeId)
      .then((result) => {
        if (cancelled) return;
        setTemplates(result.templates);
        // The last one used, when it still exists; otherwise the first.
        const remembered = result.templates.find((row) => row.id === lastTemplate());
        const chosen = remembered ?? result.templates[0];
        // Coming back to a form already filled in: leave it as it was.
        if (chosen && !restored && !prefill?.fromItem && !prefill?.copyOf) {
          setTemplateId(chosen.id);
          applyTemplate(chosen, true);
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // Once (and once more if selling opens up): re-applying on every render
    // would undo edits as they were typed.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [canSell]);

  /**
   * What the last template put in each field, so switching to another one
   * replaces what the first one wrote - including clearing a field the new
   * one leaves blank - without touching anything typed by hand since.
   */
  const applied = useRef<{ category: string; tags: string; attributes: string; description: string } | null>(null);

  /**
   * Fill the form in from a template, leaving everything editable.
   *
   * On the first, automatic fill, a field that arrived already filled in -
   * a private deal's description, the calculator's - is left as it came.
   */
  function applyTemplate(template: PostTemplate, initial = false) {
    const fill = fillFrom(template);
    const templateCategory = canonicalCategory(fill.category) ?? CATEGORIES[0]!;
    // The category's own answers; an older template knew only a grade, put
    // into this category's wording where one stands for it.
    const legacyCondition = conditionValueForTag(templateCategory, fill.condition);
    const answers = pruneAttributes(templateCategory, Object.keys(fill.attributes).length > 0
      ? fill.attributes
      : legacyCondition ? { condition: legacyCondition } : {});
    const next = {
      category: templateCategory,
      tags: fill.tags ?? '',
      attributes: JSON.stringify(answers),
      description: fill.description ?? '',
    };
    const before = applied.current;
    // Untouched since the last template (or, first time, never prefilled).
    const free = (field: keyof typeof next, current: string, prefilled = false) =>
      before ? current === before[field] : !prefilled;
    const categoryFree = free('category', category);
    if (categoryFree) setCategory(next.category);
    if (free('tags', tags)) setTags(next.tags);
    if (free('attributes', JSON.stringify(attributes))) {
      setAttributes(categoryFree
        ? answers
        // The shop chose another category by hand: only the answers that are
        // still questions there come across.
        : (current) => pruneAttributes(category, { ...current, ...answers }));
    }
    if (free('description', description, initial && Boolean(prefill?.description))) setDescription(next.description);
    applied.current = next;
    // Advance, expiry, shipping, offers and commission, when the template set them.
    // Stock is the item's own, so it is kept as the form has it.
    if (fill.terms && !(initial && prefill)) {
      if (fill.terms.deliveryEta) { etaTyped.current = true; setEtaMoved(null); }
      setTerms((current) => termsFromTemplate(current, {
        ...fill.terms!, quantityMode: current.quantityMode, quantity: Number(current.quantity) || 1,
      }));
    }
    setPreLot(template.preLotRoute?.steps ?? null);
    // The template's own answer about what it lists, which is the thing a
    // shop should not have to repeat forty times a month. A lot it once named
    // is not applied: orders go into a lot once they are placed.
    setShape(fill.sourcing === 'import' || fill.lotId ? 'waiting' : 'single');
    // Picking a quick fill by hand is an answer: it says where its items are.
    setWherePicked(true);
  }

  /** Sold piece by piece: each piece has its price, and the listing reads "from" the cheapest. */
  const separately = group.mode === 'pieces' && !deal && !preOrderMode;
  const asLot = group.mode === 'lot' && !deal && !preOrderMode;
  const priceMinor = separately || asLot ? groupPriceMinor(group) : Math.round(Number(price || 0) * 100);
  // Several items in the photo may be "Mixed" in condition or original-or-copy,
  // each item then saying its own. One item never is: the answer is asked again.
  const several = separately || asLot;
  const answers: Attributes = several ? attributes
    : Object.fromEntries(Object.entries(attributes).filter(([, answer]) => answer !== MIXED));
  const mixed: MixedFact[] = several
    ? mixedFields(category, attributes).map((field) => ({
        key: field.key as MixedFact['key'], label: field.label, options: optionsOf(field, attributes),
      }))
    : [];
  // Asked once for all the items, in the photo's editor rather than further down.
  const bulk: BulkFact[] = several
    ? visibleFields(category, attributes)
        .filter((field) => (MIXABLE_FIELDS as readonly string[]).includes(field.key))
        .map((field) => ({
          key: field.key as BulkFact['key'], label: field.label, required: Boolean(field.required),
          value: attributes[field.key] ?? '', options: optionsOf(field, attributes),
          missing: triedPublish && Boolean(field.required) && !attributes[field.key],
        }))
    : [];
  const setBulk = (key: BulkFact['key'], answer: string) => setAttributes((current) => {
    const next = { ...current };
    if (answer) next[key] = answer; else delete next[key];
    return pruneAttributes(category, next);
  });
  const groupNeeded = several ? [...groupProblems(group), ...mixedProblems(group.pieces, mixed)] : [];
  // A lot listing needs a lot; there is nothing to publish into otherwise.
  // A lot is bookkeeping the shop does when the lot is packed, which is
  // usually long after the item goes up. Nothing waits on it.
  const etaIssue = termsProblem(terms);
  // Free shipping on the item and a free-shipping offer: the offer would give nothing.
  const shippingClash = shippingOfferClash(terms.offers, shippingMinorOf(terms));
  // A deal that ends in a price rise needs that price, above the deal price.
  const thenIssue = thenPriceProblem(terms, priceMinor);
  // A pre-order books one place at a time, so an offer that counts items
  // together is taken off as soon as it is one - and the seller is told why.
  const [preOrderDropped, setPreOrderDropped] = useState(false);
  useEffect(() => {
    if (!preOrderMode || deal || !terms.offers.some((offer) => NOT_ON_PRE_ORDER.includes(offer.kind))) return;
    setTerms((current) => ({ ...current, offers: current.offers.filter((offer) => !NOT_ON_PRE_ORDER.includes(offer.kind)) }));
    setPreOrderDropped(true);
  }, [preOrderMode, deal, terms.offers]);
  useEffect(() => { if (!preOrderMode) setPreOrderDropped(false); }, [preOrderMode]);
  const releaseIssue = preOrderMode && !deal
    ? (released ? null : releaseProblem(release ? monthIso(release) : ''))
    : null;
  /** One delivery time for the item: in the pre-order box while it is one, on its own otherwise. */
  const preOrdering = preOrderMode && !deal;
  /* Said by the field the moment it is typed, not only in the line at the
     bottom: "-50" or "0" is a price no buyer can pay. */
  const priceProblem = separately || asLot || !price.trim() ? null
    : !Number.isFinite(Number(price)) ? 'Enter the price as a number.'
      : priceMinor < MIN_PRICE_MINOR ? `The price has to be at least ${formatMoney(MIN_PRICE_MINOR)}.`
        : priceMinor > MAX_PRICE_MINOR ? `The price can be at most ${formatMoney(MAX_PRICE_MINOR)}.`
          : null;
  const canPublish = title.trim().length > 2 && priceMinor >= MIN_PRICE_MINOR && priceMinor <= MAX_PRICE_MINOR && !etaIssue
    && !shippingClash && !thenIssue && groupNeeded.length === 0 && wherePicked;
  // Everything still standing between this form and a listing, said at once
  // and from the start - not one line at a time beside a button that will not press.
  const basicsNeeded = [
    title.trim().length <= 2 ? 'a title' : null,
    priceMinor < MIN_PRICE_MINOR ? (price ? `a price of at least ${formatMoney(MIN_PRICE_MINOR)}` : 'a price')
      : priceMinor > MAX_PRICE_MINOR ? `a price of at most ${formatMoney(MAX_PRICE_MINOR)}` : null,
    wherePicked ? null : 'where it is',
    etaIssue ? 'a delivery time' : null,
    shippingClash ? 'free shipping taken off the offers (the item already ships free)' : null,
    thenIssue ? 'a price after the deal, above the deal price' : null,
    ...groupNeeded,
  ].filter((text): text is string => Boolean(text));
  // The category's required questions are asked after the first press of
  // Publish, with the unanswered ones marked, rather than leaving a button
  // that will not press.
  const missing = missingFields(category, answers);
  // The grade the rest of the app understands, derived from the category's own
  // wording ("Deadstock", "New with tags") rather than asked for twice.
  const condition = conditionTagFor(category, answers) ?? 'LOOSE';
  const facts = factsOf({ category, condition, attributes: answers });
  // The lot is the answer: in one means import, out of one means in hand.
  const effectiveSourcing: Sourcing = shape === 'single' ? 'in_hand' : 'import';
  const eta = (
    <EtaFields value={terms} onChange={setTermsTyped} suggest={wherePicked ? shopDays?.delivery[effectiveSourcing] ?? null : null} sourcing={effectiveSourcing}
      inPreOrder={preOrdering} />
  );
  const chosenTemplate = templates.find((row) => row.id === templateId) ?? null;
  /** Quick Fill is on while a template is picked; its lot steps only travel then. */
  const quickFill = Boolean(chosenTemplate);
  const verified = Boolean(user?.capabilities.canSell);

  /** Where it is, as one answer. An import waits for its orders to be filed into a lot; a pre-order is an import booked first. */
  const where: Where | null = !wherePicked ? null : preOrdering ? 'preorder' : shape === 'single' ? 'in_hand' : 'import';
  function etaFor(sourcing: 'in_hand' | 'import') {
    return shopDays?.delivery[sourcing] ?? ETA_FALLBACK[sourcing];
  }
  function pickWhere(next: Where) {
    setWherePicked(true);
    setShape(next === 'in_hand' ? 'single' : 'waiting');
    if (!deal) setPreOrderMode(next === 'preorder');
    const sourcing = next === 'in_hand' ? 'in_hand' : 'import';
    if (etaTyped.current || sourcing === effectiveSourcing) return;
    const range = etaFor(sourcing);
    setTerms((current) => ({ ...current, etaMin: String(range.low), etaMax: String(range.high) }));
    setEtaMoved(`Delivery time set to ${range.low}–${range.high} days${next === 'preorder' ? ', counted from the release month' : ''}. Change it if you know better.`);
  }
  function setTermsTyped(next: TermsDraft) {
    if (next.etaMin !== terms.etaMin || next.etaMax !== terms.etaMax) { etaTyped.current = true; setEtaMoved(null); }
    setTerms(next);
  }

  /** What is switched on under "More options", said on the fold. */
  function moreSummary(): string[] {
    return [
      terms.advance ? (terms.advanceMode === 'flat' ? `₹${Number(terms.advanceFlat) || 0} advance` : `${Number(terms.advancePercent) || 20}% advance`) : null,
      terms.limited && !deal ? `Ends in ${terms.days} ${Number(terms.days) === 1 ? 'day' : 'days'}` : null,
      terms.affiliate && !deal ? 'Affiliate commission' : null,
      !deal ? (shareToChannel || shareToFeed
        ? `Posts to ${[shareToChannel && 'channel', shareToFeed && 'feed'].filter(Boolean).join(' & ')}`
        : 'Not announced') : null,
      costSheet ? 'Cost sheet' : null,
    ].filter((text): text is string => Boolean(text));
  }

  /** Keep the form with the shop: on the Drafts shelf, on every device. */
  async function saveServerDraft(): Promise<boolean> {
    if (!latest.current) return false;
    setSavingDraft(true);
    setError(null);
    try {
      const result = await api.saveDraft(latest.current, serverDraftId, storeId);
      setServerDraftId(result.draft.id);
      autoRef.current.id = result.draft.id;
      autoRef.current.last = JSON.stringify({ ...latest.current, serverDraftId: null });
      setSavedNote('Draft saved. It is on your Drafts shelf, on any device.');
      return true;
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'The draft did not save.');
      return false;
    } finally {
      setSavingDraft(false);
    }
  }

  /** Not yet verified: keep the form for later, and go and verify. */
  async function saveForLater() {
    // With the shop where it can be, and in this browser either way.
    await saveServerDraft();
    if (latest.current) writePending(latest.current);
    // Kept for later now, so this visit's own copy has nothing left to do.
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* Nothing kept. */
    }
    published.current = true;
    navigate('/verify');
  }

  const closesAt = isoInDays(preOrderDays || 14);

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!canPublish) {
      setTriedPublish(true);
      haptic('error');
      if (shippingClash && groupNeeded.length === 0 && title.trim().length > 2 && !etaIssue
        && priceMinor >= MIN_PRICE_MINOR && priceMinor <= MAX_PRICE_MINOR) {
        setMore(true);
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-offer-editor]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
        return;
      }
      if (groupNeeded.length > 0 && title.trim().length > 2) {
        document.querySelector<HTMLElement>('.pcs-edit, .pcs-pick')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (title.trim().length > 2 && priceMinor >= MIN_PRICE_MINOR && priceMinor <= MAX_PRICE_MINOR && !wherePicked) {
        const box = document.querySelector<HTMLElement>('#sell-where');
        box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        box?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
        return;
      }
      // A pre-order's delivery time sits in its own box, under "Where is it?".
      if (title.trim().length > 2 && etaIssue && preOrdering && priceMinor >= MIN_PRICE_MINOR && priceMinor <= MAX_PRICE_MINOR) {
        requestAnimationFrame(() => document.querySelector<HTMLElement>('#sell-eta input')?.focus());
        return;
      }
      document.querySelector<HTMLElement>(title.trim().length <= 2 ? '#sell-title' : etaIssue && priceMinor >= MIN_PRICE_MINOR && priceMinor <= MAX_PRICE_MINOR ? '#sell-eta input' : '#sell-price')
        ?.focus();
      return;
    }
    if (releaseIssue) {
      setError(releaseIssue);
      haptic('error');
      document.querySelector<HTMLElement>('#sell-preorder')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (missing.length > 0) {
      setTriedPublish(true);
      setError(`Still to answer: ${missing.map((field) => field.label.replace(/\?$/, '').toLowerCase()).join(', ')}.`);
      // Straight to the first one, rather than a list to go and look for.
      haptic('error');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('.attr.is-missing');
        if (!first) return;
        first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        first.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
        first.classList.remove('is-nudged');
        void first.offsetWidth;
        first.classList.add('is-nudged');
      }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Made already, on an earlier try whose deal message failed: only the
      // message is still owed, and a second listing would be a duplicate.
      const listingId = createdListingId ?? (await api.createListing({
        title: title.trim(),
        description: description.trim(),
        category,
        condition,
        attributes: answers,
        priceMinor,
        // A pre-order has no fixed count, and its bookings-close date is
        // the date it comes down.
        ...(preOrderMode && !deal
          ? { ...termsBody({ ...terms, quantityMode: 'multiple' }), expiresAt: closesAt }
          // Left empty, the box shows a 1, and that is what it means.
          : termsBody({ ...terms, quantity: terms.quantity.trim() || '1' })),
        bundle: false,
        // A photo of several things: each piece priced, or a counted lot.
        ...(separately || asLot ? groupBody(group) : {}),
        // Sold as one item, what was found in the lead photo still goes with it: the fee counts it.
        ...(!separately && !asLot && !deal && !preOrderMode && group.photoUrl === ((photos.find((photo) => photo.isPrimary) ?? photos[0])?.url ?? null) ? groupBody(group) : {}),
        // A private deal is never announced: only its buyer ever sees it.
        shareToChannel: deal ? false : shareToChannel,
        shareToFeed: deal ? false : shareToFeed,
        // Never a commission item, and on a clock of hours rather than days.
        ...(deal ? {
          privateFor: deal.userId,
          affiliateMinor: null, affiliateOffMinor: null,
          expiresAt: new Date(Date.now() + dealHours * 3_600_000).toISOString(),
          ...(fromItem ? { dealFromId: fromItem.id } : {}),
        } : {}),
        costSheet,
        preOrder: preOrderMode && !deal
          ? {
              fillThreshold: Math.max(2, Number(fillThreshold) || 2),
              cutoffAt: closesAt,
              whenShort,
              whenFull,
              allowMultiple,
              waitlistPayHours: whenFull === 'waitlist' ? waitlistPayHours : 0,
              slipRefund,
              ...(released ? { released: true } : release ? { releaseAt: monthIso(release) } : {}),
            }
          : null,
        sourcing: effectiveSourcing,
        // Orders go into a lot once they are placed, never the listing itself.
        lotId: null,
        ...(storeId ? { storeId } : {}),
        ...(fromPoll ? { fromPoll: { channelId: fromPoll.channelId, postId: fromPoll.postId, optionId: fromPoll.optionId } } : {}),
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        photos: photos.map((photo) => ({
          blobName: photo.blobName,
          url: photo.url,
          isPrimary: photo.isPrimary,
        })),
        // From the quick fill, or from the item this was made from while it is an import too.
        ...((quickFill || (askAgain && effectiveSourcing === 'import')) && preLot
          ? { preLotSteps: preLot.map((step) => ({ name: step.name, description: step.description })) }
          : {}),
        ...(quickFill && chosenTemplate?.lotRouteId ? { lotRouteId: chosenTemplate.lotRouteId }
          : askAgain && !quickFill && prefill?.lotRouteId ? { lotRouteId: prefill.lotRouteId } : {}),
      })).listing.id;
      const eta = etaOf(terms);
      if (eta) rememberEta(eta);
      // Loyalty cards picked under Offers & rewards: the item joins each, now that it exists.
      if (!deal && terms.loyaltyCardIds?.length) await joinCards(listingId, terms.loyaltyCardIds);
      // Spread the word set up for this item before it existed: started now, about it.
      if (!deal && terms.spreadLater?.referral && !createdListingId) {
        await api.createPost({ ...terms.spreadLater, referral: { ...terms.spreadLater.referral, target: { kind: 'listing', listingId } } })
          .catch(() => undefined);
      }
      if (!createdListingId) {
        setCreatedListingId(listingId);
        // Remembered for the next item, which is the point of a template.
        if (quickFill) rememberTemplate(templateId);
        if (calc) {
          await api.saveCalc({ ...calc, listingId }, storeId).catch(() => undefined);
        }
      }
      if (deal) {
        // The item is made; the deal card in the chat is what the buyer opens it from.
        try {
          await api.sendMessage(deal.handle, '', deal.as, { kind: 'offer', listingId });
        } catch (err) {
          setError(`The item is made, but the deal was not sent to ${deal.displayName}: ${
            err instanceof ApiRequestError ? err.message : 'the message did not go through'
          }. Send it again - the item will not be made twice.`);
          return;
        }
        published.current = true;
        clearDraft(draftKey);
        if (serverDraftId) await api.deleteDraft(serverDraftId, storeId, true).catch(() => undefined);
        navigate(`/messages/${encodeURIComponent(deal.handle)}?as=${encodeURIComponent(deal.as)}`, { replace: true });
        return;
      }
      published.current = true;
      clearDraft(draftKey);
      // Published, so it is no longer a draft anywhere.
      if (serverDraftId) await api.deleteDraft(serverDraftId, storeId, true).catch(() => undefined);
      if (another.current) {
        // A clean form for the next one, saying what just went up.
        navigate(`/sell${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, { replace: true, state: { listed: { id: listingId, title: title.trim() } } });
        return;
      }
      navigate(`/listing/${listingId}`, { state: { published: true } });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not publish this listing.');
    } finally {
      setBusy(false);
    }
  }

  // Items are listed from a shop. Say so here rather than letting the form be
  // filled in and refused on publish.
  if (!storeId && user && user.sellerProfile === null) {
    return (
      <main className="page">
        <div className="page__head">
          <div>
            <h1>Open a business</h1>
            <p className="muted">Sell items from a store, ship parcels as a freight forwarder, or take commissions as an artist.</p>
          </div>
        </div>
        <OpenBusinessChooser />
      </main>
    );
  }

  const previewCard = (
    <div className="qloot qloot--new">
      <Thumb seed={title || 'preview'} label={title || 'Your listing'} photo={leadPhoto({ photos })}
        className="thumb qloot__art">
        <RarityRibbon tier="new" />
        <span className="qgrade">{answers['condition'] ? facts.condition : 'Pick a condition'}</span>
        {preOrderMode && !deal && <span className="qsticker-tag">Pre-order</span>}
      </Thumb>
      {terms.advance && (terms.advanceMode === 'flat'
        ? <AdvanceStrip percent={null} flatMinor={Math.round((Number(terms.advanceFlat) || 0) * 100)} />
        : <AdvanceStrip percent={Number(terms.advancePercent) || 20} />)}
      <div className="qloot__body">
        <span className="qloot__title">{title || 'Your listing title'}</span>
        <span className="qloot__price">{priceMinor > 0 ? formatMoney(priceMinor) : '₹—'}</span>
        <span className="qloot__meta">
          {wherePicked && <><b className={effectiveSourcing === 'in_hand' ? 'qok' : ''}>{SOURCING_LABELS[effectiveSourcing]}</b>{' · '}</>}
          {category}
          {facts.authenticity && <>{' · '}<b className={facts.authenticity.genuine ? 'qok' : ''}>{facts.authenticity.label}</b></>}
          {facts.size && <>{' · '}{facts.size}</>}
        </span>
        <span className="qloot__foot">
          <span className="faint">just now</span>
          <span className="qcrest">{user?.sellerProfile?.storefrontName ?? user?.displayName ?? 'You'}</span>
        </span>
      </div>
    </div>
  );

  // A new listing starts with only its photo and title; the rest follows once
  // the photo is read and a way of selling it is chosen. A deal, a pre-order
  // or a listing made from another starts with everything.
  const showRest = !(verified && !deal && !preOrderMode && !prefill) || started;

  /* What would help this listing sell, worked out from the form as it stands. */
  const coachInput: CoachInput = {
    photos: photos.length, title, priceMinor, missingDetails: missing.length, description,
    tags: splitTags(tags).length, hasEta: Boolean(etaOf(terms)),
    hasPerk: terms.offers.length > 0 || terms.shipping === 'free',
  };
  // The offers live under "More options": opened before the coach goes there.
  const beforeGo = (target: string) => { if (target === 'sell-offers' && !more) setMore(true); };

  return (
    <main className="page">
      <BackBar onBack={goBack} title={deal ? `Private deal for ${deal.displayName}` : 'List an item'} />
      <div className="page__head">
        <div>
          {deal && (
            <p className="muted">Only {deal.displayName} can see and buy this. It never appears in your shop, channel or the feed - once bought it is a normal order.</p>
          )}
          {copyOf && (
            <p className="dealfrom">
              A copy of <b>{copyOf.title}</b>, photos and all. Say where this one is and its delivery time, change
              what differs - size, colour, price, how many - and publish. <Link to={`/listing/${encodeURIComponent(copyOf.id)}`}>The original</Link> stays as it is.
            </p>
          )}
          {fromItem && (
            <p className="dealfrom">
              Made from <b>{fromItem.title}</b>
              {fromItem.state !== 'live' && <span className="dealfrom__state">{fromItem.state === 'bought' ? 'sold out' : fromItem.state}</span>}
              {' '}· was {formatMoney(fromItem.priceMinor)}. Filled in from it, except where it is and the delivery time: pick those again. Change anything else you like - the original stays as it is.
            </p>
          )}
        </div>
      </div>

      {/* Listing is closed until the account is verified. Say so before the
          form is filled in - and let it be filled in anyway, kept as a draft. */}
      {user && !verified && (
        <p className="notice notice--info" style={{ marginBottom: 20 }}>
          You can fill this in now - it is kept as a draft in this browser. It goes live once your email, WhatsApp
          and Aadhaar are verified. <Link to="/verify">Verify now</Link>
        </p>
      )}

      {/* Nothing can be bought from a shop that has not said where the money
          goes, so publishing waits for it. Say so before the form is filled in. */}
      {user && !storeId && user.sellerProfile && !hasPaymentDetails(user.sellerProfile.payment) && (
        <p className="notice notice--warn" role="status" style={{ marginBottom: 20 }}>
          <b>Add your payment details before you publish.</b> Buyers pay you directly, so they need your UPI id,
          QR code or bank account - without one, nobody could pay for this item.{' '}
          <Link to="/shop?tab=storefront&focus=paid">Add payment details</Link>
        </p>
      )}

      {justListed && (
        <p className="notice notice--ok" role="status" style={{ marginBottom: 20 }}>
          <b>{justListed.title}</b> is live. <Link to={`/listing/${encodeURIComponent(justListed.id)}`}>See it</Link> - or list the next one below.
        </p>
      )}
      {draftMissing && (
        <p className="notice notice--info" style={{ marginBottom: 20 }}>
          That draft is no longer kept - it was published or deleted. This is a fresh form.
        </p>
      )}

      {fromPoll && (
        <p className="notice notice--ok" style={{ marginBottom: 20 }}>
          🗳️ Stocking <b>{fromPoll.label}</b> from your stock poll. The {fromPoll.voters === 1 ? 'person who' : `${fromPoll.voters} people who`} voted
          for it get first dibs for 24 hours and are told the moment it is listed.
        </p>
      )}

      <div className="sellgrid">
        {/* "Where is it?" is not a box the browser can ask for, so while it waits
            for an answer the form does its own asking, top to bottom. */}
        <form className="sellform sellsteps" onSubmit={publish} noValidate={!wherePicked}>
          {/* Quick Fill first, because it fills in most of what is below it,
              and already on the last template used. A row of names to tap
              rather than a switch and a dropdown: one tap, and "None" to let
              it go. */}
          {!deal && !serverDraftId && !title.trim() && photos.length === 0 && (
            <DraftStart storeId={storeId} />
          )}

          {verified && showRest && (
            <LBox icon="⚡" title="Quick fill" hint="Start from a quick fill - everything stays editable.">
              <QuickFillPicker templates={templates} value={quickFill ? templateId : ''}
                onPick={(template) => { setTemplateId(template.id); applyTemplate(template); }}
                onNone={() => { setTemplateId(''); setPreLot(prefill?.preLot ?? null); }} />
              {calcs.length > 0 && (
                <Select value={calc?.id ?? ''} aria-label="From your saved items" onChange={(e) => fillFromSaved(e.target.value)}>
                  <option value="">🧮 Fill from a saved calculation…</option>
                  {calcs.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.title} · {formatMoney(entry.sellingPriceMinor)}{entry.listingId ? ' (listed)' : ''}
                    </option>
                  ))}
                </Select>
              )}
            </LBox>
          )}

          {/* The start: a photo and a title. From them Figmark reads what is for
              sale - one item, copies of one, or different items - and offers
              the ways to sell that fit, before anything else is asked. */}
          <div id="sell-photos">
          <LBox icon="📸" title="Photo and title" hint={showRest ? undefined : 'Start with a clear photo and a title buyers would search for.'}>
            {verified
              ? <PhotoManager photos={photos} onChange={setPhotos} label={null} />
              : <span className="lbox__hint">Add photos once you are verified - the rest of the draft is kept.</span>}
            <label className="field">
              <span>Title</span>
              <input id="sell-title" value={title} onChange={(e) => setTitle(e.target.value)}
                placeholder={separately ? 'Marvel Legends lot - pick what you want' : asLot ? 'Marvel Legends lot of 12' : 'e.g. Hot Toys Terminator 1/6, or Funko Pop Groot x3'} aria-invalid={triedPublish && title.trim().length <= 2 ? true : undefined} />
            </label>
            {verified && !deal && !preOrderMode && (
              <PhotoGroupBox photoUrl={(photos.find((photo) => photo.isPrimary) ?? photos[0])?.url ?? null}
                group={group} onChange={setGroup} title={title} category={category}
                onStock={(count) => setTerms((current) => ({ ...current, quantityMode: 'fixed', quantity: String(count) }))}
                onContinue={() => setStarted(true)} mixed={mixed} bulk={bulk} onBulk={setBulk} />
            )}
          </LBox>
          </div>

          {showRest && !deal && <ListingCoach input={coachInput} compact className="lcoach--inform" beforeGo={beforeGo} />}

          {showRest && (<div className="sellform__rest">
          <div id="sell-pricebox">
          <LBox icon="💰" title="Price and stock" hint={separately || asLot ? undefined : 'Tip: a round price just under a mark (₹1,450 not ₹1,500) feels like a deal.'}>
            {/* Price and stock side by side: the two numbers every listing has.
                Stock used to sit under "More options", three taps from here. */}
            {separately || asLot ? (
              <p className="feehint">{separately
                ? <>Each item has its own price above. Buyers see <b>from {priceMinor > 0 ? formatMoney(priceMinor) : '₹—'}</b>, and sold items are crossed out on the photo.</>
                : <>Sold as one set for <b>{priceMinor > 0 ? formatMoney(priceMinor) : '₹—'}</b>, priced above.</>}</p>
            ) : (<>
            <div className="field-row sellnums">
              <label className="field">
                <span>Price (₹)</span>
                <input id="sell-price" type="number" min="1" step="1" value={price} inputMode="numeric"
                  onChange={(e) => setPrice(e.target.value)} placeholder="1450"
                  aria-invalid={priceProblem || (triedPublish && (priceMinor < MIN_PRICE_MINOR || priceMinor > MAX_PRICE_MINOR)) ? true : undefined}
                  aria-describedby={priceProblem ? 'sell-price-problem' : undefined} />
                {priceProblem && <span id="sell-price-problem" className="field__error" role="alert">{priceProblem}</span>}
              </label>
              {!(preOrderMode && !deal) && (
                <div className="field">
                  <label htmlFor="sell-stock">In stock</label>
                  <input id="sell-stock" type="number" inputMode="numeric" min="1" step="1"
                    value={terms.quantityMode === 'multiple' ? '' : terms.quantity}
                    placeholder={terms.quantityMode === 'multiple' ? 'Not counted' : '1'}
                    disabled={terms.quantityMode === 'multiple'}
                    onChange={(e) => setTerms({ ...terms, quantity: e.target.value })} />
                  <label className="checkline">
                    <input type="checkbox" checked={terms.quantityMode === 'multiple'}
                      onChange={(e) => setTerms({ ...terms, quantityMode: e.target.checked ? 'multiple' : 'fixed' })} />
                    No fixed count
                  </label>
                </div>
              )}
            </div>
            <FeeHint kind="shop" priceMinor={priceMinor} />
            </>)}
          </LBox>
          </div>

          <LBox icon="📝" title="Details" hint="What buyers filter and search by.">
            {/* What is it? Tags, not a dropdown: every category is visible at
                once, and the line under them says what lives in the one picked. */}
            <div id="sell-details" className="selldetails">
            <div className="field" role="group" aria-label="Category">
              <span>Category</span>
              <div className="tags tags--scroll">
                {CATEGORIES.map((entry) => (
                  <button key={entry} type="button" className={`tag${category === entry ? ' is-on' : ''}`}
                    aria-pressed={category === entry}
                    onClick={() => {
                      categoryPicked.current = true;
                      setCategory(entry);
                      setAttributes((current) => pruneAttributes(entry, current));
                    }}>
                    {entry}
                  </button>
                ))}
              </div>
              <span className="field__hint">{specFor(category)?.blurb}</span>
            </div>
            {/* The questions this category asks. A shirt has a size and a figure
                has a box grade; one shared form asked everybody the wrong things. */}
            <CategoryFields category={category} value={attributes} onChange={setAttributes}
              showMissing={triedPublish} hide={several ? MIXABLE_FIELDS : []} />
            </div>
            <label className="field">
              <span>Description</span>
              <textarea id="sell-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3}
                placeholder="What's in the box, any marks or wear, how it ships…" />
            </label>
            {/* Chips, not a comma-typed line: each tag is one thing to add or
                take off, and the shop's own tags are one tap each. */}
            <div id="sell-tags">
            <TagInput value={splitTags(tags)} onChange={(next) => setTags(next.join(', '))} ideas={tagIdeas}
              hint="Words buyers search for: resin, sealed, 1/7 scale." fullHint="Six tags is the most a listing carries." />
            </div>
          </LBox>

          {/* One question - where is it? An import is not put in a lot here:
              its orders are, from Orders, once people have bought it. */}
          <div id="sell-where">
          <LBox icon="🚚" title="Where is it?" hint={wherePicked ? undefined : 'Pick one for this item - it is not copied from the last one.'}>
            <OptionTiles label="Where is it?" value={where} onChange={pickWhere}
              options={deal ? WHERE_OPTIONS.filter((option) => option.id !== 'preorder') : WHERE_OPTIONS} />
            {!wherePicked && triedPublish && <p className="field__error" role="alert" style={{ margin: 0 }}>Pick where it is.</p>}
            {etaMoved && <p className="field__hint" role="status" style={{ margin: 0 }}>⏱️ {etaMoved}</p>}
            {where === 'import' && (
              <p className="field__hint" style={{ margin: 0 }}>
                Buyers see it as an import. Once orders come in, add them to a lot from Orders — a pre-order’s bookings go in together, in one go.
              </p>
            )}
            {/* The seller is the one who brings an import in, so this is where a forwarder is some use. */}
            {where && where !== 'in_hand' && <ServiceNudge kind="forwarder" lead="Need it shipped in? Compare forwarders" />}
          </LBox>
          </div>

          {/* A pre-order is an answer to "Where is it?", not an extra under
              "More options": its rules sit right under the choice. */}
          {preOrdering && (
            <PreOrderBox on={preOrderMode} onToggle={(on) => pickWhere(on ? 'preorder' : 'import')}
              units={fillThreshold} onUnits={setFillThreshold}
              closes={preOrderDays} onCloses={setPreOrderDays}
              whenShort={whenShort} onWhenShort={setWhenShort} whenFull={whenFull} onWhenFull={setWhenFull}
              allowMultiple={allowMultiple} onAllowMultiple={setAllowMultiple}
              waitlistPayHours={waitlistPayHours} onWaitlistPayHours={setWaitlistPayHours}
              slipRefund={slipRefund} onSlipRefund={setSlipRefund}
              release={release} onRelease={setRelease} released={released} onReleased={setReleased}
              delivery={<div id="sell-eta">{eta}</div>}
              eta={etaLabel(etaOf(terms))}
              onShowOffers={() => { setMore(true); requestAnimationFrame(showOffers); }}
              notice={preOrderDropped ? <p className="notice notice--warn" role="status">{PRE_ORDER_REFUSES} It was taken off this item.</p> : null} />
          )}

          {/* Asked of every item: it is what buyers ask first. A pre-order asks
              it inside its own box instead, next to the release it waits on. */}
          {!preOrdering && <div id="sell-eta">{eta}</div>}

          {deal && <DealClock hours={dealHours} onChange={setDealHours} />}

          {/* Everything a first listing can do without: folded, with what is
              switched on said on the fold so nothing set is hidden. */}
          <button type="button" className="disclose sellmore" aria-expanded={more} onClick={() => setMore(!more)}>
            <Icon name={more ? 'down' : 'right'} size={14} />
            <span>More options</span>
            <span className="sellmore__chips">
              {moreSummary().map((text) => <span key={text} className="sellmore__chip">{text}</span>)}
            </span>
          </button>

          {more && (
            <>
              <TermsFields value={terms} onChange={setTerms} preOrder={preOrderMode && !deal} privateDeal={Boolean(deal)} priceMinor={priceMinor} withEta={false} withStock={false} cardsAfterPublish={!deal} itemTitle={title.trim()}
                onShowPreOrder={deal ? undefined : () => pickWhere('preorder')} />

              {/* Telling people is part of listing, not a second job to remember
                  afterwards. Both on unless the seller says otherwise. */}
              {!deal && (
                <LBox icon="📣" title="Tell people">
                  <ToggleRow icon="💬" title="Post in your channel" hint="Your followers see it in the room."
                    checked={shareToChannel} onChange={setShareToChannel} />
                  <ToggleRow icon="🌐" title="Post in the feed" hint="Everyone who follows you sees it."
                    checked={shareToFeed} onChange={setShareToFeed} />
                </LBox>
              )}

              {verified && <CostSheetField value={costSheet} onChange={setCostSheet} sellingPriceMinor={priceMinor} shop={storeId} />}
            </>
          )}

          </div>)}

          {error && <ErrorNotice message={error} />}

          {savedNote && !error && <p className="notice notice--ok" role="status">{savedNote}</p>}

          {/* Said before it goes live: once bought, it stays the item that was bought. */}
          {showRest && verified && <p className="sellform__lock">🔒 {LOCK_AFTER_SALE_NOTE}</p>}

          {/* Pinned to the bottom of a phone screen, so it is never a scroll away. */}
          {showRest && (<>
          <div className="sellform__bar">
            {/* One short line, never three: what is left, tapped open for the list. */}
            {(() => {
              const needs = verified ? [...basicsNeeded, ...missing.map((field) => field.label.replace(/\?$/, '').toLowerCase())] : [];
              const full = autoSave === 'full' && !serverDraftId;
              if (needs.length === 0 && !full) return null;
              return (
                <>
                  <div className="sellbar__status">
                    {needs.length > 0 && (
                      <button type="button" className={`sellbar__needs${triedPublish ? ' is-shown' : ''}`} aria-expanded={needsOpen}
                        onClick={() => setNeedsOpen(!needsOpen)}>
                        <b>{needs.length} left</b>
                        <span className="sellbar__first">{needs[0]}{needs.length > 1 ? ` +${needs.length - 1}` : ''}</span>
                        <Icon name={needsOpen ? 'down' : 'up'} size={12} />
                      </button>
                    )}
                    {full && (
                      <span className="sellbar__full" role="status" title={`Your ${MAX_LISTING_DRAFTS} drafts are full, so this one is not saved.`}>
                        Drafts full - not saved
                        {shopHome === '/shop' && <>{' · '}<Link to="/shop?tab=items&shelf=drafts">Free one</Link></>}
                      </span>
                    )}
                  </div>
                  {needsOpen && needs.length > 0 && (
                    <ul className="sellbar__list" role="status">
                      {needs.map((text) => <li key={text}>{text}</li>)}
                    </ul>
                  )}
                </>
              );
            })()}
            <div className="sellform__btns">
              <button type="button" className="btn btn--ghost sellform__peek" onClick={() => setPeek(true)}>Preview</button>
              {!deal && (
                <button type="button" className="btn btn--ghost" disabled={savingDraft || busy}
                  onClick={() => void saveServerDraft()}>
                  {savingDraft || autoSave === 'saving' ? 'Saving…' : autoSave === 'saved' ? 'Saved ✓' : 'Save'}
                </button>
              )}
              {verified ? (
                <button type="submit" className="btn sellform__go sellgo" disabled={busy} onClick={() => { another.current = false; }}>
                  {busy ? (deal ? 'Sending…' : 'Publishing…') : deal ? 'Send private deal' : 'Publish'}
                </button>
              ) : (
                <button type="button" className="btn sellform__go" disabled={savingDraft} onClick={() => void saveForLater()}>
                  Save and verify
                </button>
              )}
            </div>
          </div>
          {/* Under the bar rather than in it: the bar stays one row on a phone. */}
          {verified && !deal && (
            <button type="submit" className="linkbtn sellform__again" disabled={busy} onClick={() => { another.current = true; }}>
              Publish and list another
            </button>
          )}
          </>)}
        </form>

        {/* The same card the Buy tab draws, so what the seller sees here is
            what a buyer will scroll past. Beside the form on a wide screen;
            behind the Preview button on a phone, where it used to sit under
            the whole form. */}
        <aside className="sellpreview" hidden={!showRest}>
          {!deal && <ListingCoach input={coachInput} beforeGo={beforeGo} />}
          <span className="lbox__hint">How buyers see it</span>
          {previewCard}
        </aside>
      </div>

      {/* Over the listing, not instead of it: the half-filled form waits
          underneath and the new lot comes back already picked. */}
      {peek && (
        <Modal title="How buyers see it" onClose={() => setPeek(false)}>
          <div className="sellpeek">{previewCard}</div>
        </Modal>
      )}
    </main>
  );
}

/** Add a new item to the loyalty cards picked for it. A card that will not take it leaves the item listed. */
async function joinCards(listingId: string, cardIds: readonly string[]): Promise<void> {
  const cards = await api.myLoyaltyCards().then((result) => result.cards).catch(() => []);
  await Promise.all(cards
    .filter((card) => cardIds.includes(card.id) && card.listingIds && !card.listingIds.includes(listingId))
    .map((card) => api.saveLoyaltyCard(cardBody(card, [...card.listingIds!, listingId])).catch(() => undefined)));
}

/**
 * Start from a draft: the shop's saved drafts, on a fresh form, one tap each.
 * Hidden once the form has a title or a photo, so it never gets in the way of
 * a listing already being typed.
 */
function DraftStart({ storeId }: { storeId?: string }) {
  const [drafts, setDrafts] = useState<DraftCard[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void api.drafts(storeId).then((result) => { if (!cancelled) setDrafts(result.drafts); }).catch(() => { if (!cancelled) setDrafts([]); });
    return () => { cancelled = true; };
  }, [storeId]);
  if (!drafts || drafts.length === 0) return null;
  const store = storeId ? `store=${encodeURIComponent(storeId)}&` : '';
  return (
    <LBox icon="📝" title="Start from a draft" hint={`${drafts.filter((draft) => !draft.imported).length} of ${MAX_LISTING_DRAFTS} drafts saved${drafts.some((draft) => draft.imported) ? `, plus ${drafts.filter((draft) => draft.imported).length} imported` : ''}. Pick one to carry on, or start fresh below.`}>
      <div className="draftstart">
        {drafts.map((draft) => (
          <Link key={draft.id} className="draftstart__item" to={`/sell?${store}draft=${encodeURIComponent(draft.id)}`}>
            <Thumb seed={draft.id} label={draft.title || 'Draft'} photo={draft.photoUrl ? { url: draft.photoUrl } : null} className="thumb draftstart__art" />
            <span className="draftstart__text">
              <b>{draft.title || 'Untitled draft'}</b>
              <span>{[draft.priceMinor ? formatMoney(draft.priceMinor) : null, draftExpiryWords(draft.createdAt)].filter(Boolean).join(' · ')}</span>
            </span>
          </Link>
        ))}
      </div>
    </LBox>
  );
}

/** Words in a title that say which category it is, checked in order. */
const TITLE_CATEGORIES: [RegExp, string][] = [
  [/\b(booster|tcg|trading card|elite trainer|etb|card ?game|pok[eé]mon cards?|yu-?gi-?oh|one piece card|psa ?\d|bgs|graded card|sealed pack|display box)\b/i, 'Trading cards'],
  [/\b(gunpla|model kit|master grade|real grade|high grade|\bmg\b|\brg\b|\bhg\b|pg unleashed)\b/i, 'Model kits'],
  [/\b(sneakers?|jordan|yeezy|dunk|air max|new balance)\b/i, 'Sneakers'],
  [/\b(manga|light novel|artbook|art book|volume \d+)\b/i, 'Books & manga'],
  [/\b(ps5|ps4|xbox|switch|nintendo|console|game boy)\b/i, 'Games & consoles'],
  [/\b(nendoroid|figma|figure|figuarts|statue|scale figure|pop up parade)\b/i, 'Figures'],
];

function categoryFromTitle(title: string): string | null {
  const text = title.trim();
  if (text.length < 4) return null;
  return TITLE_CATEGORIES.find(([words]) => words.test(text))?.[1] ?? null;
}
