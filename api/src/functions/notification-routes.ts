import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { WHATSAPP_UPDATES_CONSENT, type Notification, type NotificationPrefs } from '../../../shared/models.js';
import {
  currentNoticeBody, noticeIdentity, type NoticeContext, categoryOf, isCategory, NOTIFICATION_CATEGORIES, type NotificationCategory,
} from '../../../shared/notifications.js';
import { getAuthService } from '../auth/index.js';
import { catchUpUnpaidHolds } from '../behaviour-watch.js';
import { getRepository } from '../data/index.js';
import { badgeIdOf, badgePagePath } from '../play.js';
import { BADGE_META, SALE_MILESTONES } from '../../../shared/play.js';
import { isVisibleNotice, sendHeldPushesSoon } from '../push.js';
import { whatsappUpdatesAllowed, whatsappUpdatesEnabled } from '../whatsapp-updates.js';
import { error, handler, json } from './http.js';

/**
 * What happened while you were not looking.
 *
 * Deliberately thin. Every row carries the route that answers it, so the only
 * thing a reader has to do is tap it — a notification that says something
 * happened and then makes you go and find it is an interruption rather than a
 * message.
 */

/** A page of the list. The bell shows this many, then "Show older". */
const PAGE = 20;
const PAGE_MAX = 50;
/** Rows read per pass while filling a page of one category. */
const SCAN_BATCH = 50;
const SCAN_PASSES = 4;
/** The unread count looks this far back: past it the badge says 99+ anyway. */
const UNREAD_WINDOW = 100;

/**
 * The newest row of each group, the rest dropped - counting the unread ones
 * it stands for.
 *
 * New events fold into one row per thing (see notify.ts), but rows written
 * before that rule - or past how far back it looks - can leave a conversation
 * on several lines, and so does a notice held while its step can be undone,
 * which is written as its own row because it cannot fold into a row the buyer
 * may not see yet. Newest first in, so the one kept is the latest; while it is
 * unread its count takes in the unread rows under it, so three steps sent one
 * after another read "3 updates", not one update and two lost.
 */
function oneEach(rows: readonly Notification[]): Notification[] {
  const kept = new Map<string, Notification>();
  const out: Notification[] = [];
  for (const row of rows) {
    if (!row.group) {
      out.push(row);
      continue;
    }
    const top = kept.get(row.group);
    if (!top) {
      const copy = { ...row };
      kept.set(row.group, copy);
      out.push(copy);
    } else if (top.readAt === null && row.readAt === null) {
      top.count = (top.count ?? 1) + (row.count ?? 1);
    }
  }
  return out;
}

/** "New badge: 🛍️ First sale" sent when sales badges still lived in the wallet. */
function isOldSaleBadgeNews(row: Notification): boolean {
  if ((row.kind !== 'prize_won' && row.kind !== 'shop_badge') || row.link !== '/wallet' || !row.title.startsWith('New badge:')) return false;
  return SALE_MILESTONES.some((step) => row.title.endsWith(BADGE_META[step.kind].label)) || /\b100 sales$/.test(row.title);
}

/** A shop's sales badge, told before it had a kind of its own: shop news, filed with orders. */
function isSaleBadgeNews(row: Notification): boolean {
  if (row.kind !== 'prize_won' || !row.title.startsWith('New badge:')) return false;
  return SALE_MILESTONES.some((step) => row.title.endsWith(BADGE_META[step.kind].label)) || /\b100 sales$/.test(row.title);
}

/** Where a stored notice is filed, old sale-badge news included. */
function rowCategory(row: Notification) {
  return isSaleBadgeNews(row) ? 'orders' as const : categoryOf(row.kind);
}

function wire(row: Notification, ctx: NoticeContext) {
  return {
    id: row.id,
    kind: row.kind,
    category: rowCategory(row),
    title: row.title,
    body: currentNoticeBody(row.body),
    link: row.link,
    /** Which of the person's identities it is for - profile, shop, forwarder or artist - for the mark beside its time. */
    identity: noticeIdentity(row, ctx),
    read: row.readAt !== null,
    count: row.count ?? 1,
    /** What it is about, when it stands for a run of events: one row per group. */
    group: row.group ?? null,
    createdAt: row.notBefore ?? row.createdAt,
  };
}

/**
 * What a full read saw, for the next poll to compare against: how many
 * notices there were, the second the read was made (less a margin, so a
 * write landing in the same second, or on a clock a moment behind, still
 * reads as news), and when the next held notice comes into view, since that
 * one appears without anything being written.
 */
interface BellVersion {
  count: number;
  readAt: number;
  heldUntil: number;
}

