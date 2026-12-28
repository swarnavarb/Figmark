import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CoachScope } from './CoachScope';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AREA_NAMES, DID_YOU_KNOW, FIGGY, HACKS_SHOWN, PRO_TOOLS, hacksFor, hourName, PRIVATE_ANSWER, TOOL_LABELS, answerOffline, autoPick, coachBrief, isPrivateQuestion,
  type CoachAnswer, type CoachFixKind, type CoachItem, type CoachPlan, type CoachSignals, type CoachTip, type CoachTool, type ReplyKind,
} from '@shared/coach';
import type { StoreAccess } from '@shared/stores';
import type { OwnResults } from '@shared/coach-log';
import { api, type AppNotification } from '../api';
import { openPhotoSearch } from '../openSearch';
import { askCoachAi, warmCoachAi, type ChatTurn } from '../coachAi';
import { formatMoney } from '../format';
import { Icon, type IconName } from './Icon';
import { PrimeBadge, usePrime, useProLocked } from './Billing';
import { ProBadge } from './ProBadge';
import { shopBadge, useShareSheet, type ShareSpec } from './ShareKit';
import { Modal } from './ui';
import { NeedsAttention } from './NeedsAttention';
import { FeeDueCard, FeeDueLine, useFeeDue } from './FeeDueCard';
import type { FeesView } from '../api';
import {
  AttentionView, CoachPulse, GlanceRow, HealthScore, PrimeChip, PrimeLocked, jumpToShopTabs, useAttention, useUpdates, type AttentionRow,
} from './CoachHub';
import type { PrimeStatus } from '@shared/prime';
import {
  BriefSwitch, FixPreview, GoalCard, PhotoCheck, ReplyDrafts, ShopsLikeYours, StreakChip,
  ViewSources, WeekReport, WhatIf, WhenToPost,
} from './CoachExtras';
import '../styles/ShopCoach.css';

/** The forwarder's and studio's coach: in this chunk, so the shop coach's styles come with it. */
export { ServiceCoachCard } from './ServiceCoach';

/**
 * The shop coach: a card on the shop console with the one thing to do next,
 * and a panel behind it with the whole plan, the week's marketing and a chat.
 *
 * Every suggestion ends in a button that opens the app's own tool for it -
 * the sell form, the share sheet, the channel, Offers, Shipments - so the
 * coach never does the seller's work behind their back; it shows them where
 * and when. The rules (shared/coach.ts) cost nothing; the AI chat is opt-in
 * and runs on the seller's own free Puter account (coachAi.ts).
 */

type View = 'attention' | 'today' | 'week' | 'ask';

/** A fix's preview, for one item when a tip named it, or a tip's messages. */
type PanelAction = { fix: CoachFixKind; itemId?: string } | { reply: ReplyKind };

const HIDE_KEY = 'figmark:coach-folded';

/**
 * Whether the coach starts folded. Open the first time a shop sees it; folded
 * on every visit after, unless the seller opened it again themselves - so the
 * shop is not scrolled past on every visit.
 */
function readFlag(key: string, id: string): boolean {
  try {
    const kept = localStorage.getItem(`${key}:${id}`);
    if (kept === '1' || kept === '0') return kept === '1';
    if (kept === 'seen') return true;
    localStorage.setItem(`${key}:${id}`, 'seen');
    return false;
  } catch {
    return false;
  }
}
function writeFlag(key: string, id: string, on: boolean) {
  try {
    localStorage.setItem(`${key}:${id}`, on ? '1' : '0');
  } catch {
    /* A private window: it lasts for this page only. */
  }
}

/** Opens a coach tool: a screen in the app, or the share sheet. */
function useCoachTools(store: StoreAccess, signals: CoachSignals | null, onLeave: () => void) {
  const navigate = useNavigate();
  const { open, sheet } = useShareSheet();
  const base = store.isOwner ? '/shop' : `/services/manage/${encodeURIComponent(store.ownerId)}`;
  const storeQuery = `store=${encodeURIComponent(store.ownerId)}`;

  const shopSpec = (): ShareSpec | null => {
    const shop = signals?.shop;
    if (!shop?.handle) return null;
    return {
      kind: 'shop',
      moment: {
        photo: shop.photoUrl, title: shop.name, detail: shop.followers ? `${shop.followers} ${shop.followers === 1 ? 'follower' : 'followers'}` : 'Imports with Buyer Protection',
        headline: 'Shop with us', byline: `@${shop.handle} on Figmark`,
        badge: shopBadge({ storefrontName: shop.name, photoUrl: shop.photoUrl }, shop.name),
      },
      link: { to: 'page', handle: shop.handle },
      caption: `We're on Figmark 🏪 Follow ${shop.name} for pre-orders and new drops.`,
      target: shop.handle,
      storeId: store.ownerId,
    };
  };

  const itemSpec = (item: CoachItem): ShareSpec => {
    const price = formatMoney(item.priceMinor, item.currency);
    const filling = item.fill !== null && item.fill < 1;
    return {
      kind: filling ? 'fill' : 'item',
      moment: {
        photo: item.photo, title: item.title, price, seed: item.id,
        detail: filling ? 'Pre-order · Buyer Protection' : 'Buyer Protection on Figmark',
        headline: filling ? 'Join our pre-order' : 'New drop', byline: '',
        badge: signals ? shopBadge({ storefrontName: signals.shop.name, photoUrl: signals.shop.photoUrl }, signals.shop.name) : null,
      },
      link: { to: 'item', listingId: item.id, moment: filling ? 'fill' : undefined, own: true },
      caption: item.expiresAt
        ? `Last call: ${item.title} at ${price} - closing soon 👇`
        : `${item.title} at ${price} 🔥`,
      target: item.id,
      storeId: store.ownerId,
    };
  };

  const go = (to: string) => { onLeave(); navigate(to); };
  // The tabs sit under the coach: scroll to them, or the change happens out of sight.
  const tab = (name: string) => { go(`${base}?tab=${name}`); jumpToShopTabs(); };

  const run = (tool: CoachTool, item?: CoachItem) => {
    const pro = signals?.shop.pro ?? false;
    switch (tool) {
      case 'list': case 'drafts': return go(`/sell?${storeQuery}`);
      case 'items': case 'affiliate': return tab('items');
      case 'edit_item': return item ? go(`/listing/${encodeURIComponent(item.id)}`) : tab('items');
      case 'share_shop': {
        const spec = shopSpec();
        return spec ? open(spec) : tab('storefront');
      }
      case 'share_item': {
        const pick = item ?? signals?.listings.best ?? null;
        return pick ? open(itemSpec(pick)) : tab('items');
      }
      case 'post': return go(`/social/c/${encodeURIComponent(store.ownerId)}`);
      case 'live_drop': return go(pro ? `/shop/power-sale?${storeQuery}` : '/pro?for=powerSale');
      case 'offers': return tab('offers');
      case 'loyalty': return tab('loyalty');
      case 'engage': return tab('engage');
      case 'orders': return tab('payments');
      case 'refunds': return tab('refunds');
      case 'lots': {
        // Straight to what still needs filing, as the "not in a lot" chip does.
        const unlotted = (signals?.orders?.noLot ?? 0) > 0;
        go(`${base}?tab=lots${unlotted ? '&view=unlotted' : ''}`);
        return jumpToShopTabs();
      }
      case 'routes': return tab('routes');
      case 'storefront': return tab('storefront');
      case 'templates': return tab('templates');
      case 'insights': return tab('overview');
      case 'customers': return tab('customers');
      case 'money': return tab('analytics');
      case 'calculator': return tab('calculator');
      case 'quests': return go(`/quests?shop=${encodeURIComponent(store.ownerId)}`);
      case 'pro': return go('/pro');
      case 'learn': return go('/learn');
      case 'verify': return go('/verify');
      case 'forwarders': return go('/services/forwarder');
      case 'reviews': return tab('customers');
      case 'disputes': return go('/disputes');
      case 'wants': return go('/social?view=wanted');
      case 'photo_search': { onLeave(); return openPhotoSearch(); }
      case 'dna': return go('/discover?lens=products');
      case 'goal': case 'whatif': return undefined;
    }
  };

  return { run, sheet };
}

