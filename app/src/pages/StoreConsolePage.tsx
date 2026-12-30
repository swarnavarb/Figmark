import { needsStore } from '@shared/service-work';
import { jobHoldsTheirPiece, jobNeedsArtist } from '@shared/service-stores';
import { StudioRefundPanel } from '../components/StudioRefund';
import { indiaDay } from '@shared/india-time';
import { csvCell, plainCell } from '../csv';
import { GiveMoneyPanel } from '../components/GiveMoney';
import { ServiceRecordCard } from '../components/ServiceRecord';
import { FeeHint, FeeLockBanner, JobFee } from '../components/Billing';
import { ProBadge } from '../components/ProBadge';
import { isProActive } from '@shared/billing';
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type CSSProperties } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { StoreMember, StoreRight } from '@shared/models';
import {
  ARTIST_JOB_FLOW, ARTIST_JOB_LABELS, STORE_KINDS, STORE_KIND_LABELS, STORE_RIGHTS, STORE_RIGHT_LABELS,
  applicationGaps, jobDueMinor, liveLanes, livePlans, type StoreKind,
} from '@shared/service-stores';
import {
  ApiRequestError, api, type ArtistJobRow, type ForwarderLotRow, type QuoteRow, type RequestRow, type StoreConsole, type StoreDraft, type StoreInsightsView, type StoreWork, type TeamRow, type ServiceQuestBoard,
} from '../api';
import {
  BATTERY_RULE_LABELS, PARCEL_TAGS, parcelBatteryText, parcelItemsText, parcelItemsValueMinor, PARCEL_TAG_LABELS, parcelTag, QUOTE_MAX_DAYS, LOT_STAGE_LABELS, addressLine, canJoinLot, coverOwedMinor, coverToReturnMinor, deliveryOf, lotStageLabel, requestIsOpen, type LotStage, type ParcelLotView, type ParcelTag, type ServiceRequest,
  requestLeftMinor, requestTotals, type RequestTotals,
} from '@shared/service-work';
import type { BatteryRule } from '@shared/models';
import type { InsightRow, StoreInsights } from '@shared/service-insights';
import {
  AnswerList, BillCard, PaidLink, QuoteRowCard, awbOf, RequestActions, RequestLog, RequestRowCard, StoreChannel, expiresIn,
} from '../components/ServiceWorkKit';
import { useSession } from '../session';
import { BackLink } from '../components/ScrollManager';
import { WorkSwitcher, forgetWork } from '../components/WorkSwitcher';
import { confirmAsk } from '../components/Ask';
import { EmptyState, ErrorNotice, Icon, type IconName } from '../components/ui';
import { SegPill } from '../components/SegPill';
import { Spinner } from '../components/Spinner';
import { paymentWays } from '@shared/payments';
import { formatDate, formatMoney, formatWeight, plural, timeAgo } from '../format';
import { MoneyInput, Picture, StatTile, StatusPill, StoreCover, StoreMark } from '../components/StoreKit';
import { accentStyle } from '../components/storeAccent';
import {
  BasicsSection, BusinessSection, CoverSection, ExtrasSection, LanesSection, MenuSection, PaymentTermsSection, PortfolioSection,
  RequestFormSection, type SectionProps,
} from '../components/StoreForm';
import { Timeline } from './StoreApplyPage';
import { PageLoading } from '../components/Feedback';
import { useDraftUploads } from '../draft-uploads';
import { SkelCards } from '../components/PageSkeletons';
import '../styles/StoreConsolePage.css';
import { onDemand } from '../onDemand';

/** The coach, shop-coach style: lazy, in the shop coach's chunk with its styles. */
const ServiceCoachCard = onDemand(() => import('../components/ShopCoach').then((module) => module.ServiceCoachCard), 'quiet');

/**
 * A service store, from the inside.
 *
 * Four tabs, in the order a working day needs them: what is going on, the
 * work itself, the shopfront, and the people. Each one shows only to a member
 * holding the right it needs - a packer who can press buttons should not be
 * staring at a rate card they cannot change.
 */

type Tab = 'overview' | 'requests' | 'quotes' | 'work' | 'insights' | 'channel' | 'coach' | 'quests' | 'refunds' | 'store' | 'team';

export function StoreConsolePage() {
  const { kind: rawKind, ownerId: rawOwner } = useParams<{ kind: string; ownerId?: string }>();
  const kind = (STORE_KINDS as readonly string[]).includes(rawKind ?? '') ? (rawKind as StoreKind) : null;
  const { user } = useSession();
  const ownerId = rawOwner || user?.id || '';
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'overview';

  const [console, setConsole] = useState<StoreConsole | null>(null);
  const [work, setWork] = useState<StoreWork | null>(null);
  const [parcelLots, setParcelLots] = useState<ParcelLotView[]>([]);
  const [requests, setRequests] = useState<{ requests: RequestRow[]; rest: RequestTotals; team: TeamRow[] } | null>(null);
  /** A finished request a link points at, from before the ones loaded. */
  const [older, setOlder] = useState<RequestRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!kind || !ownerId) return;
    try {
      // Everything at once: the page draws when the slowest answer lands, not the sum of them. The work
      // reads are refused for somebody without the right, which is fine: those screens stay hidden.
      const quiet = <T,>(promise: Promise<T>) => promise.catch(() => null);
      const [view, lots, direct, own] = await Promise.all([
        api.storeConsole(kind, ownerId),
        quiet(api.storeWork(kind, ownerId)),
        quiet(api.storeRequests(kind, ownerId)),
        kind === 'forwarder' ? quiet(api.parcelLots(ownerId)) : Promise.resolve(null),
      ]);
      setConsole(view);
      if (view.status === 'approved' && view.rights.includes('work')) {
        if (lots) setWork(lots);
        if (direct) setRequests(direct);
        setParcelLots(own?.lots ?? []);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the store.');
    }
  }, [kind, ownerId]);

  /** After a lot changes, only the parcels and lots are read again: not the whole console. */
  const reloadLots = useCallback(async () => {
    if (!kind || !ownerId) return;
    const [direct, own] = await Promise.all([api.storeRequests(kind, ownerId), api.parcelLots(ownerId)]);
    setRequests(direct);
    setParcelLots(own.lots);
  }, [kind, ownerId]);

  /** The next finished requests, added below the ones already here. */
  const loadOlder = useCallback(async () => {
    if (!kind || !requests?.rest.next) return;
    const more = await api.storeRequests(kind, ownerId, requests.rest.next);
    setRequests((current) => {
      if (!current) return current;
      const have = new Set(current.requests.map((row) => row.request.id));
      return { ...current, rest: more.rest, requests: [...current.requests, ...more.requests.filter((row) => !have.has(row.request.id))] };
    });
  }, [kind, ownerId, requests]);

  const focus = tab === 'requests' ? params.get('r') : null;
  const missing = focus && requests && requests.rest.count > 0 && older?.request.id !== focus
    && !requests.requests.some((row) => row.request.id === focus) ? focus : null;
  useEffect(() => {
    if (!missing || !kind) return;
    void api.serviceRequest(kind, ownerId, missing)
      .then((view) => setOlder({ request: view.request, actions: view.actions, due: view.due })).catch(() => undefined);
  }, [missing, kind, ownerId]);

  // Weights and stages change on the Parcels tab; the lots are read again whenever they are opened.
  useEffect(() => {
    if (tab === 'work' && kind === 'forwarder' && user) void api.parcelLots(ownerId).then((own) => setParcelLots(own.lots)).catch(() => undefined);
  }, [tab, kind, ownerId, user]);

  useEffect(() => {
    if (user) void load();
  }, [load, user]);

  if (!kind) return <main className="page"><EmptyState icon="◌" title="No such store" /></main>;
  if (!user) return <main className="page"><EmptyState icon="◍" title="Sign in to open your store"><Link to="/" className="btn">Sign in</Link></EmptyState></main>;
  if (error && !console) {
    return (
      <main className="page">
        <BackLink to="/services/mine" title="Your store" />
        <EmptyState icon={<Icon name="lock" size={26} />} title="Not your store">
          {error} <Link to={`/services/apply/${kind}`}>Apply for one</Link>
        </EmptyState>
      </main>
    );
  }
  if (!console) return <PageLoading />;

  const store = console.store;
  const live = console.status === 'approved';
  const needsYou = (requests?.requests ?? []).filter((row) => row.actions.some((action) => action !== 'assign')).length;
  const tabs: { id: Tab; label: string; show: boolean; count?: number }[] = [
    { id: 'overview', label: 'Overview', show: true },
    { id: 'requests', label: kind === 'forwarder' ? 'Parcels' : 'Requests', show: live && console.rights.includes('work'), count: needsYou },
    { id: 'quotes', label: 'Quotes', show: kind === 'forwarder' && live && console.rights.includes('work') },
    { id: 'work', label: kind === 'forwarder' ? 'Shop lots' : 'Order commissions', show: live && console.rights.includes('work'),
      count: kind === 'forwarder' ? work?.lots.filter((row) => row.acceptance === 'pending').length : work?.jobs.filter((row) => row.actions.length > 0).length },
    { id: 'insights', label: 'Insights', show: live },
    { id: 'channel', label: 'Channel', show: live },
    { id: 'quests', label: 'Quests', show: live },
    { id: 'refunds', label: 'Refunds & credit', show: live && console.rights.includes('store') },
    { id: 'store', label: 'Store', show: console.rights.includes('store') },
    { id: 'team', label: 'Team', show: true },
  ];
  const isPro = console.isOwner && isProActive(user.pro ?? null);
  const go = (next: Tab) => setParams((current) => { const copy = new URLSearchParams(current); copy.set('tab', next); return copy; }, { replace: true });

  return (
    <main className="page sc-page" style={accentStyle(store.accent)}>
      {/* One workspace among the others the Sell tab switches between. */}
      <WorkSwitcher always />
      {console.isOwner && <FeeLockBanner />}
      <section className="sc-hero">
        <StoreCover kind={kind} coverUrl={store.coverUrl} accent={store.accent}>
          <div className="sc-hero__actions">
            {live && <Link to={`/services/${kind}/${store.directorySlug}`} className="btn btn--ghost btn--sm"><Icon name="external" size={14} /> Public page</Link>}
          </div>
        </StoreCover>
        <div className="sc-hero__id">
          <StoreMark name={store.companyName} logoUrl={store.logoUrl} accent={store.accent} size={72} />
          <div className="sc-hero__text">
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h1>{store.companyName}{isPro && <ProBadge size="md" />}</h1>
              <StatusPill status={console.status} />
            </div>
            <span className="muted">{store.tagline || STORE_KIND_LABELS[kind].store}</span>
            <span className="faint">
              {console.isOwner ? 'You own this store' : `Member · ${console.rights.map((right) => STORE_RIGHT_LABELS[right].label.toLowerCase()).join(', ')}`}
            </span>
          </div>
        </div>
      </section>

      {/* The coach is the owner's; the team sees it once the owner shares it. A card above the tabs, as on a shop. */}
      {live && (console.isOwner || store.coachCrew === true) && (
        <Suspense fallback={null}>
          <ServiceCoachCard kind={kind} ownerId={ownerId} isOwner={console.isOwner} openNow={tab === 'coach'} onGo={(next) => go(next as Tab)} />
        </Suspense>
      )}

      <div className="tabs sc-tabs">
        {tabs.filter((entry) => entry.show).map((entry) => (
          <button key={entry.id} type="button" className={`tab${tab === entry.id ? ' is-on' : ''}`} onClick={() => go(entry.id)}>
            {entry.label}{entry.count ? <span className="sc-tabs__count">{entry.count}</span> : null}
          </button>
        ))}
      </div>

      {error && <ErrorNotice message={error} />}

      {(tab === 'overview' || tab === 'coach') && <Overview kind={kind} console={console} work={work} requests={requests?.requests ?? []} rest={requests?.rest ?? null} onGo={go} />}
      {tab === 'requests' && !requests && live && <Working label="Loading parcels" />}
      {tab === 'work' && !work && live && <Working label="Loading lots" />}
      {tab === 'requests' && requests && (
        <RequestsBoard kind={kind} as={console.handle} ownerId={ownerId} lots={parcelLots} onReload={reloadLots} rows={older && !requests.requests.some((row) => row.request.id === older.request.id) ? [...requests.requests, older] : requests.requests}
          rest={requests.rest.count} onOlder={loadOlder} team={requests.team} focus={params.get('r')} startLinking={params.get('link') === '1'}
          onChanged={(next) => setRequests((current) => current ? {
            ...current, requests: current.requests.some((row) => row.request.id === next.request.id)
              ? current.requests.map((row) => (row.request.id === next.request.id ? next : row))
              : [next, ...current.requests],
          } : current)} />
      )}
      {tab === 'quotes' && <QuotesBoard kind={kind} as={console.handle} ownerId={ownerId} focus={params.get('q')}
        onLinkMade={(row) => {
          setRequests((current) => current ? { ...current, requests: [row, ...current.requests] } : current);
          setParams({ tab: 'requests', r: row.request.id });
        }} />}
      {tab === 'insights' && <InsightsPanel kind={kind} ownerId={ownerId} />}
      {tab === 'quests' && <QuestsTeaser kind={kind} ownerId={ownerId} />}
      {tab === 'channel' && (
        <StoreChannel kind={kind} ownerId={ownerId} storeName={store.companyName}
          accentLogo={<StoreMark name={store.companyName} logoUrl={store.logoUrl} accent={store.accent} size={22} />} />
      )}
      {tab === 'work' && work && (kind === 'forwarder'
        ? <LotsTab ownerId={ownerId} shopLots={work.lots} own={parcelLots} onChanged={reloadLots} onShopChanged={load} />
        : <CommissionBoard ownerId={ownerId} rows={work.jobs} onChanged={load} />)}
      {tab === 'refunds' && <GiveMoneyPanel kind={kind} ownerId={ownerId} />}
      {tab === 'store' && <StoreEditor kind={kind} console={console} onSaved={setConsole} />}
      {tab === 'team' && <TeamPanel kind={kind} console={console} onSaved={setConsole} />}
    </main>
  );
}