/** Seconds a write may predate the read that missed it and still be caught. */
const VERSION_MARGIN_S = 5;

function versionOf(value: BellVersion): string {
  return `v1.${value.count}.${value.readAt}.${value.heldUntil}`;
}

function parseVersion(raw: string | null): BellVersion | null {
  const match = raw?.match(/^v1\.(\d+)\.(\d+)\.(\d+)$/);
  return match ? { count: Number(match[1]), readAt: Number(match[2]), heldUntil: Number(match[3]) } : null;
}

/** Whether anything the bell shows can have changed since `seen`. */
function changedSince(seen: BellVersion, stamp: { count: number; lastWriteAt: number }, now: number): boolean {
  return stamp.count !== seen.count
    || stamp.lastWriteAt >= seen.readAt
    || (seen.heldUntil > 0 && now >= seen.heldUntil * 1000);
}

/**
 * GET /api/notifications?before=&category=&limit=&since= - yours, newest first.
 *
 * Paged: `nextBefore` is where the next page starts, null at the end. Each
 * page also carries the unread counts, overall and by category, so the badge
 * and the filter chips stay right however far down somebody has scrolled.
 *
 * Each first page carries a `version`. Sent back as `since`, it is answered
 * `{ unchanged: true }` from one small read when nothing has been written
 * since - which is what most polls find - instead of filling a page again.
 */
/**
 * What a page of notices needs to say whose each one is: the person's handles,
 * and for each order or dispute it links to, whether they sold or bought.
 */
async function noticeContext(repository: Awaited<ReturnType<typeof getRepository>>, userId: string, page: Notification[]): Promise<NoticeContext> {
  const idAfter = (prefix: string) => [...new Set(page
    .map((row) => row.link.split('?')[0]!)
    .filter((path) => path.startsWith(prefix))
    .map((path) => { try { return decodeURIComponent(path.slice(prefix.length).split('/')[0]!); } catch { return ''; } })
    .filter(Boolean))];
  const sideIn = (order: { buyerId: string; sellerId: string } | null) =>
    order?.sellerId === userId ? 'seller' as const : order?.buyerId === userId ? 'buyer' as const : null;
  const [person, orders, disputes] = await Promise.all([
    repository.getUserById(userId).catch(() => null),
    Promise.all(idAfter('/order/').map(async (id) => [id, await repository.getOrder(id).catch(() => null)] as const)),
    Promise.all(idAfter('/dispute/').map(async (id) => {
      const dispute = await repository.getDisputeById(id).catch(() => null);
      return [id, dispute ? await repository.getOrder(dispute.orderId).catch(() => null) : null] as const;
    })),
  ]);
  const sides = (rows: readonly (readonly [string, { buyerId: string; sellerId: string } | null])[]) =>
    new Map(rows.flatMap(([id, order]) => { const s = sideIn(order); return s ? [[id, s] as const] : []; }));
  return {
    userId,
    personHandle: person?.username ?? null,
    shopHandle: person?.sellerProfile?.username ?? null,
    orderSide: sides(orders),
    disputeSide: sides(disputes),
  };
}