/** A tool's button, marked Pro where the shop does not have it. */
function ToolButton({ tool, label, pro, onRun, quiet }: {
  tool: CoachTool; label?: string; pro: boolean; onRun: () => void; quiet?: boolean;
}) {
  const locked = !pro && PRO_TOOLS.includes(tool);
  return (
    <button type="button" className={`btn btn--sm shopcoach__go${quiet ? ' btn--quiet' : ''}`} onClick={onRun}>
      {label ?? TOOL_LABELS[tool]}
      {locked && <span className="probadge">PRO</span>}
    </button>
  );
}

/** Each kind of tip wears its own drawn icon, in its own tint. */
const AREA_ICONS: Record<CoachTip['area'], IconName> = {
  urgent: 'bell', listing: 'tag', marketing: 'megaphone', sales: 'rising', shop: 'home',
};

function AreaMark({ area }: { area: CoachTip['area'] }) {
  return (
    <span className={`shopcoach__areamark shopcoach__areamark--${area}`} title={AREA_NAMES[area]}>
      <Icon name={AREA_ICONS[area]} size={16} />
      <span className="sr-only">{AREA_NAMES[area]}: </span>
    </span>
  );
}

function TipRow({ tip, pro, onRun, onFix, onReply }: {
  tip: CoachTip; pro: boolean; onRun: () => void;
  /** Opens the tip's one-tap fix, with its preview. */
  onFix?: () => void;
  /** Opens the messages the coach wrote for this tip. */
  onReply?: () => void;
}) {
  return (
    <li className="shopcoach__tip">
      <AreaMark area={tip.area} />
      <div className="shopcoach__tiptext">
        <b>{tip.title}</b>
        <p>{tip.why}</p>
        {onReply && (
          <div className="shopcoach__tipextra">
            <button type="button" className="linkbtn" onClick={onReply}><Icon name="message" size={12} /> Write the message</button>
          </div>
        )}
      </div>
      <div className="shopcoach__tipacts">
        {onFix && tip.fix
          ? <button type="button" className={`btn btn--sm shopcoach__go${tip.area !== 'urgent' ? ' btn--quiet' : ''}`} onClick={onFix}>{tip.label}</button>
          : <ToolButton tool={tip.tool} label={tip.label} pro={pro} onRun={onRun} quiet={tip.area !== 'urgent'} />}
      </div>
    </li>
  );
}

/**
 * The card on the console: the headline and the first thing to do, folded to
 * one line once the seller says so. A Pro tool: a shop without Pro sees what
 * it does and how to unlock it, and the server refuses the coach's data too.
 */
type CoachData = Awaited<ReturnType<typeof api.coach>>;

/*
 * Fast to show. The last answer for each shop is kept for this tab (memory,
 * then sessionStorage), so the card draws at once and refreshes behind it;
 * and the read starts as the console opens, alongside the Pro check, rather
 * than after it.
 */
const CACHE_KEY = 'figmark:coach-data';
const remembered = new Map<string, CoachData>();
const reading = new Map<string, Promise<CoachData>>();

function cachedCoach(id: string): CoachData | null {
  const held = remembered.get(id);
  if (held) return held;
  try {
    const raw = sessionStorage.getItem(`${CACHE_KEY}:${id}`);
    if (raw) {
      const data = JSON.parse(raw) as CoachData;
      remembered.set(id, data);
      return data;
    }
  } catch {
    /* Private window or a full store: just no head start. */
  }
  return null;
}

function keepCoach(id: string, data: CoachData) {
  remembered.set(id, data);
  try {
    sessionStorage.setItem(`${CACHE_KEY}:${id}`, JSON.stringify(data));
  } catch {
    /* As above. */
  }
}

/** One read per shop at a time, however many places ask. */
function readCoach(id: string): Promise<CoachData> {
  let read = reading.get(id);
  if (!read) {
    read = api.coach(id).then((data) => { keepCoach(id, data); return data; })
      .finally(() => reading.delete(id));
    reading.set(id, read);
  }
  return read;
}