/* ── Insights ────────────────────────────────────────────────────────── */

const hours = (value: number | null) => (value === null ? '—' : value < 1 ? '< 1 h' : `${Math.round(value)} h`);

/** "+12%" against last month, or nothing when there is nothing to compare. */
function change(now: number, before: number): string | null {
  if (!before) return null;
  const by = Math.round(((now - before) / before) * 100);
  return `${by >= 0 ? '+' : ''}${by}% on last month`;
}

const weekLabel = (start: string) => new Date(`${start}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Twelve weeks of one measure, one bar each, the value on hover and focus. */
function WeekBars({ title, weeks, value, format }: {
  title: string; weeks: StoreInsights['weeks']; value: (week: StoreInsights['weeks'][number]) => number; format: (n: number) => string;
}) {
  const most = Math.max(1, ...weeks.map(value));
  const total = weeks.reduce((sum, week) => sum + value(week), 0);
  return (
    <figure className="sc-chart">
      <figcaption><span>{title}</span><b>{format(total)}</b></figcaption>
      <div className="sc-chart__bars" role="list">
        {weeks.map((week) => {
          const n = value(week);
          return (
            <span key={week.start} role="listitem" tabIndex={0} className="sc-chart__bar" aria-label={`Week of ${weekLabel(week.start)}: ${format(n)}`}>
              <span className="sc-chart__fill" style={{ height: `${n ? Math.max(4, (n / most) * 100) : 0}%` }} />
              <span className="sc-chart__tip">{weekLabel(week.start)} · {format(n)}</span>
            </span>
          );
        })}
      </div>
      <div className="sc-chart__axis"><span>{weekLabel(weeks[0]!.start)}</span><span>This week</span></div>
    </figure>
  );
}

function RankList({ title, rows, money = true, empty }: { title: string; rows: InsightRow[]; money?: boolean; empty: string }) {
  const most = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section className="sc-rank">
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="faint">{empty}</p> : (
        <ol>
          {rows.map((row) => (
            <li key={row.label}>
              <span className="sc-rank__line"><span>{row.label}</span><b>{row.count}{money && row.minor ? ` · ${formatMoney(row.minor)}` : ''}</b></span>
              <span className="sc-rank__bar"><span style={{ width: `${(row.count / most) * 100}%` }} /></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** The store's numbers, from its own requests: what customers ask for, what it earns, how fast it answers. */
function InsightsPanel({ kind, ownerId }: { kind: StoreKind; ownerId: string }) {
  const [data, setData] = useState<StoreInsightsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.storeInsights(kind, ownerId).then(setData)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the numbers.'));
  }, [kind, ownerId]);
  if (error) return <ErrorNotice message={error} />;
  if (!data) return <PageLoading />;
  const { insights: x, audience } = data;
  const t = x.totals;
  const funnel = [
    { label: 'Asked', n: t.requests + t.links },
    { label: kind === 'forwarder' ? 'Priced' : 'Quoted', n: t.quoted },
    { label: kind === 'forwarder' ? 'Booked' : 'Accepted', n: t.accepted },
    { label: 'Paid', n: t.paid },
    { label: kind === 'forwarder' ? 'Delivered' : 'Finished', n: t.delivered },
  ];
  const top = Math.max(1, funnel[0]!.n);
  const tiles = [
    { label: 'Confirmed this month', value: formatMoney(x.money.thisMonthMinor), note: change(x.money.thisMonthMinor, x.money.lastMonthMinor) ?? `${formatMoney(x.money.confirmedMinor)} in all` },
    { label: 'Requests', value: String(t.requests + t.links), note: t.links ? `${t.links} from payment links` : 'all time' },
    { label: 'Go ahead', value: funnel[0]!.n ? `${Math.round((t.paid / funnel[0]!.n) * 100)}%` : '—', note: 'asked → paid' },
    { label: 'Average order', value: x.money.averageOrderMinor ? formatMoney(x.money.averageOrderMinor) : '—', note: 'of those paid' },
    kind === 'forwarder'
      ? { label: 'Bill to payment', value: hours(x.speed.payHours), note: 'on average' }
      : { label: 'First quote', value: hours(x.speed.quoteHours), note: 'on average' },
    { label: 'Rating', value: x.ratings.average === null ? '—' : `★ ${x.ratings.average}`, note: `${x.ratings.count} ${x.ratings.count === 1 ? 'review' : 'reviews'}` },
  ];
  return (
    <div className="stack sc-insights">
      <div className="sc-tiles">
        {tiles.map((tile) => (
          <div key={tile.label} className="sc-tile"><span className="faint">{tile.label}</span><b>{tile.value}</b><small>{tile.note}</small></div>
        ))}
      </div>

      <div className="sc-charts">
        <WeekBars title="Requests a week" weeks={x.weeks} value={(week) => week.requests} format={(n) => String(n)} />
        <WeekBars title="Money confirmed a week" weeks={x.weeks} value={(week) => week.minor} format={(n) => formatMoney(n)} />
      </div>

      <section className="sc-funnel" aria-label="How far requests get">
        <h3>How far requests get</h3>
        {funnel.map((step) => (
          <div key={step.label} className="sc-funnel__row">
            <span>{step.label}</span>
            <span className="sc-funnel__bar"><span style={{ width: `${(step.n / top) * 100}%` }} /></span>
            <b>{step.n}</b>
          </div>
        ))}
        {(t.declined > 0 || t.cancelled > 0) && <p className="faint">{t.declined} declined · {t.cancelled} cancelled</p>}
        {kind === 'forwarder' && x.kgBilled > 0 && <p className="faint">{x.kgBilled} kg billed on accepted requests{x.speed.deliveryDays !== null ? ` · ${x.speed.deliveryDays} days to deliver on average` : ''}</p>}
      </section>

      <div className="sc-ranks">
        <RankList title={kind === 'forwarder' ? 'Top routes' : 'Top services'} rows={x.subjects} empty="No requests yet." />
        <RankList title={kind === 'forwarder' ? 'What they send' : 'Which size'} rows={x.products} empty="Nobody picked a product price yet." />
        <RankList title="Extras ticked" rows={x.extras} empty="No extras ticked yet." />
        <RankList title="Where customers are" rows={x.places} money={false} empty="No delivery addresses yet." />
      </div>

      <section className="sc-rank">
        <h3>Customers <span className="faint">· {x.customers.total} in all · {x.customers.repeat} came back · {x.customers.newThisMonth} new this month</span></h3>
        {x.customers.top.length === 0 ? <p className="faint">Nobody yet.</p> : (
          <ol>
            {x.customers.top.map((person) => (
              <li key={`${person.name}-${person.handle}`}>
                <span className="sc-rank__line">
                  <span>{person.handle ? <Link to={`/${person.handle}`}>{person.name}</Link> : person.name}</span>
                  <b>{person.count} {person.count === 1 ? 'order' : 'orders'}{person.minor ? ` · ${formatMoney(person.minor)}` : ''}</b>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="sc-rank">
        <h3>On Social <span className="faint">· {plural(audience.followers, 'follower')} · {plural(audience.posts, 'post')} · {plural(audience.reactions, 'reaction')} · {plural(audience.comments, 'comment')}</span></h3>
        {audience.best.length === 0 ? <p className="faint">Post from the + button to reach your followers and Discover.</p> : (
          <ol>
            {audience.best.map((post) => (
              <li key={post.id}>
                <span className="sc-rank__line">
                  <Link to={`/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`}>{post.body || 'Photo post'}</Link>
                  <b>{post.reactions} ♥ · {post.comments} 💬</b>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="faint">Money counts only payments your team confirmed. Customers pay you directly, so that is the figure you can stand behind.</p>
    </div>
  );
}

/* ── Overview ────────────────────────────────────────────────────────── */

function Overview({ kind, console, work, requests, rest, onGo }: { kind: StoreKind; console: StoreConsole; work: StoreWork | null; requests: RequestRow[]; rest: RequestTotals | null; onGo: (tab: Tab) => void }) {
  const store = console.store;
  const history = store.application?.history ?? [];
  const decision = [...history].reverse().find((event) => event.status !== 'pending');

  if (console.status !== 'approved') {
    return (
      <div className="stack">
        <div className={`sc-banner sc-banner--${console.status}`}>
          <StatusPill status={console.status} />
          <p>
            {console.status === 'pending' && 'Your application is with Figmark. Nothing is public yet — you can still edit it.'}
            {console.status === 'changes' && `Figmark asked for changes: “${decision?.note ?? ''}”`}
            {console.status === 'rejected' && `Not approved: “${decision?.note ?? ''}”`}
            {console.status === 'suspended' && `Suspended: “${decision?.note ?? ''}” Your store is hidden and cannot take work.`}
          </p>
          {console.isOwner && console.status !== 'suspended' && (
            <Link to={`/services/apply/${kind}`} className="btn btn--sm">{console.status === 'pending' ? 'View application' : 'Fix and resend'}</Link>
          )}
        </div>
        <Timeline history={history} />
      </div>
    );
  }

  const fresh = requests.filter((row) => row.request.status === 'submitted' || row.request.status === 'booked').length;
  const toConfirm = requests.filter((row) => row.actions.includes('confirm_payment')).length;
  // The requests here, and the finished ones that were not sent.
  const totals = requestTotals(requests.map((row) => row.request));
  const [stars, rated] = [totals.stars + (rest?.stars ?? 0), totals.rated + (rest?.rated ?? 0)];
  const direct = (
    <>
      {(fresh > 0 || toConfirm > 0) && (
        <button type="button" className="sc-callout" onClick={() => onGo('requests')}>
          <span className="sc-callout__ping">{fresh + toConfirm}</span>
          <span><b>{fresh > 0 ? `${fresh} new ${fresh === 1 ? 'request' : 'requests'}` : ''}{fresh > 0 && toConfirm > 0 ? ' · ' : ''}
            {toConfirm > 0 ? `${toConfirm} ${toConfirm === 1 ? 'payment' : 'payments'} to confirm` : ''}</b> from customers.</span>
          <Icon name="right" size={16} />
        </button>
      )}
      <div className="sc-stats">
        <StatTile value={requests.filter((row) => requestIsOpen(row.request) && !['submitted', 'booked'].includes(row.request.status)).length} label="Requests on" tone="accent" />
        <StatTile value={totals.delivered + (rest?.delivered ?? 0)} label="Delivered" tone="ok" />
        <StatTile value={formatMoney(totals.takenMinor + (rest?.takenMinor ?? 0))} label="Taken direct" />
        <StatTile value={rated > 0 ? `★ ${(stars / rated).toFixed(1)}` : '—'} label="Rating" />
      </div>
    </>
  );

  if (kind === 'forwarder') {
    const lots = work?.lots ?? [];
    const taken = lots.filter((row) => row.acceptance === 'accepted');
    const pending = lots.filter((row) => row.acceptance === 'pending');
    return (
      <div className="stack">
        {direct}
        <h3 className="sc-sub">Lots from shops</h3>
        <div className="sc-stats">
          <StatTile value={pending.length} label="Lot requests" tone={pending.length ? 'warn' : undefined} />
          <StatTile value={taken.filter((row) => row.lot.status !== 'closed').length} label="Lots on" tone="accent" />
          <StatTile value={formatWeight(taken.reduce((sum, row) => sum + row.weightGrams, 0))} label="Booked weight" />
          <StatTile value={formatMoney(lots.reduce((sum, row) => sum + row.premiumsMinor, 0))} label="Cover sold" tone="ok" />
        </div>
        {pending.length > 0 && (
          <button type="button" className="sc-callout" onClick={() => onGo('work')}>
            <span className="sc-callout__ping">{pending.length}</span>
            <span><b>{pending.length === 1 ? 'A shop wants' : `${pending.length} shops want`} you on a lot.</b> Accept or decline to start.</span>
            <Icon name="right" size={16} />
          </button>
        )}
        <div className="sc-glance">
          <Glance title="Lanes on sale" value={liveLanes(store).length} onClick={() => onGo('store')} />
          <Glance title="Cover plans" value={livePlans(store).length} onClick={() => onGo('store')} />
          <Glance title="Ways to pay" value={paymentWays(store.payment).length || 'None yet'} onClick={() => onGo('store')} />
          <Glance title="Team" value={`${1 + (store.team?.length ?? 0)} people`} onClick={() => onGo('team')} />
        </div>
      </div>
    );
  }

  const jobs = work?.jobs ?? [];
  const live = jobs.filter((row) => !['completed', 'declined', 'cancelled'].includes(row.job.status));
  return (
    <div className="stack">
      {direct}
      <h3 className="sc-sub">Commissions on orders</h3>
      <div className="sc-stats">
        <StatTile value={jobs.filter((row) => jobNeedsArtist(row.actions)).length} label="Need you" tone={jobs.some((row) => jobNeedsArtist(row.actions)) ? 'warn' : undefined} />
        <StatTile value={live.length} label="In progress" tone="accent" />
        <StatTile value={jobs.filter((row) => row.job.status === 'completed').length} label="Completed" tone="ok" />
        <StatTile value={formatMoney(jobs.filter((row) => !row.job.refund && row.job.payments.some((p) => p.confirmedAt)).reduce((sum, row) => sum + (row.job.quoteMinor ?? 0), 0))} label="Booked" />
      </div>
      <div className="sc-glance">
        <Glance title="On the menu" value={(store.offerings ?? []).filter((row) => row.active).length} onClick={() => onGo('store')} />
        <Glance title="Portfolio" value={`${(store.portfolio ?? []).length} pieces`} onClick={() => onGo('store')} />
        <Glance title="Commissions" value={store.acceptingWork === false ? 'Closed' : 'Open'} onClick={() => onGo('store')} />
        <Glance title="Team" value={`${1 + (store.team?.length ?? 0)} people`} onClick={() => onGo('team')} />
      </div>
    </div>
  );
}

function Glance({ title, value, onClick }: { title: string; value: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="sc-glance__cell" onClick={onClick}>
      <span className="faint">{title}</span>
      <b>{value}</b>
    </button>
  );
}

/* ── Direct requests ─────────────────────────────────────────────────── */

/**
 * Every request customers sent, and every payment link the team made - one
 * board the whole team works from. Grouped by who has to move next, so the
 * top of the list is always the work.
 */
function RequestsBoard({ kind, as, ownerId, lots, onReload, rows, rest, onOlder, team, focus, startLinking, onChanged }: {
  kind: StoreKind; as: string | null; ownerId: string; lots: ParcelLotView[]; onReload: () => Promise<void>; rows: RequestRow[]; /** Finished requests not loaded yet. */ rest: number; onOlder: () => Promise<void>; team: TeamRow[]; focus: string | null; startLinking: boolean; onChanged: (row: RequestRow) => void;
}) {
  // A payment link just made opens; a parcel picked from a lot is only pointed at.
  const [open, setOpen] = useState<string | null>(() => (rows.some((row) => row.request.id === focus && (row.request.origin === 'link' || row.actions.includes('send_refund'))) ? focus : null));
  const [flash, setFlash] = useState<string | null>(null);
  const pointed = useRef<string | null>(null);
  const [view, setView] = useState<'active' | 'completed'>(() => {
    const target = rows.find((row) => row.request.id === focus);
    return target && !requestIsOpen(target.request) ? 'completed' : 'active';
  });
  // Arriving from a lot: bring that parcel into view, still closed, and make it glow for a moment.
  useEffect(() => {
    if (!focus || pointed.current === focus) return;
    const target = document.getElementById(`r_${focus}`);
    if (!target) return;
    pointed.current = focus;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash(focus);
    const done = window.setTimeout(() => setFlash(null), 2600);
    return () => window.clearTimeout(done);
  }, [focus, rows.length, view]);
  const [filter, setFilter] = useState<'all' | 'mine'>('all');
  const [linking, setLinking] = useState(startLinking);
  const { user } = useSession();
  // A box at the warehouse is found by the tracking number on it, or the request number.
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase().replace(/\s+/g, '');
  // A forwarder's parcels sort by where they stand; "not in a lot" cuts across the stages.
  const [tagFilter, setTagFilter] = useState<'all' | 'nolot' | ParcelTag>('all');
  const tagOk = (row: RequestRow) => tagFilter === 'all' || (tagFilter === 'nolot' ? !row.request.lotId && requestIsOpen(row.request) : parcelTag(row.request) === tagFilter);
  const visible = rows.filter((row) => (filter === 'all' || row.request.assigneeId === user?.id) && (kind !== 'forwarder' || tagOk(row))
    && (!needle || awbOf(row.request).toLowerCase().replace(/\s+/g, '').includes(needle) || row.request.number.toLowerCase().includes(needle)));
  // A forwarder's parcels are either still moving or done; only the moving ones can go in a lot.
  const forwarder = kind === 'forwarder';
  // One from before the ones loaded arrives after the board is drawn: turn to the side it is on.
  const late = rows.find((row) => row.request.id === focus);
  const lateDone = Boolean(late && !requestIsOpen(late.request));
  useEffect(() => { if (lateDone && pointed.current !== focus) setView('completed'); }, [lateDone, focus]);
  const [picked, setPicked] = useState<string[]>([]);
  // Nothing has a tick box until "Add to a lot" is pressed.
  const [picking, setPicking] = useState(false);
  const stopPicking = () => { setPicking(false); setPicked([]); };
  const activeCount = rows.filter((row) => requestIsOpen(row.request)).length;
  const all: { title: string; rows: RequestRow[] }[] = [
    { title: 'Needs you', rows: visible.filter((row) => needsStore(row.actions)) },
    { title: 'Waiting on the customer', rows: visible.filter((row) => requestIsOpen(row.request) && !needsStore(row.actions)) },
    { title: 'Finished', rows: visible.filter((row) => !requestIsOpen(row.request) && !row.actions.includes('send_refund')) },
  ];
  const groups = !forwarder ? all : view === 'active' ? all.slice(0, 2) : all.slice(2);
  const lotName = (id: string | null | undefined) => (id ? lots.find((entry) => entry.lot.id === id)?.lot.name ?? null : null);
  const toggle = (id: string) => rows.find((row) => row.request.id === id)?.request.lotId ? undefined : setPicked((now) => (now.includes(id) ? now.filter((row) => row !== id) : [...now, id]));

  return (
    <div className="stack">
      {!forwarder && (
        <div className="sc-reqbar">
          <div className="sc-filter" role="radiogroup" aria-label="Show">
            <button type="button" className={filter === 'all' ? 'is-on' : ''} onClick={() => setFilter('all')}>Everyone’s</button>
            <button type="button" className={filter === 'mine' ? 'is-on' : ''} onClick={() => setFilter('mine')}>Assigned to me</button>
          </div>
          <button type="button" className="btn btn--sm" onClick={() => setLinking(!linking)}><Icon name="link" size={14} /> {linking ? 'Close' : 'New payment link'}</button>
        </div>
      )}
      {forwarder && rows.length > 0 && (
        <div className="sc-desk">
          <div className="sc-desk__top">
            <SegPill label="Parcels" value={view} onChange={setView}
              options={[{ id: 'active', label: 'Active', count: activeCount }, { id: 'completed', label: 'Completed', count: rows.length - activeCount + rest }]} />
            <SegPill label="Whose" value={filter} onChange={setFilter}
              options={[{ id: 'all', label: 'Everyone’s' }, { id: 'mine', label: 'Mine' }]} />
          </div>
          {view === 'active' && activeCount > 0 && (
            <div className="sc-stages" role="radiogroup" aria-label="Sort parcels by stage">
              <button type="button" role="radio" aria-checked={tagFilter === 'all'} className={`sc-stage sc-stage--all${tagFilter === 'all' ? ' is-on' : ''}`} onClick={() => setTagFilter('all')}>
                <b>{activeCount}</b><span>All active</span>
              </button>
              {PARCEL_TAGS.map((tag) => {
                const count = rows.filter((row) => requestIsOpen(row.request) && parcelTag(row.request) === tag).length;
                return count > 0 && (
                  <button key={tag} type="button" role="radio" aria-checked={tagFilter === tag} className={`sc-stage ${TAG_CLASS[tag]}${tagFilter === tag ? ' is-on' : ''}`} onClick={() => setTagFilter(tagFilter === tag ? 'all' : tag)}>
                    <i aria-hidden="true" /><b>{count}</b><span>{PARCEL_TAG_LABELS[tag]}</span>
                  </button>
                );
              })}
              <button type="button" role="radio" aria-checked={tagFilter === 'nolot'} className={`sc-stage sc-stage--all${tagFilter === 'nolot' ? ' is-on' : ''}`} onClick={() => setTagFilter(tagFilter === 'nolot' ? 'all' : 'nolot')}>
                <b>{rows.filter((row) => requestIsOpen(row.request) && !row.request.lotId).length}</b><span>Not in a lot</span>
              </button>
            </div>
          )}
          <div className="sc-desk__find">
            <label className="sc-search">
              <Icon name="search" size={16} />
              <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="A box arrived? Scan or type its AWB" aria-label="Find a parcel by its tracking number" />
            </label>
            {view === 'active' && activeCount > 0 && (
              <div className="sc-export" role="group" aria-label={`Export the ${visible.filter((row) => requestIsOpen(row.request)).length} parcels shown`}>
                <button type="button" onClick={() => exportParcels(visible.filter((row) => requestIsOpen(row.request)), lots, 'csv')}><Icon name="down" size={14} /> CSV</button>
                <button type="button" onClick={() => exportParcels(visible.filter((row) => requestIsOpen(row.request)), lots, 'xls')}><Icon name="down" size={14} /> Excel</button>
              </div>
            )}
          </div>
        </div>
      )}
      {needle && visible.length === 0 && (
        <p className="faint">{rest > 0 ? 'Not among the ones loaded. It may be older: load more below.' : 'Nothing with that tracking number. Check the label, or message the customer.'}</p>
      )}
      {linking && !forwarder && <PaymentLinkForm kind={kind} ownerId={ownerId} onMade={(row) => { onChanged(row); setLinking(false); setOpen(row.request.id); }} />}
      {rows.length === 0 && !linking && (
        <EmptyState icon={<Icon name={kind === 'forwarder' ? 'plane' : 'spark'} size={26} />} title="No requests yet">
          Customers send one from a {kind === 'forwarder' ? 'route' : 'service'} on your page.{forwarder ? '' : ' Or make a payment link for a custom job and send it to them.'}
        </EmptyState>
      )}
      {forwarder && rows.length > 0 && groups.every((group) => group.rows.length === 0) && !needle && (
        <p className="faint">{view === 'active' ? 'No active parcels right now.' : 'No completed parcels yet.'}</p>
      )}
      {groups.filter((group) => group.rows.length > 0).map((group, index) => (
        <section key={group.title} className="stack">
          <div className="sc-subrow">
            <h3 className="sc-sub">{group.title} <span className="faint">{group.rows.length}</span></h3>
            {/* On the first heading, at the right: it opens the tick boxes and the lot panel just below. */}
            {forwarder && view === 'active' && index === 0 && (
              <button type="button" className={`btn btn--sm${picking ? ' btn--ghost' : ''}`} aria-expanded={picking}
                onClick={() => (picking ? stopPicking() : setPicking(true))}>
                {picking ? <><Icon name="close" size={13} /> Cancel</> : <><Icon name="box" size={14} /> Add to a lot</>}
              </button>
            )}
          </div>
          {forwarder && view === 'active' && index === 0 && picking && (
            <div className="sc-lotpanel">
              <div className="sc-pickhead">
                <span>{picked.length === 0 ? 'Tick the parcels to put in a lot. Locked ones are already in one.' : `${picked.length} selected`}</span>
                <button type="button" className="btn btn--ghost btn--sm"
                  onClick={() => setPicked(rows.filter((row) => canJoinLot(row.request) && !row.request.lotId).map((row) => row.request.id))}>Select all unassigned</button>
              </div>
              {picked.length > 0 && (
                <LotPicker ownerId={ownerId} picked={picked} lots={lots}
                  onClear={() => setPicked([])} onDone={async () => { stopPicking(); await onReload(); }} />
              )}
            </div>
          )}
          {group.rows.map((row) => (
            <div key={row.request.id} id={`r_${row.request.id}`} className={`sc-req${open === row.request.id ? ' is-open' : ''}${flash === row.request.id ? ' is-flash' : ''}${forwarder && requestIsOpen(row.request) ? ` ${TAG_CLASS[parcelTag(row.request)]}` : ''}`}>
              <div className="sc-req__line">
                {/* A parcel already in a lot stays there until it is taken out: no tick box for it. */}
                {forwarder && picking && (row.request.lotId ? requestIsOpen(row.request) : canJoinLot(row.request)) && (row.request.lotId ? (
                  <span className="sc-req__pick is-locked" title={`Already in ${lotName(row.request.lotId) ?? 'a lot'}. Take it out of that lot first.`}>
                    <Icon name="lock" size={15} />
                  </span>
                ) : (
                  <label className="sc-req__pick">
                    <input type="checkbox" checked={picked.includes(row.request.id)} onChange={() => toggle(row.request.id)}
                      aria-label={`Select ${row.request.customerName}'s parcel for a lot`} />
                  </label>
                ))}
                <button type="button" className="sc-req__toggle" onClick={() => setOpen(open === row.request.id ? null : row.request.id)} aria-expanded={open === row.request.id}>
                  <RequestRowCard request={row.request} due={row.due} side="store" actions={row.actions} lotName={lotName(row.request.lotId)} />
                </button>
              </div>
              {forwarder && requestIsOpen(row.request) && (
                <div className="sc-req__awbline">
                  <span className="sc-req__tag"><i aria-hidden="true" /><span>{PARCEL_TAG_LABELS[parcelTag(row.request)]}</span></span>
                  <span className="sc-req__awb">AWB <b>{awbOf(row.request) || '—'}</b></span>
                  <QuickReceive kind={kind} row={row} onChanged={onChanged} />
                </div>
              )}
              {open === row.request.id && <RequestDetail kind={kind} as={as} row={row} team={team} onChanged={onChanged} />}
            </div>
          ))}
        </section>
      ))}
      {rest > 0 && (!forwarder || view === 'completed' || needle) && <OlderButton rest={rest} onOlder={onOlder} />}
    </div>
  );
}