async function list(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const beforeRaw = request.query.get('before');
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? beforeRaw : undefined;
  const categoryRaw = request.query.get('category');
  const category = isCategory(categoryRaw) ? categoryRaw : null;
  const limit = Math.min(PAGE_MAX, Math.max(1, Number(request.query.get('limit')) || PAGE));

  /* Withdrawn ones never show; held ones show once the step they report can
     no longer be undone. */
  const now = Date.now();
  // Every open copy of the site asks this once a minute, which makes it the
  // clock for held pushes on a host without timers (see push.ts).
  await sendHeldPushesSoon(repository, now);
  // Before anything is read, so a warning taken back is on this very page.
  await catchUpUnpaidHolds(repository, user.id, now);

  // Taken before the rows are read, so a write in between shows as news next time.
  const readAt = Math.floor(now / 1000) - VERSION_MARGIN_S;
  // A stamp that cannot be read only costs this poll its shortcut.
  const stamp = before ? null : await repository.notificationStamp(user.id).catch(() => null);
  const seen = parseVersion(request.query.get('since'));
  if (stamp && seen && !changedSince(seen, stamp, now)) {
    return json(200, { unchanged: true, version: versionOf(seen) });
  }

  const latest = await repository.listNotifications(user.id, UNREAD_WINDOW);
  // The next held notice to come into view, which needs no write to appear.
  const heldUntil = latest.reduce((soonest, row) => {
    const at = row.notBefore ? Date.parse(row.notBefore) : NaN;
    return at > now && (soonest === 0 || at < soonest) ? at : soonest;
  }, 0);
  // Counted as the bell shows them: a group is unread when its line is.
  const unreadRows = oneEach(latest.filter((row) => isVisibleNotice(row, now))).filter((row) => row.readAt === null);
  const unreadByCategory: Partial<Record<NotificationCategory, number>> = {};
  for (const row of unreadRows) {
    const key = rowCategory(row);
    unreadByCategory[key] = (unreadByCategory[key] ?? 0) + 1;
  }

  /* Fill one page, reading in batches until it is full or the rows run out.
     The cursor is the stored time of the last row looked at, so the next page
     carries on from exactly there, whatever this one skipped. */
  const page: Notification[] = [];
  const groups = new Map<string, Notification>();
  let cursor = before;
  let more = false;
  let resume: string | null = null;
  for (let pass = 0; pass < SCAN_PASSES; pass += 1) {
    const batch = await repository.listNotifications(user.id, SCAN_BATCH, cursor);
    for (const row of batch) {
      const shown = isVisibleNotice(row, now) && (!category || rowCategory(row) === category);
      const top = shown && row.group ? groups.get(row.group) : undefined;
      if (top) {
        // Under its group's line: an unread one adds to the line's count (see oneEach).
        if (top.readAt === null && row.readAt === null) top.count = (top.count ?? 1) + (row.count ?? 1);
      } else if (shown) {
        // One more than fits: there is a next page, starting with this row.
        if (page.length === limit) {
          more = true;
          break;
        }
        const copy = { ...row };
        page.push(copy);
        if (row.group) groups.set(row.group, copy);
      }
      resume = row.createdAt;
    }
    if (more || batch.length < SCAN_BATCH) break;
    cursor = batch[batch.length - 1]!.createdAt;
    // Read as much as one request should; whatever is further down is still there.
    if (pass === SCAN_PASSES - 1) more = true;
  }
  const nextBefore = more ? resume : null;

  // A sales badge's news from before it moved to the shop's page pointed at the
  // wallet; it opens the shop's page with the badge up close, like news since.
  if (page.some(isOldSaleBadgeNews)) {
    const shopHandle = (await repository.getUserById(user.id))?.sellerProfile?.username;
    const to = badgePagePath(shopHandle, badgeIdOf('first_sale'));
    if (to) for (const row of page) if (isOldSaleBadgeNews(row)) row.link = to;
  }

  const ctx = await noticeContext(repository, user.id, page);
  return json(200, {
    notifications: page
      .map((row) => wire(row, ctx))
      // Sorted by when they became visible, so a held notice lands at the top
      // when it appears rather than three minutes down.
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    unread: unreadRows.length,
    unreadByCategory,
    nextBefore,
    ...(stamp ? { version: versionOf({ count: stamp.count, readAt, heldUntil: Math.ceil(heldUntil / 1000) }) } : {}),
  });
}

/**
 * POST /api/notifications/read - mark them read.
 *
 * One by `id`, several by `ids`, one `category`, or all of them. Opening the
 * list is not the same as having read what is in it, so this is called when
 * something is acted on or dismissed rather than the moment the panel appears.
 */