/** `onReady` is called once the coach has its answer: what it shows, or that it could not be read. */
export function ShopCoach({ store, onReady }: { store: StoreAccess; onReady?: () => void }) {
  const prime = usePrime(store.ownerId);
  // Start the read now; a shop without Prime is simply refused, and nothing shows it.
  useEffect(() => { if (prime?.open) void readCoach(store.ownerId).catch(() => undefined); }, [store.ownerId, prime?.open]);
  const [folded, setFolded] = useState(() => readFlag(HIDE_KEY, store.ownerId));
  // On a phone the coach is one line on every section but the first, so the section's own work is on screen.
  const { search } = useLocation();
  const section = new URLSearchParams(search).get('tab') ?? 'items';
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const slim = folded || (section !== 'items' && unfolded !== section && window.matchMedia('(max-width: 719px)').matches);
  const fold = (next: boolean) => {
    setUnfolded(next ? null : section);
    setFolded(next);
    writeFlag(HIDE_KEY, store.ownerId, next);
  };
  // Platform fees sit in the coach for the owner, Prime or not: the money is theirs to see.
  const fees = useFeeDue(store.isOwner);
  const locked = prime !== null && !prime.open;
  // Before the browser draws, here and below: the loading card and the coach never share a frame.
  useLayoutEffect(() => { if (locked) onReady?.(); }, [locked, onReady]);
  // Money owed does not wait for the coach.
  if (prime === null) return <FeeDueCard view={fees} onlyDue />;
  // Open, the coach holds what needs the shop. Shut, the shop still sees the
  // listings Figmark sent back: they are not part of Prime.
  if (prime.open) return <CoachCard store={store} prime={prime} folded={slim} onFold={fold} fees={fees} onReady={onReady} />;
  return (
    <>
      <NeedsAttention store={store} />
      <PrimeLocked store={store} prime={prime} folded={slim} onFold={fold} fees={fees} />
    </>
  );
}

