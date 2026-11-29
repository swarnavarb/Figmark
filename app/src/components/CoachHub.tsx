import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CoachSignals } from '@shared/coach';
import type { Listing } from '@shared/models';
import type { StoreAccess } from '@shared/stores';
import { FIX_KIND_LABELS } from '@shared/listing-fix';
import { PRIME_DAYS, PRIME_FOREVER, PRIME_STEP, type PrimeStatus } from '@shared/prime';
import { api, type AppNotification, type PostCard } from '../api';
import { waitingOnShop } from '../engage';
import { timeAgo } from '../format';
import { EditListingDialog } from './Buy';
import { Icon, type IconName } from './Icon';
import { PrimeBadge, ProBadge } from './Billing';

/**
 * The shop coach's business dashboard: everything that needs the seller, in
 * one list, and the shop's sell news beside it.
 *
 * Nothing here replaces the screens it points to. Each row is a count and
 * one line, and a tap opens the list or the editor where the work is done.
 * Its notices are copies of the bell's - the bell keeps every one of them.
 * Styled in styles/ShopCoach.css.
 */

type Level = 'now' | 'soon' | 'later';

export interface AttentionRow {
  id: string;
  level: Level;
  icon: IconName;
  title: string;
  line: string;
  /** A listing's own photo, for a listing Figmark sent back. */
  photo?: string | null;
  go: () => void;
}

/** Notices about selling: the shop's orders, payments, disputes, listings and pre-orders. */
const SELL_KINDS = new Set([
  'order_placed', 'order_cancelled', 'order_received', 'payment_claimed', 'payment_received', 'payment_released',
  'payment_reversal_pending', 'reversal_details_updated', 'reversal_ack', 'dispute_raised_reversal',
  'payment_dispute', 'dispute_opened', 'dispute_replied', 'dispute_settled', 'dispute_decided', 'dispute_escalated',
  'listing_fix', 'dna_report', 'want_matched', 'review_received', 'platform_fees', 'cancel_flag',
  'preorder_nearly', 'preorder_filled', 'preorder_decide', 'preorder_lapsed', 'preorder_brought',
  'credit_refund_answered', 'commission', 'service_store', 'pro_plan',
]);

