import { SpreadNudge } from './SpreadKit';
import { useToast } from './Feedback';
import { ProLock, useProLocked } from './Billing';
import { useCallback, useEffect, useRef, useState, type FormEvent, type CSSProperties } from 'react';
import { useNow } from '../clock';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { PostTemplate } from '@shared/templates';
import { useSession } from '../session';
import { BackLink } from './ScrollManager';
import { CATEGORIES, canonicalCategory, conditionTagFor, conditionValueForTag, pruneAttributes, type Attributes } from '@shared/catalog';
import { CategoryFields } from './CategoryFields';
import { QuickFillPicker } from './QuickFillPicker';
import {
  messageOf,
  ApiRequestError, api, type PhotoDraft, type PowerSaleDraft, type PowerSaleView,
} from '../api';
import { TermsFields, termsBody, termsDraft, termsFromTemplate, termsProblem, type TermsDraft } from './Buy';
import { LBox, OptionTiles, SHAPE_OPTIONS, Switch, ToggleRow, type Shape } from './ListingForm';
import { PhotoManager } from './PhotoManager';
import { EmptyState, ErrorNotice, Icon } from './ui';
import type { SavedCalc } from '@shared/profit';
import { CostSheetField, type CostSheetDraft } from './CostSheetField';
import { formatMoney, timeAgo, formatDateTime } from '../format';
import '../styles/PowerSale.css';
import { Select } from './Select';

/**
 * Power selling: a channel sale a shop schedules once and walks away from.
 *
 * The shape a group-buy shop already works in by hand - a message saying the
 * sale is on, items one at a time, a message saying it is over - with the
 * sitting-there part taken out. The reason it is worth building rather than
 * leaving to a person with a phone is the window: each item opens at a price
 * only the channel gets, for as long as the shop says, and then goes public at
 * the ordinary price. That is a reason to be in the channel that does not
 * depend on anybody being fast.
 */

const STATUS_LABEL: Record<PowerSaleView['status'], string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  running: 'Running',
  done: 'Finished',
  cancelled: 'Stopped',
};

const STATUS_TONE: Record<PowerSaleView['status'], string> = {
  draft: '',
  scheduled: 'badge--warn',
  running: 'badge--accent',
  done: 'badge--ok',
  cancelled: 'badge--danger',
};