function CoachCard({ store, prime, folded, onFold: fold, fees, onReady }: {
  store: StoreAccess; prime: PrimeStatus; folded: boolean; onFold: (next: boolean) => void;
  /** Platform fees, the owner's only: a line on the card, the full block inside the coach. */
  fees: FeesView | null;
  onReady?: () => void;
}) {
  const [data, setData] = useState<CoachData | null>(() => cachedCoach(store.ownerId));
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<View | null>(null);
  // A fix opened from the card itself, shown as the panel opens.
  const [startWith, setStartWith] = useState<PanelAction | null>(null);
  // The chat inside is Pro; the rest of the coach is Prime.
  const chatLocked = useProLocked('coach', store.ownerId) === true;
  // Where the page was when the panel opened, so closing it puts the seller back there.
  const scrollAt = useRef(0);

  const load = useCallback(() => {
    void readCoach(store.ownerId)
      .then((next) => { setData(next); setFailed(false); })
      // A refresh that fails keeps what is on screen; only a coach with nothing to show hides.
      .catch(() => setFailed(!cachedCoach(store.ownerId)));
  }, [store.ownerId]);
  useEffect(load, [load]);

  const show = (view: View | null) => {
    if (view && !open) scrollAt.current = window.scrollY;
    setStartWith(null);
    setOpen(view);
  };
  const close = () => {
    setOpen(null);
    const at = scrollAt.current;
    requestAnimationFrame(() => window.scrollTo({ top: at, behavior: 'instant' as ScrollBehavior }));
    load();
  };

  const { run, sheet } = useCoachTools(store, data?.signals ?? null, () => setOpen(null));
  const attention = useAttention(store, data?.signals ?? null, () => setOpen(null));
  const updates = useUpdates();
  const fresh = (updates ?? []).filter((entry) => !entry.read).length;

  /* What was on screen, so a tip's week can be measured. Never in the way:
     a record that fails to send costs nothing on screen. */
  const record = useCallback((body: { seen?: string[]; pressed?: string }) => {
    void api.coachEvents(store.ownerId, body).catch(() => undefined);
  }, [store.ownerId]);
  const topId = data?.plan.tips[0]?.id;
  useEffect(() => {
    if (topId && !folded) record({ seen: [topId] });
  }, [topId, folded, record]);
  const navigate = useNavigate();
  const press = (tip: CoachTip) => {
    record({ pressed: tip.id });
    // A tip with a one-tap fix opens its preview: the button says "Drop price", so that is what it does.
    if (tip.fix) {
      show('today');
      setStartWith({ fix: tip.fix, itemId: tip.item?.id });
      return;
    }
    // A tip about one thing (a dispute, a shipment, a request) opens that thing.
    if (tip.link) { setOpen(null); navigate(tip.link); return; }
    run(tip.tool, tip.item);
  };
  const reload = useCallback(() => {
    remembered.delete(store.ownerId);
    load();
  }, [load, store.ownerId]);
  // Opened from a notice (a listing fix, or Prime unlocking): straight to Needs attention.
  const hasData = Boolean(data);
  const settled = hasData || failed;
  useLayoutEffect(() => { if (settled) onReady?.(); }, [settled, onReady]);
  useEffect(() => {
    if (!hasData) return;
    const query = new URLSearchParams(window.location.search);
    if (query.has('attention') || query.has('coach')) show('attention');
    // Once, when the coach first has something to show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData]);
  // A coach that cannot read the shop says nothing rather than something wrong - but fees still show.
  if (failed || !data) return <FeeDueCard view={fees} onlyDue={!failed} />;
  const { plan, signals } = data;
  // Urgent tips are already in Needs attention; the next step is the best of the rest.
  const top = plan.tips.find((tip) => tip.area !== 'urgent') ?? plan.tips[0];
  const growTips = plan.tips.filter((tip) => tip.area !== 'urgent').length;
  const today = plan.week.find((day) => day.isToday);
  const feeLine = <FeeDueLine view={fees} onOpen={() => show(attention.rows.length ? 'attention' : 'today')} />;

  return (
    <>
      {folded ? (
        <section className="shopcoach shopcoach--prime shopcoach--slim" aria-label="Shop coach">
          <button type="button" className="shopcoach__slimhead" aria-expanded="false" onClick={() => fold(false)}>
            <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={13} /></span>
            <span className="shopcoach__slimtitle">Shop coach <PrimeBadge /></span>
            <Icon name="down" size={14} />
          </button>
          <CoachPulse attention={attention.rows.length} urgent={attention.urgent} tips={growTips} fresh={fresh} onOpen={show} />
          {fees && <ul className="coachglance coachglance--solo" aria-label="Platform fees">{feeLine}</ul>}
        </section>
      ) : (
        <section className="shopcoach shopcoach--prime" aria-label="Shop coach">
          <div className="shopcoach__head">
            <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={16} /></span>
            <div className="shopcoach__headtext">
              <h2 className="shopcoach__title">Shop coach <PrimeBadge /> <PrimeChip prime={prime} /></h2>
            </div>
            <button type="button" className="iconbtn shopcoach__fold" aria-label="Fold the coach" title="Fold" onClick={() => fold(true)}>
              <Icon name="up" size={14} />
            </button>
          </div>
          <CoachPulse attention={attention.rows.length} urgent={attention.urgent} tips={growTips} fresh={fresh} onOpen={show} />
          <ul className="coachglance" aria-label="Your shop at a glance">
            {feeLine}
            <GlanceRow icon="bell" tone={attention.urgent ? 'hot' : attention.rows.length ? 'warm' : 'calm'} label="Attention"
              value={attention.rows[0]
                ? `${attention.rows[0].title}${attention.rows.length > 1 ? ` · +${attention.rows.length - 1}` : ''}`
                : 'All clear'}
              onOpen={() => show('attention')} />
            {top && (
              <GlanceRow icon="rising" tone="tips" label="Next" value={top.title} onOpen={() => show('today')}
                action={<ToolButton tool={top.tool} label={top.label} pro={signals.shop.pro} onRun={() => press(top)} quiet />} />
            )}
            <GlanceRow icon="megaphone" tone="time" label="Today"
              value={`${today ? today.title : 'Post something new'} · ${hourName(plan.bestTime.postHour)}`}
              onOpen={() => show('week')} />
            <GlanceRow icon="heart" tone={plan.health >= 75 ? 'calm' : plan.health >= 45 ? 'warm' : 'hot'} label="Health"
              value={`${plan.health}/100 · ${plan.health >= 75 ? 'in good shape' : plan.health >= 45 ? 'a few basics to fix' : 'basics missing'}`}
              onOpen={() => show('today')} />
          </ul>
          <DidYouKnowStrip pro={signals.shop.pro} run={run} compact />
          <div className="shopcoach__openrow">
            <button type="button" className="btn shopcoach__open" onClick={() => show(attention.rows.length ? 'attention' : 'today')}>
              Open shop coach <Icon name="right" size={14} />
            </button>
            <button type="button" className="shopcoach__act" onClick={() => show('ask')}>
              <Icon name="message" size={14} /><span>Ask {FIGGY}</span>
              {chatLocked && <span className="shopcoach__seglock" title="Part of Pro"><Icon name="lock" size={12} /></span>}
            </button>
          </div>
        </section>
      )}
      {open && (
        <Modal title="Shop coach" layout="panel" onClose={close} badge={<PrimeBadge />}>
          <CoachScope kind="shop" ownerId={store.ownerId} name={store.name} isOwner={store.isOwner} coachCrew={store.coachCrew === true} />
          <CoachPanel store={store} signals={signals} plan={plan} results={data.results} guides={data.learned?.guides ?? {}}
            view={open} onView={show} startWith={startWith} run={run} press={press} record={record} chatLocked={chatLocked} onReload={reload}
            attentionRows={attention.rows} updates={updates} onLeave={() => setOpen(null)}
            fees={store.isOwner ? <FeeDueCard view={fees} /> : null} />
        </Modal>
      )}
      {attention.dialog}
      {sheet}
    </>
  );
}

/**
 * One small fact about Figmark's own tools, with arrows to the rest. Starts on
 * a different one each day, so the card has something new without anyone
 * pressing anything.
 */
/** How long each "Did you know?" tip stays before the next one. */
const DYK_MS = 14_000;

function DidYouKnowStrip({ pro, run, compact = false }: {
  pro: boolean; run: (tool: CoachTool) => void;
  /** On the card: one line until tapped open, so it costs a line, not a box. */
  compact?: boolean;
}) {
  const [wide, setWide] = useState(!compact);
  const total = DID_YOU_KNOW.length;
  const [at, setAt] = useState(() => Math.floor(Date.now() / 86_400_000) % total);
  const [dir, setDir] = useState<'next' | 'prev' | null>(null);
  // Who asked for the change: a tap is read out to screen readers, a timed change is not.
  const [byHand, setByHand] = useState(false);
  // Stopped by the pause button, held while a finger or pointer rests on it, and
  // idle while it cannot be seen - off-screen, or the tab in the background.
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(true);
  const box = useRef<HTMLElement>(null);
  const tip = DID_YOU_KNOW[at]!;
  const step = (by: number, hand = true) => {
    setByHand(hand);
    setDir(by > 0 ? 'next' : 'prev');
    setAt((now) => (now + by + total) % total);
  };

  useEffect(() => {
    const el = box.current;
    let onScreen = true;
    const update = () => setSeen(onScreen && document.visibilityState === 'visible');
    const watch = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([entry]) => { onScreen = Boolean(entry?.isIntersecting); update(); })
      : null;
    if (el && watch) watch.observe(el);
    document.addEventListener('visibilitychange', update);
    return () => { watch?.disconnect(); document.removeEventListener('visibilitychange', update); };
  }, []);

  const running = !paused && !held && seen;
  useEffect(() => {
    if (!running) return;
    // A fresh count for each tip: a tap on an arrow restarts the wait.
    const timer = window.setTimeout(() => step(1, false), DYK_MS);
    return () => window.clearTimeout(timer);
  }, [running, at]);

  const clock = (
    <span key={`clock-${at}`} className="shopcoach__dykclock" aria-hidden="true"
      style={{ animationDuration: `${DYK_MS}ms`, animationPlayState: running ? 'running' : 'paused' }} />
  );
  if (!wide) {
    return (
      <section ref={box} className="shopcoach__dyk shopcoach__dykrow" aria-label="Did you know?"
        onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
        <button type="button" className="shopcoach__dykline" aria-expanded="false" onClick={() => { setWide(true); setByHand(true); }}>
          <span className="shopcoach__dykmark" aria-hidden="true"><Icon name="spark" size={11} /></span>
          <span key={at} className={`shopcoach__dyklinetext${dir ? ` shopcoach__dyktext--${dir}` : ''}`}>
            <b>Did you know?</b> {tip.text}
          </span>
          <span className="shopcoach__dykfold" aria-hidden="true"><Icon name="down" size={13} /></span>
        </button>
        {clock}
      </section>
    );
  }

  return (
    <section ref={box} className="shopcoach__dyk" aria-label="Did you know?" aria-roledescription="carousel"
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHeld(false); }}>
      <span className="shopcoach__dykmark" aria-hidden="true"><Icon name="spark" size={15} /></span>
      <div key={at} className={`shopcoach__dyktext${dir ? ` shopcoach__dyktext--${dir}` : ''}`} aria-live={byHand ? 'polite' : 'off'}>
        <b>Did you know?</b>
        <p>{tip.text}</p>
        {tip.tool && (
          <button type="button" className="shopcoach__dyklink" onClick={() => run(tip.tool!)}>
            {TOOL_LABELS[tip.tool]}{!pro && PRO_TOOLS.includes(tip.tool) && <span className="probadge">PRO</span>}
            <Icon name="right" size={12} />
          </button>
        )}
      </div>
      {compact
        ? <button type="button" className="shopcoach__dykfold" aria-label="Fold the tip" aria-expanded="true" title="Fold" onClick={() => setWide(false)}><Icon name="up" size={13} /></button>
        : <span aria-hidden="true" />}
      <div className="shopcoach__dyknav" aria-label={`Tip ${at + 1} of ${total}`}>
        <button type="button" aria-label="Previous tip" onClick={() => step(-1)}><Icon name="left" size={14} /></button>
        <button type="button" aria-label={paused ? 'Play tips' : 'Pause tips'} title={paused ? 'Play' : 'Pause'}
          aria-pressed={paused} onClick={() => setPaused(!paused)}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="currentColor">
            {paused ? <path d="M3 1.6v8.8L10.2 6Z" /> : <><rect x="2.4" y="1.8" width="2.4" height="8.4" rx="0.8" /><rect x="7.2" y="1.8" width="2.4" height="8.4" rx="0.8" /></>}
          </svg>
        </button>
        <button type="button" aria-label="Next tip" onClick={() => step(1)}><Icon name="right" size={14} /></button>
      </div>
      {/* Time until the next tip, as a thin line along the bottom. */}
      {clock}
    </section>
  );
}

