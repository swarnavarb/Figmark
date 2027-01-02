import { foldText } from '@shared/fold';
import { sheetText } from '../csv';
import { Spinner } from '../components/Spinner';
import { confirmAsk } from '../components/Ask';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { factsOf } from '@shared/catalog';
import { readSheet } from '@shared/listing-import';
import { SOURCING_LABELS } from '@shared/enums';
import { bookingsClosed, isTakingBookings, preOrderView } from '@shared/preorder';
import { listingRarity } from '@shared/quest';
import { RarityRibbon, XpBar } from '../components/Quest';
import { MAX_IMPORTED_DRAFTS, MAX_LISTING_DRAFTS, draftDaysLeft, draftExpiryWords } from '@shared/templates';
import type { Listing } from '@shared/models';
import { EXPIRY_WARNING_HOURS, expiresSoon, isLowStock, isOffSale } from '@shared/payments';
import { EditListingDialog } from '../components/Buy';
import { AdvanceStrip, DropTag, ExpiryChip, StockChip } from '../components/MoneyParts';
import type { StoreAccess } from '@shared/stores';
import type { SavedCalc } from '@shared/profit';
import { ApiRequestError, api, messageOf, refusedLine, type DraftCard } from '../api';
import { useToast } from '../components/Feedback';
import { EmptyState, ErrorNotice, Icon, LoadFailed, Modal, Thumb, leadPhoto } from '../components/ui';
import { SkelCards } from '../components/PageSkeletons';
import { formatMoney, timeAgo } from '../format';
import { Svg } from '../components/BlockIcons';
import { EarnPill, earnOf } from '../components/EarnPill';
import { Select } from '../components/Select';
import { useShopBase, SegTabs, Later } from './ShopParts';
import { onDemand } from '../onDemand';

/* The shop console. Listings: what the shop has up, its shelf and its figures. */

const PowerSalePanel = onDemand(() => import('../components/PowerSale').then((module) => module.PowerSalePanel), 'part');

/* ── Items ──────────────────────────────────────────────────────────────── */

/** What is listed, and the way back to the lots that carry it. */
type Shelf = 'available' | 'drafts' | 'sold_out' | 'expired' | 'drops';
type ItemSort = 'new' | 'price_high' | 'price_low' | 'views' | 'stock';

const ITEM_SORTS: { id: ItemSort; label: string }[] = [
  { id: 'new', label: 'Newest' },
  { id: 'price_high', label: 'Price: high to low' },
  { id: 'price_low', label: 'Price: low to high' },
  { id: 'views', label: 'Most viewed' },
  { id: 'stock', label: 'Lowest stock' },
];

/** A narrower look at the shelf, reached from a count above it. */
const FINDS: Record<string, { label: string; test: (listing: Listing) => boolean }> = {
  low: { label: 'Low on stock', test: (listing) => isLowStock(listing) },
  ending: { label: `Ending in ${EXPIRY_WARNING_HOURS}h`, test: (listing) => !isOffSale(listing) && expiresSoon(listing) },
  // The shop coach's "need more detail": fewer than three photos, or a description too short to say much.
  thin: { label: 'Needs more detail', test: (listing) => listing.photos.length < 3 || (listing.description ?? '').trim().length < 60 },
};

/**
 * The shop's shelf: what is on sale, what was started, what ran out.
 *
 * One row to find things - a search and a sort - one row of shelves, and the
 * items. Everything a shop does to several at once is behind Select.
 */