/** Finished requests from before the ones loaded, a page at a time. */
function OlderButton({ rest, onOlder }: { rest: number; onOlder: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function load() {
    setBusy(true);
    setFailed(false);
    await onOlder().catch(() => setFailed(true));
    setBusy(false);
  }
  return (
    <div className="stack" style={{ justifyItems: 'center' }}>
      <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void load()}>
        {busy && <Spinner size={14} />} Load older finished ones ({rest.toLocaleString('en-IN')} more)
      </button>
      {failed && <span className="sc-req__err">Those did not load. Try again.</span>}
    </div>
  );
}

/** The one tap a packing desk needs: the parcel is here. At the warehouse, or once it has landed in India. */
function QuickReceive({ kind, row, onChanged }: { kind: StoreKind; row: RequestRow; onChanged: (row: RequestRow) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const action = row.actions.includes('receive') ? 'receive' : row.actions.includes('land') ? 'land' : null;
  if (!action) return null;
  async function press() {
    if (!action) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api.actOnServiceRequest(kind, row.request.ownerId, row.request.id, { action });
      onChanged({ request: next.request, actions: next.actions, due: next.due });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="btn btn--sm sc-req__recv" disabled={busy} onClick={() => void press()}>
        {busy ? <Spinner size={14} /> : <Icon name="check" size={14} />} {action === 'land' ? 'Received in India' : 'Received'}
      </button>
      {error && <span className="sc-req__err">{error}</span>}
    </>
  );
}

/** A lot's colour by where it is, written out so the style checks can see them. */
const LOT_CLASS: Record<LotStage, string> = { packing: 'lt-packing', in_transit: 'lt-transit', customs: 'lt-customs', arrived: 'lt-arrived', custom: 'lt-transit' };

/** Each stage's colour class, written out so the style checks can see them. */
const TAG_CLASS: Record<ParcelTag, string> = {
  unreceived: 'pt-unreceived', unlotted: 'pt-unlotted', in_lot: 'pt-in-lot', transit: 'pt-transit',
  landed: 'pt-landed', to_pay: 'pt-to-pay', to_ship: 'pt-to-ship', out: 'pt-out',
};

/** The shown parcels as a spreadsheet: a CSV, or an .xls table Excel opens straight away. */
function exportParcels(rows: RequestRow[], lots: ParcelLotView[], format: 'csv' | 'xls') {
  const head = ['Customer', 'AWB', 'Stage', 'Status', 'Lot', 'Route', 'Items', 'Items value (₹)', 'Batteries', 'Weight (kg)', 'Bill (₹)', 'Delivery address', 'Booked', 'Updated'];
  const lotOf = (id: string | null | undefined) => lots.find((entry) => entry.lot.id === id)?.lot.name ?? '';
  const body = rows.map(({ request: r }) => [
    r.customerName, awbOf(r), PARCEL_TAG_LABELS[parcelTag(r)], r.status.replace('_', ' '), lotOf(r.lotId), r.subject?.label ?? r.title,
    parcelItemsText(r) || 'Not given', (() => { const v = parcelItemsValueMinor(r); return v ? v / 100 : ''; })(), parcelBatteryText(r) || 'Not given',
    r.bill?.weightKg ?? '', r.bill ? Math.round(r.bill.totalMinor) / 100 : '', (() => { const d = deliveryOf(r); return d ? addressLine(d) : ''; })(),
    indiaDay(r.createdAt), indiaDay(r.updatedAt),
  ]);
  const day = indiaDay(Date.now());
  let blob: Blob;
  if (format === 'csv') {
    blob = new Blob([`\uFEFF${[head, ...body].map((line) => line.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  } else {
    const esc = (value: unknown) => plainCell(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const table = `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${body.map((line) => `<tr>${line.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    blob = new Blob([`<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body>${table}</body></html>`], { type: 'application/vnd.ms-excel' });
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `active-parcels-${day}.${format}`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function RequestDetail({ kind, as, row, team, onChanged }: { kind: StoreKind; as: string | null; row: RequestRow; team: TeamRow[]; onChanged: (row: RequestRow) => void }) {
  const { request } = row;
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/services/requests/${kind}/${request.ownerId}/${request.id}`;
  return (
    <div className="sc-req__body stack">
      {request.origin === 'link' && (
        <div className="sc-req__link">
          <span className="faint">Payment link — send it to the customer</span>
          <span className="sc-req__url">{link}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => { void navigator.clipboard?.writeText(link); setCopied(true); }}>
            <Icon name="copy" size={13} /> {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}
      {request.description && <p className="sc-req__desc">{request.description}</p>}
      {request.lotId && !request.lotArrivedAt && request.billing === 'arrival' && ['received', 'in_progress'].includes(request.status) && (
        <p className="sc-req__golot">This parcel travels with its lot, so its tracking is updated there. <Link to="?tab=work">Go to the lot</Link></p>
      )}
      {request.awbRepeat && <p className="awb-flag"><Icon name="bolt" size={15} /> This tracking number is already on {request.awbRepeat.numbers.join(', ')}. Check the box before you receive it; the customer has been told too.</p>}
      {request.customerHandle && <Link to={`/messages/${request.customerHandle}${as ? `?as=${encodeURIComponent(as)}` : ''}`} className="btn btn--ghost btn--sm sc-req__msg"><Icon name="message" size={13} /> Message {request.customerName}</Link>}
      {request.option && <p className="faint">Price picked: {request.option.name}</p>}
      {request.plan && <p className="faint">Cover: {request.plan.name} · {request.plan.premiumMinor ? `premium ${formatMoney(request.plan.premiumMinor)}` : 'free'}{request.plan.coverMinor ? ` · covers ${formatMoney(request.plan.coverMinor)}` : ''}</p>}
      {(request.addons?.length ?? 0) > 0 && <p className="faint">Extras: {request.addons!.map((row) => `${row.name} (${row.priceMinor ? formatMoney(row.priceMinor) : 'free'})`).join(', ')}</p>}
      {request.external && <p className="faint">They filled in your own form — check it there.</p>}
      <AnswerList fields={request.fields} answers={request.answers} />
      {request.inbound && <p className="faint">To your warehouse: {[request.inbound.courier, request.inbound.awb].filter(Boolean).join(' ') || 'no tracking given'}</p>}
      {request.coverPayment && (
        <p className={`sc-req__pay${request.coverPayment.confirmedAt ? ' is-ok' : ''}`}>
          <PaidLink payment={request.coverPayment}>{request.coverPayment.confirmedAt ? '✓ Cover payment confirmed' : 'Customer says they paid the cover'} {formatMoney(request.coverPayment.amountMinor)}</PaidLink>
          {request.coverPayment.reference ? ` · ref ${request.coverPayment.reference}` : ''}
          {coverToReturnMinor(request) > 0 ? ' · to send back' : request.coverPayment.returnedAt ? ' · sent back' : ''}
        </p>
      )}
      {request.bill && <BillCard bill={request.bill} />}
      {(request.paidParts ?? []).map((paid) => (
        <p key={paid.confirmedAt ?? paid.claimedAt} className="sc-req__pay is-ok">
          <PaidLink payment={paid}>✓ Part payment confirmed {formatMoney(paid.amountMinor)}</PaidLink>
          {paid.reference ? ` · ref ${paid.reference}` : ''}
        </p>
      ))}
      {request.payment && (
        <p className={`sc-req__pay${request.payment.confirmedAt ? ' is-ok' : ''}`}>
          <PaidLink payment={request.payment}>{request.payment.confirmedAt ? '✓ Payment confirmed' : 'Customer says they paid'} {formatMoney(request.payment.amountMinor)}</PaidLink>
          {request.payment.reference ? ` · ref ${request.payment.reference}` : ''}
        </p>
      )}
      <RequestActions view={{ ...row, side: 'store', left: requestLeftMinor(request), payTo: null, sendTo: [], coverDue: coverOwedMinor(request) }} team={team}
        onChanged={(next) => onChanged({ request: next.request, actions: next.actions, due: next.due, refundTo: next.refundTo })} />
      <RequestLog request={request} />
    </div>
  );
}

/* ── Custom quotes ───────────────────────────────────────────────────── */

/**
 * The quotes customers asked for. The team prices one - a rate per kg, the
 * batteries it takes, where to send - and sets when it expires, no more than
 * three months out. Expired quotes are deleted, so this list only holds live ones.
 */
function QuotesBoard({ kind, as, ownerId, focus }: { kind: StoreKind; as: string | null; ownerId: string; focus: string | null; onLinkMade?: (row: RequestRow) => void }) {
  return (
    <div className="stack">
      <div className="sc-reqbar">
        <span className="faint">Pricing a customer unasked? Open your chat with them and tap the ✈ button to send a per-kg quote. They accept it there and send parcels on it.</span>
        <Link to={`/messages${as ? `?as=${encodeURIComponent(as)}` : ''}`} className="btn btn--sm"><Icon name="message" size={14} /> Messages</Link>
      </div>
      <QuotesList kind={kind} as={as} ownerId={ownerId} focus={focus} />
    </div>
  );
}

function QuotesList({ kind, as, ownerId, focus }: { kind: StoreKind; as: string | null; ownerId: string; focus: string | null }) {
  const [rows, setRows] = useState<QuoteRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(focus);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.storeQuotes(kind, ownerId).then((view) => setRows(view.quotes))
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load quotes.'));
  }, [kind, ownerId]);
  if (error) return <ErrorNotice message={error} />;
  if (!rows) return <SkelCards n={2} h={100} chips={2} />;
  if (rows.length === 0) {
    return (
      <EmptyState icon={<Icon name="plane" size={26} />} title="No quotes asked for">
        Customers ask from your page when a route is not listed, or they ship a lot. Each quote you send expires on a date you pick — up to {QUOTE_MAX_DAYS / 30} months.
      </EmptyState>
    );
  }
  const groups = [
    { title: 'Needs a price', rows: rows.filter((row) => row.quote.status === 'asked') },
    { title: 'Rejected — price it again?', rows: rows.filter((row) => row.quote.status === 'rejected') },
    { title: 'Waiting for the customer', rows: rows.filter((row) => row.quote.status === 'quoted') },
    { title: 'Accepted — live', rows: rows.filter((row) => row.usable) },
    { title: 'Declined', rows: rows.filter((row) => row.quote.status === 'declined') },
  ];
  return (
    <div className="stack">
      {groups.filter((group) => group.rows.length > 0).map((group) => (
        <section key={group.title} className="stack">
          <h3 className="sc-sub">{group.title} <span className="faint">{group.rows.length}</span></h3>
          {group.rows.map((row) => (
            <div key={row.quote.id} className={`sc-req${open === row.quote.id ? ' is-open' : ''}`}>
              <button type="button" className="sc-req__toggle" onClick={() => setOpen(open === row.quote.id ? null : row.quote.id)} aria-expanded={open === row.quote.id}>
                <QuoteRowCard quote={row.quote} usable={row.usable} side="store" />
              </button>
              {open === row.quote.id && (
                <QuoteDetail kind={kind} as={as} ownerId={ownerId} row={row}
                  onChanged={(next) => setRows((current) => current && current.map((entry) => (entry.quote.id === next.quote.id ? next : entry)))} />
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);

function QuoteDetail({ kind, as, ownerId, row, onChanged }: { kind: StoreKind; as: string | null; ownerId: string; row: QuoteRow; onChanged: (row: QuoteRow) => void }) {
  const { quote } = row;
  const offer = quote.offer;
  const [rate, setRate] = useState(offer?.ratePerKgMinor ?? 0);
  const [minKg, setMinKg] = useState(String(offer?.minChargeKg ?? ''));
  const [divisor, setDivisor] = useState(String(offer?.volumetric?.divisor ?? ''));
  const [daysMin, setDaysMin] = useState(String(offer?.transitDaysMin ?? ''));
  const [daysMax, setDaysMax] = useState(String(offer?.transitDaysMax ?? ''));
  const [batteries, setBatteries] = useState<BatteryRule>(offer?.batteries ?? (quote.ask.battery === 'loose' ? 'all' : quote.ask.battery === 'in_device' ? 'in_device' : 'none'));
  const [expires, setExpires] = useState(offer ? quote.expiresAt.slice(0, 10) : isoDay(Date.now() + 30 * 86_400_000));
  const [note, setNote] = useState(offer?.note ?? '');
  const [address, setAddress] = useState(offer?.warehouses[0]?.address ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = isoDay(Date.now() + QUOTE_MAX_DAYS * 86_400_000);

  async function act(action: 'offer' | 'decline') {
    setBusy(true);
    setError(null);
    try {
      const next = await api.actOnQuote(kind, ownerId, quote.id, action === 'decline' ? { action, note } : {
        action, ratePerKgMinor: rate, minChargeKg: Number(minKg) || 0, volumetricDivisor: Number(divisor) || null, transitDaysMin: Number(daysMin) || 0, transitDaysMax: Number(daysMax) || 0,
        batteries, note, expiresAt: new Date(`${expires}T23:59:00`).toISOString(),
        warehouses: address.trim() ? [{ name: 'For this quote', address: address.trim(), contact: '', hours: '' }] : [],
      });
      onChanged({ quote: next.quote, usable: next.usable });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sc-req__body stack">
      <dl className="sc-qask">
        <div><dt>Sending</dt><dd>{quote.ask.what}</dd></div>
        {quote.ask.weightKg && <div><dt>About</dt><dd>{quote.ask.weightKg} kg</dd></div>}
        <div><dt>Batteries</dt><dd>{quote.ask.battery === 'none' ? 'None' : quote.ask.battery === 'in_device' ? 'Inside an item' : 'Loose / power bank'}</dd></div>
        <div><dt>Mode</dt><dd>{quote.route.mode}{quote.route.laneId ? ' · one of your routes' : ' · not a listed route'}</dd></div>
        {quote.ask.notes && <div><dt>Notes</dt><dd>{quote.ask.notes}</dd></div>}
      </dl>
      {quote.customerHandle && <Link to={`/messages/${quote.customerHandle}${as ? `?as=${encodeURIComponent(as)}` : ''}`} className="btn btn--ghost btn--sm sc-req__msg"><Icon name="message" size={13} /> Message {quote.customerName}</Link>}
      <form className="sc-qform" onSubmit={(event) => { event.preventDefault(); void act('offer'); }}>
        <label className="field"><span>Rate per kg</span><MoneyInput label="Rate per kg" value={rate} onChange={setRate} />
          <FeeHint kind="forwarder" perKg /></label>
        <label className="field"><span>Minimum kg *</span><input inputMode="decimal" required value={minKg} onChange={(e) => setMinKg(e.target.value)} placeholder="5" /></label>
        <label className="field"><span>Volumetric divisor <small className="faint">· empty: actual weight only</small></span>
          <input inputMode="numeric" value={divisor} onChange={(e) => setDivisor(e.target.value)} placeholder="5000" /></label>
        <label className="field"><span>Days, from</span><input inputMode="numeric" value={daysMin} onChange={(e) => setDaysMin(e.target.value)} placeholder="7" /></label>
        <label className="field"><span>to</span><input inputMode="numeric" value={daysMax} onChange={(e) => setDaysMax(e.target.value)} placeholder="10" /></label>
        <label className="field"><span>Batteries</span>
          <select value={batteries} onChange={(e) => setBatteries(e.target.value as BatteryRule)}>
            {(Object.keys(BATTERY_RULE_LABELS) as BatteryRule[]).map((value) => <option key={value} value={value}>{BATTERY_RULE_LABELS[value]}</option>)}
          </select></label>
        <label className="field"><span>Expires on <small className="faint">· up to 3 months</small></span>
          <input type="date" value={expires} min={isoDay(Date.now() + 86_400_000)} max={latest} onChange={(e) => setExpires(e.target.value)} required /></label>
        <label className="field sc-qform__wide"><span>Send parcels to <small className="faint">· leave empty for your usual warehouse</small></span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Warehouse address for this route" /></label>
        <label className="field sc-qform__wide"><span>Note to the customer</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Weekly flight, duty included." /></label>
        <div className="row sc-qform__wide">
          <button type="submit" className="btn" disabled={busy || !rate || !expires}>{offer ? 'Send a new price' : 'Send quote'}</button>
          {quote.status !== 'declined' && <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void act('decline')}>Decline</button>}
        </div>
      </form>
      {offer && <p className="faint">Sent by {offer.sentByName} · {expiresIn(quote)} · then it is deleted.</p>}
      {error && <ErrorNotice message={error} />}
    </div>
  );
}

function PaymentLinkForm({ kind, ownerId, onMade }: { kind: StoreKind; ownerId: string; onMade: (row: RequestRow) => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(0);
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function make(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { request } = await api.createPaymentLink(kind, ownerId, { title, description, amountMinor: amount, days: Number(days) || undefined });
      onMade({ request, actions: [], due: request.quoteMinor ?? 0 } as RequestRow & { request: ServiceRequest });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="sa-card stack" onSubmit={(event) => void make(event)}>
      <div className="sa-card__head"><h2>Payment link</h2>
        <span className="muted">For a custom job: say what it is and the price, then send the link. Whoever opens it accepts and pays you direct.</span></div>
      <label className="field"><span>What it is for</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'forwarder' ? 'Sea freight, 3 statue boxes, Guangzhou → Mumbai' : 'Custom head sculpt + repaint, 1/6 Batman'} /></label>
      <label className="field"><span>Details</span>
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is included, what is not, how long it takes." /></label>
      <div className="field-row">
        <label className="field"><span>Price</span><MoneyInput label="Price" value={amount} onChange={setAmount} /></label>
        <label className="field"><span>Days</span><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></label>
      </div>
      <JobFee kind={kind} amountMinor={amount} />
      {error && <ErrorNotice message={error} />}
      <button type="submit" className="btn" disabled={busy || !title.trim() || !amount}>Create link</button>
    </form>
  );
}

/* ── Forwarder: lots ─────────────────────────────────────────────────── */

/** The bar that appears once parcels are ticked: put them in an open lot, or start one. */
function LotPicker({ ownerId, picked, lots, onClear, onDone }: {
  ownerId: string; picked: string[]; lots: ParcelLotView[]; onClear: () => void; onDone: () => Promise<void>;
}) {
  const open = lots.filter((entry) => !entry.completed);
  const [target, setTarget] = useState<string>(open[0]?.lot.id ?? 'new');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const making = target === 'new' || !open.some((entry) => entry.lot.id === target);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (making) await api.makeParcelLot(ownerId, { name: name.trim(), add: picked });
      else await api.changeParcelLot(ownerId, target, { add: picked });
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
      setBusy(false);
    }
  }

  return (
    <form className="sc-pickbar" onSubmit={(event) => void submit(event)}>
      <label className="field"><span>Put in</span>
        <select value={making ? 'new' : target} onChange={(event) => setTarget(event.target.value)}>
          {open.map((entry) => <option key={entry.lot.id} value={entry.lot.id}>{entry.lot.name} · {entry.parcels.length} in it</option>)}
          <option value="new">A new lot…</option>
        </select>
      </label>
      {making && (
        <label className="field"><span>Lot name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Saturday flight" maxLength={80} required /></label>
      )}
      {error && <ErrorNotice message={error} />}
      <span className="sc-pickbar__acts">
        <button type="submit" className="btn btn--sm" disabled={busy || (making && !name.trim())}>
          {busy ? <><Spinner size={14} /> Saving…</> : making ? 'Make lot' : 'Add to lot'}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onClear} disabled={busy}>Clear</button>
      </span>
    </form>
  );
}

/** A spinner and a few words, for a screen still on its way. */
function Working({ label }: { label: string }) {
  return <p className="sc-working" role="status"><Spinner size={18} label={label} /> {label}…</p>;
}

/** Shop lots: the forwarder's own lots, then the ones shops booked it on, each active or completed. */
function LotsTab({ ownerId, shopLots, own, onChanged, onShopChanged }: {
  ownerId: string; shopLots: ForwarderLotRow[]; own: ParcelLotView[]; onChanged: () => Promise<void>; onShopChanged: () => Promise<void>;
}) {
  const [view, setView] = useState<'active' | 'completed'>('active');
  // A shop's lot is done once it reaches its last step; one the forwarder turned down is over too.
  const shopDone = (row: ForwarderLotRow) => row.acceptance === 'declined' || (row.acceptance === 'accepted' && row.lot.steps > 1 && row.lot.stepIndex >= row.lot.steps - 1);
  const mine = own.filter((entry) => entry.completed === (view === 'completed'));
  const shops = shopLots.filter((row) => shopDone(row) === (view === 'completed'));
  const activeCount = own.filter((entry) => !entry.completed).length + shopLots.filter((row) => !shopDone(row)).length;
  const doneCount = own.length + shopLots.length - activeCount;

  if (own.length === 0 && shopLots.length === 0) {
    return (
      <EmptyState icon={<Icon name="plane" size={26} />} title="No lots yet">
        On the Parcels tab press “Add to a lot”, tick the active parcels and choose a lot. When a shop books you on a lot it lands here too, with its weight and the lane it picked.
      </EmptyState>
    );
  }
  return (
    <div className="stack">
      <SegPill label="Lots" value={view} onChange={setView}
        options={[{ id: 'active', label: 'Active', count: activeCount }, { id: 'completed', label: 'Completed', count: doneCount }]} />
      {mine.length > 0 && <h3 className="sc-sub">Your lots <span className="faint">{mine.length}</span></h3>}
      {mine.map((entry) => <LotCard key={entry.lot.id} ownerId={ownerId} entry={entry} onChanged={onChanged} />)}
      {shops.length > 0 && mine.length > 0 && <h3 className="sc-sub">From shops <span className="faint">{shops.length}</span></h3>}
      {shops.length > 0
        ? <ForwarderLots ownerId={ownerId} rows={shops} onChanged={onShopChanged} />
        : mine.length === 0 && <p className="faint">{view === 'active' ? 'No active lots right now.' : 'No completed lots yet.'}</p>}
    </div>
  );
}

const LOT_TRACK: { stage: LotStage; label: string; icon: IconName }[] = [
  { stage: 'packing', label: 'Packing', icon: 'box' },
  { stage: 'in_transit', label: 'In transit', icon: 'plane' },
  { stage: 'customs', label: 'Customs', icon: 'bank' },
  { stage: 'arrived', label: 'Arrived', icon: 'home' },
];

/** One of the forwarder's own lots: where it is, its AWB, the parcels in it. */
function LotCard({ ownerId, entry, onChanged }: { ownerId: string; entry: ParcelLotView; onChanged: () => Promise<void> }) {
  const { lot } = entry;
  const stage: LotStage = lot.stage ?? 'packing';
  const arrived = Boolean(lot.arrivedAt);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showParcels, setShowParcels] = useState(false);
  const [composing, setComposing] = useState<'text' | 'awb' | null>(null);
  const [text, setText] = useState('');
  const [courier, setCourier] = useState(lot.tracking?.courier ?? '');
  const [awb, setAwb] = useState(lot.tracking?.awb ?? '');
  const moving = entry.parcels.filter((row) => row.open).length;
  // A custom note does not move the lot along the line: the dots stay on the last real stage.
  const onTrack = arrived ? 'arrived' : [...(lot.updates ?? [])].reverse().find((row) => row.stage !== 'custom')?.stage ?? 'packing';
  // Customs is optional: it shows only once the lot has been through it.
  const steps = LOT_TRACK.filter((row) => row.stage !== 'customs' || stage === 'customs' || (lot.updates ?? []).some((u) => u.stage === 'customs'));
  const reached = steps.findIndex((row) => row.stage === (stage === 'custom' ? onTrack : stage));

  async function run(key: string, body: Parameters<typeof api.changeParcelLot>[2], after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      await api.changeParcelLot(ownerId, lot.id, body);
      await onChanged();
      after?.();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }
  const working = busy !== null;
  const label = (key: string, words: string) => (busy === key ? <><Spinner size={14} /> {words}</> : words);

  return (
    <article className={`sc-lotcard ${entry.completed ? 'lt-done is-done' : arrived ? 'lt-arrived' : LOT_CLASS[stage]}`}>
      <header className="sc-lotcard__head">
        <span className="sc-lotcard__title">
          <b>{lot.name}</b>
          <span className="faint">{lot.number}</span>
        </span>
        <span className={`sc-lotcard__chip${entry.completed ? ' is-done' : ''}`}><i aria-hidden="true" /> {entry.completed ? 'Completed' : arrived ? 'Arrived in India' : lotStageLabel(lot)}</span>
      </header>
      <div className="sc-lotstats">
        <span><b>{entry.parcels.length}</b>{entry.parcels.length === 1 ? 'parcel' : 'parcels'}</span>
        <span><b>{entry.weighed > 0 ? formatWeight(Math.round(entry.weightKg * 1000)) : '—'}</b>{entry.weighed > 0 && entry.weighed < entry.parcels.length ? `weighed · ${entry.weighed} of ${entry.parcels.length}` : 'weighed'}</span>
        <span><b>{entry.weighed > 0 ? formatMoney(entry.billedMinor) : '—'}</b>billed</span>
      </div>

      {!entry.completed && (
        <ol className="sc-lottrack" aria-label="Where the lot is">
          {steps.map((step, index) => (
            <li key={step.stage} className={index <= reached ? 'is-reached' : ''}>
              <span className="sc-lottrack__dot"><Icon name={step.icon} size={13} /></span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="sc-lotcard__awb">
        {lot.tracking
          ? <span><Icon name="plane" size={14} /> {lot.tracking.courier && <>{lot.tracking.courier} · </>}<b>{lot.tracking.awb}</b></span>
          : <span className="faint">No lot AWB yet</span>}
        {!entry.completed && !arrived && (
          <button type="button" className="btn btn--ghost btn--sm" disabled={working} onClick={() => setComposing(composing === 'awb' ? null : 'awb')}>
            {lot.tracking ? 'Edit AWB' : 'Add AWB'}
          </button>
        )}
      </div>
      {composing === 'awb' && (
        <form className="sc-lotcard__form" onSubmit={(event) => { event.preventDefault(); void run('awb', { courier, awb }, () => setComposing(null)); }}>
          <label className="field"><span>Airline / courier</span><input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="e.g. DHL, Air India Cargo" maxLength={60} /></label>
          <label className="field"><span>Lot AWB</span><input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="Air waybill number" maxLength={60} /></label>
          <button type="submit" className="btn btn--sm" disabled={working}>{label('awb', awb.trim() ? 'Save AWB' : 'Remove AWB')}</button>
        </form>
      )}

      {!entry.completed && !arrived && (
        <div className="sc-lotcard__moves" role="group" aria-label="Move the lot">
          <span className="faint">Move the lot</span>
          {LOT_TRACK.filter((step) => step.stage !== 'arrived').map((step) => (
            <button key={step.stage} type="button" className={`sc-chipbtn${stage === step.stage ? ' is-on' : ''}`}
              disabled={working || (stage === step.stage)} onClick={() => void run(step.stage, { stage: step.stage })}>
              {label(step.stage, step.label)}
            </button>
          ))}
          <button type="button" className={`sc-chipbtn${stage === 'custom' || composing === 'text' ? ' is-on' : ''}`} disabled={working}
            onClick={() => setComposing(composing === 'text' ? null : 'text')}>Custom update…</button>
        </div>
      )}
      {composing === 'text' && (
        <form className="sc-lotcard__form" onSubmit={(event) => { event.preventDefault(); void run('text', { stage: 'custom', text }, () => { setComposing(null); setText(''); }); }}>
          <label className="field"><span>What should customers see?</span>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Held for an inspection at Delhi cargo" maxLength={140} required /></label>
          <button type="submit" className="btn btn--sm" disabled={working || !text.trim()}>{label('text', 'Post update')}</button>
        </form>
      )}

      {error && <ErrorNotice message={error} />}

      <button type="button" className="sc-lotcard__toggle" aria-expanded={showParcels} onClick={() => setShowParcels((now) => !now)}>
        <Icon name={showParcels ? 'up' : 'down'} size={14} /> {showParcels ? 'Hide' : 'Show'} parcels · {moving} active
      </button>
      {showParcels && (
        entry.parcels.length === 0
          ? <p className="faint">Empty: use “Add to a lot” on the Parcels tab to fill it.</p>
          : (
            <ul className="sc-lotparcels">
              {entry.parcels.map((row) => (
                <li key={row.id} className={row.open ? TAG_CLASS[parcelTag({ status: row.status, lotId: lot.id, lotArrivedAt: lot.arrivedAt ?? null })] : 'pt-out'}>
                  <Link className="sc-lotparcels__go" to={`?tab=requests&r=${row.id}`}>
                    <span className="sc-lotparcels__who"><i aria-hidden="true" /><span><b>{row.customerName}</b>{row.awb && <small>AWB {row.awb}</small>}</span></span>
                    <span className="sc-lotparcels__fig">
                      {row.weightKg !== null ? <><b>{row.weightKg} kg</b>{row.billMinor !== null && <b>{formatMoney(row.billMinor)}</b>}</> : <small>to weigh</small>}
                      <small>{row.open ? PARCEL_TAG_LABELS[parcelTag({ status: row.status, lotId: lot.id, lotArrivedAt: lot.arrivedAt ?? null })] : 'Finished'}</small>
                    </span>
                  </Link>
                  {!entry.completed && !arrived && (
                    <button type="button" className="btn btn--ghost btn--sm" disabled={working} onClick={() => void run(`out:${row.id}`, { remove: [row.id] })}>
                      {label(`out:${row.id}`, 'Take out')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )
      )}
      {(lot.updates?.length ?? 0) > 0 && (
        <ul className="sc-lotlog" aria-label="Updates">
          {[...(lot.updates ?? [])].reverse().slice(0, 4).map((row, index) => (
            <li key={`${row.at}-${index}`}><span>{row.stage === 'custom' ? row.text : LOT_STAGE_LABELS[row.stage]}</span><span className="faint">{timeAgo(row.at)}</span></li>
          ))}
        </ul>
      )}

      {!arrived && !entry.completed && (
        <div className="sc-lot__acts">
          <button type="button" className="btn btn--sm" disabled={working || entry.parcels.length === 0 || !(lot.updates ?? []).some((row) => row.stage === 'in_transit')} onClick={() => void run('arrive', { arrived: true })}>
            {busy === 'arrive' ? <Spinner size={14} /> : <Icon name="check" size={14} />} Mark arrived
          </button>
        </div>
      )}
    </article>
  );
}

function ForwarderLots({ ownerId, rows, onChanged }: { ownerId: string; rows: ForwarderLotRow[]; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = rows.filter((row) => row.acceptance === 'pending');
  const taken = rows.filter((row) => row.acceptance === 'accepted');
  const declined = rows.filter((row) => row.acceptance === 'declined');

  async function respond(row: ForwarderLotRow, accept: boolean) {
    setBusy(row.lot.id);
    setError(null);
    try {
      await api.respondToLot(ownerId, { sellerId: row.lot.sellerId, lotId: row.lot.id, accept });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  if (rows.length === 0) {
    return (
      <EmptyState icon={<Icon name="plane" size={26} />} title="No lots yet">
        When a shop books you on a lot it lands here, with its weight and the lane it picked.
      </EmptyState>
    );
  }

  return (
    <div className="stack">
      {error && <ErrorNotice message={error} />}
      {pending.length > 0 && <h3 className="sc-sub">Waiting for your answer</h3>}
      {pending.map((row) => (
        <article key={row.lot.id} className="sc-lot sc-lot--pending">
          <LotHead row={row} />
          <div className="sc-lot__acts">
            <button type="button" className="btn" disabled={busy === row.lot.id} onClick={() => void respond(row, true)}>
              {busy === row.lot.id ? <Spinner size={14} /> : <Icon name="check" size={14} />} Accept lot
            </button>
            <button type="button" className="btn btn--ghost" disabled={busy === row.lot.id} onClick={() => void respond(row, false)}>Decline</button>
          </div>
        </article>
      ))}
      {taken.length > 0 && <h3 className="sc-sub">On the move</h3>}
      {taken.map((row) => (
        <Link key={row.lot.id} to={`/services/crew/${row.lot.sellerId}/${row.lot.id}?role=forwarder`} className="sc-lot sc-lot--tap">
          <LotHead row={row} />
          <span className="sc-lot__go">Work this lot <Icon name="right" size={14} /></span>
        </Link>
      ))}
      {declined.length > 0 && (
        <details className="sc-declined">
          <summary>{declined.length} declined</summary>
          {declined.map((row) => <div key={row.lot.id} className="sc-lot sc-lot--off"><LotHead row={row} /></div>)}
        </details>
      )}
    </div>
  );
}

function LotHead({ row }: { row: ForwarderLotRow }) {
  const progress = row.lot.steps > 1 ? Math.max(0, row.lot.stepIndex) / (row.lot.steps - 1) : 0;
  return (
    <>
      <span className="sc-lot__top">
        <span className="sc-lot__name">{row.lot.name} <span className="faint">{row.lot.number}</span></span>
        <span className="faint">{row.store.name}</span>
      </span>
      {row.laneLabel && <span className="sc-lot__lane"><Icon name="plane" size={13} /> {row.laneLabel}</span>}
      <span className="ms-crew__bar" aria-hidden="true"><span style={{ '--p': `${Math.round(progress * 100)}%` } as CSSProperties} /></span>
      <span className="sc-lot__stats">
        <span><b>{row.pieces}</b> {row.pieces === 1 ? 'item' : 'items'}</span>
        <span><b>{formatWeight(row.weightGrams)}</b></span>
        <span className={row.covered ? 'sc-lot__cov' : ''}>🛡 <b>{row.covered}</b> insured{row.premiumsMinor ? ` · ${formatMoney(row.premiumsMinor)}` : ''}</span>
        <span className="faint">{row.lot.step}</span>
      </span>
    </>
  );
}

/* ── Artist: commissions ─────────────────────────────────────────────── */

function CommissionBoard({ ownerId, rows, onChanged }: { ownerId: string; rows: ArtistJobRow[]; onChanged: () => Promise<void> }) {
  const groups: { title: string; rows: ArtistJobRow[] }[] = [
    { title: 'Needs you', rows: rows.filter((row) => jobNeedsArtist(row.actions)) },
    { title: 'Waiting on the buyer', rows: rows.filter((row) => !jobNeedsArtist(row.actions) && ['quoted', 'accepted', 'shipped', 'ready'].includes(row.job.status)) },
    { title: 'Finished', rows: rows.filter((row) => !jobNeedsArtist(row.actions) && ['completed', 'declined', 'cancelled'].includes(row.job.status)) },
  ];
  if (rows.length === 0) {
    return (
      <EmptyState icon={<Icon name="spark" size={26} />} title="No commissions yet">
        Buyers commission you from an order. Each one lands here to quote.
      </EmptyState>
    );
  }
  return (
    <div className="stack">
      {groups.filter((group) => group.rows.length > 0).map((group) => (
        <section key={group.title} className="stack">
          <h3 className="sc-sub">{group.title} <span className="faint">{group.rows.length}</span></h3>
          {group.rows.map((row) => <JobCard key={row.orderId} ownerId={ownerId} row={row} onChanged={onChanged} />)}
        </section>
      ))}
    </div>
  );
}

function JobProgress({ status }: { status: string }) {
  const at = ARTIST_JOB_FLOW.indexOf(status as typeof ARTIST_JOB_FLOW[number]);
  return (
    <span className="sc-flow" aria-hidden="true">
      {ARTIST_JOB_FLOW.map((step, index) => <span key={step} className={index <= at ? 'is-on' : ''} />)}
    </span>
  );
}

function JobCard({ ownerId, row, onChanged }: { ownerId: string; row: ArtistJobRow; onChanged: () => Promise<void> }) {
  const { job } = row;
  const [open, setOpen] = useState(jobNeedsArtist(row.actions));
  const [quote, setQuote] = useState(job.quoteMinor ?? 0);
  const [days, setDays] = useState(String(job.turnaroundDays ?? ''));
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState('');
  const [courier, setCourier] = useState('');
  const [awb, setAwb] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = ARTIST_JOB_LABELS[job.status];

  const [calling, setCalling] = useState(false);

  async function act(event: FormEvent | null, action: ArtistJobRow['actions'][number], extra: { reference?: string; screenshotUrl?: string } = {}) {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.artistAct(ownerId, row.orderId, {
        action, quoteMinor: quote, days: Number(days) || undefined, note: note || undefined,
        photos: photo ? [photo] : undefined, courier, awb, ...extra,
      });
      setNote('');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`sc-job sc-job--${label.tone}`}>
      <button type="button" className="sc-job__head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="sc-job__title">
          <span className="sc-job__item">{row.item.name}</span>
          <span className="faint">{job.offeringName} · for {row.buyer.name}{row.shop ? ` · bought from ${row.shop.name}` : ''}</span>
        </span>
        <span className={`badge badge--${label.tone === 'quiet' ? 'quiet' : label.tone}`}>{label.label}</span>
      </button>
      <JobProgress status={job.status} />
      {open && (
        <div className="sc-job__body stack">
          <blockquote className="sc-job__brief">{job.brief}</blockquote>
          {job.refUrls.length > 0 && (
            <div className="sc-job__refs">
              {job.refUrls.map((url) => <a key={url} href={url} target="_blank" rel="noreferrer"><Icon name="image" size={14} /> Reference</a>)}
            </div>
          )}
          <div className="sc-job__facts">
            {job.quoteMinor !== null && <span>Quote <b>{formatMoney(job.quoteMinor)}</b>{job.turnaroundDays ? ` · ${job.turnaroundDays} days` : ''}</span>}
            {job.method && <span>{job.method === 'protected' ? `🔒 Held by Figmark${job.managerName ? ` · ${job.managerName}` : ''}` : '↗ Paid direct'} · {formatMoney(jobDueMinor(job))}</span>}
            {job.payments.some((payment) => !payment.confirmedAt) && (
              <span className="sc-job__claim">Buyer says they paid {formatMoney(job.payments.find((p) => !p.confirmedAt)!.amountMinor)}
                {job.payments.find((p) => !p.confirmedAt)!.reference ? ` · ref ${job.payments.find((p) => !p.confirmedAt)!.reference}` : ''}</span>
            )}
          </div>

          {row.actions.includes('quote') && (
            <form className="sc-job__form" onSubmit={(event) => void act(event, 'quote')}>
              <label className="field"><span>Your price</span><MoneyInput label="Quote" value={quote} onChange={setQuote} /></label>
              <label className="field"><span>Days</span><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></label>
              <label className="field sc-job__wide"><span>Note to the buyer</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Includes priming and gloss coat. Ship it to me once paid." /></label>
              <span className="sc-job__wide"><JobFee kind="artist" amountMinor={quote} /></span>
              <div className="row sc-job__wide">
                <button type="submit" className="btn" disabled={busy || !quote}>{job.status === 'quoted' ? 'Update quote' : 'Send quote'}</button>
                {row.actions.includes('decline') && (
                  <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void act(null, 'decline')}>Decline</button>
                )}
              </div>
            </form>
          )}
          {row.actions.includes('decline') && !row.actions.includes('quote') && (calling ? (
            <form className="sc-job__form" onSubmit={(event) => void act(event, 'decline')}>
              <label className="field sc-job__wide"><span>Why is this being cancelled</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Fully booked, the buyer asked…" />
                <span className="field__hint">{row.buyer.name} is told this.</span></label>
              {jobHoldsTheirPiece(job) && (
                <>
                  <p className="sc-job__wide">You have {row.buyer.name}’s item. Send it on to them first, then add the tracking number.</p>
                  <label className="field"><span>Courier</span><input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery" /></label>
                  <label className="field"><span>AWB *</span><input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="1234567890" /></label>
                </>
              )}
              {job.payments.length > 0 && <p className="notice notice--warn sc-job__wide">You will owe {row.buyer.name} <b>{formatMoney(job.payments.reduce((sum, p) => sum + p.amountMinor, 0))}</b> back. You send it next, with a screenshot.</p>}
              <div className="row sc-job__wide">
                <button type="submit" className="btn btn--danger" disabled={busy || note.trim().length < 4 || (jobHoldsTheirPiece(job) && !awb.trim())}>Cancel commission</button>
                <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setCalling(false)}>Back</button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => setCalling(true)}>Cancel commission</button>
          ))}
          {job.refund && (
            <StudioRefundPanel refund={job.refund} side="store" studio={job.artistName} customer={row.buyer.name} to={row.refundTo}
              canAsk={row.actions.includes('ask_details')} busy={busy}
              onAsk={() => void act(null, 'ask_details')} onSend={(body) => void act(null, 'send_refund', body)} />
          )}
          {row.actions.includes('confirm_payment') && (
            <button type="button" className="btn" disabled={busy} onClick={() => void act(null, 'confirm_payment')}>
              <Icon name="check" size={14} /> The money arrived
            </button>
          )}
          {row.actions.includes('reject_payment') && (
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void act(null, 'reject_payment')}>
              <Icon name="close" size={14} /> Not received
            </button>
          )}
          {row.actions.includes('start') && (
            <button type="button" className="btn" disabled={busy} onClick={() => void act(null, 'start')}>Piece is here — start work</button>
          )}
          {row.actions.includes('ready') && (
            <div className="sc-job__form">
              <label className="field sc-job__wide"><span>Photo of the finished piece (link)</span>
                <input value={photo} onChange={(e) => setPhoto(e.target.value)} placeholder="https://…" /></label>
              <button type="button" className="btn sc-job__wide" disabled={busy} onClick={() => void act(null, 'ready')}>Mark finished</button>
            </div>
          )}
          {row.actions.includes('ship') && (
            <div className="sc-job__form">
              <label className="field"><span>Courier</span><input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery" /></label>
              <label className="field"><span>AWB</span><input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="1234567890" /></label>
              <button type="button" className="btn sc-job__wide" disabled={busy} onClick={() => void act(null, 'ship')}>Shipped back to the buyer</button>
            </div>
          )}
          {job.photos.length > 0 && (
            <div className="sc-job__photos">{job.photos.map((url) => <Picture key={url} url={url} label="Finished" className="sk-pic" />)}</div>
          )}
          {error && <ErrorNotice message={error} />}
          <ol className="sc-job__log">
            {[...job.history].reverse().map((event, index) => (
              <li key={`${event.at}-${index}`}><span>{event.note}</span><span className="faint">{timeAgo(event.at)}</span></li>
            ))}
          </ol>
        </div>
      )}
    </article>
  );
}

/* ── Store editor ────────────────────────────────────────────────────── */

const SECTIONS: Record<StoreKind, { id: string; label: string; render: (props: SectionProps) => ReactNode }[]> = {
  forwarder: [
    { id: 'lanes', label: 'Routes & prices', render: (p) => <LanesSection {...p} /> },
    { id: 'cover', label: 'Transit cover', render: (p) => <CoverSection {...p} /> },
    { id: 'terms', label: 'Payments & terms', render: (p) => <PaymentTermsSection {...p} /> },
    { id: 'basics', label: 'Look & about', render: (p) => <BasicsSection {...p} /> },
    { id: 'business', label: 'Contact & links', render: (p) => <BusinessSection {...p} /> },
  ],
  artist: [
    { id: 'menu', label: 'Menu', render: (p) => <MenuSection {...p} /> },
    { id: 'portfolio', label: 'Portfolio & studio', render: (p) => <PortfolioSection {...p} /> },
    { id: 'extras', label: 'Extras', render: (p) => <ExtrasSection {...p} /> },
    { id: 'form', label: 'Request form', render: (p) => <RequestFormSection {...p} /> },
    { id: 'terms', label: 'Payments & terms', render: (p) => <PaymentTermsSection {...p} /> },
    { id: 'basics', label: 'Look & about', render: (p) => <BasicsSection {...p} /> },
    { id: 'business', label: 'Contact & links', render: (p) => <BusinessSection {...p} /> },
  ],
};

function StoreEditor({ kind, console, onSaved }: { kind: StoreKind; console: StoreConsole; onSaved: (next: StoreConsole) => void }) {
  const [section, setSection] = useState(SECTIONS[kind][0]!.id);
  const [draft, setDraft] = useState<StoreDraft>({ ...console.store });
  /** A logo or cover picked and never saved is deleted when the editor closes. */
  const uploads = useDraftUploads();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<StoreDraft>) => { setDraft((current) => ({ ...current, ...patch })); setDirty(true); setSaved(false); };
  const gaps = applicationGaps(kind, draft);
  const current = SECTIONS[kind].find((entry) => entry.id === section)!;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const next = await api.saveStore(kind, console.ownerId, draft);
      onSaved(next);
      setDraft({ ...next.store });
      setDirty(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  /** Saved on its own, and only that piece's mark changes: anything else being edited stays as it is. */
  async function confirmPiece(pieceId: string) {
    const next = await api.confirmPiece(console.ownerId, pieceId);
    onSaved(next);
    const copyCheck = next.store.portfolio?.find((piece) => piece.id === pieceId)?.copyCheck;
    setDraft((now) => ({ ...now, portfolio: now.portfolio?.map((piece) => (piece.id === pieceId ? { ...piece, copyCheck } : piece)) }));
  }

  return (
    <div className="sc-editor">
      <nav className="sc-editor__nav" aria-label="Store sections">
        {SECTIONS[kind].map((entry) => (
          <button key={entry.id} type="button" className={`sc-editor__link${entry.id === section ? ' is-on' : ''}`} onClick={() => setSection(entry.id)}>
            {entry.label}
          </button>
        ))}
      </nav>
      <section className="sa-card">
        <div className="sa-card__head"><h2>{current.label}</h2>
          {console.status === 'approved' && <span className="muted">Changes go live the moment you save.</span>}
        </div>
        {current.render({ kind, draft, set, uploads, confirmPiece })}
        {error && <ErrorNotice message={error} />}
        {console.status === 'approved' && gaps.length > 0 && <p className="faint">A live store still needs: {gaps.join(', ')}.</p>}
        <div className="sc-savebar">
          <span className="faint">{saved ? '✓ Saved' : dirty ? 'Unsaved changes' : 'Up to date'}</span>
          <button type="button" className="btn" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </section>
    </div>
  );
}

/* ── Team ────────────────────────────────────────────────────────────── */

function TeamPanel({ kind, console, onSaved }: { kind: StoreKind; console: StoreConsole; onSaved: (next: StoreConsole) => void }) {
  const [identifier, setIdentifier] = useState('');
  const [rights, setRights] = useState<StoreRight[]>(['work']);
  const [tag, setTag] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manages = console.rights.includes('team');
  const team = console.store.team ?? [];
  const { user } = useSession();
  const navigate = useNavigate();

  async function leave() {
    if (!user || !await confirmAsk({
      title: `Leave ${console.store.companyName}?`, body: 'You will no longer be able to open this store. Its owner can add you again.', action: 'Leave', danger: true,
    })) return;
    setBusy(true);
    setError(null);
    try {
      await api.storeTeam(kind, console.ownerId, { remove: user.id });
      forgetWork(`/services/store/${kind}/${encodeURIComponent(console.ownerId)}`);
      navigate('/services/mine', { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not leave the store. Try again.');
      setBusy(false);
    }
  }

  async function run(body: Parameters<typeof api.storeTeam>[2]) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.storeTeam(kind, console.ownerId, body));
      setIdentifier('');
      setTag('');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="sc-people">
        <div className="sc-person">
          <StoreMark name={console.ownerName} accent={console.store.accent} size={40} />
          <span className="sc-person__body">
            <b>{console.ownerName}</b>
            <span className="faint">Owner · everything</span>
          </span>
        </div>
        {team.map((member) => (
          <div key={member.userId} className="sc-person">
            <StoreMark name={member.displayName} accent={console.store.accent} size={40} />
            <span className="sc-person__body">
              <b>{member.displayName}</b>
              <span className="sc-person__rights">
                {member.tag && <span className="ms-btnchip sc-person__tag">{member.tag}</span>}
                {member.rights.map((right) => <span key={right} className="ms-btnchip">{STORE_RIGHT_LABELS[right].label}</span>)}
              </span>
              <span className="faint">Added {formatDate(member.addedAt)}</span>
              {manages && <MemberEditor key={`${member.userId}-${member.tag ?? ''}-${member.rights.join()}`} member={member} busy={busy}
                onSave={(patch) => void run({ member: member.userId, ...patch })} />}
            </span>
            {member.userId === user?.id ? (
              <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void leave()}>Leave</button>
            ) : manages && (
              <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void run({ remove: member.userId })}>Remove</button>
            )}
          </div>
        ))}
      </div>
      {manages ? (
        <form className="sa-card stack" onSubmit={(event) => { event.preventDefault(); void run({ identifier, rights, tag }); }}>
          <div className="sa-card__head">
            <h2>Add someone</h2>
            <span className="muted">They get this store in their Sell tab’s workspace switcher, with only what you tick.</span>
          </div>
          <div className="field-row">
            <label className="field"><span>Their @handle, email or phone</span>
              <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="@chen_ops" /></label>
            <label className="field"><span>Tag <span className="faint">(optional)</span></span>
              <input value={tag} maxLength={24} onChange={(e) => setTag(e.target.value)} placeholder="Admin, Ops lead, Painter" /></label>
          </div>
          <div className="sc-rights">
            {STORE_RIGHTS.map((right) => (
              <label key={right} className={`sc-right${rights.includes(right) ? ' is-on' : ''}`}>
                <input type="checkbox" checked={rights.includes(right)}
                  onChange={(e) => setRights(e.target.checked ? [...rights, right] : rights.filter((row) => row !== right))} />
                <span><b>{STORE_RIGHT_LABELS[right].label}</b><span className="faint">{STORE_RIGHT_LABELS[right].hint}</span></span>
              </label>
            ))}
          </div>
          {error && <ErrorNotice message={error} />}
          <p className="faint">The tag shows beside their name when they talk in the channel as themselves. “Speak as the company” lets them post under {console.store.companyName}.</p>
          <button type="submit" className="btn" disabled={busy || !identifier.trim() || rights.length === 0}>Add to the team</button>
        </form>
      ) : (
        <>
          {error && <ErrorNotice message={error} />}
          <p className="faint">Only someone who can manage people adds or removes members.</p>
        </>
      )}
    </div>
  );
}

/** A member's tag and rights, changed in place. */
function MemberEditor({ member, busy, onSave }: { member: StoreMember; busy: boolean; onSave: (patch: { tag: string; rights: StoreRight[] }) => void }) {
  const [open, setOpen] = useState(false);
  const [tag, setTag] = useState(member.tag ?? '');
  const [rights, setRights] = useState<StoreRight[]>(member.rights);
  if (!open) return <button type="button" className="btn btn--quiet btn--sm sc-person__edit" onClick={() => setOpen(true)}>Tag & rights</button>;
  return (
    <span className="sc-person__editor">
      <input value={tag} maxLength={24} onChange={(e) => setTag(e.target.value)} placeholder="Tag — Admin, Ops lead…" aria-label="Tag" />
      <span className="sc-person__ticks">
        {STORE_RIGHTS.map((right) => (
          <label key={right} className="tick">
            <input type="checkbox" checked={rights.includes(right)} onChange={(e) => setRights(e.target.checked ? [...rights, right] : rights.filter((row) => row !== right))} />
            <span>{STORE_RIGHT_LABELS[right].label}</span>
          </label>
        ))}
      </span>
      <span className="row">
        <button type="button" className="btn btn--sm" disabled={busy || rights.length === 0} onClick={() => onSave({ tag, rights })}>Save</button>
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setOpen(false)}>Cancel</button>
      </span>
    </span>
  );
}

/**
 * The store's level and quests at a glance; the board itself is on the Quests
 * page, beside the owner's own and the shop's, so there is one place for quests.
 */
function QuestsTeaser({ kind, ownerId }: { kind: StoreKind; ownerId: string }) {
  const [board, setBoard] = useState<ServiceQuestBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.serviceQuests(kind, ownerId).then(setBoard)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the quests.'));
  }, [kind, ownerId]);
  if (error) return <ErrorNotice message={error} />;
  if (!board) return <Working label="Loading quests" />;
  const ready = board.view.quests.filter((quest) => quest.claimable).length;
  const open = board.view.quests.filter((quest) => !quest.done && quest.kind !== 'milestone').slice(0, 4);
  return (
    <section className="scq">
      <ServiceRecordCard kind={kind} name={board.name} record={board.record} level={board.level} honours={board.honours} />
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <Link to={`/quests?svc=${kind}:${encodeURIComponent(ownerId)}`} className="btn">
          {ready ? `Collect ${ready} finished quest${ready === 1 ? '' : 's'}` : 'Open the quest board'}
        </Link>
      </div>
      {open.length > 0 && (
        <ul className="svcoach__tips">
          {open.map((quest) => (
            <li key={quest.id} className="svcoach__tip">
              <span className="svcoach__body"><b>{quest.title}</b><small>{quest.blurb} · {quest.progress}/{quest.goal} · {quest.xp} XP</small></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