function CoachPanel({ store, signals, plan, results, guides, view, onView, startWith, run, press, record, chatLocked, attentionRows, updates, onLeave, onReload, fees = null }: {
  store: StoreAccess;
  signals: CoachSignals;
  plan: CoachPlan;
  results: OwnResults | null;
  guides: Record<string, number>;
  view: View;
  onView: (view: View) => void;
  /** Open with this fix's preview on top. */
  startWith: PanelAction | null;
  run: (tool: CoachTool, item?: CoachItem) => void;
  press: (tip: CoachTip) => void;
  record: (body: { seen?: string[]; pressed?: string }) => void;
  chatLocked: boolean;
  attentionRows: AttentionRow[];
  updates: AppNotification[] | null;
  /** Close the panel before going elsewhere. */
  onLeave: () => void;
  /** Read the coach again, after a fix or a change of settings. */
  onReload: () => void;
  /** Platform fees due: the full block, at the top of every tab but the chat. */
  fees?: ReactNode;
}) {
  const pro = signals.shop.pro;
  // A fix's preview or a tip's messages, open at the top of the panel.
  const [action, setAction] = useState<PanelAction | null>(startWith);
  const toolsLocked = useProLocked('coach', store.ownerId) === true;
  // A sheet belongs to the tab it was opened on.
  const shownOn = useRef(view);
  useEffect(() => {
    if (shownOn.current === view) return;
    shownOn.current = view;
    setAction(null);
  }, [view]);
  // The sheet sits at the top; the button that opened it can be far down the list.
  const sheetAt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!action) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sheetAt.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  }, [action]);
  const openAction = (next: PanelAction) => setAction(next);
  const tipRow = (tip: CoachTip) => (
    <TipRow key={tip.id} tip={tip} pro={pro} onRun={() => press(tip)}
      // Using a tip's fix or its message is acting on it, as much as its button is.
      onFix={tip.fix ? () => { record({ pressed: tip.id }); openAction({ fix: tip.fix!, itemId: tip.item?.id }); } : undefined}
      onReply={tip.reply ? () => { record({ pressed: tip.id }); openAction({ reply: tip.reply! }); } : undefined} />
  );
  const sheet = action && (
    'fix' in action
      ? <FixPreview key={`${action.fix}:${action.itemId ?? ''}`} kind={action.fix} itemId={action.itemId} store={store} signals={signals} onClose={() => setAction(null)} onDone={onReload} />
      : <ReplyDrafts key={action.reply} kind={action.reply} signals={signals} onClose={() => setAction(null)} />
  );
  const tipIds = plan.tips.map((tip) => tip.id).join(',');
  useEffect(() => {
    if (view === 'today' && tipIds) record({ seen: tipIds.split(',') });
  }, [view, tipIds, record]);
  const tone = plan.health >= 75 ? 'good' : plan.health >= 45 ? 'fair' : 'low';
  // Urgent jobs live in Needs attention, with their own buttons; Today is for growing.
  const growth = plan.tips.filter((tip) => tip.area !== 'urgent');
  const urgentTips = plan.tips.length - growth.length;
  return (
    <div className={`shopcoach__panel shopcoach__panel--${view}`}>
      <div className="seg shopcoach__seg" role="tablist" aria-label="Coach">
        {([['attention', 'Needs attention'], ['today', 'Today'], ['week', 'This week'], ['ask', `Ask ${FIGGY}`]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'is-on' : ''}
            onClick={() => onView(id)}>
            {label}
            {id === 'attention' && attentionRows.length > 0 && <span className="shopcoach__segcount">{attentionRows.length}</span>}
            {id === 'ask' && chatLocked && <span className="shopcoach__seglock" title="Part of Pro"><Icon name="lock" size={12} /></span>}
          </button>
        ))}
      </div>

      {view !== 'ask' && fees && <div className="shopcoach__fees">{fees}</div>}
      {view !== 'ask' && sheet && <div ref={sheetAt} className="coachx__sheetat">{sheet}</div>}

      {view === 'attention' && (
        <>
          <AttentionView rows={attentionRows} updates={updates} onLeave={onLeave}
            onAction={(action) => openAction('fix' in action ? { fix: action.fix } : { reply: action.reply })} />
          {results && <Results results={results} />}
          <DidYouKnowStrip pro={pro} run={run} />
        </>
      )}

      {view === 'today' && (
        <>
          <WhenToPost plan={plan} aside={<StreakChip prefs={signals.prefs} />} />
          <HealthScore health={plan.health} tone={tone} />
          <WeekReport signals={signals} health={plan.health} />
          <GoalCard store={store} signals={signals} onSaved={onReload} />
          <ViewSources signals={signals} />
          <PhotoCheck signals={signals} />
          <section className="coachx__group" aria-label="What to do">
            <h3 className="coachx__kicker">What to do <span>best first</span></h3>
            {urgentTips > 0 && (
              <button type="button" className="coachx__urgent" onClick={() => onView('attention')}>
                <Icon name="bell" size={13} /> {urgentTips === 1 ? '1 urgent job is' : `${urgentTips} urgent jobs are`} in Needs attention
                <Icon name="right" size={13} />
              </button>
            )}
            {growth.length > 0 ? (
              <ul className="shopcoach__tips">
                {growth.map(tipRow)}
              </ul>
            ) : <p className="shopcoach__empty">Nothing to fix. Follow the weekly plan.</p>}
          </section>
          <SellerHacks signals={signals} pro={pro} run={run} />
          <section className="coachx__group" aria-label="Tools">
            <h3 className="coachx__kicker">Tools</h3>
            <WhatIf signals={signals} locked={toolsLocked} />
            <ShopsLikeYours store={store} locked={toolsLocked} />
          </section>
        </>
      )}

      {view === 'week' && (
        <>
          <div className="shopcoach__when">
            <span className="shopcoach__whenmark" aria-hidden="true"><Icon name="bell" size={18} /></span>
            <div>
              <b>{plan.bestTime.fromShop ? 'Your busy time' : 'Usual busy time'}: {plan.bestTime.window}, {plan.bestTime.dayName}s</b>
              <p>{plan.bestTime.advice}</p>
            </div>
          </div>
          {signals.timing.sample >= 1 && <HourBars hours={signals.timing.hours} peak={plan.bestTime.peakHour} />}
          <BriefSwitch store={store} signals={signals} plan={plan} onSaved={onReload} />
          <ol className="shopcoach__week">
            {plan.week.map((day) => (
              <li key={day.day} className={day.isToday ? 'is-today' : ''}>
                <div className="shopcoach__day">
                  <b>{day.isToday ? 'Today' : day.dayName.slice(0, 3)}</b>
                  <span>{day.at}</span>
                </div>
                <div className="shopcoach__tiptext">
                  <b>{day.title}</b>
                  <p>{day.detail}</p>
                </div>
                <ToolButton tool={day.tool} pro={pro} quiet={!day.isToday} onRun={() => run(day.tool)} />
              </li>
            ))}
          </ol>
        </>
      )}

      {view === 'ask' && (chatLocked ? <ChatLocked /> : <CoachChat store={store} signals={signals} plan={plan} guides={guides} run={run} />)}
    </div>
  );
}

