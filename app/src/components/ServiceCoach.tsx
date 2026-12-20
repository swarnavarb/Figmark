import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SERVICE_COACH_AREAS, type ServiceCoachArea, type ServiceCoachTip } from '@shared/service-coach';
import type { ServiceQuest } from '@shared/service-growth';
import type { StoreKind } from '@shared/service-stores';
import { api, type AppNotification, type ServiceCoachView } from '../api';
import { Icon, type IconName } from './Icon';
import { Modal } from './ui';
import { CoachScope } from './CoachScope';
import { AttentionView, CoachPulse, GlanceRow, HealthScore, type AttentionRow } from './CoachHub';
import { FeeDueCard, FeeDueLine, useFeeDue } from './FeeDueCard';

/**
 * The coach for a forwarder or a studio, built like the shop coach: a card on
 * the store console with the one thing to do next and the store at a glance,
 * and a panel behind it - Needs attention, Today, Record - with a button on
 * every tip into the console tab that does it.
 *
 * Every tip says which business it is for, and the panel opens with the same
 * scope line as the shop coach, so someone who runs a shop and a forwarder
 * always knows whose coach they are in. The owner's, unless they share it.
 *
 * Lives in the shop coach's chunk (re-exported from ShopCoach.tsx), so its
 * styles - the shop coach's own - load with it.
 */

type View = 'attention' | 'today' | 'record';

/** Notices about a store's work: what lands in its updates list. */
const WORK_KINDS = new Set([
  'service_store', 'review_received', 'dispute_opened', 'dispute_replied', 'dispute_settled', 'dispute_decided', 'dispute_escalated',
  'payment_claimed', 'payment_received',
]);
const UPDATE_DAYS = 14;

/** Shop-coach tints for each kind of tip, with an icon of its own. */
const AREA_LOOK: Record<ServiceCoachArea, { tint: string; icon: IconName }> = {
  urgent: { tint: 'urgent', icon: 'bell' },
  work: { tint: 'sales', icon: 'box' },
  reviews: { tint: 'listing', icon: 'star' },
  marketing: { tint: 'marketing', icon: 'megaphone' },
  store: { tint: 'shop', icon: 'home' },
};

/** Which console tab does what a tip asks. */
const TAB_FOR: Record<Exclude<ServiceCoachTip['action'], null>, string> = {
  requests: 'requests', quotes: 'quotes', lots: 'requests', channel: 'channel', share: 'overview',
  settings: 'store', routes: 'store', services: 'store', portfolio: 'store', coach: 'overview',
};

const FOLD_KEY = 'figmark:svcoach-folded';
/** Open the first time; folded after, unless the owner opened it again - as the shop coach. */
function readFolded(id: string): boolean {
  try {
    const kept = localStorage.getItem(`${FOLD_KEY}:${id}`);
    if (kept === '1' || kept === '0') return kept === '1';
    if (kept === 'seen') return true;
    localStorage.setItem(`${FOLD_KEY}:${id}`, 'seen');
    return false;
  } catch {
    return false;
  }
}
function writeFolded(id: string, on: boolean) {
  try { localStorage.setItem(`${FOLD_KEY}:${id}`, on ? '1' : '0'); } catch { /* this page only */ }
}

function useWorkUpdates(ownerId: string) {
  const [updates, setUpdates] = useState<AppNotification[] | null>(null);
  useEffect(() => {
    let live = true;
    const since = Date.now() - UPDATE_DAYS * 86_400_000;
    void api.notifications().then((page) => {
      if (!live) return;
      setUpdates(page.notifications.filter((entry) => WORK_KINDS.has(entry.kind)
        && entry.link.includes('/services/') && (entry.link.includes(ownerId) || entry.kind === 'service_store')
        && Date.parse(entry.createdAt) >= since).slice(0, 8));
    }).catch(() => live && setUpdates([]));
    return () => { live = false; };
  }, [ownerId]);
  return updates;
}