export function MyItems({ store }: { store: StoreAccess }) {
  const toast = useToast();
  const [data, setData] = useState<{ listings: Listing[] } | null>(null);
  const [drafts, setDrafts] = useState<DraftCard[] | null>(null);
  const [draftsFailed, setDraftsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Add to a power sale" from a saved calculation lands here, with it.
  const saleCalcs = (useLocation().state as { saleCalcs?: SavedCalc[] } | null)?.saleCalcs;
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const base = useShopBase();
  /* Shelf, search and sort live in the URL, so opening an item and coming
     back lands on the same list - and a count above the tab can point at one. */
  const find = FINDS[params.get('find') ?? ''] ? params.get('find')! : null;
  const shelf: Shelf = saleCalcs?.length || params.get('view') === 'power' ? 'drops'
    : find ? 'available'
      : (['drafts', 'sold_out', 'expired', 'drops'] as const).find((entry) => entry === params.get('shelf')) ?? 'available';
  const query = params.get('q') ?? '';
  const sort = ITEM_SORTS.find((entry) => entry.id === params.get('sort'))?.id ?? 'new';
  const setParam = (changes: Record<string, string | null>) => setParams((current) => {
    const copy = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, value); else copy.delete(key);
    }
    return copy;
  }, { replace: true });

  const [editing, setEditing] = useState<Listing | null>(null);
  /** An import listing being pointed at a lot, from its own card. */
  const [notice, setNotice] = useState<string | null>(null);
  /** Several listings picked to change at once; null while not picking. */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkPct, setBulkPct] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  /** Drafts whose delete is on its way, so their row shows a spinner. */
  const [deletingDrafts, setDeletingDrafts] = useState<ReadonlySet<string>>(new Set());
  // Opened from the shop header's "Bulk listing".
  useEffect(() => {
    if (params.get('import') !== '1') return;
    setImporting(true);
    setParams((current) => { const copy = new URLSearchParams(current); copy.delete('import'); return copy; }, { replace: true });
  }, [params, setParams]);

  const load = useCallback(() => {
    void api
      .myListings(store.ownerId, { deals: true })
      .then(setData)
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load your listings.'),
      );
    setDraftsFailed(false);
    void api.drafts(store.ownerId).then((result) => setDrafts(result.drafts)).catch(() => setDraftsFailed(true));
  }, [store.ownerId]);
  useEffect(load, [load]);

  if (error) return <ErrorNotice message={error} />;

  const all = data?.listings ?? [];
  // Expired is read off the clock, and takes in a pre-order whose bookings
  // closed; sold out only ever applies to a counted item.
  const shelfOf = (listing: Listing): Shelf =>
    listing.status === 'draft' ? 'drafts' : isOffSale(listing) ? 'expired' : listing.status === 'sold_out' ? 'sold_out' : 'available';
  const counts = { available: 0, expired: 0, sold_out: 0, drafts: 0 };
  for (const listing of all) counts[shelfOf(listing) as keyof typeof counts] += 1;
  const words = foldText(query.trim()).split(/\s+/).filter(Boolean);
  const matches = (listing: Listing) => words.every((word) =>
    foldText(`${listing.title} ${listing.category} ${(listing.tags ?? []).join(' ')}`).includes(word));
  /** Listings saved without being published: on the Drafts shelf, under the forms kept half-written. */
  const unpublished = all.filter((listing) => listing.status === 'draft' && matches(listing));
  const order: Record<ItemSort, (a: Listing, b: Listing) => number> = {
    new: (a, b) => b.createdAt.localeCompare(a.createdAt),
    price_high: (a, b) => b.priceMinor - a.priceMinor,
    price_low: (a, b) => a.priceMinor - b.priceMinor,
    views: (a, b) => b.viewCount - a.viewCount,
    // A counted item before one with no fixed count, fewest left first.
    stock: (a, b) => (a.quantityMode === 'multiple' ? Infinity : a.quantityAvailable)
      - (b.quantityMode === 'multiple' ? Infinity : b.quantityAvailable),
  };
  const mine = all
    .filter((listing) => shelfOf(listing) === shelf && matches(listing) && (!find || FINDS[find]!.test(listing)))
    .sort(order[sort]);
  const shownDrafts = (drafts ?? []).filter((draft) => words.every((word) => foldText(draft.title).includes(word)));
  const chosen = picked ? mine.filter((listing) => picked.has(listing.id)) : [];
  const many = (n: number) => (n === 1 ? '1 listing' : `${n} listings`);

  /* The same change to every picked listing, in one request. Each is answered
     for by name, so one refused (a price below the floor, an offer it would
     break) is said and the rest still change. */
  async function applyToPicked(label: string, change: (listing: Listing) => Parameters<typeof api.batchListings>[0][number]) {
    if (chosen.length === 0) return;
    setBulkBusy(true);
    setNotice(null);
    setBulkError(null);
    try {
      const answer = await api.batchListings(chosen.map(change));
      if (answer.failed > 0) {
        setBulkError(`${answer.done} of ${answer.results.length} ${label}. ${refusedLine(answer, (id) => chosen.find((listing) => listing.id === id)?.title ?? 'One listing', 'not changed')}`);
      }
      else setNotice(`${many(answer.done)} ${label}.`);
    } catch (err) {
      setBulkError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    }
    setBulkBusy(false);
    setPicked(null);
    setBulkPct('');
    load();
  }

  const pct = Number(bulkPct);
  const pctOk = bulkPct.trim() !== '' && Number.isFinite(pct) && pct !== 0 && pct > -90 && pct <= 500;
  /** A new price a whole rupee, so ₹999 up 10% reads ₹1,099 and not ₹1,098.90. */
  const repriced = (listing: Listing) => Math.max(100, Math.round((listing.priceMinor * (1 + pct / 100)) / 100) * 100);

  async function removeDraft(draft: DraftCard) {
    if (!await confirmAsk({
      title: 'Delete this draft?',
      body: `${draft.title || 'This untitled draft'} has not been published. Deleting it cannot be undone.`,
      action: 'Delete draft',
    })) return;
    setDeletingDrafts((current) => new Set(current).add(draft.id));
    const gone = await api.deleteDraft(draft.id, store.ownerId).then(() => true, (err: unknown) => {
      toast(messageOf(err, 'Could not delete that draft. Try again.'), 'error');
      return false;
    });
    // Drop the row as soon as the server says it is gone, rather than
    // waiting on the reload; on a failure the row comes back to life.
    if (gone) setDrafts((current) => current?.filter((each) => each.id !== draft.id) ?? current);
    setDeletingDrafts((current) => { const next = new Set(current); next.delete(draft.id); return next; });
    load();
  }

  const shelves: { id: Shelf; label: string; count?: number }[] = [
    { id: 'available', label: 'On sale', count: counts.available },
    { id: 'drafts', label: 'Drafts', count: (drafts?.length ?? 0) + counts.drafts },
    { id: 'sold_out', label: 'Sold out', count: counts.sold_out },
    { id: 'expired', label: 'Expired', count: counts.expired },
    { id: 'drops', label: 'Live drops' },
  ];

  return (
    <div className="stack">
      <div className="findbar">
        <label className="findbar__search">
          <Icon name="search" size={16} />
          <input type="search" value={query} placeholder="Search your listings" aria-label="Search your listings"
            onChange={(event) => setParam({ q: event.target.value || null })} />
        </label>
        {shelf !== 'drafts' && shelf !== 'drops' && (
          <Select className="findbar__sort" value={sort} aria-label="Sort listings"
            onChange={(event) => setParam({ sort: event.target.value === 'new' ? null : event.target.value })}>
            {ITEM_SORTS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </Select>
        )}
      </div>

      <div className="segwrap">
        <SegTabs label="Shelf" value={shelf}
          onChange={(next) => { setPicked(null); setParam({ shelf: next === 'available' ? null : next, find: null, view: null }); }}
          tabs={shelves.filter((entry) => entry.id === 'available' || entry.id === 'drops' || entry.id === shelf || (entry.count ?? 0) > 0)} />
      </div>

      {find && (
        <p className="findnote">
          Showing <b>{FINDS[find]!.label.toLowerCase()}</b>
          <button type="button" className="linkbtn" onClick={() => setParam({ find: null })}>Show all</button>
        </p>
      )}

      {notice && <p className="notice notice--ok" role="status">{notice}</p>}
      {bulkError && <ErrorNotice message={bulkError} />}

      {shelf !== 'drops' && shelf !== 'drafts' && picked ? (
        <div className="bulkbar itembulk" role="group" aria-label="Change several listings">
          <span><b>{picked.size}</b> picked ·{' '}
            <button type="button" className="linkbtn" onClick={() => setPicked(
              picked.size === mine.length ? new Set() : new Set(mine.map((listing) => listing.id)))}>
              {picked.size === mine.length ? 'None' : 'All'}
            </button>
          </span>
          {shelf === 'available' && (
            <>
              <label className="bulkbar__pct">
                Price
                <input inputMode="decimal" placeholder="+10 or -15" value={bulkPct} aria-label="Change price by percent"
                  onChange={(event) => setBulkPct(event.target.value.replace(/[^\d.+-]/g, ''))} />%
              </label>
              <button type="button" className="btn btn--sm" disabled={bulkBusy || chosen.length === 0 || !pctOk}
                onClick={() => void applyToPicked('repriced', (listing) => ({ id: listing.id, edit: { priceMinor: repriced(listing) } }))}>
                Apply
              </button>
              <button type="button" className="btn btn--sm btn--ghost" disabled={bulkBusy || chosen.length === 0}
                onClick={async () => {
                  if (!await confirmAsk({
                    title: `Take ${many(chosen.length)} off sale?`,
                    body: 'They move to Expired, where they can be made available again. Orders already placed are not touched.',
                    action: 'Take off sale',
                  })) return;
                  void applyToPicked('taken off sale', (listing) => ({ id: listing.id, expire: true }));
                }}>
                Take off sale
              </button>
            </>
          )}
          {shelf === 'expired' && (
            <button type="button" className="btn btn--sm" disabled={bulkBusy || chosen.length === 0}
              onClick={() => {
                // Clearing the expiry cannot reopen a pre-order: its booking cutoff
                // has passed. That is moved on the listing, under its pre-order.
                const closed = chosen.filter((listing) => listing.preOrder && bookingsClosed(listing.preOrder));
                if (closed.length > 0) {
                  setNotice(null);
                  setBulkError(`${closed.map((listing) => listing.title).join(', ')}: bookings closed. Open ${closed.length === 1 ? 'it' : 'each'} and tap Reopen bookings to start a fresh run on the same listing, or unpick ${closed.length === 1 ? 'it' : 'them'}.`);
                  return;
                }
                void applyToPicked('back on sale', (listing) => ({ id: listing.id, edit: { expiresAt: null } }));
              }}>
              Make available again
            </button>
          )}
          {shelf !== 'available' && (
            <button type="button" className="btn btn--sm btn--ghost" disabled={bulkBusy || chosen.length === 0}
              onClick={async () => {
                if (!await confirmAsk({
                  title: `Remove ${many(chosen.length)} from your shop?`,
                  body: 'They leave your shelf for good. Orders already placed keep their own record of what was bought.',
                  action: 'Remove',
                })) return;
                void applyToPicked('removed', (listing) => ({ id: listing.id, remove: true }));
              }}>
              Remove
            </button>
          )}
          <button type="button" className="btn btn--sm btn--quiet" disabled={bulkBusy}
            onClick={() => { setPicked(null); setBulkPct(''); }}>Done</button>
        </div>
      ) : (
        <div className="shelfacts">
          {shelf !== 'drops' && shelf !== 'drafts' && mine.length > 1 && (
            <button type="button" className="linkbtn" onClick={() => setPicked(new Set())}>
              <Icon name="check" size={14} /> Select
            </button>
          )}
          {shelf !== 'drops' && (
            <button type="button" className="linkbtn" onClick={() => setImporting(true)}>
              <Icon name="layers" size={14} /> Bulk listing
            </button>
          )}
        </div>
      )}

      {shelf === 'drops' ? (
        <Later><PowerSalePanel storeId={store.ownerId} storeName={store.name} startWith={saleCalcs} /></Later>
      ) : shelf === 'drafts' ? (
        !drafts ? (draftsFailed ? <LoadFailed what="your drafts" onRetry={load} /> : <SkelCards n={2} h={72} />) : shownDrafts.length + unpublished.length === 0 ? (
          <EmptyState title={query ? 'No draft matches that' : 'No drafts'}>
            A listing you start and leave is kept here, on every device, for 3 months. You can keep up to {MAX_LISTING_DRAFTS}.
          </EmptyState>
        ) : (
          <div className="draftlist">
            <p className="draftlist__note faint">
              {drafts.filter((draft) => !draft.imported).length} of {MAX_LISTING_DRAFTS} drafts used
              {drafts.some((draft) => draft.imported) && <>, and {drafts.filter((draft) => draft.imported).length} of {MAX_IMPORTED_DRAFTS} imported from a spreadsheet</>}. Each draft, with its photos, is deleted for good 3 months after you start it.
            </p>
            {shownDrafts.map((draft) => {
              const deleting = deletingDrafts.has(draft.id);
              return (
              <div key={draft.id} className={`draftrow${deleting ? ' draftrow--deleting' : ''}`} aria-busy={deleting || undefined}>
                <Link to={`/sell?store=${encodeURIComponent(store.ownerId)}&draft=${encodeURIComponent(draft.id)}`} className="draftrow__main">
                  <Thumb seed={draft.id} label={draft.title || 'Draft'} photo={draft.photoUrl ? { url: draft.photoUrl } : null} className="thumb draftrow__art" />
                  <span className="draftrow__text">
                    <b>{draft.title || 'Untitled draft'}</b>
                    <span className="faint">
                      {[draft.priceMinor ? formatMoney(draft.priceMinor) : 'No price yet', draft.category, `edited ${timeAgo(draft.updatedAt)}`]
                        .filter(Boolean).join(' · ')}
                    </span>
                    <span className={`draftrow__ends${draftDaysLeft(draft.createdAt) <= 7 ? ' draftrow__ends--soon' : ''}`}>
                      {draftExpiryWords(draft.createdAt)}
                    </span>
                  </span>
                  <span className="draftrow__go">Continue</span>
                </Link>
                <button type="button" className="iconbtn" aria-label={`Delete draft ${draft.title || 'Untitled draft'}`}
                  disabled={deleting} onClick={() => void removeDraft(draft)}>
                  {deleting ? <Spinner size={16} label="Deleting draft" /> : <Icon name="trash" size={16} />}
                </button>
              </div>
              );
            })}
            {unpublished.map((listing) => (
              <div key={listing.id} className="draftrow">
                <Link to={`/listing/${listing.id}`} className="draftrow__main">
                  <Thumb seed={listing.id} label={listing.title} photo={leadPhoto(listing)} className="thumb draftrow__art" />
                  <span className="draftrow__text">
                    <b>{listing.title}</b>
                    <span className="faint">{[formatMoney(listing.priceMinor, listing.currency), listing.category, 'not published'].join(' · ')}</span>
                  </span>
                  <span className="draftrow__go">Open</span>
                </Link>
              </div>
            ))}
          </div>
        )
      ) : !data ? (
        <SkelCards n={3} h={96} chips={1} />
      ) : (
        <>
          {mine.length === 0 && (
            <EmptyState title={query || find ? 'Nothing matches that'
              : shelf === 'expired' ? 'Nothing expired' : shelf === 'sold_out' ? 'Nothing sold out' : 'Nothing listed yet'}>
              {query || find
                ? 'Try another word, or clear the search.'
                : shelf === 'available'
                  ? `Everything you list goes out under ${store.name}. It takes about a minute.`
                  : 'Items land here on their own and can be brought back from here.'}
            </EmptyState>
          )}
          {/* The same collectible card buyers see on the Buy tab, so a shop
              reads its shelf the way its customers do - rarity included. */}
          <div className="grid qgrid">
            {mine.map((listing) => (
              <ShelfCard key={listing.id} listing={listing} onEdit={() => setEditing(listing)}
                picked={picked ? picked.has(listing.id) : undefined}
                onPick={() => setPicked((current) => {
                  if (!current) return current;
                  const next = new Set(current);
                  if (next.has(listing.id)) next.delete(listing.id); else next.add(listing.id);
                  return next;
                })}
                onOpenLot={(lotId) => navigate(`${base}?tab=lots&lot=${encodeURIComponent(lotId)}`)} />
            ))}
          </div>
        </>
      )}
      {editing && (
        <EditListingDialog listing={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }} />
      )}
      {importing && (
        <ImportListings store={store} importedNow={(drafts ?? []).filter((draft) => draft.imported).length} onClose={() => setImporting(false)}
          onDone={(made) => {
            setImporting(false);
            setNotice(`${made === 1 ? '1 draft' : `${made} drafts`} made. Add photos to each and publish.`);
            setParam({ shelf: 'drafts', find: null });
            load();
          }} />
      )}
    </div>
  );
}