/** A few tricks that suit this shop, and a button for the next few. */
function SellerHacks({ signals, pro, run }: { signals: CoachSignals; pro: boolean; run: (tool: CoachTool) => void }) {
  const hacks = hacksFor(signals);
  const [from, setFrom] = useState(0);
  if (hacks.length === 0) return null;
  const start = from < hacks.length ? from : 0;
  return (
    <section className="coachx__group" aria-label="Seller hacks">
      <h3 className="coachx__kicker">Seller hacks <span>small tricks that suit your shop</span></h3>
      <ul className="shopcoach__tips" aria-live="polite">
        {hacks.slice(start, start + HACKS_SHOWN).map((hack) => (
          <li key={hack.id} className="shopcoach__tip">
            <span className="shopcoach__areamark shopcoach__areamark--marketing" aria-hidden="true"><Icon name="spark" size={16} /></span>
            <div className="shopcoach__tiptext">
              <b>{hack.title}</b>
              <p>{hack.text}</p>
            </div>
            <div className="shopcoach__tipacts"><ToolButton tool={hack.tool} pro={pro} quiet onRun={() => run(hack.tool)} /></div>
          </li>
        ))}
      </ul>
      {hacks.length > HACKS_SHOWN && (
        <button type="button" className="linkbtn coachx__more" onClick={() => setFrom(start + HACKS_SHOWN)}>
          {start + HACKS_SHOWN < hacks.length ? 'More hacks' : 'Back to the first ones'}
        </button>
      )}
    </section>
  );
}

/** Ask Figgy without Pro: what it is, and the way in. The rest of the coach stays open. */
function ChatLocked() {
  const navigate = useNavigate();
  return (
    <div className="shopcoach__chatlock">
      <span className="shopcoach__mark" aria-hidden="true"><Icon name="message" size={18} /></span>
      <b>Ask {FIGGY} <ProBadge title="Part of Pro" /></b>
      <p>An AI chat that knows your shop. Ask how to list, price, ship or market anything, and get an answer about your own listings and orders.</p>
      <button type="button" className="btn shopcoach__unlock" onClick={() => navigate('/pro')}>
        <Icon name="lock" size={14} /> Unlock with Pro
      </button>
    </div>
  );
}

/**
 * What the tips did for this shop: its own record, nothing from any other
 * shop. Each tip is given a week; until then it is "watching".
 */
