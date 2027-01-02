import { advanceLabel, hasAdvance } from '@shared/payments';
import { LoadsMore, nearEnd } from '../components/LoadsMore';
import { ProBadge } from '../components/ProBadge';
import { HeartPop, PixelHeart } from '../components/PixelHeart';
import { ShippingChip, WholesaleChip } from '../components/OfferChips';
import { wholesaleHint } from '@shared/offers';
import { useNow } from '../clock';
import {
  Fragment, Suspense, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode,
} from 'react';
import zoneSprite from '../assets/zones.webp';
import { Link, useSearchParams } from 'react-router-dom';
import { AdvanceStrip } from '../components/MoneyParts';
import { SOURCING_LABELS } from '@shared/enums';
import {
  CATALOG_KINDS, CATALOG_KIND_LABELS, CATALOG_SORTS, CATALOG_SORT_LABELS, CATEGORY_GROUPS, CONDITION_BUCKETS, categoriesIn, factsOf, filterOptions, matchesKind, priceCeiling,
  type CatalogKind,
} from '@shared/catalog';
import { isTakingBookings, preOrderView } from '@shared/preorder';
import { RARITY_LABELS, XP, dayKey, listingRarity, type ListingRarity, type RarityTier } from '@shared/quest';
import { api, feedPath, lastRead, withMore, type FeedListing, type FeedResponse, type PhotoBox, type PhotoItem, type PhotoSuggestion, type ShopCard } from '../api';
import { useShopsForYou } from '../components/useShopsForYou';
import {
  ServiceCard, ServiceGrid, ServiceStrip, placeServices, searchWants, useProviders, useStudioSearch,
  type ForwarderPick, type ProviderPick, type Providers,
} from '../components/ServiceCards';
import { FREIGHT_MODE_LABELS } from '@shared/service-stores';
import { countryFlag } from '@shared/countries';
import { EarnPill, earnOf } from '../components/EarnPill';
import {
  DemandRail, EarnRail, EndingRail, FEED_VIEW_TITLES, PreOrderRail, demandPicks, earnPicks, endingPicks, isFeedView,
  preOrderPicks,
} from '../components/FeedRails';
import { DropsStage, FillingBoxes, useDrops, useFillingLots } from '../components/Showcase';
import { SkeletonGrid } from '../components/Feedback';
import { useBelowLater } from '../belowLater';
import { FeedDailySkeleton, FeedSkeletonParts } from '../components/PageSkeletons';
import { useSession } from '../session';
import { CollectorChip, Glyph, RarityRibbon, StoreChip, XpBar, useQuest } from '../components/Quest';
import { Svg } from '../components/BlockIcons';
import { buzzOf } from '../buzz';
import { EmptyState, ErrorNotice, Icon, Thumb, leadPhoto } from '../components/ui';
import { SellerLevel, SellerTick, WelcomePanel } from '../components/Trust';
import { useSave } from '../components/useSave';
import { formatMoney, timeAgo } from '../format';
import { popularity } from '@shared/catalog';
import { useMasonry, type MasonryGap } from '../masonry';
import { useRecentlyViewed } from '../recentViews';
import {
  AlertMe, DAY_CHOICES, FilterChips, FilterSheet, RecentRail, priceLabel, sheetCount, type FilterValues,
} from '../components/ShopFinder';
import { clearPhotoQuery, holdsPhotoQuery, usePhotoQuery } from '../photoQuery';
import { MAX_THINGS, mergeThings, overlayScan, type FoundThing } from '../photoThings';
import { readingOrder } from '@shared/photo-things';
import '../styles/FeedPage.css';
import { Select } from '../components/Select';
import { onDemand } from '../onDemand';

/* Not on the first screen, or only for a search by photo: fetched when shown. */
const ShopStrip = onDemand(() => import('../components/ShopCards').then((module) => module.ShopStrip), 'quiet');
const ShopsForYou = onDemand(() => import('../components/ShopCards').then((module) => module.ShopsForYou), 'quiet');
const PhotoFocus = onDemand(() => import('../components/PhotoFocus').then((module) => module.PhotoFocus), 'part');
const PhotoSuggestions = onDemand(() => import('../components/PhotoFocus').then((module) => module.PhotoSuggestions), 'quiet');
const AiScan = onDemand(() => import('../components/AiScan').then((module) => module.AiScan), 'part');

/**
 * The catalogue as the URL describes it, and the ways to change it.
 *
 * The unified catalog and the app's landing page.
 *
 * Filters live in the URL, so a filtered view is shareable and the back button
 * behaves. "Newest" is the same for everyone: the latest listed or bumped
 * item leads, whoever the reader follows.
 */
/** Listings per catalogue page, as the API counts them. */
const CATALOG_PAGE = 100;
const NO_ITEMS: PhotoItem[] = [];
const NO_THINGS: FoundThing[] = [];
/** The API's own ceiling (1,000 listings). */
const CATALOG_MAX_PAGES = 10;

/** What the catalogue asks the API for, for these filters and this many pages. */
function catalogQuery(params: URLSearchParams, pages: number): Record<string, string | undefined> {
  const get = (key: string) => params.get(key) || undefined;
  return {
    q: get('q'), group: get('group'), category: get('category'), condition: get('condition'),
    type: get('type'), size: get('size'), authenticity: get('authenticity'),
    // Mixed lots are no longer a tab; an old link to them shows everything.
    kind: params.get('kind') === 'mixed_lot' ? undefined : get('kind'),
    sort: get('sort') ?? 'newest', maxPrice: get('maxPrice'), minPrice: get('minPrice'),
    minTrust: get('minTrust'), maxDays: get('maxDays'),
    limit: pages > 1 ? String(pages * CATALOG_PAGE) : undefined,
  };
}

/**
 * How many pages each filtered view had asked for when it was left, so going
 * back to it asks for as many again: the spot read last is still there.
 */
const pagesLeft = new Map<string, number>();