async function markRead(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  let body: { id?: unknown; ids?: unknown; category?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const ids = typeof body.id === 'string'
    ? [body.id]
    : Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string').slice(0, 100) : null;
  const category = isCategory(body.category) ? body.category : null;

  // Only what the reader could have seen: a held notice is not read yet.
  const rows = (await repository.listNotifications(user.id, UNREAD_WINDOW))
    .filter((row) => isVisibleNotice(row));
  const named = rows.filter((row) =>
    (!ids || ids.includes(row.id)) && (!category || rowCategory(row) === category));
  if (typeof body.id === 'string' && named.length === 0) return error(404, 'not_found', 'No such notification.');
  // A row is its whole group: reading the line for a conversation reads any
  // older line for it too, or that one would surface the moment this one did.
  const groups = new Set(named.flatMap((row) => (row.group ? [row.group] : [])));
  const target = rows.filter((row) => named.includes(row) || (row.group !== undefined && groups.has(row.group)));

  const now = new Date().toISOString();
  await Promise.all(
    target
      .filter((row) => row.readAt === null)
      .map((row) => repository.saveNotification({ ...row, readAt: now, updatedAt: now })),
  );

  return json(200, { read: target.length });
}

function prefsOf(prefs: NotificationPrefs | undefined): NotificationPrefs {
  return {
    pushOff: prefs?.pushOff ?? [], quietHours: prefs?.quietHours ?? false, timeZone: prefs?.timeZone ?? null,
    shopMessagesOff: prefs?.shopMessagesOff ?? false,
    whatsappUpdatesOff: !whatsappUpdatesAllowed(prefs),
    whatsappUpdatesConsent: whatsappUpdatesAllowed(prefs) ? prefs!.whatsappUpdatesConsent! : null,
  };
}

function validTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

/** GET /api/notifications/settings - what reaches your phone. */
async function settings(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  // Whether WhatsApp sending is set up here at all: off, the app shows no switch for it.
  return json(200, { prefs: prefsOf(me.notificationPrefs), whatsappUpdates: whatsappUpdatesEnabled() });
}

/**
 * POST /api/notifications/settings - choose what reaches your phone.
 *
 * `{ pushOff?: category[], quietHours?: boolean, timeZone?: string }`. What
 * is left out stays as it was. The bell gets everything either way: this is
 * only about the lock screen.
 *
 * Turning WhatsApp updates on (`whatsappUpdatesOff: false`) also needs
 * `whatsappConsent: true`, sent only by the switch that shows the words of
 * WHATSAPP_UPDATES_CONSENT; the time and those words are stored as the record
 * of the yes. Turning them off drops it.
 */
async function saveSettings(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  let body: { pushOff?: unknown; quietHours?: unknown; timeZone?: unknown; shopMessagesOff?: unknown; whatsappUpdatesOff?: unknown; whatsappConsent?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (body.pushOff !== undefined && (!Array.isArray(body.pushOff) || !body.pushOff.every(isCategory))) {
    return error(400, 'invalid_settings', 'Name categories to keep off the phone.');
  }
  if (body.quietHours !== undefined && typeof body.quietHours !== 'boolean') {
    return error(400, 'invalid_settings', 'Quiet hours is on or off.');
  }
  if (body.shopMessagesOff !== undefined && typeof body.shopMessagesOff !== 'boolean') {
    return error(400, 'invalid_settings', 'Shop messages are on or off.');
  }
  if (body.whatsappUpdatesOff !== undefined && typeof body.whatsappUpdatesOff !== 'boolean') {
    return error(400, 'invalid_settings', 'WhatsApp updates are on or off.');
  }
  if (body.whatsappUpdatesOff === false && !whatsappUpdatesEnabled()) {
    return error(400, 'whatsapp_updates_unavailable', 'WhatsApp updates are not available yet.');
  }
  if (body.whatsappUpdatesOff === false && body.whatsappConsent !== true) {
    return error(400, 'consent_required', 'Agree to get shipment updates on WhatsApp to turn them on.');
  }

  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  const current = prefsOf(me.notificationPrefs);
  const next: NotificationPrefs = {
    pushOff: body.pushOff !== undefined
      ? NOTIFICATION_CATEGORIES.filter((key) => (body.pushOff as NotificationCategory[]).includes(key))
      : current.pushOff,
    quietHours: typeof body.quietHours === 'boolean' ? body.quietHours : current.quietHours,
    timeZone: validTimeZone(body.timeZone) ?? current.timeZone,
    shopMessagesOff: typeof body.shopMessagesOff === 'boolean' ? body.shopMessagesOff : current.shopMessagesOff,
    whatsappUpdatesOff: typeof body.whatsappUpdatesOff === 'boolean' ? body.whatsappUpdatesOff : current.whatsappUpdatesOff,
    whatsappUpdatesConsent: body.whatsappUpdatesOff === false
      // Already on: keep the original record rather than a fresh time.
      ? current.whatsappUpdatesConsent ?? { at: new Date().toISOString(), wording: WHATSAPP_UPDATES_CONSENT }
      : body.whatsappUpdatesOff === true ? null : current.whatsappUpdatesConsent,
  };
  await repository.updateUser({ ...me, notificationPrefs: next, updatedAt: new Date().toISOString() });
  return json(200, { prefs: next });
}

export const notificationsRoute = handler(list);
export const notificationsReadRoute = handler(markRead);
export const notificationSettingsRoute = handler(settings);
export const notificationSettingsSaveRoute = handler(saveSettings);

const anon = { authLevel: 'anonymous' } as const;

app.http('notifications', { ...anon, methods: ['GET'], route: 'notifications', handler: notificationsRoute });
app.http('notifications-read', { ...anon, methods: ['POST'], route: 'notifications/read', handler: notificationsReadRoute });
app.http('notifications-settings', { ...anon, methods: ['GET'], route: 'notifications/settings', handler: notificationSettingsRoute });
app.http('notifications-settings-save', { ...anon, methods: ['POST'], route: 'notifications/settings/save', handler: notificationSettingsSaveRoute });