export function PowerSalePanel({ storeId, storeName, startWith }: { storeId: string; storeName: string; startWith?: SavedCalc[] }) {
  const [sales, setSales] = useState<PowerSaleView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const build = useCallback((calcs?: SavedCalc[]) =>
    navigate(`/shop/power-sale?store=${encodeURIComponent(storeId)}`, { state: calcs?.length ? { saleCalcs: calcs } : null }),
  [navigate, storeId]);
  // Arriving with saved calculations: the builder opens with them as items.
  useEffect(() => { if (startWith?.length) build(startWith); }, [startWith, build]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSales((await api.powerSales(storeId)).sales);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your sales.');
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * A running sale moves on the server's own clock; the page asks again while
   * one is live so what it shows keeps up. Only while the tab is actually on
   * screen - a hidden tab has nobody to show it to - and once more on coming
   * back, so it is current the moment it is looked at again.
   */
  const live = Boolean(sales?.some((sale) => sale.status === 'running' || sale.status === 'scheduled'));
  useEffect(() => {
    if (!live) return;
    let timer: number | undefined;
    const start = () => {
      window.clearInterval(timer);
      timer = window.setInterval(() => void load(), 30_000);
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearInterval(timer);
      } else {
        void load();
        start();
      }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [live, load]);

  // A failed refresh keeps what was already on screen; only a first load that
  // fails has nothing else to show.
  if (error && !sales) return <ErrorNotice message={error} />;

  return (
    <div className="stack">
      {error && <ErrorNotice message={error} />}
      {sales && sales.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          {sales.map((sale) => (
            <SaleCard key={sale.id} sale={sale} storeId={storeId} storeName={storeName} onChanged={load} />
          ))}
        </div>
      )}

      {sales && sales.length === 0 && (
        <EmptyState icon={<Icon name="bolt" size={26} />} title="No sales scheduled">
          Write the message that opens it, add what you are selling, and set how far apart the
          posts go out. It runs itself from there.
        </EmptyState>
      )}

    </div>
  );
}

/**
 * A run, collapsed to one line until it is asked for.
 *
 * A shop with four sales scheduled wants to know two things at a glance: is it
 * running, and when is it over. Everything else - which item is live, what it
 * costs, how long its window has left - is the answer to a question they are
 * only sometimes asking, so it waits behind a tap.
 *
 * Open by default while it is running, because that is the one a shop is
 * actually watching.
 */
function SaleCard({ sale, storeId, storeName, onChanged }: {
  sale: PowerSaleView;
  storeId: string;
  storeName: string;
  onChanged: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(sale.status === 'running');
  const [busy, setBusy] = useState(false);
  const live = sale.status === 'running' || sale.status === 'scheduled';

  async function stop() {
    setBusy(true);
    try {
      await api.stopPowerSale(sale.id, storeId);
      await onChanged();
      toast('Power sale stopped.');
    } catch (err) {
      toast(messageOf(err, 'Could not stop the sale. It may still be running.'), 'error');
    } finally {
      setBusy(false);
    }
  }

  const pct = Math.round((sale.posted / Math.max(1, sale.total)) * 100);
  // A drop is the moment to bring new people in: before it to fill the room,
  // while it runs, or just after to sell what is left.
  const recentlyDone = sale.status === 'done' && sale.closedAt && Date.now() - Date.parse(sale.closedAt) < 3 * 86_400_000;
  const spreadWhen = sale.status === 'scheduled' ? 'before' as const : sale.status === 'running' ? 'during' as const : recentlyDone ? 'after' as const : null;

  return (
    <article className={`runcard${open ? ' is-open' : ''}`}>
      <button type="button" className="runcard__head" onClick={() => setOpen((was) => !was)}
        aria-expanded={open}>
        <span className="runcard__chevron" aria-hidden="true" />
        <span className="runcard__title">
          <span className="runcard__name">{sale.name}</span>
          <span className="faint">
            {sale.posted} of {sale.total} out
            {sale.status === 'done' && ' · all public'}
            {sale.status === 'cancelled' && ' · stopped'}
          </span>
        </span>
        <span className="runcard__right">
          {/* The one number worth carrying on a collapsed row: when it is over. */}
          {sale.finishesAt
            ? <Countdown to={sale.finishesAt} />
            : <span className={`badge ${STATUS_TONE[sale.status]}`}>{STATUS_LABEL[sale.status]}</span>}
        </span>
      </button>

      <div className="runcard__bar" aria-hidden="true">
        <span style={{ '--p': `${pct}%` } as CSSProperties} />
      </div>

      {spreadWhen && (
        <SpreadNudge compact storeId={storeId} storeName={storeName}
          about={{ kind: 'drop', saleId: sale.id, name: sale.name, timing: spreadWhen }} />
      )}

      {open && (
        <div className="runcard__body">
          <div className="row row--between">
            <span className="faint">
              one every {sale.everyMinutes} min · {sale.windowMinutes} min at the members&rsquo; price
            </span>
            <span className={`badge ${STATUS_TONE[sale.status]}`}>{STATUS_LABEL[sale.status]}</span>
          </div>

          <div className="runlist">
            {sale.items.map((item) => (
              <div key={item.id} className="runlist__row">
                <span className="runlist__dot" data-state={item.postedAt ? (item.liftedAt ? 'done' : 'live') : 'waiting'} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {item.listingId ? (
                    <Link to={`/listing/${item.listingId}`} className="runlist__name personlink">{item.title}</Link>
                  ) : (
                    <span className="runlist__name">{item.title}</span>
                  )}
                  <span className="faint">
                    {formatMoney(item.priceMinor)} for members · {formatMoney(item.listPriceMinor)} after
                    {item.quantity > 1 && ` · ${item.quantity} up`}
                    {item.allowMultiple && ' · multiples allowed'}
                  </span>
                </div>
                <span className={`badge${item.liftedAt ? ' badge--ok' : item.postedAt ? ' badge--accent' : ''}`}>
                  {item.liftedAt
                    ? 'In the shop'
                    : item.postedAt
                      ? `${item.windowLeft} min left`
                      : 'Queued'}
                </span>
              </div>
            ))}
          </div>

          <div className="row row--between">
            <span className="faint">
              {sale.openedAt
                ? `Opened ${timeAgo(sale.openedAt)}`
                : `Opens ${formatDateTime(sale.openingAt)}`}
            </span>
            {live && (
              <button className="btn btn--ghost btn--sm" onClick={() => void stop()} disabled={busy}>
                Stop it
              </button>
            )}
          </div>

          <p className="faint">
            Items are in your channel only while their window is open. Each one joins the buy page
            and your own grid the moment its window closes
            {sale.afterWindow.feed || sale.afterWindow.channel
              ? ` and is announced in ${sale.afterWindow.feed ? 'the feed' : 'your channel'}.`
              : '.'}
          </p>
        </div>
      )}
    </article>
  );
}

/**
 * Time left, ticking.
 *
 * The deadline comes from the server, because the schedule is the server's: a
 * browser left open overnight with a stale copy would count down to the wrong
 * minute. Only the ticking is local.
 */
function Countdown({ to }: { to: string }) {
  // Half a minute apart while there is more than an hour on it: a second hand
  // on a four-hour countdown is motion for its own sake. Crossing under the
  // hour moves it to the one-second clock, so the seconds start moving the
  // moment they are shown.
  const slow = useNow(30_000);
  const long = Date.parse(to) - slow > 3_600_000;
  const fast = useNow(long ? null : 1_000);
  const left = Date.parse(to) - (long ? slow : Math.max(slow, fast));

  if (left <= 0) return <span className="countdown countdown--done">handing over…</span>;

  const total = Math.floor(left / 1000);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  return (
    <span className="countdown" title={`All public by ${formatDateTime(to)}`}>
      <span className="countdown__value">
        {hours > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${mins}m ${String(secs).padStart(2, '0')}s`}
      </span>
      <span className="countdown__label">to all public</span>
    </span>
  );
}

/** What every item in a run shares by default - and what a saved quick fill holds. */
interface QuickFill {
  category: string;
  /** The category's own answers - kind, condition in its words, size. */
  attributes: Attributes;
  tags: string;
  shape: Shape;
  lotId: string;
  terms: TermsDraft;
  allowMultiple: boolean;
}

/** One item of a run, carrying its own copy of the quick fill options. */
interface ItemDraft {
  key: number;
  title: string;
  description: string;
  price: string;
  listPrice: string;
  costSheet: CostSheetDraft | null;
  photos: PhotoDraft[];
  /** Folded to its name until tapped. */
  open: boolean;
  fill: QuickFill;
  /** Changed for this item alone, so the quick fill above no longer writes over it. */
  own: boolean;
  /** Its listing options unfolded. */
  optsOpen: boolean;
}

const blankFill = (): QuickFill => ({
  category: CATEGORIES[0]!, attributes: {}, tags: '', shape: 'single', lotId: '',
  terms: termsDraft(), allowMultiple: false,
});

let nextKey = 1;

/** A live drop being built, kept for this visit so a trip to Quick fill loses nothing. */
interface BuilderDraft {
  name: string | null; opening: string | null; closing: string;
  fill: QuickFill; fillOn: boolean; fillDescription: string; fillId: string;
  startNow: 'now' | 'later'; startHours: string; lead: string; every: string; window_: string;
  afterChannel: boolean; afterFeed: boolean; items: ItemDraft[];
}

const BUILDER_DRAFT_KEY = 'figmark:power-sale-draft';

function readBuilderDraft(key: string): BuilderDraft | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as BuilderDraft | null;
  } catch {
    return null;
  }
}

function writeBuilderDraft(key: string, draft: BuilderDraft) {
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    /* A private window, or full: the form just is not kept. */
  }
}

function clearBuilderDraft(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* Nothing kept, nothing to clear. */
  }
}
const blankItem = (fill: QuickFill = blankFill()): ItemDraft => ({
  key: nextKey++, title: '', description: '', price: '', listPrice: '', costSheet: null, photos: [],
  open: false, fill, own: false, optsOpen: false,
});

/** A saved quick fill into the options every item shares. */
function fillFromTemplate(template: PostTemplate): { fill: QuickFill; description: string } {
  const category = canonicalCategory(template.category) ?? CATEGORIES[0]!;
  // An older quick fill knew only a grade: put it in this category's words.
  const legacy = conditionValueForTag(category, template.condition);
  const attributes = pruneAttributes(category, template.attributes && Object.keys(template.attributes).length > 0
    ? template.attributes
    : legacy ? { condition: legacy } : {});
  return {
    fill: {
      category,
      attributes,
      tags: template.tags.join(', '),
      // A lot the quick fill once named is not applied: orders go into a lot once placed.
      shape: template.defaultLotId || template.sourcing === 'import' ? 'waiting' : 'single',
      lotId: '',
      terms: termsFromTemplate(termsDraft(), template.terms),
      allowMultiple: Boolean(template.terms?.allowMultiple),
    },
    description: template.description ?? '',
  };
}

/** A saved calculation into an item: its name, its price as the members' price, and its costs. */
const itemFromCalc = (calc: SavedCalc, base: ItemDraft): ItemDraft => ({
  ...base,
  title: calc.title,
  price: calc.sellingPriceMinor ? String(calc.sellingPriceMinor / 100) : '',
  costSheet: calc.steps.length ? { templateId: calc.templateId, templateName: calc.templateName, steps: calc.steps } : null,
});

/** A line the shop has started on; untouched lines are left out of the run. */
const touched = (item: ItemDraft) =>
  Boolean(item.title.trim() || item.price || item.listPrice || item.photos.length || item.costSheet);

/** A run starts with five lines to fill; more are a tap away. */
const START_LINES = 5;

/** The public price, or the members' price when it is left empty (no discount, it just goes public). */
const publicPrice = (item: ItemDraft) => Number(item.listPrice) || Number(item.price);

const itemReady = (item: ItemDraft) =>
  item.title.trim().length > 0 && Number(item.price) > 0 && publicPrice(item) >= Number(item.price)
  && !termsProblem(item.fill.terms);

const WEEKDAY = new Intl.DateTimeFormat('en-IN', { weekday: 'long' });

/**
 * The options every item has - category, condition, tags, where it ships from,
 * stock, advance, limited deal - shown once as the quick fill and again, folded,
 * inside each item.
 */
function FillFields({ value, onChange }: {
  value: QuickFill;
  onChange: (next: QuickFill) => void;
}) {
  const set = (patch: Partial<QuickFill>) => onChange({ ...value, ...patch });
  return (
    <>
      <label className="field">
        <span>Category</span>
        <Select value={value.category}
          onChange={(e) => set({ category: e.target.value, attributes: pruneAttributes(e.target.value, value.attributes) })}>
          {CATEGORIES.map((entry) => <option key={entry}>{entry}</option>)}
        </Select>
      </label>
      <CategoryFields category={value.category} value={value.attributes} onChange={(attributes) => set({ attributes })} />
      <label className="field">
        <span>Tags</span>
        <input value={value.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="resin, sealed" />
      </label>
      <OptionTiles label="Ships from" value={value.shape} onChange={(shape) => set({ shape })} options={SHAPE_OPTIONS} />
      <TermsFields value={value.terms} onChange={(terms) => set({ terms })} publicLater />
      <ToggleRow icon="🛍️" title="One buyer may take several" checked={value.allowMultiple}
        onChange={(allowMultiple) => set({ allowMultiple })} />
    </>
  );
}

/**
 * Building a run, as a page of its own - it is too long for a pop-up.
 *
 * In the order a shop thinks in: what opens it, the quick fill (saveable for
 * next time, and copied into every item it is switched on for), the items -
 * five lines to start, each unfolding to a form - and then when it all goes
 * out and how it closes.
 */
export function PowerSaleBuilderPage() {
  const [params] = useSearchParams();
  const { user } = useSession();
  const owner = params.get('store') ?? user?.id ?? null;
  const locked = useProLocked('powerSale', owner);
  if (locked === null) return null;
  if (locked) return <main className="page"><ProLock feature="powerSale" /></main>;
  return <PowerSaleBuilderOpen />;
}

function PowerSaleBuilderOpen() {
  const toast = useToast();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const startWith = (useLocation().state as { saleCalcs?: SavedCalc[] } | null)?.saleCalcs;
  const { user } = useSession();
  const storeId = params.get('store') ?? user?.id ?? '';
  const back = `/shop?tab=items&view=power${params.get('store') ? `&store=${encodeURIComponent(storeId)}` : ''}`;

  // What was typed here, kept against this visit - so going to Quick fill to
  // add or edit one, in this tab, and coming back finds the drop as it was left.
  const location = useLocation();
  const draftKey = `${BUILDER_DRAFT_KEY}:${location.key}`;
  const [restored] = useState(() => readBuilderDraft(draftKey));

  const [calcs, setCalcs] = useState<SavedCalc[]>([]);
  const [fills, setFills] = useState<PostTemplate[]>([]);
  /* Every quick fill, the same ones a listing picks from. Read again on
     coming back to the page, since Add / edit writes them on the Quick fill tab. */
  useEffect(() => {
    const read = () => void api.templates().then((result) => setFills(result.templates)).catch(() => undefined);
    read();
    const onVisible = () => { if (!document.hidden) read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  useEffect(() => {
    void api.savedCalcs(storeId).then((result) => setCalcs(result.calcs)).catch(() => setCalcs([]));
  }, [storeId]);

  const [name, setName] = useState<string | null>(restored?.name ?? null);
  const [opening, setOpening] = useState<string | null>(restored?.opening ?? null);
  const [closing, setClosing] = useState(restored?.closing ?? '');
  const [fill, setFill] = useState<QuickFill>(() => restored?.fill ?? blankFill());
  const [fillOn, setFillOn] = useState(restored?.fillOn ?? true);
  const [fillDescription, setFillDescription] = useState(restored?.fillDescription ?? '');
  const [fillId, setFillId] = useState(restored?.fillId ?? '');
  const [startNow, setStartNow] = useState<'now' | 'later'>(restored?.startNow ?? 'now');
  const [startHours, setStartHours] = useState(restored?.startHours ?? '2');
  const [lead, setLead] = useState(restored?.lead ?? '30');
  const [every, setEvery] = useState(restored?.every ?? '1');
  const [window_, setWindow] = useState(restored?.window_ ?? '60');
  const [afterChannel, setAfterChannel] = useState(restored?.afterChannel ?? true);
  const [afterFeed, setAfterFeed] = useState(restored?.afterFeed ?? true);
  const [items, setItems] = useState<ItemDraft[]>(() => {
    if (restored?.items.length) {
      // New lines keep counting past the kept ones, so no two share a key.
      nextKey = Math.max(nextKey, ...restored.items.map((row) => row.key + 1));
      return restored.items;
    }
    const rows = (startWith ?? []).map((calc) => itemFromCalc(calc, blankItem()));
    return [...rows, ...Array.from({ length: Math.max(0, START_LINES - rows.length) }, () => blankItem())];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* Written a moment after typing stops, and once more on leaving, unless the
     drop was scheduled and there is nothing left to keep. */
  const latest = useRef<BuilderDraft | null>(null);
  const scheduled = useRef(false);
  latest.current = {
    name, opening, closing, fill, fillOn, fillDescription, fillId, startNow, startHours,
    lead, every, window_, afterChannel, afterFeed, items,
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!scheduled.current && latest.current) writeBuilderDraft(draftKey, latest.current);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, name, opening, closing, fill, fillOn, fillDescription, fillId, startNow, startHours,
    lead, every, window_, afterChannel, afterFeed, items]);
  useEffect(() => () => {
    if (!scheduled.current && latest.current) writeBuilderDraft(draftKey, latest.current);
  }, [draftKey]);

  // Named for the day it opens on, until the shop writes its own.
  const startsAt = new Date(Date.now() + (startNow === 'later' ? Math.max(0, Number(startHours) || 0) : 0) * 3_600_000);
  const day = WEEKDAY.format(startsAt);
  const windowText = Number(window_) >= 60 && Number(window_) % 60 === 0
    ? `${Number(window_) / 60} hour${Number(window_) === 60 ? '' : 's'}` : `${Number(window_) || 0} minutes`;
  const saleName = name ?? `${day} drop`;
  // The message goes out at the start; the first piece drops `lead` minutes later.
  const leadMinutes = Math.max(0, Number(lead) || 0);
  const firstDrop = leadMinutes === 0 ? 'starts now'
    : `starts in ${leadMinutes >= 60 && leadMinutes % 60 === 0 ? `${leadMinutes / 60} hour${leadMinutes === 60 ? '' : 's'}` : `${leadMinutes} minutes`}`;
  const openingText = opening ?? `⚡ ${day} drop ${firstDrop} — members get ${windowText} on each piece at the channel price.`;

  const set = (key: number, patch: Partial<ItemDraft>) =>
    setItems((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  /** The quick fill changed: every item still following it follows. */
  function applyFill(next: QuickFill, on = fillOn) {
    setFill(next);
    if (on) setItems((rows) => rows.map((row) => (row.own ? row : { ...row, fill: next })));
  }

  function pickFill(template: PostTemplate | null) {
    setFillId(template?.id ?? '');
    const read = template ? fillFromTemplate(template) : { fill: blankFill(), description: '' };
    applyFill(read.fill);
    setFillDescription(read.description);
  }

  const filled = items.filter(touched);
  const ready = openingText.trim().length > 3 && filled.length > 0 && filled.every(itemReady);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const draft: PowerSaleDraft = {
        storeId,
        name: saleName.trim(),
        openingBody: openingText.trim(),
        openingAt: startNow === 'now' ? null : startsAt.toISOString(),
        leadMinutes: Math.max(30, Number(lead) || 30),
        everyMinutes: Math.max(1, Number(every) || 1),
        windowMinutes: Math.max(5, Number(window_) || 60),
        closingBody: closing.trim(),
        afterWindow: { channel: afterChannel, feed: afterFeed },
        items: filled.map((item) => {
          const own = item.fill;
          const terms = termsBody(own.terms);
          return {
            title: item.title.trim(),
            description: item.description.trim() || fillDescription.trim(),
            category: own.category,
            attributes: own.attributes,
            condition: conditionTagFor(own.category, own.attributes) ?? 'MISB',
            shippingMinor: terms.shippingMinor,
            shippingBands: terms.shippingBands,
            offers: terms.offers,
            priceMinor: Math.round(Number(item.price) * 100),
            listPriceMinor: Math.round(publicPrice(item) * 100),
            quantity: Math.max(1, terms.quantityAvailable),
            allowMultiple: own.allowMultiple,
            costSheet: item.costSheet,
            photos: item.photos.map(({ blobName, url, isPrimary }) => ({ blobName, url, isPrimary })),
            tags: own.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
            sourcing: own.shape === 'single' ? 'in_hand' : 'import',
            lotId: null,
            quantityMode: terms.quantityMode,
            expiresAt: null,
            limitedDays: own.terms.limited ? Math.max(1, Number(own.terms.days) || 2) : null,
            advancePercent: terms.advancePercent,
            advanceFlatMinor: terms.advanceFlatMinor,
            deliveryEta: terms.deliveryEta,
          };
        }),
      };
      await api.createPowerSale(draft);
      scheduled.current = true;
      clearBuilderDraft(draftKey);
      navigate(back);
      toast('Live drop scheduled ⚡ Spread the word below to fill the room.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not schedule that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <BackLink to={back} title="Live drops" />
      <form className="sellform psform" onSubmit={submit}>
        <LBox icon="📝" title="The sale" hint="The name is only for you; the channel sees the message.">
          <label className="field">
            <span>Name</span>
            <input value={saleName} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
          <label className="field">
            <span>Opening message</span>
            <textarea value={openingText} onChange={(e) => setOpening(e.target.value)} rows={3} />
          </label>
        </LBox>

        <LBox icon="⚡" title="Quick fill" hint={fillOn ? 'Fills every item below; change any item on its own.' : 'Off: each item keeps its own options.'}
          right={<Switch checked={fillOn} label="Use the quick fill for every item"
            onChange={(on) => { setFillOn(on); if (on) applyFill(fill, true); }} />}>
          <QuickFillPicker templates={fills} value={fillId}
            onPick={(template) => pickFill(template)} onNone={() => pickFill(null)} />
          {fillDescription && (
            <span className="lbox__hint">Description for items without their own: {fillDescription}</span>
          )}
        </LBox>

        <LBox icon="🧾" title="Items" hint={`${filled.length} of ${items.length} filled · posted in this order`}>
          {items.map((item, index) => item.open ? (
            <div key={item.key} className="saleitem">
              <div className="saleitem__head">
                <span className="saleitem__num">{index + 1}</span>
                <b>{item.title.trim() || `Item ${index + 1}`}</b>
                {!touched(item) && calcs.length > 0 && (
                  <Select value="" aria-label={`Fill item ${index + 1} from a saved calculation`} className="saleitem__calc"
                    onChange={(e) => {
                      const calc = calcs.find((entry) => entry.id === e.target.value);
                      if (calc) set(item.key, itemFromCalc(calc, item));
                    }}>
                    <option value="">🧮 Add from saved calculations…</option>
                    {calcs.map((calc) => (
                      <option key={calc.id} value={calc.id}>
                        {calc.title} · {formatMoney(calc.sellingPriceMinor)}{calc.listingId ? ' (listed)' : ''}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              <PhotoManager photos={item.photos} onChange={(photos) => set(item.key, { photos })} label={null} />
              <label className="field">
                <span>Title</span>
                <input value={item.title} onChange={(e) => set(item.key, { title: e.target.value })}
                  placeholder="What it is" maxLength={120} />
              </label>
              <label className="field">
                <span>Description</span>
                <textarea value={item.description} rows={2}
                  placeholder={fillDescription.trim() || "Condition, what's included…"}
                  onChange={(e) => set(item.key, { description: e.target.value })} />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>Member price (₹)</span>
                  <input type="number" inputMode="decimal" min="1" value={item.price} onChange={(e) => set(item.key, { price: e.target.value })} />
                </label>
                <label className="field">
                  <span>Public price (₹)</span>
                  <input type="number" inputMode="decimal" min="1" value={item.listPrice} placeholder={item.price || ''}
                    onChange={(e) => set(item.key, { listPrice: e.target.value })} />
                </label>
              </div>
              {Number(item.price) > 0 && (
                publicPrice(item) < Number(item.price) ? (
                  <span className="field__hint" style={{ color: 'var(--danger)' }}>
                    The public price can&rsquo;t be below the member price.
                  </span>
                ) : publicPrice(item) === Number(item.price) ? (
                  <span className="field__hint">Same price: no member discount — it simply goes public after the member window.</span>
                ) : (
                  <span className="field__hint">Members save {formatMoney(Math.round((publicPrice(item) - Number(item.price)) * 100))}; the price goes up when the window closes.</span>
                )
              )}
              <CostSheetField value={item.costSheet} onChange={(costSheet) => set(item.key, { costSheet })}
                sellingPriceMinor={Math.round(Number(item.price || 0) * 100)} shop={storeId} />

              <button type="button" className={`saleopts${item.optsOpen ? ' is-open' : ''}`} aria-expanded={item.optsOpen}
                onClick={() => set(item.key, { optsOpen: !item.optsOpen })}>
                <span aria-hidden="true">⚙️</span>
                <b>Listing options</b>
                <small>{item.own ? 'edited for this item' : fillOn ? 'from quick fill' : 'this item'}</small>
                <Icon name="chevron" size={15} />
              </button>
              {item.optsOpen && (
                <div className="saleopts__body">
                  <FillFields value={item.fill}
                    onChange={(next) => set(item.key, { fill: next, own: true })} />
                  {item.own && fillOn && (
                    <button type="button" className="btn btn--ghost btn--sm" style={{ justifySelf: 'start' }}
                      onClick={() => set(item.key, { fill, own: false })}>
                      ↺ Use the quick fill again
                    </button>
                  )}
                </div>
              )}

              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn btn--sm" disabled={touched(item) && !itemReady(item)}
                  onClick={() => set(item.key, { open: false, optsOpen: false })}>
                  {touched(item) ? '✓ Save item' : 'Close'}
                </button>
                <button type="button" className="btn btn--ghost btn--sm"
                  onClick={() => setItems((rows) => rows.filter((row) => row.key !== item.key))}>
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <div key={item.key} className={`saleline${!touched(item) ? ' saleline--blank' : itemReady(item) ? '' : ' saleline--todo'}`}>
              <span className="saleitem__num">{index + 1}</span>
              <button type="button" className="saleline__name" onClick={() => set(item.key, { open: true })}>
                {item.title.trim() || `Item ${index + 1}`}
                {touched(item) && !itemReady(item) && <small> · needs prices</small>}
                {!touched(item) && <small className="saleline__tap"> · tap to fill</small>}
                {touched(item) && item.own && <small className="saleline__tap"> · own options</small>}
              </button>
              <button type="button" className="saleline__x" aria-label={`Delete ${item.title || 'item'}`}
                onClick={() => setItems((rows) => rows.filter((row) => row.key !== item.key))}>✕</button>
            </div>
          ))}
          <button type="button" className="saleadd" aria-label="Add more items" style={{ justifySelf: 'start' }}
            onClick={() => setItems((rows) => [...rows.map((row) => ({ ...row, open: false })), { ...blankItem(fillOn ? fill : blankFill()), open: true }])}>
            <Icon name="plus" size={16} /> Add more
          </button>
        </LBox>

        <LBox icon="⏱️" title="Timing">
          <OptionTiles label="When it starts" value={startNow} onChange={setStartNow}
            options={[
              { id: 'now', icon: '▶️', title: 'Start now' },
              { id: 'later', icon: '🗓️', title: 'At a time' },
            ]} />
          {startNow === 'later' && (
            <label className="field">
              <span>The opening message is dropped in</span>
              <span className="psunit">
                <input type="number" inputMode="decimal" min="0" step="0.5" value={startHours} onChange={(e) => setStartHours(e.target.value)} />
                <span>hrs from now</span>
              </span>
              <span className="field__hint">
                {startsAt.toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
              </span>
            </label>
          )}
          <label className="field">
            <span>Wait for the 1st item to drop</span>
            <span className="psunit">
              <input type="number" inputMode="decimal" min="30" value={lead} onChange={(e) => setLead(e.target.value)} />
              <span>min after the opening message</span>
            </span>
            <span className="field__hint">
              At least 30. The drop shows on the Buy tab with this countdown, and people can set a reminder.
            </span>
          </label>
          <div className="field-row">
            <label className="field">
              <span>Wait between each drop</span>
              <span className="psunit">
                <input type="number" inputMode="decimal" min="1" max="1440" value={every} onChange={(e) => setEvery(e.target.value)} />
                <span>min</span>
              </span>
            </label>
            <label className="field">
              <span>Member price</span>
              <span className="psunit">
                <input type="number" inputMode="decimal" min="5" max="10080" value={window_} onChange={(e) => setWindow(e.target.value)} />
                <span>min</span>
              </span>
            </label>
          </div>
        </LBox>

        {/* During the window an item is the channel's alone - that is what the
            member price is for. Once it closes the item is everybody's, and
            this is where the shop says whether to tell everybody. */}
        <LBox icon="📣" title="When the member price ends" hint="Each item goes public, labelled as an exclusive channel drop. Announce it:">
          <ToggleRow icon="💬" title="Post in your channel" checked={afterChannel} onChange={setAfterChannel} />
          <ToggleRow icon="🌐" title="Post in the feed" checked={afterFeed} onChange={setAfterFeed} />
        </LBox>

        <LBox icon="👋" title="Closing message" hint="Optional. Goes out once every window has closed.">
          <textarea value={closing} onChange={(e) => setClosing(e.target.value)} rows={2} aria-label="Closing message"
            placeholder="That's the lot — thanks everyone!" />
        </LBox>

        {error && <p className="notice notice--error">{error}</p>}

        <button type="submit" className="btn btn--lg btn--block sellform__go" disabled={busy || !ready}>
          {busy ? 'Scheduling…' : startNow === 'now' ? '⚡ Start the sale' : '🗓️ Schedule it'}
        </button>
      </form>
    </main>
  );
}