export function useCatalog() {
  const [params, setParams] = useSearchParams();
  // Back on a view already seen this visit, it draws what it showed then at
  // once, and asks again behind it: no skeleton while the same grid comes back.
  const [data, setData] = useState<FeedResponse | null>(() =>
    params.get('photo') ? null : lastRead<FeedResponse>(feedPath(catalogQuery(params, pagesLeft.get(params.toString()) ?? 1))) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => data === null);

  const search = params.get('q') ?? '';
  const group = params.get('group') ?? '';
  const category = params.get('category') ?? '';
  const condition = params.get('condition') ?? '';
  // What the chosen heading asks about: the kind of thing, whether it is the
  // real thing, and the size. Only offered once a heading is chosen, because
  // "size" means nothing across figures and sneakers at once.
  const type = params.get('type') ?? '';
  const size = params.get('size') ?? '';
  const authenticity = params.get('authenticity') ?? '';
  // Mixed lots are no longer a tab; an old link to them shows everything.
  const kind = params.get('kind') === 'mixed_lot' ? '' : params.get('kind') ?? '';
  const sort = params.get('sort') ?? 'newest';
  const maxPrice = params.get('maxPrice') ?? '';
  const minPrice = params.get('minPrice') ?? '';
  // Asked of the shop and its promise rather than the item: how far it is
  // trusted, and how soon it says the parcel arrives.
  const minTrust = params.get('minTrust') ?? '';
  const maxDays = params.get('maxDays') ?? '';
  // A photo search: the URL names it, the photo itself is only ever in memory.
  const photoId = params.get('photo') ?? '';
  const photo = usePhotoQuery(photoId);
  const [photoFound, setPhotoFound] = useState<FeedListing[] | null>(null);
  const [photoSuggested, setPhotoSuggested] = useState<PhotoSuggestion[]>([]);
  // Which part of the photo is searched with, and the things found in it -
  // all belong to one photo, so a new photo starts afresh. The things come
  // from the phone's own look (photoDetect.ts) and from the server's answer
  // about the whole photo, which finds what stands off a plain backdrop - a
  // shoe, a watch, a ring the phone's detector has no name for.
  const [focus, setFocus] = useState<{ photoId: string; box: PhotoBox | null }>({ photoId: '', box: null });
  const [seen, setSeen] = useState<{ photoId: string; items: PhotoItem[] }>({ photoId: '', items: [] });
  const [told, setTold] = useState<{ photoId: string; items: PhotoItem[] }>({ photoId: '', items: [] });
  const photoRegion = photo && focus.photoId === photo.id ? focus.box : null;
  const seenItems = photo && seen.photoId === photo.id ? seen.items : NO_ITEMS;
  const toldItems = photo && told.photoId === photo.id ? told.items : NO_ITEMS;
  // Put together exactly as the sell form does, so a photo shows the same things in both.
  // What the AI found, when asked to look closer, first of all.
  const [scanned, setScanned] = useState<{ photoId: string; things: FoundThing[] }>({ photoId: '', things: [] });
  const takeScan = useCallback((things: FoundThing[]) => {
    if (photo) setScanned({ photoId: photo.id, things });
  }, [photo]);
  const scannedThings = photo && scanned.photoId === photo.id ? scanned.things : NO_THINGS;
  const photoItems = useMemo(() => overlayScan(scannedThings, mergeThings(
    toldItems.map((item) => ({ label: item.label, boxes: [item.box] })),
    seenItems.map((item) => item.box),
  )).sort(readingOrder).slice(0, MAX_THINGS)
    .map((thing): PhotoItem => ({ box: thing.boxes[0]!, label: thing.label })), [seenItems, toldItems, scannedThings]);
  const pickRegion = useCallback((box: PhotoBox | null) => {
    if (photo) setFocus({ photoId: photo.id, box });
  }, [photo]);
  // What the phone has found so far, for the whole-photo search to send.
  const seenBoxes = useRef<{ photoId: string; boxes: PhotoBox[] }>({ photoId: '', boxes: [] });

  // A reload forgets the photo; the catalogue it leaves behind is the ordinary
  // one. A photo that is held but is not this one is a new search on its way
  // here - the address changes a moment after the photo does - so that is
  // waited out, and only a stale address is let go.
  useEffect(() => {
    if (!photoId || photo) return;
    const settle = window.setTimeout(() => {
      const still = new URLSearchParams(window.location.search).get('photo');
      if (still !== photoId) return;
      const next = new URLSearchParams(window.location.search);
      next.delete('photo');
      setParams(next, { replace: true });
    }, holdsPhotoQuery() ? 250 : 0);
    return () => window.clearTimeout(settle);
  }, [photoId, photo, setParams]);

  // The phone looks for the things in the photo: a quick look, then a closer one.
  useEffect(() => {
    if (!photo) return;
    let cancelled = false;
    const show = (boxes: PhotoBox[]) => {
      if (cancelled) return;
      seenBoxes.current = { photoId: photo.id, boxes };
      setSeen({ photoId: photo.id, items: boxes.map((box) => ({ box, label: null })) });
    };
    void import('../photoDetect').then(({ detectThings }) => detectThings(photo, show)).then(show).catch(() => undefined);
    return () => { cancelled = true; };
  }, [photo]);

  // Once the things are known, the first is searched with, as a shopper
  // pointing at one would; "All" is a tap away. Once anything has been picked
  // for this photo - "All" included - that choice stands.
  const firstItem = photoItems[0]?.box;
  useEffect(() => {
    if (!photo || !firstItem) return;
    setFocus((was) => (was.photoId === photo.id ? was : { photoId: photo.id, box: firstItem }));
  }, [photo, firstItem]);

  // Sent at once - the results do not wait for the phone's look - and again
  // when another part is picked; the filters below narrow what came back
  // without sending the photo again.
  useEffect(() => {
    setPhotoFound(null);
    setPhotoSuggested([]);
    if (!photo) return;
    let cancelled = false;
    setLoading(true);
    const known = !photoRegion && seenBoxes.current.photoId === photo.id ? seenBoxes.current.boxes : [];
    void api.photoSearch(photo.dataUrl, photoRegion, known)
      .then((result) => {
        // What the server found in the whole photo, beside what the phone
        // found - kept even when a pick has since been made, which happens
        // as soon as the phone's first dot comes: told is kept per photo.
        if (!photoRegion) setTold({ photoId: photo.id, items: result.items ?? [] });
        if (cancelled) return;
        setPhotoFound(result.listings);
        setPhotoSuggested(result.suggested ?? []);
        setError(null);
      })
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [photo, photoRegion]);

  const photoData: FeedResponse | null = useMemo(() => {
    if (!photoFound) return null;
    const inGroup = group ? new Set(categoriesIn(group)) : null;
    const ceiling = priceCeiling(maxPrice);
    const floor = priceCeiling(minPrice);
    const listings = photoFound.filter((listing) =>
      (!inGroup || inGroup.has(listing.category))
      && (!category || listing.category === category)
      && (!condition || listing.condition === condition)
      && (!type || listing.attributes?.['type'] === type)
      && (!size || listing.attributes?.['size'] === size)
      && matchesAuthenticity(listing, authenticity)
      && (!kind || matchesKind(listing, kind))
      && (ceiling === undefined || listing.priceMinor <= ceiling)
      && (floor === undefined || listing.priceMinor >= floor)
      && (!Number(minTrust) || (listing.seller?.trustScore ?? 0) >= Number(minTrust))
      && (!Number(maxDays) || (listing.deliveryEta != null && listing.deliveryEta.maxDays <= Number(maxDays))));
    // Best match first unless a price order was asked for.
    if (sort === 'price_asc') listings.sort((a, b) => a.priceMinor - b.priceMinor);
    if (sort === 'price_desc') listings.sort((a, b) => b.priceMinor - a.priceMinor);
    return { listings, categories: [...new Set(listings.map((l) => l.category))].sort(), followedSellerIds: [] };
  }, [photoFound, group, category, condition, type, size, authenticity, kind, maxPrice, minPrice, minTrust, maxDays, sort]);

  // How many pages of the catalogue are asked for: reaching the end adds one, and
  // any change of filter starts again from the first.
  const [pages, setPages] = useState(() => pagesLeft.get(params.toString()) ?? 1);
  const filters = `${search}|${group}|${category}|${condition}|${type}|${size}|${authenticity}|${kind}|${sort}|${maxPrice}|${minPrice}|${minTrust}|${maxDays}`;
  const [pagesFor, setPagesFor] = useState(filters);
  if (pagesFor !== filters) {
    setPagesFor(filters);
    setPages(1);
  }
  // A part that did not arrive is asked for again, rather than the one after it.
  const [attempt, setAttempt] = useState(0);
  const showMore = useCallback(() => (error
    ? setAttempt((count) => count + 1)
    : setPages((count) => Math.min(CATALOG_MAX_PAGES, count + 1))), [error]);
  const viewKey = params.toString();
  useEffect(() => {
    if (pages > 1) pagesLeft.set(viewKey, pages);
    else pagesLeft.delete(viewKey);
  }, [viewKey, pages]);

  /** The list on screen: the filters it answers, and the last item in it. */
  const shownRef = useRef<{ filters: string; next?: string } | null>(null);
  useEffect(() => {
    if (photoId) return;
    let cancelled = false;
    // This render's filters: every one of them is in the list below.
    const query = catalogQuery(params, pages);
    // A view seen before this visit shows its last answer while this one comes.
    const known = lastRead<FeedResponse>(feedPath(query));
    if (known) setData(known);
    setLoading(true);
    // The next part asks only for what follows the list on screen.
    const after = pages > 1 && !known && shownRef.current?.filters === filters ? shownRef.current.next : undefined;
    void api
      .feed({ ...query, after })
      .then((result) => {
        if (cancelled) return;
        shownRef.current = { filters, next: result.next };
        setData((held) => (result.more && held ? withMore(held, result, feedPath(query)) : result));
        setError(null);
      })
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every filter the query is built from is listed
  }, [photoId, search, group, category, condition, type, size, authenticity, kind, sort, maxPrice, minPrice, minTrust, maxDays, pages, attempt]);

  /** Back to the ordinary catalogue, with the filters as they are. */
  const clearPhoto = useCallback(() => {
    clearPhotoQuery();
    const next = new URLSearchParams(params);
    next.delete('photo');
    setParams(next, { replace: true });
  }, [params, setParams]);

  /** Selecting an active filter clears it, so chips toggle. */
  const toggle = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params);
      if (next.get(key) === value) next.delete(key);
      else next.set(key, value);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  /**
   * Picking a heading drops the finer category with it.
   *
   * Otherwise "Sneakers & wear" plus a leftover "Figures" chip is a
   * filter pair that can only ever return nothing, and an empty page is read as
   * an empty catalog rather than as a contradiction the reader typed.
   */
  const chooseGroup = useCallback(
    (id: string) => {
      const next = new URLSearchParams(params);
      next.delete('category');
      clearServices(next);
      if (next.get('group') === id || id === '') next.delete('group');
      else next.set('group', id);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  /**
   * "All" is a choice, not the absence of one.
   *
   * So it clears the filter outright rather than toggling like the chips below
   * it: a row where the selected chip can be un-selected has a state where
   * nothing is on, and a filter row with nothing on reads as broken.
   */
  const chooseKind = useCallback(
    (entry: string) => {
      const next = new URLSearchParams(params);
      if (entry === 'all') next.delete('kind');
      else next.set('kind', entry);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  /** Sets a filter, or clears it when the empty option is chosen. */
  const set = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params);
      if (value) next.set(key, value);
      else next.delete(key);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const activeFilters = [group, category, condition, type, size, authenticity, kind, maxPrice, minPrice, minTrust, maxDays]
    .filter(Boolean).length;
  return {
    params, setParams, data: photoId ? photoData : data, error, loading, setData,
    // More to come: the server said this is not every match, and there is room to ask for more.
    canShowMore: !photoId && data?.complete === false && !data.near && (pages < CATALOG_MAX_PAGES || loading || error !== null), showMore,
    search, group, category, condition, type, size, authenticity, kind, sort, maxPrice, minPrice, minTrust, maxDays,
    photo, clearPhoto, photoItems, photoRegion, pickRegion, photoSuggested, takeScan,
    toggle, chooseGroup, chooseKind, set, activeFilters,
  };
}

/**
 * The Buy tab, as a collector's game.
 *
 * Every listing wears a rarity worked out from how it is
 * actually selling (sales, saves, views, how full its pre-order is, and how
 * close its timer is), so "Legendary" is a fact about demand rather than a
 * sticker a seller chose. Above the grid sit only the search, the daily pick
 * and any drop that is on now; everything else - lots filling up, shops for
 * you, what you looked at lately - is a shelf between rows of items, so the
 * first thing to buy is never more than a scroll away.
 */

type Rated = FeedListing & { rarity: ListingRarity };

const RARITY_FILTERS: readonly RarityTier[] = ['legendary', 'epic', 'new'];

/** The filters the sheet holds, by their URL name. */
const SHEET_KEYS = ['category', 'condition', 'type', 'size', 'authenticity', 'rarity', 'minPrice', 'maxPrice', 'minTrust', 'maxDays'] as const;

export function FeedPage() {
  const {
    params, setParams, data, error, loading,
    search, group, category, condition, type, size, authenticity, kind, sort, maxPrice, minPrice, minTrust, maxDays,
    photo, clearPhoto, photoItems, photoRegion, pickRegion, photoSuggested, takeScan,
    chooseGroup, chooseKind, set, activeFilters,
    canShowMore, showMore,
  } = useCatalog();
  const rarityFilter = (params.get('rarity') ?? '') as RarityTier | '';
  const [sheetOpen, setSheetOpen] = useState(false);
  // Forwarders or artists instead of items: a badge on the category row.
  const svcParam = params.get('svc');
  const svc: ServiceKind | null = svcParam === 'forwarder' || svcParam === 'artist' ? svcParam : null;
  const chooseService = (kind: ServiceKind) => {
    const next = new URLSearchParams(params);
    const off = svc === kind;
    clearServices(next);
    if (!off) {
      for (const key of ['group', 'category', 'type', 'size', 'authenticity', 'kind', 'maxPrice', 'minPrice', 'minTrust', 'maxDays', 'condition', 'rarity', 'view']) next.delete(key);
      next.set('svc', kind);
    }
    setParams(next, { replace: true });
  };

  // Read against one clock per render so every card agrees on "now".
  const now = useNow(60_000);

  const rated: Rated[] = useMemo(
    // Something that ended earns no rarity: it is in a search to be found, not sold.
    () => (data?.listings ?? []).map((listing) => ({
      ...listing,
      rarity: listing.ended ? { ...listingRarity(listing, now), tier: null, reasons: [], hoursLeft: null } : listingRarity(listing, now),
    })),
    [data, now],
  );
  // The shelves are for buying: only what is on sale.
  const onSale = useMemo(() => rated.filter((listing) => !listing.ended), [rated]);
  const viewParam = params.get('view') ?? '';
  const feedView = isFeedView(viewParam) ? viewParam : null;
  const demand = useMemo(() => demandPicks(onSale), [onSale]);
  const endingSoon = useMemo(() => endingPicks(onSale, now), [onSale, now]);
  const earn = useMemo(() => earnPicks(onSale), [onSale]);
  const preOrders = useMemo(() => preOrderPicks(onSale), [onSale]);
  const base = feedView ? { demand, ending: endingSoon, earn, preorder: preOrders }[feedView] : rated;
  const shown = rarityFilter ? base.filter((listing) => listing.rarity.tier === rarityFilter) : base;
  const [masonry, gaps] = useMasonry(GAP_TILE_MIN);
  const [drawn, sentinel] = useProgressive(shown.length, `${params.toString()}`);
  const fillingLots = useFillingLots();
  const drops = useDrops();
  const recent = useRecentlyViewed();

  /* Shops alongside items: the ones known for what was searched, and when
     just browsing, the ones this buyer's likes and purchases point to. */
  const [searchShops, setSearchShops] = useState<ShopCard[] | null>(null);
  const forYou = useShopsForYou();
  useEffect(() => {
    setSearchShops(null);
    if (!search) return;
    const controller = new AbortController();
    void api.searchShops(search, controller.signal).then((result) => setSearchShops(result.shops)).catch(() => undefined);
    return () => controller.abort();
  }, [search]);

  // The categories under the chosen heading, and what a buyer can narrow them by.
  const members = group ? categoriesIn(group) : [];
  const typeOptions = filterOptions(members, 'type');
  const sizeOptions = filterOptions(members, 'size');
  const authenticityOptions = [
    { value: 'genuine', label: 'Original / official only' },
    { value: 'copies', label: 'Copies only' },
    ...filterOptions(members, 'authenticity').map((option) => ({ value: option.value, label: option.value })),
  ];
  // Across every heading only the two broad answers make sense; the specific
  // grades ("7A", "Batch / 1:1") appear once a heading narrows what is meant.
  const authenticityChoices = group ? authenticityOptions : authenticityOptions.slice(0, 2);

  const browsing = !search && !photo && activeFilters === 0 && !rarityFilter && !feedView && !svc;

  /* The page fills top to bottom: the daily pick, the drops, then the grid. A
     section waits for the ones above it, so nothing that answers late pushes
     down what is already being read. The daily pick is the one that does not
     hold up the rest: its skeleton stands at the pick's own height until the
     items it is picked from are here. */
  const below = useBelowLater();
  const answered = Boolean(data) || Boolean(error);
  const showDaily = !browsing || answered;
  const [showDrops, showGrid] = useCascade([
    below && (!browsing || drops !== null),
    Boolean(svc) || answered || !loading,
  ]);
  /* The route's own feed skeleton, carried on: the same shape that showed
     while the page's code loaded holds until its sections can draw. */
  const pending = (
    <div className="psk-feed" role="status" aria-label="Loading the shop">
      <FeedSkeletonParts daily={false} />
    </div>
  );

  const bandRef = useBandTop();

  // The chosen badge in view: most categories sit past the edge on a phone.
  const zonesRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = zonesRef.current;
    const on = row?.querySelector<HTMLElement>('.qzone.is-on');
    if (!row || !on || row.scrollWidth <= row.clientWidth) return;
    const left = on.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + on.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: left - (row.clientWidth - on.offsetWidth) / 2 });
    }
  }, [group, svc]);

  // Forwarders and artists among the items: each beside an item it fits (ServiceCards).
  // A search for a repaint or a forwarder is asking for a person: the studios or routes first.
  const providers = useProviders();
  const services = useMemo(() => (browsing ? placeServices(shown, providers) : new Map<number, never[]>()),
    [browsing, shown, providers]);
  const wants = search && !photo ? searchWants(search) : null;
  const studioHits = useStudioSearch(wants === 'artist' ? search : null);
  // What has loaded is not everything there is: counts say so with a "+".
  // Close matches are already every one there is: incomplete only so typing further asks again.
  const more = !photo && data?.complete === false && !data.near;
  const counts = useMemo(() => Object.fromEntries(
    RARITY_FILTERS.map((tier) => [tier, rated.filter((listing) => listing.rarity.tier === tier).length]),
  ) as Record<RarityTier, number>, [rated]);
  // What this search mostly found, to guess the category an alert is for.
  const seenCategories = useMemo(() => {
    const tally = new Map<string, number>();
    for (const listing of shown) tally.set(listing.category, (tally.get(listing.category) ?? 0) + 1);
    return [...tally.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [shown]);

  /* The shelves, each after a row of items: what you looked at, what is
     selling, lots filling up, what is ending, shops for you, then the rest. */
  const shelves = useMemo(() => {
    const last = shown.length - 1;
    const after = (n: number) => Math.min(n, last);
    return [
      { at: after(1), node: <RecentRail items={recent} /> },
      { at: after(3), node: <DemandRail listings={demand} /> },
      { at: after(5), node: fillingLots && fillingLots.length > 0
        ? <div className="qshelf-wide"><FillingBoxes lots={fillingLots} /></div> : null },
      { at: after(7), node: <EndingRail listings={endingSoon} now={now} /> },
      { at: after(9), node: forYou && forYou.length > 0
        ? <div className="qshelf-wide"><Suspense fallback={null}><ShopsForYou shops={forYou} /></Suspense></div> : null },
      { at: after(11), node: <EarnRail listings={earn} /> },
      { at: after(15), node: <PreOrderRail listings={preOrders} now={now} /> },
    ];
  }, [shown.length, recent, demand, fillingLots, endingSoon, forYou, earn, preOrders, now]);

  /* Filters: the sheet's values, and a chip for each one that is on. */
  const values: FilterValues = { category, condition, type, size, authenticity, rarity: rarityFilter, minPrice, maxPrice, minTrust, maxDays };
  const setMany = (changes: Partial<Record<string, string>>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };
  const clearFilters = () => setMany({
    ...Object.fromEntries(SHEET_KEYS.map((key) => [key, ''])), view: '',
  });
  const option = (list: readonly { value: string; label: string }[], value: string) =>
    list.find((entry) => entry.value === value)?.label ?? value;
  const chips = [
    feedView && { key: 'view', label: FEED_VIEW_TITLES[feedView], clear: () => set('view', '') },
    (minPrice || maxPrice) && { key: 'price', label: priceLabel(minPrice, maxPrice), clear: () => setMany({ minPrice: '', maxPrice: '' }) },
    category && { key: 'category', label: category, clear: () => set('category', '') },
    condition && { key: 'condition', label: CONDITION_BUCKETS[condition as keyof typeof CONDITION_BUCKETS]?.label ?? condition, clear: () => set('condition', '') },
    authenticity && { key: 'authenticity', label: option(authenticityOptions, authenticity), clear: () => set('authenticity', '') },
    maxDays && { key: 'maxDays', label: `Arrives within ${option(DAY_CHOICES, maxDays).toLowerCase()}`, clear: () => set('maxDays', '') },
    minTrust && { key: 'minTrust', label: `Trust ${minTrust}+`, clear: () => set('minTrust', '') },
    rarityFilter && { key: 'rarity', label: RARITY_LABELS[rarityFilter], clear: () => set('rarity', '') },
    type && { key: 'type', label: option(typeOptions, type), clear: () => set('type', '') },
    size && { key: 'size', label: option(sizeOptions, size), clear: () => set('size', '') },
  ].filter((chip): chip is { key: string; label: string; clear: () => void } => Boolean(chip));
  const onSheet = sheetCount(values);
  /** Anything narrowing the grid besides the words searched for. */
  const narrowed = activeFilters > 0 || Boolean(rarityFilter) || Boolean(feedView);
  /** Every filter off, the search kept: the way out of an empty grid. */
  const clearEveryFilter = () => setMany({
    ...Object.fromEntries(SHEET_KEYS.map((key) => [key, ''])), view: '', group: '', kind: '',
  });

  return (
    <main className="page qfeed">
      {/* The catalogue's cards are its heading; this names the page for screen readers. */}
      <h1 className="sr-only">Shop</h1>
      {/* The top of the page sits on a block of colour, edge to edge; the drops come after it. */}
      <div className="qfeed__band" data-home-top="" ref={bandRef}>
      {/* A first visit starts with what this place is and why it is safe to pay here. */}
      {browsing && <WelcomePanel />}
      <QuestBar />

      {/* Until a section can show, its place holds a skeleton and nothing below it draws. */}
      {!showDaily && <FeedDailySkeleton />}
      {browsing && showDaily && <DailyDrop listings={rated} now={now} />}
      </div>

      {/* Drops sit up top, before the catalogue: an event on now beats any one item.
          On the page, out of the block of colour. */}
      {!showDrops && pending}
      {browsing && showDrops && <DropsStage drops={drops} />}

      {showDrops && (
      <div className="stack" id="catalogue" style={{ marginBottom: 14 }}>
        {/* Zones: what a thing is. Round, like the pin badges they are named after. */}
        <div className="qzones" role="tablist" aria-label="Categories" ref={zonesRef}>
          <button type="button" role="tab" aria-selected={group === '' && !svc}
            className={`qzone${group === '' && !svc ? ' is-on' : ''}`} onClick={() => chooseGroup('')}>
            <ZonePhoto id="everything" />
            <span className="qzone__label">Everything</span>
          </button>
          {/* Services next to Everything: who ships it in, who makes it one of a kind. */}
          {SERVICE_ZONES.map((entry) => (
            <button key={entry.kind} type="button" role="tab" aria-selected={svc === entry.kind}
              className={`qzone qzone--service${svc === entry.kind ? ' is-on' : ''}`} onClick={() => chooseService(entry.kind)}>
              <ZonePhoto id={entry.kind} />
              <span className="qzone__label">{entry.label}</span>
            </button>
          ))}
          <span className="qzones__rule" aria-hidden="true" />
          {CATEGORY_GROUPS.map((entry) => (
            <button key={entry.id} type="button" role="tab" aria-selected={group === entry.id}
              className={`qzone${group === entry.id ? ' is-on' : ''}`} onClick={() => chooseGroup(entry.id)}>
              <ZonePhoto id={entry.id} />
              <span className="qzone__label">{entry.label}</span>
            </button>
          ))}
        </div>

        {svc ? <ServiceFilters kind={svc} providers={providers} params={params} set={set} /> : (
        <>
        {/* How it is sold, then the order, then every other filter behind one button. */}
        <KindTabs value={(kind || 'all') as CatalogKind} onChoose={chooseKind} />
        <div className="filters">
          <Picker label="Sort" icon="sort" value={sort} onChange={(value) => set('sort', value)}
            options={CATALOG_SORTS.map((entry) => ({ value: entry, label: CATALOG_SORT_LABELS[entry] }))} />
          <button type="button" className={`filters__open${onSheet > 0 ? ' is-on' : ''}`} onPointerDown={tapFx}
            onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
            <Icon name="filter" size={13} /> Filters
            {onSheet > 0 && <span className="filters__count">{onSheet}</span>}
          </button>
        </div>
        <FilterChips chips={chips} onClearAll={clearFilters} />
        </>
        )}
      </div>
      )}
      {sheetOpen && (
        <FilterSheet values={values} set={(key, value) => set(key, value)} setMany={setMany} onClose={() => setSheetOpen(false)}
          total={shown.length} more={more} categories={data?.categories ?? []}
          typeOptions={typeOptions.map((entry) => ({ value: entry.value, label: entry.label }))}
          sizeOptions={sizeOptions.map((entry) => ({ value: entry.value, label: entry.label }))}
          authenticityOptions={authenticityChoices} rarityCounts={counts} />
      )}

      {wants === 'artist' && <ServiceStrip title="Artists who do this" sub="Restore, repaint, customise" picks={studioHits} />}
      {wants === 'forwarder' && <ServiceStrip title="Forwarders" sub="Routes, days and price per kg" picks={providers.forwarders} />}
      {search && !photo && <Suspense fallback={null}><ShopStrip title={`Shops for “${search}”`} sub="Known for it by name, tags or what they list" shops={searchShops} /></Suspense>}

      {/* Nothing stands under the skeleton above: it would be thrown up the page as that goes. */}
      {!showDrops ? null : showGrid && svc ? <ServiceResults kind={svc} providers={providers} params={params} /> : (
      <>
      {showGrid && error && <ErrorNotice message={error} />}

      {photo && (
        <Suspense fallback={null}>
        <PhotoFocus photo={photo} items={photoItems} region={photoRegion} onPick={pickRegion} onClear={clearPhoto} busy={loading} />
        <AiScan photoUrl={photo.original ?? photo.dataUrl}
          onFound={takeScan} />
        </Suspense>
      )}
      {photo && !loading && <Suspense fallback={null}><PhotoSuggestions listings={photoSuggested} /></Suspense>}
      <div className="qrow__head">
        {photo ? (
          <h2>{photoRegion ? 'Matches for your pick' : 'Matches for your photo'}</h2>
        ) : (
          <h2>{search ? `“${search}”` : rarityFilter ? `${RARITY_LABELS[rarityFilter]} finds` : feedView ? FEED_VIEW_TITLES[feedView] : 'All items'}</h2>
        )}
        <span className="qrow__side">
          {data && <span className="faint">{shown.length}{more ? '+' : ''} {shown.length === 1 && !more ? 'item' : 'items'}</span>}
          {search && !photo && <AlertMe search={search} category={category} maxPrice={maxPrice} condition={condition} seen={seenCategories} />}
        </span>
      </div>
      {search && !photo && data?.near && shown.length > 0 && (
        <p className="qrow__near muted">No exact matches for “{search}”. Showing close matches.</p>
      )}

      {!showGrid || (loading && !data) ? (
        <SkeletonGrid count={6} />
      ) : shown.length === 0 ? (
        <>
        {photo ? (
          <EmptyState title={photoRegion ? 'Nothing like that yet' : 'Nothing like your photo yet'}>
            {photoRegion
              ? 'Try another part of the photo, the whole photo, or search with words instead.'
              : 'Try drawing round one thing in it, another photo, or search with words instead.'}
          </EmptyState>
        ) : search ? (
          <EmptyState icon={<Icon name="search" size={24} />}
            title={narrowed ? `Nothing for “${search}” with those filters` : `Nothing found for “${search}”`}
            actions={<>
              {narrowed && <button type="button" className="btn" onClick={clearEveryFilter}>Clear filters</button>}
              <button type="button" className={narrowed ? 'btn btn--ghost' : 'btn'} onClick={() => set('q', '')}>Clear search</button>
            </>}>
            {narrowed
              ? 'It may be here without them. Clear the filters, or search for something else.'
              : 'Check the spelling or try something broader, or press “Alert me” to be told when a shop lists it.'}
          </EmptyState>
        ) : narrowed ? (
          rarityFilter && activeFilters === 0 && !feedView ? (
            <EmptyState title={`Nothing ${RARITY_LABELS[rarityFilter].toLowerCase()} right now`}
              actions={<button type="button" className="btn btn--ghost" onClick={clearEveryFilter}>Show everything</button>}>
              Rarity moves with demand. Check back as things sell and fill.
            </EmptyState>
          ) : (
            <EmptyState title="Nothing matches those filters"
              actions={<button type="button" className="btn" onClick={clearEveryFilter}>Clear filters</button>}>
              Try removing a filter, or clear them all to see everything.
            </EmptyState>
          )
        ) : (
          <EmptyState title="Nothing for sale yet">Be the first to list something.</EmptyState>
        )}
        {/* No items to show, but the people offering services are still worth knowing about. */}
        {browsing && <ServiceGrid providers={providers} />}
        </>
      ) : (
        <div className="grid qgrid" ref={masonry}>
          {shown.slice(0, drawn).map((listing, n) => (
            <Fragment key={listing.id}>
              <LootCard listing={listing} priority={n < 2} />
              {/* A shelf first, then a service card: the card then starts the row under the shelf. */}
              {browsing && shelves.map((entry, r) => entry.at === n && entry.node && <Fragment key={r}>{entry.node}</Fragment>)}
              {services.get(n)?.map((pick) => <ServiceCard key={`${pick.kind}:${pick.store.ownerId}`} pick={pick} />)}
            </Fragment>
          ))}
          {drawn < shown.length && <span ref={sentinel} className="qgrid__more" aria-hidden="true" />}
          {gaps.map((gap, n) => <GapTile key={`${gap.column}:${gap.rowStart}`} gap={gap} listings={shown} slot={n} />)}
        </div>
      )}
      {drawn >= shown.length && canShowMore && (
        <LoadsMore onReach={showMore} busy={loading} failed={error !== null} ahead={2000} />
      )}
      </>
      )}
    </main>
  );
}

const PAGE = 24;
/** Cards drawn at first: past the end of the screen, with the rest a scroll away. */
const FIRST_PAGE = 8;
/** How many cards each view had drawn when it was left, by its filters. */
const drawnLeft = new Map<string, number>();

/** Longest a slow section holds back the ones below it. */
const CASCADE_WAIT_MS = 2500;

/**
 * Which sections may show, given which have their answers, top to bottom: a
 * section shows once it is ready and every one above it shows. Once shown it
 * stays, whatever reloads later. After CASCADE_WAIT_MS a section still waiting
 * stops holding back the ones below it.
 */
function useCascade(ready: boolean[]): boolean[] {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), CASCADE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const shown = useRef<boolean[]>([]);
  let above = true;
  return ready.map((isReady, n) => {
    above = above && (isReady || waited || Boolean(shown.current[n]));
    if (above) shown.current[n] = true;
    return above;
  });
}