const UPDATE_DAYS = 14;
const SHOWN = 3;
const HOUR = 3_600_000;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What needs the shop, worst first. */
function useAttention(store: StoreAccess, signals: CoachSignals, onLeave: () => void) {
  const navigate = useNavigate();
  const [fixes, setFixes] = useState<Listing[]>([]);
  const [games, setGames] = useState<PostCard[]>([]);
  const [editing, setEditing] = useState<Listing | null>(null);
  const base = store.isOwner ? '/shop' : `/services/manage/${encodeURIComponent(store.ownerId)}`;
  const storeQuery = `store=${encodeURIComponent(store.ownerId)}`;
  const canPost = store.permissions.includes('posts');

  const loadFixes = useCallback(() => {
    void api.attention(store.isOwner ? undefined : store.ownerId).then((result) => setFixes(result.fixes)).catch(() => undefined);
  }, [store.isOwner, store.ownerId]);
  useEffect(loadFixes, [loadFixes]);
  useEffect(() => {
    if (!canPost) return;
    let live = true;
    void api.shopGames(store.ownerId).then((result) => live && setGames(result.posts)).catch(() => undefined);
    return () => { live = false; };
  }, [store.ownerId, canPost]);

  const go = useCallback((to: string) => { onLeave(); navigate(to); }, [navigate, onLeave]);
  const tab = useCallback((name: string, extra = '') => go(`${base}?tab=${name}${extra}`), [base, go]);

  const rows = useMemo(() => {
    const out: AttentionRow[] = [];
    const { orders, listings, shop } = signals;
    const now = Date.now();

    for (const listing of fixes) {
      const fix = listing.fixRequest!;
      const lead = listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0];
      out.push({
        id: `fix:${listing.id}`, level: fix.pausedFrom ? 'now' : 'soon', icon: 'tag', photo: lead?.thumbUrl ?? lead?.url ?? null,
        title: fix.pausedFrom ? `Fix and relist: ${listing.title}` : `Fix: ${listing.title}`,
        line: `${FIX_KIND_LABELS[fix.kind]} · Figmark asked ${timeAgo(fix.requestedAt)}${fix.pausedFrom ? ' · off sale until fixed' : ''}`,
        go: () => setEditing(listing),
      });
    }
    if (orders && orders.toAnswer > 0) {
      out.push({ id: 'answer', level: 'now', icon: 'bell', title: plural(orders.toAnswer, 'order') + ' to answer',
        line: 'Buyers are waiting for you to accept, or to confirm their payment.', go: () => tab('payments', '&show=answer') });
    }
    if (!shop.setup.payment) {
      out.push({ id: 'payment', level: 'now', icon: 'bank', title: 'Add your payment details',
        line: 'Buyers cannot pay you directly until you add UPI or a bank account.', go: () => tab('storefront') });
    }
    if (orders && orders.unpaid > 0) {
      out.push({ id: 'unpaid', level: 'soon', icon: 'bank', title: plural(orders.unpaid, 'order') + ' not paid yet',
        line: 'A friendly reminder usually does it.', go: () => tab('payments', '&show=unpaid') });
    }
    const noLot = (orders?.noLot ?? 0) + listings.importsNoLot;
    if (noLot > 0) {
      out.push({ id: 'nolot', level: 'soon', icon: 'box', title: `${noLot} not in a lot`,
        line: 'File them into a shipment so buyers can follow them.', go: () => tab('lots', '&view=unlotted') });
    }
    if (listings.endingSoon.length > 0) {
      out.push({ id: 'ending', level: 'soon', icon: 'bolt', title: plural(listings.endingSoon.length, 'listing') + ' ending soon',
        line: `${listings.endingSoon[0]!.title}${listings.endingSoon.length > 1 ? ` and ${listings.endingSoon.length - 1} more` : ''} - extend, or share a last call.`,
        go: () => tab('items', '&find=ending') });
    }
    if (listings.lowStock.length > 0) {
      out.push({ id: 'low', level: 'soon', icon: 'box', title: plural(listings.lowStock.length, 'item') + ' low on stock',
        line: `${listings.lowStock[0]!.title}${listings.lowStock.length > 1 ? ` and ${listings.lowStock.length - 1} more` : ''} - restock or open pre-orders.`,
        go: () => tab('items', '&find=low') });
    }
    const waiting = games.map((card) => waitingOnShop(card)).filter((reason): reason is string => Boolean(reason));
    if (waiting.length > 0) {
      out.push({ id: 'games', level: 'soon', icon: 'trophy', title: waiting.length === 1 ? waiting[0]! : `${waiting.length} games waiting on you`,
        line: 'Players are waiting for your call. Close it out to keep them coming back.', go: () => tab('engage') });
    }
    const spreading = games.filter((card) => card.social.referral?.phase === 'open'
      && Date.parse(card.social.referral.endsAt) - now < 24 * HOUR);
    if (spreading.length > 0) {
      const drive = spreading[0]!.social.referral!;
      const hours = Math.max(1, Math.round((Date.parse(drive.endsAt) - now) / HOUR));
      out.push({ id: 'spread', level: 'soon', icon: 'megaphone', title: `Spread the word ends in ${hours}h`,
        line: `${plural(drive.joined, 'person', 'people')} joined so far. Share it once more before it closes.`, go: () => tab('engage') });
    }
    if (listings.expired > 0) {
      out.push({ id: 'expired', level: 'later', icon: 'tag', title: plural(listings.expired, 'listing') + ' expired',
        line: 'Relist the ones still worth selling.', go: () => tab('items') });
    }
    if (listings.drafts > 0) {
      out.push({ id: 'drafts', level: 'later', icon: 'compose', title: plural(listings.drafts, 'draft') + ' not listed',
        line: 'Finish and list them - a draft sells nothing.', go: () => go(`/sell?${storeQuery}`) });
    }
    if (listings.thin.length > 0) {
      out.push({ id: 'thin', level: 'later', icon: 'image', title: plural(listings.thin.length, 'listing') + ' need more detail',
        line: 'Three photos and a clear description sell more.', go: () => tab('items') });
    }
    return out;
  }, [fixes, games, signals, tab, go, storeQuery]);

  const dialog = editing && (
    <EditListingDialog listing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadFixes(); }} />
  );
  return { rows, dialog, go };
}

/** The shop's recent sell news, copied from the bell. */
function useUpdates() {
  const [updates, setUpdates] = useState<AppNotification[] | null>(null);
  useEffect(() => {
    let live = true;
    const since = Date.now() - UPDATE_DAYS * 86_400_000;
    void api.notifications().then((page) => {
      if (!live) return;
      setUpdates(page.notifications.filter((entry) => SELL_KINDS.has(entry.kind) && Date.parse(entry.createdAt) >= since).slice(0, 8));
    }).catch(() => live && setUpdates([]));
    return () => { live = false; };
  }, []);
  return updates;
}