const coachName = (kind: StoreKind) => (kind === 'forwarder' ? 'Forwarder coach' : 'Studio coach');
const toneOf = (health: number): 'good' | 'fair' | 'low' => (health >= 75 ? 'good' : health >= 45 ? 'fair' : 'low');
const healthWords = (health: number) => (health >= 75 ? 'in good shape' : health >= 45 ? 'a few basics to fix' : 'basics missing');

export function ServiceCoachCard({ kind, ownerId, isOwner, openNow = false, onGo }: {
  kind: StoreKind;
  ownerId: string;
  /** Platform fees are the owner's to see and pay, as on the shop coach. */
  isOwner: boolean;
  /** Opened from a link (`?tab=coach`): straight into the panel. */
  openNow?: boolean;
  /** Open a console tab. */
  onGo: (tab: string) => void;
}) {
  const navigate = useNavigate();
  const id = `${kind}:${ownerId}`;
  const [data, setData] = useState<ServiceCoachView | null>(null);
  const [failed, setFailed] = useState(false);
  const [quests, setQuests] = useState<ServiceQuest[] | null>(null);
  const [folded, setFolded] = useState(() => readFolded(id));
  const [open, setOpen] = useState<View | null>(null);
  const scrollAt = useRef(0);
  const updates = useWorkUpdates(ownerId);
  // One bill for the whole account - shop sales and service jobs alike.
  const fees = useFeeDue(isOwner);

  const load = useCallback(() => {
    void api.serviceCoach(kind, ownerId).then((next) => { setData(next); setFailed(false); })
      // Refused (the owner has not shared it) or unreadable: the card stays away.
      .catch(() => setFailed(true));
    void api.serviceQuests(kind, ownerId).then((board) => setQuests(board.view.quests)).catch(() => setQuests([]));
  }, [kind, ownerId]);
  useEffect(load, [load]);
  const hasData = Boolean(data);
  useEffect(() => {
    if (hasData && openNow) setOpen('attention');
    // Once, when the coach first has something to show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData]);

  const fold = (next: boolean) => { setFolded(next); writeFolded(id, next); };
  const show = (view: View | null) => {
    if (view && !open) scrollAt.current = window.scrollY;
    setOpen(view);
  };
  const close = () => {
    setOpen(null);
    const at = scrollAt.current;
    requestAnimationFrame(() => window.scrollTo({ top: at, behavior: 'instant' as ScrollBehavior }));
    load();
  };
  const questLink = `/quests?svc=${kind}:${encodeURIComponent(ownerId)}`;
  const leaveTo = (tab: string) => { setOpen(null); onGo(tab); };
  const press = (tip: ServiceCoachTip) => {
    void api.serviceCoachTip(kind, ownerId, tip.id).catch(() => undefined);
    setOpen(null);
    if (tip.action) onGo(TAB_FOR[tip.action]);
    else navigate(questLink);
  };

  const name = coachName(kind);
  const noun = kind === 'forwarder' ? 'store' : 'studio';
  // A coach that cannot be read still shows the owner what is owed.
  if (failed || !data) return <FeeDueCard view={fees} noun={noun} />;
  const urgent = data.tips.filter((tip) => tip.area === 'urgent');
  const growth = data.tips.filter((tip) => tip.area !== 'urgent');
  const top = growth[0] ?? urgent[0];
  const fresh = (updates ?? []).filter((entry) => !entry.read).length;
  const claimable = (quests ?? []).filter((quest) => quest.claimable).length;
  const nextQuest = (quests ?? []).find((quest) => !quest.done && !quest.claimed);
  const { record } = data;
  const ratingWords = record.rating === null ? 'No ratings yet' : `${record.rating.toFixed(1)}★ (${record.ratingCount})`;
  const rows: AttentionRow[] = urgent.map((tip) => ({
    id: tip.id, level: 'now', icon: AREA_LOOK[tip.area].icon, title: tip.title, line: `${tip.why} · for ${tip.business.name}`,
    go: () => press(tip),
  }));
  const feeLine = <FeeDueLine view={fees} noun={noun} coach={name.toLowerCase()} onOpen={() => show(urgent.length ? 'attention' : 'today')} />;
  const pulse = <CoachPulse attention={urgent.length} urgent={urgent.length} tips={growth.length} fresh={fresh} onOpen={show} />;

  return (
    <>
      {folded ? (
        <section className="shopcoach shopcoach--prime shopcoach--slim" aria-label={name}>
          <button type="button" className="shopcoach__slimhead" aria-expanded="false" onClick={() => fold(false)}>
            <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={13} /></span>
            <span className="shopcoach__slimtitle">{name}</span>
            <Icon name="down" size={14} />
          </button>
          {pulse}
          {fees && <ul className="coachglance coachglance--solo" aria-label="Platform fees">{feeLine}</ul>}
        </section>
      ) : (
        <section className="shopcoach shopcoach--prime" aria-label={name}>
          <div className="shopcoach__head">
            <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={16} /></span>
            <div className="shopcoach__headtext">
              <h2 className="shopcoach__title">{name} <span className="cscope__tag">for {data.business.name}</span></h2>
            </div>
            <button type="button" className="iconbtn shopcoach__fold" aria-label="Fold the coach" title="Fold" onClick={() => fold(true)}>
              <Icon name="up" size={14} />
            </button>
          </div>
          {pulse}
          <ul className="coachglance" aria-label="Your store at a glance">
            {feeLine}
            <GlanceRow icon="bell" tone={urgent.length ? 'hot' : 'calm'} label="Attention"
              value={urgent[0] ? `${urgent[0].title}${urgent.length > 1 ? ` · +${urgent.length - 1}` : ''}` : 'All clear'}
              onOpen={() => show('attention')} />
            {top && (
              <GlanceRow icon="rising" tone="tips" label="Next" value={top.title} onOpen={() => show('today')}
                action={<button type="button" className="btn btn--sm btn--quiet shopcoach__go" onClick={() => press(top)}>{top.label}</button>} />
            )}
            <GlanceRow icon="star" tone="time" label="Record"
              value={`${ratingWords}${record.trust !== null ? ` · trust ${record.trust}` : ''} · disputes ${record.disputesWon} won, ${record.disputesLost} lost`}
              onOpen={() => show('record')} />
            <GlanceRow icon="spark" tone={claimable ? 'warm' : 'calm'} label="Quests"
              value={claimable ? `${claimable} ready to collect` : nextQuest ? `${nextQuest.title} · ${nextQuest.progress}/${nextQuest.goal}` : `Level ${data.level.level} · ${data.level.title}`}
              onOpen={() => navigate(questLink)} />
            <GlanceRow icon="heart" tone={data.health >= 75 ? 'calm' : data.health >= 45 ? 'warm' : 'hot'} label="Health"
              value={`${data.health}/100 · ${healthWords(data.health)}`} onOpen={() => show('today')} />
          </ul>
          <div className="shopcoach__openrow">
            <button type="button" className="btn shopcoach__open" onClick={() => show(urgent.length ? 'attention' : 'today')}>
              Open {name.toLowerCase()} <Icon name="right" size={14} />
            </button>
            <button type="button" className="shopcoach__act" onClick={() => navigate(questLink)}>
              <Icon name="spark" size={14} /><span>Quests</span>
            </button>
          </div>
        </section>
      )}
      {open && (
        <Modal title={name} layout="panel" onClose={close}>
          <CoachScope kind={kind} ownerId={ownerId} name={data.business.name} isOwner={data.isOwner} coachCrew={data.coachCrew} others={data.others}
            onCrew={(on) => setData((now) => (now ? { ...now, coachCrew: on } : now))} />
          <div className={`shopcoach__panel shopcoach__panel--${open}`}>
            <div className="seg shopcoach__seg" role="tablist" aria-label="Coach">
              {([['attention', 'Needs attention'], ['today', 'Today'], ['record', 'Record']] as const).map(([view, label]) => (
                <button key={view} type="button" role="tab" aria-selected={open === view} className={open === view ? 'is-on' : ''} onClick={() => show(view)}>
                  {label}
                  {view === 'attention' && urgent.length > 0 && <span className="shopcoach__segcount">{urgent.length}</span>}
                </button>
              ))}
            </div>

            {isOwner && <div className="shopcoach__fees"><FeeDueCard view={fees} noun={noun} /></div>}

            {open === 'attention' && (
              <AttentionView rows={rows} updates={updates} onLeave={() => setOpen(null)}
                newsTitle={kind === 'forwarder' ? 'Parcel updates' : 'Studio updates'}
                newsWhat={kind === 'forwarder' ? 'New parcels, payments, reviews and disputes' : 'New commissions, payments, reviews and disputes'} />
            )}

            {open === 'today' && (
              <>
                <HealthScore health={data.health} tone={toneOf(data.health)} noun={noun} />
                <section className="coachx__group" aria-label="What to do">
                  <h3 className="coachx__kicker">What to do <span>best first</span></h3>
                  {urgent.length > 0 && (
                    <button type="button" className="coachx__urgent" onClick={() => show('attention')}>
                      <Icon name="bell" size={13} /> {urgent.length === 1 ? '1 urgent job is' : `${urgent.length} urgent jobs are`} in Needs attention
                      <Icon name="right" size={13} />
                    </button>
                  )}
                  {growth.length > 0 ? (
                    <ul className="shopcoach__tips">
                      {growth.map((tip) => <ServiceTipRow key={tip.id} tip={tip} onRun={() => press(tip)} />)}
                    </ul>
                  ) : <p className="shopcoach__empty">Nothing to fix. Keep the work moving and check your quests.</p>}
                </section>
              </>
            )}

            {open === 'record' && (
              <section className="coachx__group" aria-label="Record">
                <h3 className="coachx__kicker">Your record <span>what customers see</span></h3>
                <ul className="coachglance">
                  <GlanceRow icon="star" tone="tips" label="Rating"
                    value={record.rating === null ? 'No ratings yet' : `${record.rating.toFixed(1)}★ from ${record.ratingCount} · ${record.verified.count} verified`}
                    onOpen={() => leaveTo('overview')} />
                  <GlanceRow icon="check" tone={record.trust !== null && record.trust >= 70 ? 'calm' : 'warm'} label="Trust"
                    value={record.trust === null ? 'Builds with finished work' : `${record.trust}/100`} onOpen={() => show('today')} />
                  <GlanceRow icon="bolt" tone={record.disputesLost ? 'hot' : 'calm'} label="Disputes"
                    value={`${record.disputesWon} won · ${record.disputesLost} lost · ${record.disputesSettled} settled`} onOpen={() => show('attention')} />
                  <GlanceRow icon="box" tone="time" label="Done"
                    value={`${record.completed} finished · ${record.repeatCustomers} repeat customers`} onOpen={() => leaveTo('requests')} />
                  <GlanceRow icon="spark" tone={claimable ? 'warm' : 'calm'} label="Level"
                    value={`Level ${data.level.level} · ${data.level.title}${claimable ? ` · ${claimable} quests to collect` : ''}`}
                    onOpen={() => navigate(questLink)} />
                </ul>
              </section>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

/** One tip, as the shop coach draws it - with the business it is for. */
function ServiceTipRow({ tip, onRun }: { tip: ServiceCoachTip; onRun: () => void }) {
  const look = AREA_LOOK[tip.area];
  return (
    <li className="shopcoach__tip">
      <span className={`shopcoach__areamark shopcoach__areamark--${look.tint}`} title={SERVICE_COACH_AREAS[tip.area]}>
        <Icon name={look.icon} size={16} />
        <span className="sr-only">{SERVICE_COACH_AREAS[tip.area]}: </span>
      </span>
      <div className="shopcoach__tiptext">
        <b>{tip.title}</b>
        <p>{tip.why}</p>
        <div className="shopcoach__tipextra"><span className="svcoach__for" title="The business this tip is for">for {tip.business.name}</span></div>
      </div>
      <div className="shopcoach__tipacts">
        <button type="button" className="btn btn--sm btn--quiet shopcoach__go" onClick={onRun}>{tip.label}</button>
      </div>
    </li>
  );
}