/**
 * How many cards to draw: a screenful and a bit, then the next lot as the
 * end comes into view. A hundred cards drawn at once is most of the feed's
 * first paint on a phone, and most of them are never scrolled to. Starts
 * over whenever the filters change.
 */
function useProgressive(total: number, resetKey: string) {
  // Back on a view, as many cards as were drawn when it was left: the spot
  // being returned to is further down than the first screenful.
  const [drawn, setDrawn] = useState(() => drawnLeft.get(resetKey) ?? FIRST_PAGE);
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null);
  const totalRef = useRef(total);
  totalRef.current = total;
  const keyRef = useRef(resetKey);
  useEffect(() => {
    if (keyRef.current === resetKey) return;
    keyRef.current = resetKey;
    setDrawn(FIRST_PAGE);
  }, [resetKey]);
  useEffect(() => {
    if (drawn > FIRST_PAGE) drawnLeft.set(resetKey, drawn);
    else drawnLeft.delete(resetKey);
  }, [resetKey, drawn]);
  useEffect(() => {
    if (!sentinel) return;
    const watcher = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setDrawn((n) => Math.min(totalRef.current, n + PAGE));
    }, { rootMargin: nearEnd(600) });
    watcher.observe(sentinel);
    return () => watcher.disconnect();
    // Made again after every lot drawn: a new watcher reports at once when the end is still near.
  }, [sentinel, drawn]);
  return [drawn, setSentinel] as const;
}