function Results({ results }: { results: OwnResults }) {
  if (results.settled === 0) {
    return (
      <section className="shopcoach__results" aria-label="Did the tips help?">
        <h3>Did the tips help?</h3>
        <p className="shopcoach__muted">
          Use a tip. After one week, you will see here what changed: views, orders and sales.
          {results.watching > 0 && ` ${results.watching} tip${results.watching === 1 ? ' is' : 's are'} being checked now.`}
        </p>
      </section>
    );
  }
  const { acted, actedSalesBefore: before, actedSalesAfter: after } = results;
  return (
    <section className="shopcoach__results" aria-label="Did the tips help?">
      <h3>Did the tips help? <span>last 90 days</span></h3>
      <p className="shopcoach__muted">
        You used <b>{acted}</b> of {results.settled} tips.
        {acted > 0 && <> One week after, you had <b>{after}</b> order{after === 1 ? '' : 's'} ({before} the week before).</>}
      </p>
      <ul className="shopcoach__outcomes">
        {results.recent.map((entry) => (
          <li key={`${entry.firstSeen}:${entry.title}`}>
            <span className={`shopcoach__badge${entry.pressed ? ' is-acted' : ''}`}>{entry.pressed ? 'Used' : 'Skipped'}</span>
            <div className="shopcoach__tiptext">
              <b>{entry.title}</b>
              <p>{entry.summary}{entry.cleared ? ' Fixed.' : ''}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Orders by Indian hour, so "post at 7 pm" has something to stand on. */
function HourBars({ hours, peak }: { hours: number[]; peak: number }) {
  const top = Math.max(1, ...hours);
  return (
    <div className="shopcoach__hours" role="img" aria-label="Orders by hour of day, busiest hours highlighted">
      <div className="shopcoach__bars">
        {hours.map((value, hour) => (
          <span key={hour} className={hour === peak || hour === (peak + 1) % 24 ? 'is-peak' : ''}
            title={`${hour}:00 - ${value} order${value === 1 ? '' : 's'}`}>
            <i style={{ transform: `scaleY(${Math.max(0.04, value / top)})` }} />
          </span>
        ))}
      </div>
      <div className="shopcoach__hourlabels" aria-hidden="true"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span></div>
    </div>
  );
}

/** A drawn thumb, up or down, in the app's icon stroke. */
function Thumb({ down = false }: { down?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" style={down ? { transform: 'rotate(180deg)' } : undefined}>
      <path d="M7 10v11" />
      <path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 7A2 2 0 0 1 17.5 21H7V10l4.3-7.2A1.7 1.7 0 0 1 14.4 3a1.9 1.9 0 0 1 .6 2.9Z" />
      <path d="M7 10H4a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3" />
    </svg>
  );
}

type Assistant = 'figgy' | 'puter';
/**
 * What the seller picked. Auto lets each question go to whichever answers it
 * best; picking Figgy or AI chat sends the next question there, and then the
 * chat is back on Auto.
 */
type Mode = 'auto' | Assistant;

interface Said {
  role: 'user' | 'assistant';
  text: string;
  tools?: CoachTool[];
  follow?: string[];
  /** Who answered, what kind of answer it was, and the question it answered. */
  by?: Assistant;
  source?: string;
  question?: string;
  vote?: 'up' | 'down';
}

const STARTERS = ['What should I do today?', 'How do I get more buyers?', 'How do I sell on WhatsApp and Instagram?', 'What can you help with?'];

const ASSISTANTS: Record<Mode, { name: string; blurb: string; icon: IconName }> = {
  auto: { name: 'Auto', blurb: 'Figgy when it knows, AI for the rest', icon: 'bolt' },
  figgy: { name: FIGGY, blurb: 'Instant · knows your shop', icon: 'spark' },
  puter: { name: 'AI chat', blurb: 'Free · smarter, slower answers', icon: 'message' },
};

function CoachChat({ store, signals, plan, guides, run }: {
  store: StoreAccess; signals: CoachSignals; plan: CoachPlan; guides: Record<string, number>;
  run: (tool: CoachTool, item?: CoachItem) => void;
}) {
  const [said, setSaid] = useState<Said[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<Mode>('auto');
  // The picker shows under the box once it is clicked, as in Claude.
  const [engaged, setEngaged] = useState(false);
  const [picking, setPicking] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  // Which question is current: a Stop, or a newer question, makes a late answer stale.
  const turn = useRef(0);

  useEffect(() => { if (who !== 'figgy') warmCoachAi(); }, [who]);
  // Scroll the conversation only. scrollIntoView also scrolled the page behind
  // the panel, which is why the page sat at the bottom after it closed.
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [said, busy]);
  useEffect(() => {
    if (!picking) return;
    const away = (event: Event) => { if (!picker.current?.contains(event.target as Node)) setPicking(false); };
    // Escape closes the picker only, not the coach panel around it (that listens on window).
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setPicking(false); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [picking]);

  const choose = (next: Mode) => { setWho(next); setPicking(false); };
  const report = (body: { source: string; helpful: boolean } | { missed: string }) => {
    void api.coachAnswer(store.ownerId, body).catch(() => undefined);
  };

  async function ask(question: string, mode: Mode = who) {
    const text = question.trim();
    if (!text || busy) return;
    // Auto: Figgy for what its guides answer well, the AI for the rest (shared/coach.ts).
    const lastBy = [...said].reverse().find((entry) => entry.role === 'assistant')?.by ?? null;
    const using: Assistant = mode === 'auto'
      ? (autoPick(text, guides, lastBy === 'puter' ? 'ai' : lastBy).use === 'ai' ? 'puter' : 'figgy')
      : mode;
    // A pick is for one question: after it, Auto decides again.
    setWho('auto');
    const mine = ++turn.current;
    const history = [...said, { role: 'user' as const, text }];
    setSaid(history);
    setDraft('');
    // Declined the same way by either assistant, and never sent to Puter.
    if (using === 'figgy' || isPrivateQuestion(text)) {
      const answer = isPrivateQuestion(text) ? PRIVATE_ANSWER : answerOffline(text, plan, guides);
      setSaid([...history, { role: 'assistant', ...answer, by: 'figgy', question: text }]);
      // Nothing matched: its words are counted, so staff can see what guide to write next.
      if (answer.source === 'menu') report({ missed: text });
      return;
    }
    setBusy(true);
    try {
      const turns: ChatTurn[] = history.map((entry) => ({ role: entry.role, content: entry.text }));
      const answer: CoachAnswer = await askCoachAi(store.ownerId, coachBrief(signals, plan), turns);
      if (mine !== turn.current) return;
      setSaid([...history, { role: 'assistant', ...answer, by: 'puter', source: 'puter', question: text }]);
    } catch (err) {
      if (mine !== turn.current) return;
      // Figgy answers instead, and says why.
      const fallback = answerOffline(text, plan, guides);
      const reason = err instanceof Error ? err.message : 'The AI chat could not answer - Figgy has answered instead.';
      setSaid([...history, { role: 'assistant', ...fallback, text: `${reason}\n\n${fallback.text}`, by: 'figgy', question: text }]);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }

  /** Gives up on Puter's answer: the chat is free again at once. */
  function stop() {
    turn.current += 1;
    setBusy(false);
    setSaid((now) => [...now, { role: 'assistant', text: 'Stopped. Ask again, or switch to Figgy for a quick answer.', by: 'figgy' }]);
  }

  function vote(index: number, helpful: boolean) {
    const entry = said[index];
    if (!entry || entry.vote || !entry.source) return;
    report({ source: entry.source, helpful });
    setSaid(said.map((item, at) => (at === index ? { ...item, vote: helpful ? 'up' : 'down' } : item)));
  }

  const submit = (event: FormEvent) => { event.preventDefault(); if (busy) stop(); else void ask(draft); };
  const last = said[said.length - 1];
  const chips = busy ? [] : last?.role === 'assistant' && last.follow?.length ? last.follow : said.length === 0 ? STARTERS : [];

  return (
    <div className="shopcoach__chat">
      <div className="shopcoach__log" ref={log} aria-live="polite">
        {said.length === 0 && (
          <div className="shopcoach__hello">
            <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={18} /></span>
            <p>
              <b>Hi, I'm {FIGGY}, the Figmark Coach.</b> I know {signals.shop.name}'s listings, orders and timing. Ask how to list, price, ship or run a pre-order - or how to bring in buyers, grow your business or market your products.
            </p>
          </div>
        )}
        {said.map((entry, index) => {
          const other: Assistant = entry.by === 'puter' ? 'figgy' : 'puter';
          return (
            <div key={index} className={`shopcoach__msg shopcoach__msg--${entry.role}`}>
              <p>{entry.text}</p>
              {entry.tools && entry.tools.length > 0 && (
                <div className="shopcoach__msgacts">
                  {entry.tools.map((tool) => <ToolButton key={tool} tool={tool} pro={signals.shop.pro} quiet onRun={() => run(tool)} />)}
                </div>
              )}
              {entry.role === 'assistant' && entry.by && (
                <div className="shopcoach__by">
                  <span>{ASSISTANTS[entry.by].name}{entry.by === 'puter' ? ' · check before you act' : ''}</span>
                  {entry.source && entry.source !== 'private' && (entry.vote ? (
                    <span className="shopcoach__thanks">{entry.vote === 'up' ? 'Thanks!' : 'Thanks. This helps Figgy get better.'}</span>
                  ) : (
                    <span className="shopcoach__votes">
                      <button type="button" aria-label="Helpful" title="Helpful" onClick={() => vote(index, true)}><Thumb /></button>
                      <button type="button" aria-label="Not helpful" title="Not helpful" onClick={() => vote(index, false)}><Thumb down /></button>
                    </span>
                  ))}
                </div>
              )}
              {entry.vote === 'down' && entry.question && index === said.length - 1 && (
                <button type="button" className="chip shopcoach__retry" onClick={() => { void ask(entry.question!, other); }}>
                  Ask {ASSISTANTS[other].name} instead
                </button>
              )}
            </div>
          );
        })}
        {busy && <div className="shopcoach__msg shopcoach__msg--assistant shopcoach__typing" aria-label="AI chat is writing"><i /><i /><i /></div>}
      </div>

      <div className="shopcoach__compose">
        {chips.length > 0 && (
          <div className="shopcoach__chips">
            {chips.map((chip) => <button key={chip} type="button" className="chip" onClick={() => void ask(chip)}>{chip}</button>)}
          </div>
        )}

        <form className="shopcoach__form" onSubmit={submit}>
          <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={500}
            onFocus={() => setEngaged(true)} onPointerDown={() => setEngaged(true)}
            placeholder={who === 'auto' ? 'Ask anything…' : `Ask ${ASSISTANTS[who].name} anything…`} aria-label={who === 'auto' ? 'Ask the coach' : `Ask ${ASSISTANTS[who].name}`} />
          {busy ? (
            <button type="submit" className="btn btn--sm btn--quiet shopcoach__send" aria-label="Stop">
              <span className="shopcoach__stop" aria-hidden="true" />
            </button>
          ) : (
            <button type="submit" className="btn btn--sm shopcoach__send" aria-label="Send" aria-disabled={!draft.trim()}>
              <Icon name="send" size={16} />
            </button>
          )}
        </form>

        {(engaged || who === 'puter' || said.length > 0) && (
          <div className="shopcoach__picker" ref={picker}>
            <button type="button" className="shopcoach__pick" aria-haspopup="listbox" aria-expanded={picking}
              onClick={() => setPicking(!picking)}>
              <span className={`shopcoach__who shopcoach__who--${who}`} aria-hidden="true"><Icon name={ASSISTANTS[who].icon} size={11} /></span>
              {ASSISTANTS[who].name} <Icon name="down" size={12} />
            </button>
            {picking && (
              <div className="shopcoach__menu" role="listbox" aria-label="Who answers">
                {(['auto', 'figgy', 'puter'] as const).map((id) => (
                  <button key={id} type="button" role="option" aria-selected={who === id}
                    className={`shopcoach__option${who === id ? ' is-on' : ''}`} onClick={() => choose(id)}>
                    <span className={`shopcoach__who shopcoach__who--${id}`} aria-hidden="true"><Icon name={ASSISTANTS[id].icon} size={14} /></span>
                    <span className="shopcoach__optiontext">
                      <b>{ASSISTANTS[id].name}</b>
                      <span>{ASSISTANTS[id].blurb}</span>
                    </span>
                    {who === id && <Icon name="check" size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
