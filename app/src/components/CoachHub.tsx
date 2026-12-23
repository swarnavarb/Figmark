import { lotTag } from '@shared/routes';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CoachFixKind, CoachSignals, ReplyKind } from '@shared/coach';
import type { Listing } from '@shared/models';
import type { StoreAccess } from '@shared/stores';
import { FIX_KIND_LABELS } from '@shared/listing-fix';
import { PRIME_DAYS, PRIME_FOREVER, PRIME_STEP, type PrimeStatus } from '@shared/prime';
import { api, type AppNotification, type FeesView, type PostCard, type ShopDrive } from '../api';
import { FeeDueCard, FeeDueLine } from './FeeDueCard';
import type { ItemImpact } from '@shared/offer-plan';
import { driveCheck, drivable } from '../spreadCheck';
import { waitingOnShop } from '../engage';
import { formatDate, formatMoney, timeAgo } from '../format';
import { EditListingDialog } from './Buy';
import { Icon, type IconName } from './Icon';
import { PrimeBadge } from './Billing';
import { ProBadge } from './ProBadge';
import { Modal } from './ui';
import { shopBadge, useShareSheet } from './ShareKit';
import { jumpToShopTabs } from '../shopJump';

/**
 * The shop coach's business dashboard: everything that needs the seller, in
 * one list, and the shop's sell news under it.
 *
 * Nothing here replaces the screens it points to. Each row is a count and
 * one line, and a tap opens the list or the editor where the work is done -
 * scrolled into view, so the tap visibly goes somewhere. Its notices are
 * copies of the bell's; the bell keeps every one of them.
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
  /** Something to do right from the row: a fix with its preview, or messages the coach writes. */
  action?: RowAction;
}

/** A row's own button: a fix (with a preview first) or the messages to send. */
export type RowAction = { label: string; fix: CoachFixKind } | { label: string; reply: ReplyKind };

/** Notices about selling: the shop's orders, payments, disputes, listings and pre-orders. */
const SELL_KINDS = new Set([
  'order_placed', 'order_cancelled', 'order_received', 'payment_claimed', 'payment_received', 'payment_released',
  'payment_reversal_pending', 'reversal_details_updated', 'reversal_ack', 'dispute_raised_reversal',
  'payment_dispute', 'dispute_opened', 'dispute_replied', 'dispute_settled', 'dispute_decided', 'dispute_escalated',
  'listing_fix', 'dna_report', 'want_matched', 'review_received', 'platform_fees', 'cancel_flag',
  'preorder_nearly', 'preorder_filled', 'preorder_decide', 'preorder_lapsed', 'preorder_waitlist',
  'credit_refund_answered', 'commission', 'service_store', 'pro_plan',
]);

const UPDATE_DAYS = 14;
const HOUR = 3_600_000;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export { jumpToShopTabs };