/* ── The band of colour at the top ─────────────────────────────────────── */

/**
 * Where the band starts on the page, as --band-top on it, so its halftone
 * carry on from the header's without a break. The header's height is its
 * content's on a phone, and a notice can sit between the two, so it is
 * measured rather than assumed.
 */
function useBandTop() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const band = ref.current;
    if (!band) return;
    // Layout offsets, not the on-screen box: the page slides in on arrival,
    // and a measure taken mid-slide would be off by the slide.
    const measure = () => {
      let top = 0;
      for (let node: HTMLElement | null = band; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
      band.style.setProperty('--band-top', `${top}px`);
    };
    measure();
    const watch = new ResizeObserver(measure);
    const nav = document.querySelector('.nav');
    if (nav) watch.observe(nav);
    watch.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { watch.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  return ref;
}

/* ── The top bar ───────────────────────────────────────────────────────── */

function QuestBar() {
  const { view } = useQuest();
  const waiting = view ? view.tasks.filter((task) => task.claimable).length : 0;
  return (
    <div className="qbar qbar--buy">
      {/* You and your shop as one pill; the shop half only when you run one. */}
      <div className="qduo">
        <CollectorChip />
        <StoreChip />
      </div>
      <span className="qbar__spacer" />
      {view && (
        <Link to="/quests" className="btn btn--sm btn--ghost">
          <Glyph name="shield" size={14} /> Quests{waiting > 0 && <span className="qdot">{waiting}</span>}
        </Link>
      )}
    </div>
  );
}

/* ── Loot of the day ───────────────────────────────────────────────────── */

/**
 * One listing a day, face down until you flip it.
 *
 * Chosen from the rarest things in the catalogue by the date, so it is the
 * same pick for everybody all day and a new one tomorrow. Flipping it is the
 * daily reveal: the server records the day once, however many times the
 * button is pressed, and pays its XP once.
 */
function DailyDrop({ listings, now }: { listings: Rated[]; now: number }) {
  const { view, act } = useQuest();
  const { user, promptAuth } = useSession();
  const [busy, setBusy] = useState(false);
  // Whether the flipped card is open in full; folded to a line unless opened.
  const [open, setOpen] = useState(false);
  const foldTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(foldTimer.current), []);

  const pick = useMemo(() => {
    const pool = ['legendary', 'epic'].map((tier) => listings.filter((listing) => listing.rarity.tier === tier))
      .find((group) => group.length > 0) ?? [...listings].sort((a, b) => b.rarity.heat - a.rarity.heat).slice(0, 3);
    if (pool.length === 0) return null;
    const seed = [...dayKey(now)].reduce((sum, character) => sum + character.charCodeAt(0), 0);
    return pool[seed % pool.length] ?? null;
  }, [listings, now]);

  if (!pick) return null;
  const revealed = Boolean(view?.dailyRevealed);

  // Flipped: one line, with an arrow to open the card again. Just flipped here,
  // the card finishes turning over before it folds away.
  if (revealed && !open) {
    return (
      <div className="qdropline">
        <Link to={`/listing/${pick.id}`} className="qdropline__link">
          <span className="qdropline__mark" aria-hidden="true"><Glyph name="star" size={13} /></span>
          <span className="qdropline__label">Today&rsquo;s pick</span>
          <span className="qdropline__title">{pick.title}</span>
          <b className="qdropline__price">{formatMoney(pick.priceMinor, pick.currency)}</b>
        </Link>
        <button type="button" className="qdropline__toggle" aria-expanded="false" aria-label="Show today's pick in full"
          onClick={() => setOpen(true)}>
          <Icon name="chevron" size={16} />
        </button>
      </div>
    );
  }

  async function reveal() {
    setBusy(true);
    // Open while it turns over, then folded into its line.
    setOpen(true);
    await act(api.questReveal, 'Loot revealed');
    setBusy(false);
    foldTimer.current = window.setTimeout(() => setOpen(false), FLIP_MS + 1200);
  }

  return (
    <section className={`qdrop${revealed ? ' is-revealed' : ''}`}>
      <div className={`qflip qdrop__flip${revealed ? ' is-flipped' : ''}`}>
        <div className="qflip__inner">
          <div className="qflip__back" aria-hidden="true"><span>?</span></div>
          <div className="qflip__front">
            {revealed && pick.rarity.tier
              ? <span className="qdrop__face"><Glyph name="star" size={28} /><RarityRibbon tier={pick.rarity.tier} /></span>
              : <span className="qdrop__blank" />}
          </div>
        </div>
      </div>
      <div className="qdrop__body">
        <p className="qdrop__eyebrow">
          <Glyph name="star" size={11} /> Loot of the day · resets in {untilMidnight(now)}
        </p>
        {revealed ? (
          <>
            <h3><Link to={`/listing/${pick.id}`}>{pick.title}</Link></h3>
            <p className="qdrop__meta">
              {pick.rarity.tier && <span className={`qrarity qrarity--${pick.rarity.tier}`}>{RARITY_LABELS[pick.rarity.tier]}</span>}
              {formatMoney(pick.priceMinor, pick.currency)}
              {pick.rarity.reasons[0] && ` · ${pick.rarity.reasons[0]}`}
            </p>
            <Link className="btn btn--sm qbtn-gold" to={`/listing/${pick.id}`}>See it</Link>
            <button type="button" className="qdrop__fold" aria-expanded="true" aria-label="Show today's pick as one line"
              onClick={() => { window.clearTimeout(foldTimer.current); setOpen(false); }}>
              <Icon name="chevron" size={16} />
            </button>
          </>
        ) : (
          <>
            <h3>Something rare is waiting</h3>
            <p className="qdrop__meta">Flip it for today&rsquo;s pick and +{XP.reveal} XP.</p>
            <button type="button" className="btn btn--sm qbtn-gold" disabled={busy || Boolean(user && !view)}
              onClick={() => (user ? void reveal() : promptAuth("Sign in to flip today's pick and earn XP."))}>
              {busy ? 'Revealing…' : 'Reveal now'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/* ── One listing ───────────────────────────────────────────────────────── */

/**
 * A listing as a collectible: a frame in its rarity, the condition stamped on
 * like a stamp, the save button as a chest, and a pre-order's fill as a level.
 */
export const LootCard = memo(function LootCard({ listing, priority = false }: { listing: Rated; priority?: boolean }) {
  const { refresh } = useQuest();
  // Saves count towards quests, so the level chip is re-read after one.
  const [liked, toggle] = useSave(listing.id, listing.liked, refresh);
  // A save throws a burst of pixel hearts; taking one back drops a grey one.
  const [pop, setPop] = useState<{ id: number; gain: boolean } | null>(null);
  const { rarity } = listing;
  const tier = rarity.tier;
  // A closed campaign stays on the listing; the card only advertises one still taking bookings.
  const view = isTakingBookings(listing.preOrder) ? preOrderView(listing.preOrder!) : null;
  const left = listing.quantityMode === 'multiple' ? null : listing.quantityAvailable;
  // The clock in the meta line already says when it ends; saying it again is a wasted line.
  const why = rarity.reasons
    .filter((reason) => rarity.hoursLeft === null || !(reason.startsWith('Ends in') || reason === 'Last hour'))
    // The New ribbon on the picture says this already.
    .filter((reason) => !(tier === 'new' && reason === 'Just listed'))
    .slice(0, 2);
  const wasPrice = rarity.priceDropPercent
    ? Math.max(...(listing.priceHistory ?? []).map((entry) => entry.priceMinor))
    : null;

  function toggleSave(event: MouseEvent) {
    // The card is a link; the heart must not navigate.
    event.preventDefault();
    event.stopPropagation();
    setPop({ id: Date.now(), gain: !liked });
    void toggle();
  }

  return (
    // The id is what going back returns to (ScrollManager): the same card,
    // even after something above it - the "you looked at" row - has grown.
    <Link to={`/listing/${listing.id}`} onPointerDown={tapFx} data-masonry-id={listing.id} id={`feed-${listing.id}`}
      className={`qloot qloot--${tier ?? 'plain'}${listing.affiliate ? ' is-affiliate' : ''}${listing.ended ? ' is-ended' : ''}`}>
      <Thumb seed={listing.id} label={listing.title} category={listing.category} photo={leadPhoto(listing)} className="thumb qloot__art" priority={priority}>
        {tier && <RarityRibbon tier={tier} />}
        <span className="qgrade" title="Condition">{factsOf(listing).condition}</span>
        <button type="button" className={`qheart${liked ? ' is-on' : ''}`} onClick={toggleSave}
          onPointerDown={(event) => event.stopPropagation()}
          aria-label={liked ? 'Remove from your saves' : 'Save'} aria-pressed={liked}>
          <PixelHeart full={liked} />
          {pop && <HeartPop key={pop.id} gain={pop.gain} />}
        </button>
        {listing.ended
          ? <span className="qsticker-tag qsticker-tag--drop">{ENDED_LABELS[listing.ended]}</span>
          : <>
              {rarity.priceDropPercent && <span className="qsticker-tag qsticker-tag--drop">−{rarity.priceDropPercent}%</span>}
              {view && !rarity.priceDropPercent && <span className="qsticker-tag">Pre-order</span>}
            </>}
      </Thumb>
      {/* Under the picture rather than on it: on the picture it sat on the
          condition stamp. With a booking amount too, the two share one strip
          rather than stacking into two bands of different heights. */}
      {listing.channelDrop && hasAdvance(listing) ? (
        <span className="qloot__strips">
          <span className="qloot__drop" title="Exclusive channel drop"><Glyph name="bolt" size={11} /><span>Exclusive</span></span>
          <span className="qloot__book" title={`Book with ${advanceLabel(listing)}`}>Book {advanceLabel(listing)}</span>
        </span>
      ) : listing.channelDrop ? (
        <span className="qloot__drop" title="Exclusive channel drop"><Glyph name="bolt" size={11} /><span>Channel exclusive</span></span>
      ) : (
        <AdvanceStrip percent={listing.advancePercent} flatMinor={listing.advanceFlatMinor} />
      )}

      <div className="qloot__body">
        <span className="qloot__title">{listing.title}</span>
        <span className="pricerow">
          <span className="qloot__price">
            {formatMoney(listing.priceMinor, listing.currency)}
            {wasPrice && <s>{formatMoney(wasPrice, listing.currency)}</s>}
          </span>
          <EarnPill amountMinor={earnOf(listing)} currency={listing.currency} />
        </span>
        {/* Shipping is beside the price, never in it; wholesale is the one offer worth a flag. */}
        {(listing.shippingMinor != null || wholesaleHint(listing.offers, listing.priceMinor)) && (
          <span className="offr-chips">
            <ShippingChip shippingMinor={listing.shippingMinor} offers={listing.offers} />
            <WholesaleChip offers={listing.offers} priceMinor={listing.priceMinor} currency={listing.currency} />
          </span>
        )}
        <span className="qloot__meta">
          {rarity.hoursLeft !== null ? (
            <span className={`qtimer${rarity.hoursLeft <= 24 ? ' qhot' : ''}`}>
              <Glyph name="clock" size={11} />{countdown(rarity.hoursLeft)}
            </span>
          ) : (
            <span className="qtimer qtimer--ago"><Glyph name="clock" size={11} />{timeAgo(listing.bumpedAt ?? listing.createdAt)}</span>
          )}
          {' · '}
          <b className={listing.sourcing === 'in_hand' ? 'qok' : ''}>{SOURCING_LABELS[listing.sourcing]}</b>
          {' · '}{listing.category}
          {left !== null && left > 0 && left <= 5 && <> · <b className="qhot">{left} left</b></>}
          {left === null && ' · plenty'}
        </span>

        {view && (
          <span className="qloot__lv">
            <span className="qloot__lvlabel">LV {view.committed}/{view.fillThreshold}</span>
            <XpBar progress={view.committed / view.fillThreshold} tone={tier === 'legendary' ? 'gold' : 'violet'} />
          </span>
        )}

        {why.length > 0 && <span className="qloot__why">{why.join(' · ')}</span>}

        {/* Views, saves and the mood they add up to, as the listing page says it. */}
        <CardBuzz views={listing.viewCount ?? 0} sold={listing.soldCount ?? 0}
          saves={Math.max(0, (listing.likeCount ?? 0) + (liked === listing.liked ? 0 : liked ? 1 : -1))} />

        {/* The store, then its level under it: side by side they never fit a phone's half-width card. */}
        {listing.seller && (
          <span className="qloot__foot qseller" title={`Trust ${listing.seller.trustScore} of 100`}>
            <span className={`qseller__crest qcrest__mark--${crestFor(listing.seller.trustScore)}`}>
              <Glyph name="crest" size={13} />
              {listing.seller.photoUrl && <StorePic url={listing.seller.photoUrl} />}
            </span>
            <span className="qseller__name">{listing.seller.storefrontName}<SellerTick tier={listing.seller.tier} size={14} />{listing.seller.pro && <ProBadge />}</span>
            <span className="qseller__lv"><SellerLevel seller={listing.seller} /></span>
          </span>
        )}
      </div>
    </Link>
  );
// Re-drawn only when something it shows changed: the feed's clock ticks every
// minute, and most cards have nothing on that clock.
}, (before, after) => before.listing.id === after.listing.id
  && before.listing.liked === after.listing.liked
  && before.listing.ended === after.listing.ended
  && before.listing.viewCount === after.listing.viewCount
  && before.listing.likeCount === after.listing.likeCount
  && JSON.stringify(before.listing.rarity) === JSON.stringify(after.listing.rarity));

/** A card's views and saves, short enough for a half-width card, and its mood. */
function CardBuzz({ views, saves, sold }: { views: number; saves: number; sold: number }) {
  const buzz = buzzOf({ views, saves, sold });
  const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n));
  return (
    <span className={`qbuzz qbuzz--${buzz.tone}`} aria-label={`${views} views, ${saves} saves, ${buzz.label}`}>
      <span className="qbuzz__stat"><Svg name="eye" size={12} />{short(views)}</span>
      <span className="qbuzz__stat"><Svg name="heart" size={12} />{short(saves)}</span>
      {/* A brand-new item already says so on its ribbon and in "Just listed". */}
      {buzz.tone !== 'new' && <span className="qbuzz__mood" title={buzz.label}>{buzz.short}</span>}
    </span>
  );
}

/** What an ended card in a search says, on its picture. */
const ENDED_LABELS: Record<NonNullable<FeedListing['ended']>, string> = {
  sold_out: 'Sold out',
  expired: 'Expired',
  bookings_closed: 'Bookings closed',
};

/** A hole in the feed shorter than this is left empty: a tile would only be squeezed into it. */
const GAP_TILE_MIN = 140;
/** A hole at least this tall takes the shop's pictures as a 2 by 2. */
const GAP_TALL = 260;
/** A hole at least this tall keeps the shop to one row and lists what is trending under it. */
const GAP_TRENDING = 420;
/** One trending row's height in pixels, its gap included (see .qtrend__row). */
const TREND_ROW = 44;
/** Most trending rows one tile lists. */
const TREND_MAX = 5;

/** Items in this feed people are looking at, most first; newest first when nobody has looked yet. */
function trendingOf(listings: FeedListing[]): { items: FeedListing[]; hot: boolean } {
  const live = listings.filter((listing) => !listing.ended);
  const scored = live.filter((listing) => popularity(listing) > 0)
    .sort((a, b) => popularity(b) - popularity(a));
  if (scored.length >= 3) return { items: scored, hot: true };
  return { items: [...live].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), hot: false };
}

/** The categories the trending items are in, busiest first. */
function hotCategories(items: FeedListing[]): string[] {
  const count = new Map<string, number>();
  items.slice(0, 24).forEach((listing) => count.set(listing.category, (count.get(listing.category) ?? 0) + 1));
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/**
 * A hole the masonry feed cannot fill: under the shorter column, above a
 * full-width shelf. It is laid over the hole (position: absolute on the
 * hole's grid lines), never in the grid's flow, so it cannot push the shelf
 * down and make the hole it measures any bigger.
 *
 * What it holds grows with the hole: "More from <shop>" (the shop whose card
 * is right above) as one row of pictures, then as a 2 by 2; a tall hole keeps
 * the shop to one row and lists what is trending in this feed under it, and
 * the busiest categories if there is room left. `slot` keeps two holes side
 * by side from listing the same items.
 */
function GapTile({ gap, listings, slot }: { gap: MasonryGap; listings: FeedListing[]; slot: number }) {
  const above = listings.find((listing) => listing.id === gap.above);
  const seller = above?.seller ?? null;
  const shop = seller?.username ? seller : null;
  const others = shop ? listings.filter((listing) => listing.seller?.id === shop.id && listing.id !== above!.id) : [];
  const trending = gap.height >= GAP_TRENDING;
  const tall = !trending && gap.height >= GAP_TALL;
  const pics = others.slice(0, tall ? 4 : 3);

  // How many trending rows fit is measured, not guessed: the pictures above scale with the column.
  const list = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => setRoom(el.clientHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [trending]);

  const { items, hot } = useMemo(() => trendingOf(listings), [listings]);
  const shopIds = new Set([above?.id, ...others.map((listing) => listing.id)]);
  const pool = items.filter((listing) => !shopIds.has(listing.id));
  const rows = Math.max(0, Math.min(TREND_MAX, Math.floor((room - 24) / TREND_ROW)));
  const picks = pool.slice(slot * TREND_MAX, slot * TREND_MAX + rows);
  const spare = room - 24 - picks.length * TREND_ROW;
  const categories = spare >= 96 ? hotCategories(pool).slice(0, 6) : [];

  if (!shop && (!trending || pool.length === 0)) return null;
  return (
    <div data-masonry-fill="" className={`qgap${tall ? ' qgap--tall' : ''}${trending ? ' qgap--trend' : ''}`}
      // Both lines named: with position: absolute, an end left to itself is the grid's far edge.
      style={{ gridColumn: `${gap.column} / ${gap.column + 1}`, gridRow: `${gap.rowStart} / ${gap.rowEnd}` }}>
      {shop && (
        <Link to={`/${shop.username}`} onPointerDown={tapFx} className="qgap__shop">
          <span className="qgap__head">
            <span className="qgap__kicker">More from</span>
            <span className="qgap__name">{shop.storefrontName}</span>
          </span>
          {pics.length > 0 ? (
            <span className="qgap__pics">
              {pics.map((listing) => (
                <Thumb key={listing.id} seed={listing.id} label={listing.title} photo={leadPhoto(listing)} className="thumb qgap__pic" />
              ))}
            </span>
          ) : (
            <span className="qgap__empty">{shop.followerCount > 0 ? `${shop.followerCount} following` : 'See the whole shop'}</span>
          )}
          <span className="qgap__go">Visit shop →</span>
        </Link>
      )}
      {trending && (
        <div className="qtrend" ref={list}>
          {picks.length > 0 && (
            <>
              <span className="qgap__kicker qtrend__title">
                <Glyph name="flame" size={11} />{hot ? 'Trending here' : 'Just listed'}
              </span>
              <ol className="qtrend__list">
                {picks.map((listing, n) => (
                  <li key={listing.id}>
                    <Link to={`/listing/${listing.id}`} onPointerDown={tapFx} className="qtrend__row">
                      <span className="qtrend__rank">{slot * TREND_MAX + n + 1}</span>
                      <Thumb seed={listing.id} label={listing.title} photo={leadPhoto(listing)} className="thumb qtrend__pic" />
                      <span className="qtrend__text">
                        <span className="qtrend__name">{listing.title}</span>
                        <span className="qtrend__price">{formatMoney(listing.priceMinor, listing.currency)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </>
          )}
          {categories.length > 0 && (
            <span className="qtrend__cats">
              {categories.map((name) => (
                <Link key={name} to={`/?category=${encodeURIComponent(name)}`} onPointerDown={tapFx} className="qtrend__cat">{name}</Link>
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The store's picture over its crest. The address already comes with the
 * feed, so this costs no request of its own; the picture is lazy, sized, and
 * fades in once it has loaded. Until then, or if it never loads, the crest
 * underneath is what shows.
 */
function StorePic({ url }: { url: string }) {
  const [state, setState] = useState<'wait' | 'ok' | 'gone'>('wait');
  if (state === 'gone') return null;
  return (
    <img className={`qseller__pic${state === 'ok' ? ' is-in' : ''}`} src={url} alt="" width={26} height={26}
      loading="lazy" decoding="async" referrerPolicy="no-referrer"
      onLoad={() => setState('ok')} onError={() => setState('gone')} />
  );
}

/** A seller's trust as a rank crest: bronze, silver, gold. */
function crestFor(score: number): 'gold' | 'silver' | 'bronze' {
  return score >= 85 ? 'gold' : score >= 65 ? 'silver' : 'bronze';
}

function countdown(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 24) return `${Math.floor(hours)}h ${Math.floor((hours % 1) * 60)}m`;
  return `${Math.floor(hours / 24)}d ${Math.floor(hours % 24)}h`;
}

/** How long the daily card takes to turn over (the flip's transition in styles.css). */
const FLIP_MS = 700;

/** Time until the India day turns, when the drop and the dailies reset. */
function untilMidnight(now: number): string {
  const ist = now + 5.5 * 3_600_000;
  const next = Math.ceil(ist / 86_400_000) * 86_400_000;
  const minutes = Math.max(1, Math.round((next - ist) / 60_000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * One choice out of a list, in the width of one chip.
 *
 * A native select rather than a custom menu: on a phone it opens the platform's
 * own picker, which is a better list than anything built here, and it is
 * reachable by keyboard and screen reader without a line of code. The chevron
 * and the pill are ours; the list is the operating system's.
 */
export function Picker({ label, value, onChange, options, empty, icon }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  /** The "no choice" row. Omitted when one of the options is always on. */
  empty?: string;
  icon?: PickerIcon;
}) {
  const chosen = options.find((option) => option.value === value);
  return (
    <label className={`picker${value ? ' is-on' : ''}${icon ? ' picker--icon' : ''}`} onPointerDown={tapFx}>
      {icon && <span className="picker__icon" aria-hidden="true">{PICKER_ICONS[icon]}</span>}
      {/* Keyed on the value, so a new choice lands with a pop. */}
      <span key={value} className="picker__val">{chosen ? chosen.label : (empty ?? label)}</span>
      <Select value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
        {empty && <option value="">{empty}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </Select>
    </label>
  );
}

type PickerIcon = 'sort' | 'price' | 'condition' | 'rarity' | 'type' | 'authentic' | 'size' | 'route' | 'craft';

const icon = (path: ReactNode) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
    strokeLinecap="round" strokeLinejoin="round">{path}</svg>
);

/** The seller's "original or copy" answer against a buyer's pick of it. */
function matchesAuthenticity(listing: FeedListing, wanted: string): boolean {
  if (!wanted) return true;
  const facts = factsOf(listing).authenticity;
  if (!facts) return false;
  if (wanted === 'genuine') return facts.genuine;
  if (wanted === 'copies') return !facts.genuine;
  return facts.label === wanted;
}

const PICKER_ICONS: Record<PickerIcon, ReactNode> = {
  sort: icon(<><path d="M7 4v16M3 16l4 4 4-4" /><path d="M17 20V4M13 8l4-4 4 4" /></>),
  price: icon(<><path d="M6 4h12M6 9h12M9 4c5 0 5 10 0 10H6l9 7" /></>),
  condition: icon(<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />),
  rarity: icon(<path d="M6 3h12l3 6-9 12L3 9z M3 9h18" />),
  type: icon(<><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></>),
  authentic: icon(<><path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></>),
  size: icon(<path d="M3 16 16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2" />),
  route: icon(<><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6" /></>),
  craft: icon(<><path d="m14 4 6 6-9 9H5v-6z" /><path d="m12 6 6 6" /></>),
};

/** The tabs on the bar: mixed lots were dropped from it. */
const SHOWN_KINDS = CATALOG_KINDS.filter((kind) => kind !== 'mixed_lot');

const KIND_ICONS: Partial<Record<CatalogKind, ReactNode>> = {
  all: icon(<><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></>),
  pre_order: icon(<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9" />),
  in_hand: icon(<><path d="M20 6 9 17l-5-5" /></>),
};

/**
 * How it is sold, as a game's tab bar: a lit slot slides under the one
 * chosen, overshooting a touch as it lands, and every tap ripples.
 */
function KindTabs({ value, onChoose }: { value: CatalogKind; onChoose: (kind: string) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const row = track.current;
    const on = row?.querySelector<HTMLElement>('.qkind.is-on');
    if (!row || !on) return;
    const measure = () => setSlot({ x: on.offsetLeft, w: on.offsetWidth });
    measure();
    // On a narrow phone the row scrolls: bring the chosen tab into view.
    if (row.scrollWidth > row.clientWidth) {
      row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
    }
    const watch = new ResizeObserver(measure);
    watch.observe(row);
    return () => watch.disconnect();
  }, [value]);

  return (
    <div className="qkinds" role="tablist" aria-label="How it is sold" ref={track}>
      {slot && (
        <span className="qkinds__slot" aria-hidden="true"
          style={{ transform: `translateX(${slot.x}px)`, width: slot.w }}>
          <span key={value} className="qkinds__flash" />
        </span>
      )}
      {SHOWN_KINDS.map((entry, i) => (
        <button key={entry} type="button" role="tab" aria-selected={value === entry}
          className={`qkind${value === entry ? ' is-on' : ''}`} style={{ ['--i' as string]: i }}
          onPointerDown={tapFx} onClick={() => onChoose(entry)}>
          <span className="qkind__icon">{KIND_ICONS[entry]}</span>
          <span className="qkind__label">{CATALOG_KIND_LABELS[entry]}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * A ripple from where the finger landed. Added straight to the element rather
 * than through state: it is decoration, and a re-render per tap would be waste.
 */
function tapFx(event: PointerEvent<HTMLElement>) {
  const host = event.currentTarget;
  const box = host.getBoundingClientRect();
  const size = Math.max(box.width, box.height) * 2;
  const wave = document.createElement('span');
  wave.className = 'qripple';
  wave.style.cssText = `width:${size}px;height:${size}px;left:${event.clientX - box.left - size / 2}px;top:${event.clientY - box.top - size / 2}px`;
  host.appendChild(wave);
  wave.addEventListener('animationend', () => wave.remove(), { once: true });
  // Reduced motion runs no animation, so nothing would fire animationend.
  window.setTimeout(() => wave.remove(), 800);
}

/* ── Services: forwarders and artists, found from the category row ─────── */

type ServiceKind = 'forwarder' | 'artist';

/** The filters only a services view reads, cleared whenever it is left. */
const SERVICE_KEYS = ['svc', 'from', 'to', 'mode', 'craft', 'svsort'] as const;
function clearServices(params: URLSearchParams) {
  for (const key of SERVICE_KEYS) params.delete(key);
}

/**
 * The category row's pictures: things cut out of their backgrounds, all in
 * one image (design/zones/build_sprite.py builds it, in this order). One file
 * under /assets/ is one request and is cached for a year; it starts loading
 * as soon as this page's code does, so it is there by the time the row draws.
 */
const ZONE_ORDER = ['everything', 'forwarder', 'artist', 'figures', 'models', 'cards', 'wear',
  'tech', 'electronics', 'beauty', 'bags', 'books', 'home'];
if (typeof Image !== 'undefined') new Image().src = zoneSprite;

function ZonePhoto({ id }: { id: string }) {
  const index = Math.max(0, ZONE_ORDER.indexOf(id));
  return (
    <span className="qzone__photo" aria-hidden="true">
      <span className="qzone__pic" style={{ ['--zone' as string]: index, ['--zones' as string]: ZONE_ORDER.length } as CSSProperties} />
    </span>
  );
}

const SERVICE_ZONES: { kind: ServiceKind; label: string }[] = [
  { kind: 'forwarder', label: 'Forwarders' },
  { kind: 'artist', label: 'Artists' },
];

const FORWARDER_SORTS = [{ value: 'rated', label: 'Top rated' }, { value: 'cheap', label: 'Cheapest per kg' }];
const ARTIST_SORTS = [{ value: 'rated', label: 'Top rated' }, { value: 'cheap', label: 'Lowest price' }];

/** Every distinct value, sorted, as picker options. */
function optionsOf(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value }));
}

/** What each services view can be narrowed by, read from who is offering. */
function ServiceFilters({ kind, providers, params, set }: {
  kind: ServiceKind;
  providers: Providers;
  params: URLSearchParams;
  set: (key: string, value: string) => void;
}) {
  if (kind === 'forwarder') {
    const lanes = providers.forwarders.flatMap((pick) => pick.lanes);
    const modes = [...new Set(lanes.map((lane) => lane.mode))];
    return (
      <div className="filters">
        <Picker label="Sort" icon="sort" value={params.get('svsort') ?? 'rated'} onChange={(value) => set('svsort', value === 'rated' ? '' : value)}
          options={FORWARDER_SORTS} />
        <Picker label="Ships from" icon="route" value={params.get('from') ?? ''} onChange={(value) => set('from', value)}
          empty="From anywhere" options={optionsOf(lanes.map((lane) => lane.originCountry)).map((option) => ({ ...option, label: `${countryFlag(option.value)} ${option.value}` }))} />
        <Picker label="Ships to" icon="route" value={params.get('to') ?? ''} onChange={(value) => set('to', value)}
          empty="To anywhere" options={optionsOf(lanes.map((lane) => lane.destinationCountry)).map((option) => ({ ...option, label: `${countryFlag(option.value)} ${option.value}` }))} />
        <Picker label="Mode" icon="type" value={params.get('mode') ?? ''} onChange={(value) => set('mode', value)}
          empty="Any mode" options={modes.map((mode) => ({ value: mode, label: `${FREIGHT_MODE_LABELS[mode].glyph} ${FREIGHT_MODE_LABELS[mode].label}` }))} />
      </div>
    );
  }
  return (
    <div className="filters">
      <Picker label="Sort" icon="sort" value={params.get('svsort') ?? 'rated'} onChange={(value) => set('svsort', value === 'rated' ? '' : value)}
        options={ARTIST_SORTS} />
      <Picker label="Speciality" icon="craft" value={params.get('craft') ?? ''} onChange={(value) => set('craft', value)}
        empty="Any speciality" options={optionsOf(providers.artists.flatMap((pick) => pick.specialties))} />
    </div>
  );
}

/** Rating first, then work done: a store nobody has rated yet sits after the rated ones. */
const byStanding = (a: ProviderPick, b: ProviderPick) =>
  (b.store.rating ?? -1) - (a.store.rating ?? -1) || b.store.completed - a.store.completed;

/** The forwarders or artists the filters leave, as cards in the Shop's own grid. */
function ServiceResults({ kind, providers, params }: { kind: ServiceKind; providers: Providers; params: URLSearchParams }) {
  const cheap = params.get('svsort') === 'cheap';
  let picks: ProviderPick[];
  if (kind === 'forwarder') {
    const from = params.get('from') ?? '';
    const to = params.get('to') ?? '';
    const mode = params.get('mode') ?? '';
    const fits = (lane: ForwarderPick['lanes'][number]) =>
      (!from || lane.originCountry === from) && (!to || lane.destinationCountry === to) && (!mode || lane.mode === mode);
    // Only the routes that fit, cheapest first, so the card shows the one asked about.
    const found = providers.forwarders
      .map((pick) => ({ ...pick, lanes: pick.lanes.filter(fits) }))
      .filter((pick) => pick.lanes.length > 0);
    const cheapest = (pick: ForwarderPick) => Math.min(...pick.lanes.map((lane) => lane.fromMinor || Infinity));
    picks = found.sort((a, b) => (cheap ? cheapest(a) - cheapest(b) : 0) || byStanding(a, b));
  } else {
    const craft = params.get('craft') ?? '';
    const found = providers.artists.filter((pick) => !craft || pick.specialties.includes(craft));
    picks = found.sort((a, b) => (cheap ? (a.fromMinor || Infinity) - (b.fromMinor || Infinity) : 0) || byStanding(a, b));
  }
  const noun = kind === 'forwarder' ? 'forwarder' : 'artist';
  return (
    <>
      <div className="qrow__head">
        <h2>{kind === 'forwarder' ? 'Freight forwarders' : 'Artists'}</h2>
        <span className="faint">{picks.length} {picks.length === 1 ? noun : `${noun}s`}</span>
      </div>
      {picks.length === 0 ? (
        <EmptyState title={`No ${noun}s match`}>Try removing a filter.</EmptyState>
      ) : (
        <div className="grid qgrid">
          {picks.map((pick) => <ServiceCard key={`${pick.kind}:${pick.store.ownerId}`} pick={pick} />)}
        </div>
      )}
      <div className="qgrid__showmore">
        <Link to={kind === 'forwarder' ? '/services/forwarder' : '/services/artist'} className="btn btn--ghost">
          All {noun}s and how to book
        </Link>
      </div>
    </>
  );
}