export function AttentionHub({ store, signals, onLeave }: { store: StoreAccess; signals: CoachSignals; onLeave: () => void }) {
  const { rows, dialog, go } = useAttention(store, signals, onLeave);
  const updates = useUpdates();
  const [view, setView] = useState<'todo' | 'news'>('todo');
  const [all, setAll] = useState(false);
  const fresh = (updates ?? []).filter((entry) => !entry.read).length;
  const urgent = rows.filter((row) => row.level === 'now').length;
  const shown = all ? rows : rows.slice(0, SHOWN);

  // Opened from a fix notice: bring the list into view.
  useEffect(() => {
    if (rows.some((row) => row.id.startsWith('fix:')) && new URLSearchParams(window.location.search).has('attention')) {
      document.getElementById('needs-attention')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [rows]);

  const open = (entry: AppNotification) => {
    if (!entry.read) void api.markNotificationsRead(entry.id).catch(() => undefined);
    go(entry.link);
  };

  return (
    <section id="needs-attention" className="coachhub" aria-label="Needs attention">
      <div className="coachhub__top">
        <div className="coachhub__tabs" role="tablist" aria-label="Your business">
          <button type="button" role="tab" aria-selected={view === 'todo'} className={view === 'todo' ? 'is-on' : ''} onClick={() => setView('todo')}>
            Needs attention
            {rows.length > 0 && <span className={`coachhub__count${urgent ? ' is-hot' : ''}`}>{rows.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={view === 'news'} className={view === 'news' ? 'is-on' : ''} onClick={() => setView('news')}>
            Updates
            {fresh > 0 && <span className="coachhub__count is-new">{fresh}</span>}
          </button>
        </div>
      </div>

      {view === 'todo' && (rows.length === 0 ? (
        <div className="coachhub__clear">
          <span className="coachhub__clearmark" aria-hidden="true"><Icon name="check" size={18} /></span>
          <div>
            <b>All clear</b>
            <p>Nothing needs you right now. The next best step is below.</p>
          </div>
        </div>
      ) : (
        <>
          <ul className="coachhub__list" key={all ? 'all' : 'some'}>
            {shown.map((row) => (
              <li key={row.id}>
                <button type="button" className={`coachhub__row coachhub__row--${row.level}`} onClick={row.go}>
                  {row.photo
                    ? <img className="coachhub__photo" src={row.photo} alt="" loading="lazy" />
                    : <span className="coachhub__icon" aria-hidden="true"><Icon name={row.icon} size={16} /></span>}
                  <span className="coachhub__text">
                    <b>{row.title}</b>
                    <span>{row.line}</span>
                  </span>
                  <Icon name="right" size={16} />
                </button>
              </li>
            ))}
          </ul>
          {rows.length > SHOWN && (
            <button type="button" className="coachhub__more" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show less' : `Show ${rows.length - SHOWN} more`} <Icon name={all ? 'up' : 'down'} size={13} />
            </button>
          )}
        </>
      ))}

      {view === 'news' && (updates === null ? (
        <div className="coachhub__wait" aria-hidden="true"><i /><i /><i /></div>
      ) : updates.length === 0 ? (
        <p className="coachhub__quiet">No sell news in the last {UPDATE_DAYS} days. New orders, payments and disputes show here too.</p>
      ) : (
        <>
          <ul className="coachhub__list">
            {updates.map((entry) => (
              <li key={entry.id}>
                <button type="button" className={`coachhub__news${entry.read ? '' : ' is-new'}`} onClick={() => open(entry)}>
                  <span className="coachhub__dot" aria-hidden="true" />
                  <span className="coachhub__text">
                    <b>{entry.title}</b>
                    <span>{entry.body}</span>
                  </span>
                  <time dateTime={entry.createdAt}>{timeAgo(entry.createdAt)}</time>
                </button>
              </li>
            ))}
          </ul>
          <p className="coachhub__quiet">Copies of your bell's sell news - the bell keeps every one.</p>
        </>
      ))}
      {dialog}
    </section>
  );
}

/** Where the shop stands on Prime, as a small chip beside the title. */
export function PrimeChip({ prime }: { prime: PrimeStatus }) {
  const words = prime.via === 'forever' ? 'Yours for good'
    : prime.via === 'pro' ? 'With Pro'
      : `${plural(prime.daysLeft, 'day')} left`;
  const tip = prime.via === 'followers' && prime.next
    ? `Reach ${prime.next} followers to add ${prime.next >= PRIME_FOREVER ? 'Prime for good' : `${PRIME_DAYS} more days`}.`
    : undefined;
  return <span className={`primechip primechip--${prime.via ?? 'off'}`} title={tip}>{words}</span>;
}

/**
 * A shop without Prime: how close it is to unlocking the coach, on a track of
 * follower milestones, and what it opens.
 */
export function PrimeLocked({ store, prime, folded, onFold }: {
  store: StoreAccess; prime: PrimeStatus; folded: boolean; onFold: (next: boolean) => void;
}) {
  const navigate = useNavigate();
  const base = store.isOwner ? '/shop' : `/services/manage/${encodeURIComponent(store.ownerId)}`;
  const next = prime.next ?? PRIME_STEP;
  const from = next - PRIME_STEP;
  const toGo = Math.max(0, next - prime.followers);
  const stepFill = Math.min(1, Math.max(0, (prime.followers - from) / PRIME_STEP));
  const milestones = Array.from({ length: PRIME_FOREVER / PRIME_STEP }, (_, index) => (index + 1) * PRIME_STEP);

  if (folded) {
    return (
      <button type="button" className="shopcoach shopcoach--folded shopcoach--prime" onClick={() => onFold(false)}>
        <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={14} /></span>
        <span>Shop coach - {toGo} more follower{toGo === 1 ? '' : 's'} to unlock</span>
        <Icon name="down" size={14} />
      </button>
    );
  }
  return (
    <section className="shopcoach shopcoach--locked shopcoach--prime" aria-label="Shop coach, part of Prime">
      <div className="shopcoach__head">
        <span className="shopcoach__mark" aria-hidden="true"><Icon name="lock" size={16} /></span>
        <div className="shopcoach__headtext">
          <h2 className="shopcoach__title">Shop coach <PrimeBadge title="Prime: unlocked with followers" /></h2>
          <p>Your business dashboard: what needs you, what to do next, and when to post.</p>
        </div>
        <button type="button" className="iconbtn shopcoach__fold" aria-label="Fold the coach" title="Fold" onClick={() => onFold(true)}>
          <Icon name="up" size={14} />
        </button>
      </div>

      <div className="primetrack">
        <div className="primetrack__now">
          <b>{prime.followers}</b>
          <span>follower{prime.followers === 1 ? '' : 's'}</span>
          <em>{toGo} more unlock{toGo === 1 ? 's' : ''} {next >= PRIME_FOREVER ? 'Prime for good' : `${PRIME_DAYS} days of Prime`}</em>
        </div>
        <ol className="primetrack__steps" aria-label="Follower milestones">
          {milestones.map((at) => {
            const done = prime.followers >= at;
            const current = at === next;
            return (
              <li key={at} className={`${done ? 'is-done' : ''}${current ? ' is-next' : ''}${at === PRIME_FOREVER ? ' is-forever' : ''}`}>
                <span className="primetrack__bar"><i style={{ transform: `scaleX(${done ? 1 : current ? stepFill : 0})` }} /></span>
                <span className="primetrack__label">{at === PRIME_FOREVER ? <><Icon name="star" size={11} /> {at}</> : at}</span>
              </li>
            );
          })}
        </ol>
        <p className="primetrack__rule">
          Every <b>{PRIME_STEP} followers</b> unlocks the coach for <b>{PRIME_DAYS} days</b>. Reach <b>{PRIME_FOREVER}</b> and it is yours for good.
        </p>
      </div>

      <ul className="shopcoach__perks">
        <li><Icon name="check" size={14} /> One place for everything that needs you</li>
        <li><Icon name="check" size={14} /> Your next best step and a weekly plan</li>
        <li><Icon name="check" size={14} /> Ask Figgy, the AI chat <ProBadge title="Ask Figgy is part of Pro" /></li>
      </ul>
      <div className="primetrack__acts">
        <button type="button" className="btn shopcoach__unlock" onClick={() => navigate(`${base}?tab=engage`)}>
          <Icon name="users" size={14} /> Grow followers
        </button>
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => navigate('/pro')}>Or unlock now with Pro</button>
      </div>
    </section>
  );
}