/** What needs the shop, worst first. Empty until the coach's signals are in. */
export function useAttention(store: StoreAccess, signals: CoachSignals | null, onLeave: () => void) {
  const navigate = useNavigate();
  const [fixes, setFixes] = useState<Listing[]>([]);
  const [games, setGames] = useState<PostCard[]>([]);
  const [editing, setEditing] = useState<Listing | null>(null);
  /** Items Spread the word says need a fix: the same check as Engage → "check your items". */
  const [spreadNeeds, setSpreadNeeds] = useState<ItemImpact[]>([]);
  const base = store.isOwner ? '/shop' : `/services/manage/${encodeURIComponent(store.ownerId)}`;
  const canPost = store.permissions.includes('posts');

  const loadFixes = useCallback(() => {
    void api.attention(store.isOwner ? undefined : store.ownerId).then((result) => setFixes(result.fixes)).catch(() => undefined);
  }, [store.isOwner, store.ownerId]);
  useEffect(loadFixes, [loadFixes]);
  useEffect(() => {
    if (!canPost) return;
    let live = true;
    void api.shopGames(store.ownerId).then((result) => live && setGames(result.posts)).catch(() => undefined);
    void Promise.all([
      api.myListings(store.ownerId),
      api.shopSpread(store.ownerId).catch(() => ({ drive: null, drives: [] as ShopDrive[] })),
      api.myLoyaltyCards().catch(() => ({ cards: [] })),
    ]).then(([listings, spread, loyalty]) => {
      if (!live) return;
      const items = drivable(listings.listings);
      setSpreadNeeds(items.length ? driveCheck(items, spread.drives ?? (spread.drive ? [spread.drive] : []), loyalty.cards).needs : []);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [store.ownerId, canPost]);

  /** A shop tab: close the coach, open the tab, and scroll it into view. */
  const tab = useCallback((name: string, extra = '', target?: string) => {
    onLeave();
    navigate(`${base}?tab=${name}${extra}`);
    jumpToShopTabs(target);
  }, [base, navigate, onLeave]);

  const rows = useMemo(() => {
    if (!signals) return [];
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
        // The editor opens on its own, not stacked over the coach's panel.
        go: () => { onLeave(); setEditing(listing); },
      });
    }
    // A path outside the shop's tabs: close the coach and go.
    const goTo = (path: string) => () => { onLeave(); navigate(path); };
    for (const dispute of signals.disputes?.open ?? []) {
      const hours = dispute.respondByAt ? (Date.parse(dispute.respondByAt) - now) / HOUR : null;
      const when = hours === null ? ' Reply early and offer a fix.'
        : hours <= 0 ? ' Your time to reply has passed. Reply now.'
        : ` Reply within ${hours < 48 ? `${Math.max(1, Math.round(hours))}h` : `${Math.round(hours / 24)} days`}, or it can close against you.`;
      out.push({ id: `dispute:${dispute.id}`, level: 'now', icon: 'bell', title: `Reply to ${dispute.buyerName}'s dispute`,
        line: `About "${dispute.item}".${when}`,
        go: goTo(`/dispute/${encodeURIComponent(dispute.id)}`), action: { label: 'Write the message', reply: 'dispute' } });
    }
    const fees = signals.fees;
    if (fees && fees.overdueMinor > 0) {
      out.push({ id: 'fees', level: 'now', icon: 'bank', title: `${formatMoney(fees.overdueMinor, 'INR')} in fees overdue`,
        line: fees.locked ? 'Your listings are hidden until it is paid.' : 'Pay it now, or your listings will be hidden.', go: goTo('/fees') });
    }
    const late = signals.overdue ?? [];
    if (late.length > 0) {
      out.push({ id: 'lateorders', level: 'now', icon: 'box', title: `${plural(late.length, 'order')} past the promised date`,
        line: `${late[0]!.item}${late.length > 1 ? ` and ${late.length - 1} more` : ''} - tell the buyer, then ship or mark delivered.`,
        go: () => tab('payments'), action: { label: 'Message buyers', reply: 'late_order' } });
    }
    const questions = signals.questions?.open ?? [];
    if (questions.length > 0) {
      const first = questions[0]!;
      out.push({ id: 'questions', level: 'now', icon: 'message', title: `${plural(questions.length, 'question')} to answer`,
        line: `${first.author} on "${first.title}": "${first.body}"`, go: goTo(`/listing/${encodeURIComponent(first.listingId)}`) });
    }
    // Chats to the shop where the other person spoke last: each one, oldest wait first.
    const chats = signals.messages;
    if (chats && chats.total > 0) {
      const CHATS_SHOWN = 3;
      const as = shop.handle ? `?as=${encodeURIComponent(shop.handle)}` : '';
      for (const chat of chats.waiting.slice(0, CHATS_SHOWN)) {
        const hours = (now - Date.parse(chat.since)) / HOUR;
        out.push({
          id: `chat:${chat.handle}`, level: hours >= 24 ? 'now' : 'soon', icon: 'message',
          title: `Reply to ${chat.name}${chat.count > 1 ? ` (${chat.count} messages)` : ''}`,
          line: `"${chat.last}" · sent ${timeAgo(chat.since)}${chat.unread ? ' · not read yet' : ''}`,
          go: goTo(`/messages/${encodeURIComponent(chat.handle)}${as}`),
        });
      }
      if (chats.total > CHATS_SHOWN) {
        out.push({ id: 'chat:more', level: 'soon', icon: 'message', title: `${plural(chats.total - CHATS_SHOWN, 'more chat')} waiting for a reply`,
          line: 'Open your messages to answer them.', go: goTo('/social?view=messages') });
      }
    }
    for (const lot of signals.lots?.late ?? []) {
      out.push({ id: `late:${lot.id}`, level: 'now', icon: 'truck', title: `${lotTag(lot.name)} is ${plural(lot.daysLate, 'day')} late`,
        line: `${plural(lot.buyers, 'buyer')} waiting. Send them an update with a new date.`, go: goTo(`/lot/${encodeURIComponent(lot.id)}`),
        action: { label: 'Message buyers', reply: 'late_lot' } });
    }
    for (const review of signals.reviews?.low.slice(0, 2) ?? []) {
      out.push({ id: `review:${review.orderId}`, level: 'soon', icon: 'star', title: `${review.rating}★ review from ${review.buyerName}`,
        line: `For "${review.item}". Message them and offer to fix it.`, go: goTo(`/order/${encodeURIComponent(review.orderId)}`),
        action: { label: 'Write to buyer', reply: 'low_review' } });
    }
    const endingOffers = signals.offers?.endingToday ?? [];
    if (endingOffers.length > 0) {
      out.push({ id: 'offersend', level: 'soon', icon: 'bolt', title: `${plural(endingOffers.length, 'offer')} end today`,
        line: `${endingOffers[0]!.title}${endingOffers.length > 1 ? ` and ${endingOffers.length - 1} more` : ''} - share a last call, or give more time.`,
        go: () => tab('offers') });
    }
    for (const want of (signals.wants ?? []).filter((entry) => entry.match.kind === 'draft').slice(0, 2)) {
      out.push({ id: `want:${want.id}`, level: 'soon', icon: 'search',
        title: `${want.seekers > 1 ? `${want.seekers} people want` : 'A buyer wants'} ${want.title}`,
        line: `It is in your drafts as "${want.match.title}". Publish it and offer it to them.`,
        go: goTo(`/sell?${store.isOwner ? '' : `store=${encodeURIComponent(store.ownerId)}&`}draft=${encodeURIComponent(want.match.id ?? '')}`) });
    }
    // Waitlist requests: people waiting to hear whether they are in.
    const waits = signals.waitlist ?? [];
    if (waits.length > 0) {
      const total = waits.reduce((sum, entry) => sum + entry.waiting, 0);
      const first = waits[0]!;
      out.push({ id: 'waitlist', level: first.decideBy ? 'now' : 'soon', icon: 'bell',
        title: `${plural(total, 'waitlist request')} to accept or reject`,
        line: first.decideBy
          ? `Bookings closed on "${first.item.title}". Decide by ${formatDate(first.decideBy)}, or they are rejected automatically.`
          : `${first.waiting} waiting on "${first.item.title}"${waits.length > 1 ? ` and more on ${plural(waits.length - 1, 'other pre-order')}` : ''}. Accepted buyers are asked to pay right away.`,
        go: () => tab('payments') });
    }
    if (orders && orders.toAnswer > 0) {
      out.push({ id: 'answer', level: 'now', icon: 'bell', title: `${plural(orders.toAnswer, 'order')} to answer`,
        line: 'Buyers are waiting for you to accept, or to confirm their payment.', go: () => tab('payments', '&show=answer') });
    }
    if (!shop.setup.payment) {
      out.push({ id: 'payment', level: 'now', icon: 'bank', title: 'Add your payment details',
        line: 'Buyers cannot pay you directly until you add UPI or a bank account.', go: () => tab('storefront') });
    }
    if (orders && orders.unpaid > 0) {
      out.push({ id: 'unpaid', level: 'soon', icon: 'bank', title: `${plural(orders.unpaid, 'order')} not paid yet`,
        line: 'A friendly reminder usually does it.', go: () => tab('payments', '&show=unpaid'),
        action: (signals.quick?.unpaid.length ?? 0) > 0 ? { label: 'Remind them', fix: 'remind' } : undefined });
    }
    const noLot = orders?.noLot ?? 0;
    if (noLot > 0) {
      out.push({ id: 'nolot', level: 'soon', icon: 'box', title: `${noLot} ${noLot === 1 ? 'order' : 'orders'} not in a lot`,
        line: 'File them into a shipment so buyers can follow them.', go: () => tab('lots', '&view=unlotted') });
    }
    if (listings.endingSoon.length > 0) {
      out.push({ id: 'ending', level: 'soon', icon: 'bolt', title: `${plural(listings.endingSoon.length, 'listing')} ending soon`,
        line: `${listings.endingSoon[0]!.title}${listings.endingSoon.length > 1 ? ` and ${listings.endingSoon.length - 1} more` : ''} - extend, or share a last call.`,
        go: () => tab('items', '&find=ending') });
    }
    if (listings.lowStock.length > 0) {
      out.push({ id: 'low', level: 'soon', icon: 'box', title: `${plural(listings.lowStock.length, 'item')} low on stock`,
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
    // Spread the word's own check: an item whose rewards overlap, or that keeps too little once a drive pays.
    const SPREAD_SHOWN = 3;
    for (const item of spreadNeeds.slice(0, SPREAD_SHOWN)) {
      const issues = item.overlaps.map((overlap) => overlap.title);
      out.push({
        id: `spread:${item.id}`, level: 'soon', icon: 'megaphone', title: `Spread the word: fix ${item.title}`,
        line: `${issues.length ? `${issues.join(' · ')} · ` : ''}keeps ${Math.max(0, Math.round(item.worst.keptShare * 100))}% of its price`,
        go: () => tab('engage', '&focus=spread-check', '#spread-check'),
      });
    }
    if (spreadNeeds.length > SPREAD_SHOWN) {
      out.push({
        id: 'spread:more', level: 'soon', icon: 'megaphone', title: `${spreadNeeds.length - SPREAD_SHOWN} more items to fix for Spread the word`,
        line: 'Check your items under Grow → Engage.', go: () => tab('engage', '&focus=spread-check', '#spread-check'),
      });
    }
    if (listings.expired > 0) {
      out.push({ id: 'expired', level: 'later', icon: 'tag', title: `${plural(listings.expired, 'listing')} expired`,
        line: 'Relist the ones still worth selling.', go: () => tab('items', '&shelf=expired'),
        action: (signals.quick?.expired.length ?? 0) > 0 ? { label: 'Put back on sale', fix: 'relist' } : undefined });
    }
    const slow = signals.quick?.slow ?? [];
    if (slow.length > 0) {
      out.push({ id: 'slow', level: 'later', icon: 'rising', title: `${plural(slow.length, 'item')} not selling`,
        line: 'Looked at but not bought, or not opened in two weeks. A small price drop can move them.',
        go: () => tab('items'), action: { label: 'Drop price 10%', fix: 'reprice' } });
    }
    if (listings.drafts > 0) {
      out.push({ id: 'drafts', level: 'later', icon: 'compose', title: `${plural(listings.drafts, 'draft')} not listed`,
        line: 'Finish and list them - a draft sells nothing.', go: () => tab('items', '&shelf=drafts') });
    }
    if ((signals.offers?.dealsWaiting ?? 0) > 0) {
      out.push({ id: 'deals', level: 'later', icon: 'tag', title: `${plural(signals.offers!.dealsWaiting, 'private deal')} not taken`,
        line: 'Ask the buyer if they still want it, or put the item back on sale.', go: () => tab('items') });
    }
    if (listings.thin.length > 0) {
      out.push({ id: 'thin', level: 'later', icon: 'image', title: `${plural(listings.thin.length, 'listing')} need${listings.thin.length === 1 ? 's' : ''} more detail`,
        line: 'Three photos and a clear description sell more.', go: () => tab('items', '&find=thin') });
    }
    return out;
  }, [fixes, games, spreadNeeds, signals, tab, navigate, onLeave, store.isOwner, store.ownerId]);

  const dialog = editing && (
    <EditListingDialog listing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadFixes(); }} />
  );
  return { rows, dialog, urgent: rows.filter((row) => row.level === 'now').length };
}

/** The shop's recent sell news, copied from the bell. */
export function useUpdates() {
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

/**
 * The panel's first tab: what needs the shop, then the latest sell news.
 * Two short lists one under the other, never tabs inside a tab.
 */
export function AttentionView({ rows, updates, onLeave, onAction, newsTitle = 'Sell updates', newsWhat = 'New orders, payments and disputes' }: {
  rows: AttentionRow[]; updates: AppNotification[] | null; onLeave: () => void;
  /** The news list's heading, and what shows up in it - worded for the business. */
  newsTitle?: string;
  newsWhat?: string;
  /** Opens a row's fix or messages, in the panel. */
  onAction?: (action: RowAction) => void;
}) {
  const navigate = useNavigate();
  const open = (entry: AppNotification) => {
    if (!entry.read) void api.markNotificationsRead(entry.id).catch(() => undefined);
    onLeave();
    navigate(entry.link);
    if (entry.link.includes('tab=')) jumpToShopTabs();
  };

  return (
    <section id="needs-attention" className="coachhub" aria-label="Needs attention">
      {rows.length === 0 ? (
        <div className="coachhub__clear">
          <span className="coachhub__clearmark" aria-hidden="true"><Icon name="check" size={18} /></span>
          <div>
            <b>All clear</b>
            <p>Nothing needs your attention right now. See Today for ways to grow.</p>
          </div>
        </div>
      ) : (
        <ul className="coachhub__list">
          {rows.map((row) => (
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
              {row.action && onAction && (
                <button type="button" className="coachhub__act" onClick={() => onAction(row.action!)}>
                  <Icon name={'fix' in row.action ? 'bolt' : 'message'} size={12} /> {row.action.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3 className="coachhub__kicker">{newsTitle}</h3>
      {updates === null ? (
        <div className="coachhub__wait" aria-hidden="true"><i /><i /><i /></div>
      ) : updates.length === 0 ? (
        <p className="coachhub__quiet">Nothing new in the last {UPDATE_DAYS} days. {newsWhat} show here.</p>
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
          <p className="coachhub__quiet">Copies of your bell's news - the bell keeps every one.</p>
        </>
      )}
    </section>
  );
}

/**
 * The card's summary line, in place of a sentence: what needs attention,
 * tips for today, and new sell news - each a tap into the panel.
 */
export function CoachPulse({ attention, urgent, tips, fresh, onOpen }: {
  attention: number; urgent: number; tips: number; fresh: number;
  onOpen: (view: 'attention' | 'today') => void;
}) {
  const tone = urgent > 0 ? 'hot' : attention > 0 ? 'warm' : 'calm';
  return (
    <div className="coachpulse" role="group" aria-label={`Your shop today${urgent ? `, ${urgent} urgent` : ''}`}>
      <button type="button" className={`coachpulse__cell coachpulse__cell--${tone}`} onClick={() => onOpen('attention')}>
        <b>{attention > 0 ? attention : <Icon name="check" size={16} />}</b>
        <span>{attention === 0 ? 'All clear' : 'Need attention'}</span>
      </button>
      <button type="button" className="coachpulse__cell coachpulse__cell--tips" onClick={() => onOpen('today')}>
        <b>{tips}</b>
        <span>{tips === 1 ? 'Tip today' : 'Tips today'}</span>
      </button>
      <button type="button" className={`coachpulse__cell coachpulse__cell--news${fresh ? ' is-new' : ''}`} onClick={() => onOpen('attention')}>
        <b>{fresh}</b>
        <span>{fresh === 1 ? 'New update' : 'New updates'}</span>
      </button>
    </div>
  );
}

/** Where the shop stands on Prime, as a small chip beside the title. */
export function PrimeChip({ prime }: { prime: PrimeStatus }) {
  const words = prime.via === 'admin' ? 'Admin access' : prime.via === 'forever' ? 'Unlocked forever' : `${plural(prime.daysLeft, 'day')} left`;
  const tip = prime.via === 'followers' && prime.next
    ? `Reach ${prime.next} followers to ${prime.next >= PRIME_FOREVER ? 'unlock the coach forever' : `add ${PRIME_DAYS} more days`}.`
    : undefined;
  return <span className={`primechip primechip--${prime.via ?? 'off'}`} title={tip}>{words}</span>;
}

/**
 * A shop without Prime: how close it is to unlocking the coach, on a track of
 * follower milestones, and what it opens. Grow followers opens the share
 * sheet for the shop - the quickest way to new followers.
 */
export function PrimeLocked({ store, prime, folded, onFold, fees = null }: {
  store: StoreAccess; prime: PrimeStatus; folded: boolean; onFold: (next: boolean) => void;
  /** Platform fees, the owner's only: a line on the card; tapped, the coach opens on the full block. */
  fees?: FeesView | null;
}) {
  const navigate = useNavigate();
  const [feesOpen, setFeesOpen] = useState(false);
  const feeLine = fees ? <ul className="coachglance coachglance--solo" aria-label="Platform fees"><FeeDueLine view={fees} onOpen={() => setFeesOpen(true)} /></ul> : null;
  const feeSheet = feesOpen && (
    <Modal title="Shop coach" layout="panel" onClose={() => setFeesOpen(false)} badge={<PrimeBadge />}>
      <div className="shopcoach__panel"><div className="shopcoach__fees"><FeeDueCard view={fees} /></div></div>
    </Modal>
  );
  const { open, sheet } = useShareSheet();
  const next = prime.next ?? PRIME_STEP;
  const from = next - PRIME_STEP;
  const toGo = Math.max(0, next - prime.followers);
  const stepFill = Math.min(1, Math.max(0, (prime.followers - from) / PRIME_STEP));
  const milestones = Array.from({ length: PRIME_FOREVER / PRIME_STEP }, (_, index) => (index + 1) * PRIME_STEP);

  const grow = () => {
    if (!store.handle) {
      navigate(`${store.isOwner ? '/shop' : `/services/manage/${encodeURIComponent(store.ownerId)}`}?tab=storefront`);
      jumpToShopTabs();
      return;
    }
    open({
      kind: 'shop',
      moment: {
        photo: null, title: store.name, detail: `${prime.followers} ${prime.followers === 1 ? 'follower' : 'followers'}`,
        headline: 'Follow our shop', byline: `@${store.handle} on Figmark`,
        badge: shopBadge({ storefrontName: store.name, photoUrl: null }, store.name),
      },
      link: { to: 'page', handle: store.handle },
      caption: `Follow ${store.name} on Figmark 🏪 for pre-orders and new drops.`,
      target: store.handle,
      storeId: store.ownerId,
    });
  };

  if (folded) {
    return (
      <>
      <button type="button" className="shopcoach shopcoach--folded shopcoach--prime" onClick={() => onFold(false)}>
        <span className="shopcoach__mark" aria-hidden="true"><Icon name="spark" size={14} /></span>
        <span>Shop coach - {toGo} more follower{toGo === 1 ? '' : 's'} to unlock</span>
        <Icon name="down" size={14} />
      </button>
      {feeLine}
      {feeSheet}
      </>
    );
  }
  return (
    <section className="shopcoach shopcoach--locked shopcoach--prime" aria-label="Shop coach, free with followers">
      <div className="shopcoach__head">
        <span className="shopcoach__mark" aria-hidden="true"><Icon name="lock" size={16} /></span>
        <div className="shopcoach__headtext">
          <h2 className="shopcoach__title">Shop coach <PrimeBadge /></h2>
          <p>Your business coach that keeps telling you what needs your attention and what you should do to grow your business.</p>
        </div>
        <button type="button" className="iconbtn shopcoach__fold" aria-label="Fold the coach" title="Fold" onClick={() => onFold(true)}>
          <Icon name="up" size={14} />
        </button>
      </div>
      {feeLine}
      {feeSheet}

      <div className="primetrack">
        <div className="primetrack__now">
          <b>{prime.followers}</b>
          <span>follower{prime.followers === 1 ? '' : 's'}</span>
          <em>{toGo} more unlock{toGo === 1 ? 's' : ''} {next >= PRIME_FOREVER ? 'the coach forever' : `${PRIME_DAYS} free days of the coach`}</em>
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
          Every <b>{PRIME_STEP} followers</b> unlocks the coach for <b>{PRIME_DAYS} days</b>. Reach <b>{PRIME_FOREVER}</b> and it unlocks forever. Each step is a shop quest too.
        </p>
      </div>

      <ul className="shopcoach__perks">
        <li><Icon name="check" size={14} /> One place for everything that needs your attention</li>
        <li><Icon name="check" size={14} /> Your next best step and a weekly plan to grow</li>
        <li><Icon name="check" size={14} /> Ask Figgy, the AI chat <ProBadge title="Ask Figgy is part of Pro" /></li>
      </ul>
      <div className="primetrack__acts">
        <button type="button" className="btn shopcoach__unlock" onClick={grow}>
          <Icon name="users" size={14} /> Grow followers
        </button>
      </div>
      {sheet}
    </section>
  );
}

const reducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/** One line of the card's summary: what it is, where it stands, a tap into the panel. */
export function GlanceRow({ icon, tone, label, value, onOpen, action }: {
  icon: IconName; tone: string; label: string; value: string; onOpen: () => void;
  /** A way to do it right here, beside the row: the next step's own button. */
  action?: ReactNode;
}) {
  return (
    <li className={`coachglance__item coachglance__item--${tone}`}>
      <button type="button" className="coachglance__row" onClick={onOpen} aria-label={`${label}: ${value}`}>
        <span className="coachglance__icon" aria-hidden="true"><Icon name={icon} size={12} /></span>
        <small>{label}</small>
        <b>{value}</b>
        {!action && <Icon name="right" size={12} />}
      </button>
      {action}
    </li>
  );
}

/**
 * Shop health in colour: the number counts up and the marker slides along a
 * red-to-green scale as the panel opens - the one moment of motion here.
 */
export function HealthScore({ health, tone, noun = 'shop' }: {
  health: number; tone: 'good' | 'fair' | 'low';
  /** What is being scored: "shop", "store", "studio". */
  noun?: string;
}) {
  const still = reducedMotion();
  const [shown, setShown] = useState(still ? health : 0);
  useEffect(() => {
    if (still) { setShown(health); return; }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 650);
      // Ease out: quick at first, settling on the number.
      setShown(Math.round(health * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [health, still]);
  const label = tone === 'good' ? 'Strong' : tone === 'fair' ? 'Getting there' : 'Needs work';
  // Says what the score means - not the urgent-or-not headline, which can read
  // "all good" beside a low score.
  const meaning = tone === 'good'
    ? `Your ${noun} is in great shape. Keep following the plan.`
    : tone === 'fair'
      ? 'A good start. The tips below will raise your score.'
      : 'Some basics are missing. Do the tips below to raise your score.';
  return (
    <div className={`shopcoach__health shopcoach__health--${tone}`}>
      <div className="shopcoach__score">
        <span className="shopcoach__ring"><b className={`shopcoach__num shopcoach__num--${tone}`}>{shown}</b></span>
        <span>{noun} health</span>
      </div>
      <div className="shopcoach__healthtext">
        <span className={`shopcoach__tone shopcoach__tone--${tone}`}>{label}</span>
        <div className="shopcoach__scale" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={health} aria-label={`${noun} health`}>
          <i style={{ left: `${shown}%` }} />
        </div>
        <p>{meaning}</p>
      </div>
    </div>
  );
}