const IMPORT_MAX = MAX_IMPORTED_DRAFTS;
/** A name for one import, so its rows are told apart from the same sheet brought in another day. */
const newRun = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const IMPORT_SAMPLE = 'title,price,category,quantity,tags\n"1/7 scale figure, sealed",1450,Figures,3,"resin, sealed"';

/** Each row with a name of its own within this import: the row and how many like it came before. */
function named<T>(rows: readonly T[]): { row: T; key: string }[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const text = JSON.stringify(row);
    const nth = (seen.get(text) ?? 0) + 1;
    seen.set(text, nth);
    return { row, key: `${nth}|${text}` };
  });
}

/**
 * Many listings started at once, from a spreadsheet.
 *
 * A shop that lists forty of the same kind of thing already has them in a
 * sheet. Each row becomes a draft - not a live listing - because a listing
 * needs its photos and its category's own answers, and those are added on the
 * listing form, one tap from the Drafts shelf.
 */
function ImportListings({ store, importedNow, onClose, onDone }: {
  store: StoreAccess;
  /** Imported drafts the shop already has: the allowance left is what this import can make. */
  importedNow: number;
  onClose: () => void;
  onDone: (made: number) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { rows, untitled, problem } = useMemo(() => readSheet(text), [text]);
  const room = Math.max(0, IMPORT_MAX - importedNow);
  const taking = useMemo(() => named(rows.slice(0, room)), [rows, room]);
  // This import, and the rows of it already made: pressing again after a dropped
  // connection carries on from there, and the server knows a row it already kept.
  const run = useRef(newRun());
  const [made, setMade] = useState<ReadonlySet<string>>(new Set());
  const waiting = taking.filter((entry) => !made.has(entry.key));
  // The first few, and every row the sheet has a problem with.
  const shown = taking.map((entry) => entry.row).filter((row, index) => index < 5 || row.notes.length > 0);

  async function make() {
    setBusy(true);
    setError(null);
    const saved = new Set(made);
    try {
      for (const { row, key } of waiting) {
        await api.saveDraft({
          title: row.title, price: row.price, description: row.description, tags: row.tags,
          ...(row.category ? { category: row.category } : {}),
          ...(row.quantity ? { terms: { quantityMode: 'fixed', quantity: row.quantity } } : {}),
        }, null, store.ownerId, true, `${run.current}|${key}`);
        saved.add(key);
      }
      onDone(saved.size);
    } catch (err) {
      setMade(saved);
      setError(`${saved.size} made. ${err instanceof ApiRequestError ? err.message : 'The rest did not save.'} Press again for the rest: the ones already made are not made twice.`);
      setBusy(false);
    }
  }
  /** Left part-way: the drafts made so far are on the shelf. */
  const leave = () => (made.size > 0 ? onDone(made.size) : onClose());

  return (
    <Modal title="Bulk listing" onClose={leave}>
      <div className="stack">
        <p className="muted">
          Paste rows from a sheet, or choose a .csv file. The first row names the columns: <b>title</b>, and any of
          price, category, quantity, description, tags. Each row becomes a draft to add photos to and publish.
          Imports do not use up your {MAX_LISTING_DRAFTS} drafts: up to {IMPORT_MAX} imported drafts can wait at once
          {importedNow > 0 ? <> ({room} {room === 1 ? 'place' : 'places'} left)</> : null}.
        </p>
        <textarea rows={7} value={text} placeholder={IMPORT_SAMPLE} aria-label="Spreadsheet rows"
          onChange={(event) => setText(event.target.value)} />
        <input type="file" accept=".csv,text/csv,text/plain" aria-label="Choose a CSV file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Emptied, so the same file corrected and chosen again is read again.
            event.target.value = '';
            if (file) void sheetText(file).then(setText, () => setError('That file could not be read. Try saving it as CSV again.'));
          }} />
        {problem && <p className="field__hint" role="status">{problem}</p>}
        {taking.length > 0 && (
          <div className="importlist" aria-label="What will be made">
            {shown.map((row, index) => (
              <span key={index} className="importlist__row">
                <b>{row.title}</b>
                <span className="faint">{[row.price ? formatMoney(Math.round(Number(row.price) * 100), 'INR') : 'no price', row.category, row.quantity ? `${row.quantity} in stock` : null].filter(Boolean).join(' · ')}</span>
                {row.notes.length > 0 && <span className="field__hint">{row.notes.join(' · ')}. Set it on the draft.</span>}
              </span>
            ))}
            {taking.length > shown.length && <span className="faint">and {taking.length - shown.length} more</span>}
            {untitled > 0 && <span className="field__hint">{untitled === 1 ? '1 row has' : `${untitled} rows have`} no title, so {untitled === 1 ? 'it is' : 'they are'} left out.</span>}
            {rows.length > room && <span className="field__hint">Only the first {room} rows are taken now. Publish some imported drafts to make room for the rest.</span>}
          </div>
        )}
        {error && <ErrorNotice message={error} />}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--quiet" onClick={leave} disabled={busy}>{made.size > 0 ? 'Done' : 'Cancel'}</button>
          <button type="button" className="btn" disabled={busy || waiting.length === 0} onClick={() => void make()}>
            {busy ? 'Making drafts…' : waiting.length ? `Make ${made.size > 0 ? 'the other ' : ''}${waiting.length === 1 ? '1 draft' : `${waiting.length} drafts`}` : 'Make drafts'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * One of the shop's own listings as a Quest loot card: framed in its rarity,
 * the condition stamped on, with the shop's own numbers - stock, views,
 * saves, lot - where a buyer would see the seller's crest.
 */
function ShelfCard({ listing, onEdit, onOpenLot, picked, onPick }: {
  listing: Listing;
  /** Set while several are being picked: the card toggles instead of opening. */
  picked?: boolean;
  onPick?: () => void;
  onEdit: () => void;
  /** Open the lot this listing's sales go into. */
  onOpenLot: (lotId: string) => void;
  /** Point an import with no lot at one. */
}) {
  const rarity = listingRarity(listing);
  const tier = rarity.tier;
  const view = listing.preOrder ? preOrderView(listing.preOrder) : null;
  const sourcing = listing.sourcing;
  const expired = isOffSale(listing);
  return (
    <Link to={`/listing/${listing.id}`} className={`qloot qloot--${tier ?? 'plain'}${picked ? ' qpicked' : ''}`}
      aria-pressed={picked === undefined ? undefined : picked}
      onClick={picked === undefined ? undefined : (event) => { event.preventDefault(); onPick?.(); }}>
      <Thumb seed={listing.id} label={listing.title} category={listing.category} photo={leadPhoto(listing)} className="thumb qloot__art">
        {picked !== undefined && <span className={`qpick${picked ? ' is-on' : ''}`} aria-hidden="true">{picked ? '✓' : ''}</span>}
        {tier && <RarityRibbon tier={tier} />}
        <span className="qgrade" title="Condition">{factsOf(listing).condition}</span>
        {expired
          ? <span className="qsticker-tag qsticker-tag--drop">Expired</span>
          : listing.status === 'sold_out'
            ? <span className="qsticker-tag qsticker-tag--drop">Sold out</span>
            : listing.privateFor ? <span className="qsticker-tag">🤝 Private deal</span>
            : isTakingBookings(listing.preOrder) && <span className="qsticker-tag">Pre-order</span>}
        <DropTag on={listing.channelDrop} />
      </Thumb>
      <AdvanceStrip percent={listing.advancePercent} flatMinor={listing.advanceFlatMinor} />

      <div className="qloot__body">
        <span className="qloot__title">{listing.title}</span>
        <span className="pricerow">
          <span className="qloot__price">{formatMoney(listing.priceMinor, listing.currency)}</span>
          <EarnPill amountMinor={earnOf(listing)} currency={listing.currency} />
        </span>
        <span className="qloot__meta">
          <b className={sourcing === 'in_hand' ? 'qok' : ''}>{SOURCING_LABELS[sourcing]}</b>
          {' · '}{listing.category}
        </span>
        <span className="shelf__chips">
          <StockChip listing={listing} />
          {isLowStock(listing) && !expired && <span className="lowchip">Low stock</span>}
        </span>
        <ExpiryChip listing={listing} />

        {view && (
          <span className="qloot__lv">
            <span className="qloot__lvlabel">LV {view.committed}/{view.fillThreshold}</span>
            <XpBar progress={view.committed / view.fillThreshold} tone={tier === 'legendary' ? 'gold' : 'violet'} />
          </span>
        )}
        {/* The ⏳ chip above already counts down to the end: "Ends in 2h" beside
            "1h left" said the same thing twice, and disagreed. As on the feed's cards. */}
        {(() => {
          const why = rarity.reasons
            .filter((reason) => !listing.expiresAt || !(reason.startsWith('Ends in') || reason === 'Last hour'))
            .filter((reason) => !(tier === 'new' && reason === 'Just listed'))
            .slice(0, 2);
          return why.length > 0 ? <span className="qloot__why">{why.join(' · ')}</span> : null;
        })()}

        <span className="qloot__foot shelf__foot">
          <span className="faint"><Svg name="views" size={13} /> {listing.viewCount} · ♥ {listing.likeCount ?? 0}</span>
          {/* A listing joins a lot only through its orders; once one has,
              the badge is the way to that lot. */}
          {listing.lotId ? (
            <button type="button" className="badge badge--link"
              onClick={(event) => { event.preventDefault(); event.stopPropagation(); onOpenLot(listing.lotId!); }}>
              📦 Open its lot
            </button>
          ) : null}
        </span>
        <button type="button" className="btn btn--ghost btn--sm shelf__edit"
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); onEdit(); }}>
          {expired ? '✨ Make available again' : <><Svg name="edit" size={13} /> Edit</>}
        </button>
      </div>
    </Link>
  );
}
