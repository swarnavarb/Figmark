import { clip } from '../../../shared/clip.js';
import { shopStatusOf } from '../../../shared/shop-status.js';
import { isProActive } from '../../../shared/billing.js';
import { createHash, randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { checkUsername, threadIdFor, USERNAME_PROBLEMS } from '../../../shared/handles.js';
import {
  between, involves, keepAddress, keptVoice, nameOf, personVoice, savingRename, serviceVoice, shopVoice, shownMessage, shownVoice, voiceNamed,
} from '../voices.js';
import type { StickerView } from '../../../shared/quest.js';
import type { Listing, Message, MessageDeal, MessageItem, MessageLink, MessageParty, User } from '../../../shared/models.js';
import { dealLength, dealLengthText, type DealState } from '../../../shared/deals.js';
import { rupees } from '../../../shared/money.js';
import { isExpired, isMultiple, isOffSale } from '../../../shared/payments.js';
import { awaitingPaymentCheck, reviewRevealed } from '../../../shared/orders.js';
import { isBanned } from '../../../shared/shop-bans.js';
import {
  buyerTag, mergedRating, personFollowId, reviewSide, storeLevel, storeStickers, storeTag,
} from '../../../shared/storefront.js';
import { moderation } from '../moderation.js';
import { accessFor, can } from '../../../shared/stores.js';
import { hasRight, isLive, parseStoreChatHandle, STORE_KINDS, storeOf, type StoreKind } from '../../../shared/service-stores.js';
import { isReaction, REACTION_META, type ReactionKind } from '../../../shared/social.js';
import { actorName, gistOf, toWhom, whose } from '../../../shared/notifications.js';
import { notify, readGroup, storeCrew } from './notify.js';
import { AuthError, getAuthService } from '../auth/index.js';
import { tooFast } from '../rate-limit.js';
import { getRepository } from '../data/index.js';
import { StaleWriteError } from '../data/concurrency.js';
import { error, handler, json } from './http.js';
import { SALE_MILESTONES, badgeDetail, topSaleBadge, type Badge, type BadgeKind } from '../../../shared/play.js';
import { affiliateUnitMinor } from '../../../shared/affiliate.js';
import { sellerTierOf, verifiedChecks } from '../../../shared/verification.js';
import { storeFactsFrom } from '../store-facts.js';
import { realFollowerCount } from '../follower-count.js';
import { getPhotoStore } from '../storage/index.js';
import { readPhotoRequest } from './template-routes.js';
import { cleanIdentity, earnedTags } from '../../../shared/shop-tags.js';

/**
 * The handle namespace, and the messages addressed through it.
 *
 * The unit is a handle, not an account, because a storefront is a voice of its
 * own: an owner writing as their shop is saying something different from the
 * same person writing as themselves, and whoever reads it needs to be able to
 * tell. So a thread is between two handles, and the account behind each is
 * recorded alongside rather than instead.
 *
 * People and shops draw from one namespace, so resolving a handle and claiming
 * a personal one live here too - the shop's own is claimed alongside the rest
 * of the storefront, which is where its owner goes to change it.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Every handle this account may speak as: their own, plus stores they run. */
async function handlesFor(userId: string, repository: Repo): Promise<MessageParty[]> {
  const me = await repository.getUserById(userId);
  if (!me) return [];

  const parties: MessageParty[] = [];
  const self = personVoice(me);
  if (self) parties.push(self);

  // Speaking as a store needs the `posts` right, which is the same permission
  // that lets someone put words in the shop's mouth publicly.
  const own = shopVoice(me);
  if (own) parties.push(own);
  // Only the shops that name this account as a manager can lend it their voice.
  for (const owner of await repository.listStoresManagedBy(userId)) {
    if (owner.id === userId) continue;
    const access = accessFor(owner, userId);
    if (!access?.permissions.includes('posts')) continue;
    const shop = shopVoice(owner);
    if (shop) parties.push(shop);
  }
  // Forwarders and studios answer as themselves too: whoever works the jobs
  // reads and replies to the store's chats, whether they own it or not.
  for (const owner of await repository.listServiceStoreOwners()) {
    for (const kind of STORE_KINDS) {
      if (storeOf(owner, kind) && hasRight(owner, kind, userId, 'work')) parties.push(serviceParty(owner, kind)!);
    }
  }
  return parties;
}

/**
 * Which of your voices a conversation with someone is already on.
 *
 * Only used when the caller did not name one: a link to `/messages/arjun`
 * should land in the conversation that exists rather than opening a second,
 * empty one under a different handle. Falls back to your own name, which is
 * who a first message is from unless you say otherwise.
 */
async function defaultVoice(
  mine: MessageParty[],
  them: string,
  repository: Repo,
): Promise<MessageParty> {
  const byHandle = new Map(mine.map((party) => [party.handle, party]));
  // Each voice's own conversation with them, however long ago it was.
  const messages = (await Promise.all(mine.map((party) => repository.listMessages(threadIdFor(party.handle, them), 1)))).flat();

  let latest: { at: string; us: MessageParty } | null = null;
  for (const message of messages) {
    const usIsSender = byHandle.has(message.from.handle);
    const other = usIsSender ? message.to.handle : message.from.handle;
    if (other !== them) continue;
    const us = usIsSender ? byHandle.get(message.from.handle)! : byHandle.get(message.to.handle)!;
    if (!latest || message.createdAt > latest.at) latest = { at: message.createdAt, us };
  }

  return latest?.us ?? mine.find((party) => !party.isStore) ?? mine[0]!;
}

/**
 * Whether a conversation would be one account talking to itself.
 *
 * An owner's own name and their shop's are two handles but one person: a
 * message between them lands unread in the same inbox that sent it, and is
 * a conversation with nobody. So is a manager speaking as a shop to the
 * shop's own owner, or to themselves.
 */
function isSelf(callerId: string, us: MessageParty, them: MessageParty): boolean {
  return them.userId === callerId || them.userId === us.userId;
}

/** A forwarder's or studio's own voice in chat, or null if it has no store of that kind. */
export function serviceParty(owner: User, kind: StoreKind): MessageParty | null {
  return serviceVoice(owner, kind);
}

/** The party a username resolves to, or null when nobody holds it. */
async function partyFor(username: string, repository: Repo): Promise<MessageParty | null> {
  const service = parseStoreChatHandle(username);
  if (service) {
    const owner = await repository.findStoreBySlug(service.kind, service.slug);
    const store = owner ? storeOf(owner, service.kind) : null;
    // A store still being reviewed, or closed, takes no chats from strangers.
    if (!owner || !store || owner.suspended || !isLive(store)) return null;
    return serviceParty(owner, service.kind);
  }
  const found = await repository.getByHandle(username);
  if (!found) return null;
  if (found.service) {
    // A forwarder's or studio's own username: the store, answered by its crew.
    const store = storeOf(found.user, found.service);
    if (!store || found.user.suspended || !isLive(store)) return null;
    return serviceParty(found.user, found.service);
  }
  const { user, isStore } = found;
  const voice = isStore ? shopVoice(user) : personVoice(user);
  return {
    ...(voice ?? { handle: username.trim().toLowerCase(), userId: user.id, isStore, displayName: user.displayName }),
    level: isStore ? storeTag(user.sellerProfile?.levelCache) : buyerTag(user.quest?.levelCache),
  };
}

/**
 * Every message on these handles, newest first, read a page at a time: a busy
 * week must not push an older conversation out of the inbox. Capped far above
 * any real inbox, so one account cannot make this read without end.
 */
async function everyMessage(repository: Repo, handles: string[]): Promise<Message[]> {
  const page = 500;
  const found = new Map<string, Message>();
  let before: string | undefined;
  for (let turn = 0; turn < 20; turn += 1) {
    const rows = await repository.listMessagesForHandles(handles, page, before);
    for (const row of rows) found.set(row.id, row);
    if (rows.length < page) break;
    before = rows.at(-1)!.createdAt;
  }
  return [...found.values()];
}

/**
 * GET /api/messages - the inbox.
 *
 * One row per thread, newest first, across every handle this account speaks as -
 * so an owner sees their own conversations and their shop's in one list, each
 * labelled with which of their voices it belongs to.
 */
async function inbox(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const mine = await handlesFor(user.id, repository);
  const byHandle = new Map(mine.map((party) => [party.handle, party]));
  const [found, me] = await Promise.all([
    everyMessage(repository, [...byHandle.keys()]),
    repository.getUserById(user.id),
  ]);
  // What was said to or by an earlier owner of one of these names is theirs, not ours.
  const messages = found.filter((message) => involves(message, mine));
  const isOurs = (end: MessageParty) => byHandle.get(end.handle)?.userId === end.userId;
  const blocked = new Set(me?.messageBlocks ?? []);
  const muted = new Set(me?.mutedThreads ?? []);

  // Newest message per thread wins the row; the rest are history.
  const threads = new Map<string, { message: Message; unread: number }>();
  for (const message of messages) {
    // A name that went from one person to another is two conversations.
    const key = `${message.threadId} ${(isOurs(message.from) ? message.to : message.from).userId}`;
    const existing = threads.get(key);
    const unread = !message.readAt && isOurs(message.to) ? 1 : 0;
    if (!existing) {
      threads.set(key, { message, unread });
    } else {
      existing.unread += unread;
      if (message.createdAt > existing.message.createdAt) existing.message = message;
    }
  }

  const rows = [...threads.values()].map(({ message, unread }) => {
    // "Us" is whichever end of this thread is one of ours.
    const usIsSender = isOurs(message.from);
    const ours = usIsSender ? message.from : message.to;
    const isMuted = muted.has(message.threadId);
    return {
      threadId: message.threadId,
      us: shownVoice({ ...ours, username: byHandle.get(ours.handle)?.username }),
      them: usIsSender ? message.to : message.from,
      lastMessage: message.body,
      lastAt: message.createdAt,
      lastFromUs: usIsSender,
      // A muted conversation is kept, not counted.
      unread: isMuted ? 0 : unread,
      muted: isMuted,
    };
  }).filter((row) => !blocked.has(row.them.userId));

  rows.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  // The names are snapshots; their levels are read fresh, in one batch.
  const people = new Map((await repository.listUsersByIds([...new Set(rows.map((row) => row.them.userId))]))
    .map((person: User) => [person.id, person]));
  for (const row of rows) {
    const person = people.get(row.them.userId);
    if (person) {
      const now = row.them.service ? serviceVoice(person, row.them.service.kind) : row.them.isStore ? shopVoice(person) : personVoice(person);
      row.them = {
        ...row.them,
        // Under the username they have now, when the chat is kept under an earlier one.
        ...(now?.handle === row.them.handle ? { handle: nameOf(now) } : {}),
        level: row.them.service ? undefined : row.them.isStore ? storeTag(person.sellerProfile?.levelCache) : buyerTag(person.quest?.levelCache),
      };
    }
  }
  return json(200, { handles: mine.map(shownVoice), threads: rows });
}

/**
 * GET /api/messages/{handle}?as=<handle> - one conversation.
 *
 * `as` names which of the caller's voices this thread belongs to, because the
 * same two people have a different conversation when a shop is one end of it.
 */
async function thread(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const other = request.params.handle;
  if (!other) return error(400, 'invalid_handle', 'Name who the conversation is with.');

  const mine = await handlesFor(user.id, repository);
  if (mine.length === 0) return error(409, 'no_handle', 'Pick a username before messaging.');

  const them = await partyFor(other, repository);
  if (!them) return error(404, 'not_found', `Nobody holds @${other}.`);

  const asHandle = request.query.get('as')?.toLowerCase();
  const us = asHandle
    ? voiceNamed(mine, asHandle)
    : await defaultVoice(mine, them.handle, repository);
  if (!us) return error(403, 'forbidden', 'That is not one of your handles.');
  if (them.handle === us.handle || isSelf(user.id, us, them)) return error(400, 'invalid_handle', 'You cannot message yourself.');

  const threadId = threadIdFor(us.handle, them.handle);
  // `before` pages back through a long conversation; `since` is the refresh
  // while it is open, and only carries what is new.
  const before = request.query.get('before') || undefined;
  const since = request.query.get('since') || null;
  const read = await repository.listMessages(threadId, THREAD_PAGE, before);
  const page = read.filter((message) => between(message, us, them));
  // Inclusive, as `before` is: the app drops what it already has.
  const messages = since ? page.filter((message) => message.createdAt >= since) : page;
  // Where the reader left off, worked out before reading it marks it read:
  // the app draws "new messages" above this one and opens the chat there.
  const firstUnread = !before && !since
    ? page.find((message) => message.to.handle === us.handle && !message.readAt) ?? null
    : null;
  const unread = firstUnread ? page.filter((message) => message.to.handle === us.handle && !message.readAt).length : 0;
  const firstUnreadId = firstUnread?.id ?? null;
  // Writing read receipts is a write per message; only when there is one to write.
  if (!before && page.some((message) => message.to.handle === us.handle && !message.readAt)) {
    await repository.markThreadRead(threadId, us.handle);
  }
  // Reading the conversation is reading the news of it.
  if (!before && !since) await readGroup(repository, user.id, messageGroup(threadId));
  const me = await repository.getUserById(user.id);
  // A shop's ban on messaging, either way round: the thread shows it instead of a box nobody can send from.
  const shut = isBanned(me, them.userId, 'message') ? 'you_banned'
    : isBanned(await repository.getUserById(them.userId), user.id, 'message') ? 'banned_you' : null;

  // Every voice the caller has, so the thread can offer a switch rather than
  // making them go back to the inbox to change who is speaking.
  return json(200, {
    us: shownVoice(us), them: shownVoice(them), handles: mine.map(shownVoice), threadId,
    // Under the names the two go by now, not the ones they had when they wrote.
    messages: (await withLiveItems(messages, repository)).map((message) => shownMessage(message, [us, them])),
    /** Whether there is more to page back to. */
    more: !since && read.length === THREAD_PAGE,
    /** The oldest message to you that you had not read, and how many there were. */
    firstUnreadId,
    unread,
    blocked: (me?.messageBlocks ?? []).includes(them.userId),
    shut,
    muted: (me?.mutedThreads ?? []).includes(threadId),
  });
}

/** Where an item stands now, as a deal or an item talked about sees it. */
function stateOf(listing: Listing | null): DealState {
  if (!listing || listing.status === 'archived' || listing.status === 'draft') return 'gone';
  if (isExpired(listing)) return 'expired';
  if (listing.status === 'sold_out' || (!isMultiple(listing) && listing.quantityAvailable === 0)) return 'bought';
  return 'live';
}

/**
 * The deals and items in a page of messages, with where each stands now.
 *
 * The message keeps the snapshot it was sent with - what was offered is what
 * was offered - but whether it can still be bought, and until when, is read
 * from the item, so a card never offers something that has gone.
 */
async function withLiveItems(messages: Message[], repository: Repo): Promise<Message[]> {
  messages = await withLiveAddressChanges(messages, repository);
  const ids = new Set<string>();
  for (const message of messages) {
    if (message.deal?.kind === 'offer' && message.deal.listingId) ids.add(message.deal.listingId);
    if (message.item) ids.add(message.item.listingId);
  }
  if (ids.size === 0) return messages;
  const found = new Map<string, Listing | null>(
    await Promise.all([...ids].map(async (id) => [id, await repository.getListing(id)] as const)),
  );
  return messages.map((message) => {
    let next = message;
    if (message.deal?.kind === 'offer' && message.deal.listingId) {
      const listing = found.get(message.deal.listingId) ?? null;
      next = { ...next, deal: { ...message.deal, state: stateOf(listing), expiresAt: listing?.expiresAt ?? message.deal.expiresAt ?? null } };
    }
    if (message.item) {
      const listing = found.get(message.item.listingId) ?? null;
      const state = stateOf(listing);
      next = {
        ...next,
        item: {
          ...message.item, state,
          ...(listing && listing.priceMinor !== message.item.priceMinor ? { nowMinor: listing.priceMinor } : {}),
        },
      };
    }
    return next;
  });
}

/**
 * A buyer's request to send an order elsewhere, with where it stands now: the
 * shop's Yes and No show only while it is still the order's open request.
 */
async function withLiveAddressChanges(messages: Message[], repository: Repo): Promise<Message[]> {
  const ids = new Set(messages.flatMap((message) => (message.addressChange ? [message.addressChange.orderId] : [])));
  if (ids.size === 0) return messages;
  const orders = new Map(await Promise.all([...ids].map(async (id) => [id, await repository.getOrder(id)] as const)));
  return messages.map((message) => {
    if (!message.addressChange) return message;
    const request = orders.get(message.addressChange.orderId)?.addressChange ?? null;
    // A later request replaces this one; this card then has nothing to decide.
    const current = request && request.messageId === message.id;
    return { ...message, addressChange: { ...message.addressChange, state: current ? request.status : 'gone' } };
  });
}

/** One message of the conversation between two voices, however far back it is, or null. */
async function messageIn(repository: Repo, us: MessageParty, them: MessageParty, id: unknown): Promise<Message | null> {
  if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) return null;
  const message = await repository.getMessage(threadIdFor(us.handle, them.handle), id);
  return message && between(message, us, them) ? message : null;
}

/** How many messages a conversation opens with, and each page back adds. */
const THREAD_PAGE = 60;

/**
 * Whether `from` may write to `to` at all: neither end has blocked the other.
 *
 * Checked by account, both ways round. Blocking somebody also stops you
 * writing to them - a conversation where only one side can speak is not one.
 */
async function blockedBetween(fromUserId: string, to: Pick<MessageParty, 'userId'>, repository: Repo): Promise<'you' | 'you_banned' | 'them' | null> {
  const [sender, recipient] = await Promise.all([repository.getUserById(fromUserId), repository.getUserById(to.userId)]);
  if ((sender?.messageBlocks ?? []).includes(to.userId)) return 'you';
  if ((recipient?.messageBlocks ?? []).includes(fromUserId)) return 'them';
  // A shop that keeps somebody out of messaging is a block by another name.
  if (isBanned(sender, to.userId, 'message')) return 'you_banned';
  if (isBanned(recipient, fromUserId, 'message')) return 'them';
  return null;
}

/**
 * The refusal when a voice may not reach the other end, or null when it may.
 *
 * Asked for the voice's account as well as whoever is typing: a shop somebody
 * blocked stays blocked whichever of its team writes.
 */
async function wallBetween(callerId: string, us: MessageParty, them: MessageParty, repository: Repo) {
  const own = await blockedBetween(callerId, them, repository);
  const wall = own ?? (us.userId !== callerId ? await blockedBetween(us.userId, them, repository) : null);
  if (!wall) return null;
  const name = nameOf(them);
  if (wall === 'you') {
    return error(403, 'blocked', own ? `You blocked @${name}. Unblock them to write.` : `${us.displayName} blocked @${name}. Its owner can unblock them.`);
  }
  if (wall === 'you_banned') return error(403, 'blocked', `Your shop keeps @${name} out of messaging. Lift it under Profile → Settings → Restricted from your shop to write.`);
  // Not saying who blocked whom: being told is its own message.
  return error(403, 'blocked', `@${name} is not taking messages from you.`);
}

/** Whether either of two accounts has shut the other out of messaging. */
export async function messagesBlocked(fromUserId: string, toUserId: string, repository: Repo): Promise<boolean> {
  return (await blockedBetween(fromUserId, { userId: toUserId }, repository)) !== null;
}

/**
 * POST /api/messages/{handle}/block - stop, or start again, taking messages from them.
 *
 * `{ block: true | false }`. By account, so their shop is blocked with them.
 */
async function block(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const them = request.params.handle ? await partyFor(request.params.handle, repository) : null;
  if (!them) return error(404, 'not_found', 'Nobody holds that handle.');
  if (them.userId === user.id) return error(400, 'invalid_handle', 'You cannot block yourself.');
  let body: { block?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (typeof body.block !== 'boolean') return error(400, 'invalid_body', 'Say block: true or false.');
  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  const blocks = new Set(me.messageBlocks ?? []);
  if (body.block) blocks.add(them.userId);
  else blocks.delete(them.userId);
  await repository.updateUser({ ...me, messageBlocks: [...blocks], updatedAt: new Date().toISOString() });
  return json(200, { blocked: body.block });
}

/** GET /api/me/blocked - everybody you blocked, to let back in from one place. */
async function blockedList(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const me = await repository.getUserById(user.id);
  const people = await repository.listUsersByIds(me?.messageBlocks ?? []);
  return json(200, {
    blocked: people.map((person) => ({
      id: person.id,
      name: person.displayName,
      handle: person.username ?? null,
      shop: person.sellerProfile ? { name: person.sellerProfile.storefrontName, handle: person.sellerProfile.username ?? null } : null,
    })),
  });
}

/** POST /api/me/blocked/{id}/unblock - let them write again, by account. */
async function unblock(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  const next = (me.messageBlocks ?? []).filter((id) => id !== request.params.id);
  await repository.updateUser({ ...me, messageBlocks: next, updatedAt: new Date().toISOString() });
  return json(200, { blocked: false });
}

/**
 * POST /api/messages/{handle}/mute?as=<handle> - keep the conversation, stop counting it.
 *
 * `{ mute: true | false }`. Per conversation, so muting a shop's thread with
 * somebody leaves your own one with them alone.
 */
async function mute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const them = request.params.handle ? await partyFor(request.params.handle, repository) : null;
  if (!them) return error(404, 'not_found', 'Nobody holds that handle.');
  let body: { mute?: unknown; as?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (typeof body.mute !== 'boolean') return error(400, 'invalid_body', 'Say mute: true or false.');
  const mine = await handlesFor(user.id, repository);
  const us = typeof body.as === 'string'
    ? voiceNamed(mine, body.as)
    : await defaultVoice(mine, them.handle, repository);
  if (!us) return error(403, 'forbidden', 'That is not one of your handles.');
  const threadId = threadIdFor(us.handle, them.handle);
  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  const muted = new Set(me.mutedThreads ?? []);
  if (body.mute) muted.add(threadId);
  else muted.delete(threadId);
  await repository.updateUser({ ...me, mutedThreads: [...muted], updatedAt: new Date().toISOString() });
  return json(200, { muted: body.mute });
}

/**
 * Who hears about a message to `party`: the person, or everybody who speaks
 * for the store - minus anybody who muted this conversation.
 */
async function listenersFor(party: MessageParty, threadId: string, repository: Repo, evenMuted = false): Promise<string[]> {
  let ids = [party.userId];
  if (party.service) {
    const owner = await repository.getUserById(party.service.ownerId);
    const store = owner ? storeOf(owner, party.service.kind) : null;
    if (owner && store) {
      ids = [owner.id, ...(store.team ?? []).map((member) => member.userId)]
        .filter((id) => hasRight(owner, party.service!.kind, id, 'work'));
    }
  } else if (party.isStore) {
    const owner = await repository.getUserById(party.userId);
    if (owner?.sellerProfile) ids = storeCrew(owner, 'posts');
  }
  const people = await repository.listUsersByIds(ids);
  return people.filter((person) => evenMuted || !(person.mutedThreads ?? []).includes(threadId)).map((person) => person.id);
}

/**
 * A message taken back leaves the other side's bell too: the notice it wrote
 * carries its words. The only one waiting, the notice goes; one of a run, the
 * notice counts one fewer and shows the last message still there.
 */
async function untellMessage(message: Message, from: MessageParty, to: MessageParty, repository: Repo): Promise<void> {
  try {
    const said = noticeBody(message);
    const left = (await repository.listMessages(message.threadId))
      .filter((entry) => entry.from.handle === from.handle && entry.id !== message.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // How many they sent after it: a notice of a run counts the newest ones.
    const newer = left.filter((entry) => entry.createdAt > message.createdAt).length;
    const last = left[left.length - 1];
    // Everybody who hears for them, muted since or not: the notice may be older than the mute.
    for (const userId of await listenersFor(to, message.threadId, repository, true)) {
      const row = (await repository.listNotifications(userId, 60)).find((entry) => entry.group === messageGroup(message.threadId));
      if (!row) continue;
      const count = row.count ?? 1;
      const unread = row.readAt === null;
      const sender = actorName(from.displayName, nameOf(from));
      const recipient = toWhom(to.isStore ? to.displayName : null);
      const title = count - 1 === 1 ? `${sender} messaged ${recipient}` : `${sender} sent ${recipient} ${count - 1} messages`;
      // Already showing a newer message: only how many it says there are has to change.
      if (row.body !== said) {
        if (unread && count > 1 && newer < count) {
          await repository.saveNotification({
            ...row, count: count - 1, updatedAt: new Date().toISOString(),
            // One that says what a deal is about keeps saying it.
            ...(row.title === `${sender} sent ${recipient} ${count} messages` ? { title } : {}),
          });
        }
        continue;
      }
      if (count <= 1 || !last) {
        await repository.deleteNotification(userId, row.id);
        continue;
      }
      await repository.saveNotification({
        ...row,
        body: noticeBody(last),
        count: count - 1,
        title,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch {
    // The message itself is gone, which is what was asked for.
  }
}

/** A message as its notice says it. */
const noticeBody = (message: Message) => gistOf(message.body, /^\s*$/.test(message.body) ? 'Sent a photo' : 'New message');

/** One conversation's notices, folded together: see `notify`. */
const messageGroup = (threadId: string) => `msg:${threadId}`;

/**
 * Tell whoever a message went to. Says which of their voices it reached -
 * "Arjun messaged you" and "Arjun messaged Kaiju Imports" are different
 * conversations to someone who runs a shop - and folds a run of them into
 * "Arjun sent Kaiju Imports 3 messages".
 */
async function announceMessage(message: Message, from: MessageParty, to: MessageParty, senderId: string, repository: Repo): Promise<void> {
  const sender = actorName(from.displayName, nameOf(from));
  const recipient = toWhom(to.isStore ? to.displayName : null);
  const first = message.deal?.edited
    ? `${sender} edited a private deal for ${recipient}`
    : message.deal?.kind === 'offer'
    ? `${sender} sent ${recipient} a private deal`
    : message.deal?.kind === 'request'
      ? `${sender} asked ${recipient} for a private deal`
      : `${sender} messaged ${recipient}`;
  await notify(repository, await listenersFor(to, message.threadId, repository), {
    kind: 'message',
    title: first,
    body: noticeBody(message),
    // Opens the conversation in the voice it reached, not whichever is default.
    link: `/messages/${encodeURIComponent(nameOf(from))}?as=${encodeURIComponent(nameOf(to))}`,
    group: {
      key: messageGroup(message.threadId),
      actor: sender,
      // An edited deal is named even in a run of messages: what the buyer was doing with it has to start again.
      title: ({ count }) => (count === 1 || message.deal?.edited ? first : `${sender} sent ${recipient} ${count} messages`),
    },
  }, { except: senderId });
}

/**
 * A message from a shop to one of its buyers, written by the server on the
 * shop's behalf - a payment reminder from the lot screen, say.
 *
 * Lands in the same thread the two of them already talk in, so the buyer can
 * answer it like anything else the shop wrote. Null when it cannot go as a
 * message: either side has no handle yet, or one of them blocked the other.
 * The caller decides what to do instead.
 */
export async function messageFromShop(
  repository: Repo,
  shopId: string,
  buyerId: string,
  text: string,
  senderId: string,
  /** A button under the words: where the buyer acts on it, inside Figmark. */
  link?: MessageLink,
): Promise<Message | null> {
  return shopThreadMessage(repository, shopId, buyerId, 'shop', text, senderId, link ? { link } : {});
}

/** A private deal as its card in the chat shows it, now. */
function offerOf(listing: Listing): MessageDeal {
  const photo = listing.photos.find((row) => row.isPrimary) ?? listing.photos[0];
  return {
    kind: 'offer', listingId: listing.id, title: listing.title, priceMinor: listing.priceMinor,
    quantity: listing.quantityAvailable, photo: photo?.url || null,
    expiresAt: listing.expiresAt ?? null,
    wasMinor: listing.dealFrom && listing.dealFrom.priceMinor !== listing.priceMinor ? listing.dealFrom.priceMinor : null,
  };
}

/** What an edit changed about a private deal, as its buyer would say it. */
function dealChanges(before: Listing, after: Listing): string[] {
  const photos = (listing: Listing) => listing.photos.map((photo) => photo.url || photo.blobName).join();
  // The form sends every field back, so "not set" comes home as 0, "" or an empty list: none of those is a change.
  const plain = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.length ? value.map(plain) : null;
    if (value && typeof value === 'object') {
      const kept = Object.entries(value).map(([key, entry]) => [key, plain(entry)] as const)
        .filter(([, entry]) => entry !== null).sort(([a], [b]) => a.localeCompare(b));
      return kept.length ? kept : null;
    }
    return value || null;
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));
  const units = (count: number) => `${count} unit${count === 1 ? '' : 's'}`;
  return [
    before.priceMinor !== after.priceMinor ? `Price ${rupees(before.priceMinor)} → ${rupees(after.priceMinor)}` : '',
    before.quantityAvailable !== after.quantityAvailable ? `${units(before.quantityAvailable)} → ${units(after.quantityAvailable)}` : '',
    before.title !== after.title ? 'New title' : '',
    photos(before) !== photos(after) ? 'New photos' : '',
    !same([before.shippingMinor, before.shippingBands], [after.shippingMinor, after.shippingBands]) ? 'New shipping price' : '',
    !same([before.advancePercent, before.advanceFlatMinor], [after.advancePercent, after.advanceFlatMinor]) ? 'New advance' : '',
    (before.description ?? '') !== (after.description ?? '') || !same(before.attributes, after.attributes)
      || !same(before.deliveryEta, after.deliveryEta) || !same(before.offers, after.offers) ? 'New details' : '',
  ].filter(Boolean);
}

/**
 * Tell a private deal's buyer the shop edited it: the deal as it is now, in
 * their chat, with a notice. True when it reached them.
 */
export async function tellDealEdited(repository: Repo, before: Listing, after: Listing, senderId: string): Promise<boolean> {
  if (!after.privateFor) return false;
  const changes = dealChanges(before, after);
  const text = `I edited your private deal: ${after.title}. ${changes.length ? `${changes.join(', ')}. ` : ''}`
    + `The timer starts again: ${dealLengthText(dealLength(after))}.`;
  const sent = await shopThreadMessage(repository, after.sellerId, after.privateFor, 'shop', text, senderId,
    { deal: { ...offerOf(after), edited: changes } });
  return sent !== null;
}

/**
 * A message from a buyer to a shop, written by the server for them - asking
 * the shop to send one order to another address, with Yes and No under it.
 */
export async function messageToShop(
  repository: Repo,
  shopId: string,
  buyerId: string,
  text: string,
  extras: Pick<Message, 'addressChange' | 'item'>,
): Promise<Message | null> {
  return shopThreadMessage(repository, shopId, buyerId, 'buyer', text, buyerId, extras);
}

/**
 * A message from a forwarder or studio, in its own voice, to a customer -
 * the thread the customer reaches from the store's Message button, whoever
 * on the crew sent it. Null when it cannot be delivered.
 */
export async function messageFromServiceStore(
  repository: Repo,
  ownerId: string,
  kind: StoreKind,
  senderId: string,
  customerId: string,
  text: string,
  extras: Pick<Message, 'link' | 'payLink' | 'quote'>,
): Promise<Message | null> {
  const [owner, customer] = await Promise.all([repository.getUserById(ownerId), repository.getUserById(customerId)]);
  const us = owner ? serviceParty(owner, kind) : null;
  if (!us || !customer?.username) return null;
  const them = await partyFor(customer.username, repository);
  if (!them || them.userId === us.userId) return null;
  if (await blockedBetween(us.userId, them, repository)) return null;
  const now = new Date().toISOString();
  const message: Message = {
    id: `msg_${randomUUID().slice(0, 12)}`,
    threadId: threadIdFor(us.handle, them.handle),
    from: keptVoice(us),
    to: keptVoice(them),
    body: text,
    readAt: null,
    ...(extras.link ? { link: extras.link } : {}),
    ...(extras.payLink ? { payLink: extras.payLink } : {}),
    ...(extras.quote ? { quote: extras.quote } : {}),
    createdAt: now,
    updatedAt: now,
  };
  const saved = await repository.sendMessage(message);
  await announceMessage(message, us, them, senderId, repository);
  return saved;
}

async function shopThreadMessage(
  repository: Repo,
  shopId: string,
  buyerId: string,
  speaker: 'shop' | 'buyer',
  text: string,
  senderId: string,
  extras: Pick<Message, 'link' | 'addressChange' | 'item' | 'deal'>,
): Promise<Message | null> {
  const [shop, buyer] = await Promise.all([repository.getUserById(shopId), repository.getUserById(buyerId)]);
  const store = shop ? shopVoice(shop) : null;
  if (!store || !buyer?.username) return null;
  const person = await partyFor(buyer.username, repository);
  if (!person) return null;
  const [us, them] = speaker === 'shop' ? [store, person] : [person, store];
  if (isSelf(senderId, us, them) || await blockedBetween(us.userId, them, repository)) return null;

  const now = new Date().toISOString();
  const message: Message = {
    id: `msg_${randomUUID().slice(0, 12)}`,
    threadId: threadIdFor(us.handle, them.handle),
    from: keptVoice(us),
    to: keptVoice(them),
    body: text,
    readAt: null,
    ...(extras.link ? { link: extras.link } : {}),
    ...(extras.item ? { item: extras.item } : {}),
    ...(extras.deal ? { deal: extras.deal } : {}),
    ...(extras.addressChange ? { addressChange: extras.addressChange } : {}),
    createdAt: now,
    updatedAt: now,
  };
  const saved = await repository.sendMessage(message);
  await announceMessage(message, us, them, senderId, repository);
  return saved;
}

/** POST /api/messages/{handle}/send - say something, as one of your handles. */
/** Badges a shop earns by selling: shown on its storefront, not on its owner's own page. */
const SHOP_BADGES = new Set<BadgeKind>(SALE_MILESTONES.map((step) => step.kind));

/*
 * How many a shop has sold is the shop's own business: a visitor's copy of
 * the page leaves out every order count behind its level, stickers and badges.
 */
/** Level lines that are an order count times a number. */
const SALES_LINES: ReadonlySet<string> = new Set(['Orders completed', 'Dispatched on time']);
/** Stickers that are nothing but a sales count. */
const SALES_STICKERS: ReadonlySet<string> = new Set(['s-sales']);

/** An honour (sticker) as a visitor sees it: the tier earned, never the count behind it. */
function publicSticker<T extends StickerView>(sticker: T): T[] {
  if (SALES_STICKERS.has(sticker.id)) return [];
  if (sticker.id !== 's-clean') return [sticker];
  // "Fifty orders, no dispute lost" says which tier was earned, not how far past it it went.
  return [{ ...sticker, have: sticker.earned ? sticker.tiers[Math.max(0, sticker.tier - 1)] ?? sticker.tiers[0]! : 0, next: null }];
}

async function send(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const other = request.params.handle;
  if (!other) return error(400, 'invalid_handle', 'Name who this is for.');

  let body: {
    body?: string; as?: string; deal?: Partial<MessageDeal> | null; replyToId?: string | null;
    /** An item this message is about: one either side of the chat sells. */
    itemId?: string | null;
    /** An order between these two that the message is about: it carries a button to it. */
    orderId?: string | null;
    /** Names from POST /api/message-photos, uploaded by the sender. */
    photos?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  let text = body.body?.trim() ?? '';
  let photoNames: string[] = [];
  if (body.photos !== undefined && body.photos !== null) {
    if (!Array.isArray(body.photos) || body.photos.length > MESSAGE_MAX_PHOTOS
      || !body.photos.every((name) => typeof name === 'string' && CHAT_PHOTO_NAME.test(name))) {
      return error(400, 'invalid_photo', `A message can carry up to ${MESSAGE_MAX_PHOTOS} photos.`);
    }
    photoNames = [...new Set(body.photos as string[])];
  }
  if (!text && !body.deal && !body.itemId && !body.orderId && photoNames.length === 0) {
    return error(400, 'invalid_message', 'Write something first.');
  }
  if (text.length > 4000) return error(400, 'invalid_message', 'Keep a message under 4000 characters.');
  const slow = await tooFast(user.id, 'message');
  if (slow) return slow;

  const mine = await handlesFor(user.id, repository);
  if (mine.length === 0) return error(409, 'no_handle', 'Pick a username before messaging.');

  const them = await partyFor(other, repository);
  if (!them) return error(404, 'not_found', `Nobody holds @${other}.`);

  const us = body.as
    ? voiceNamed(mine, body.as)
    : await defaultVoice(mine, them.handle, repository);
  if (!us) return error(403, 'forbidden', 'That is not one of your handles.');
  if (them.handle === us.handle || isSelf(user.id, us, them)) return error(400, 'invalid_handle', 'You cannot message yourself.');
  const wall = await wallBetween(user.id, us, them, repository);
  if (wall) return wall;

  // Photos: each must be one this account uploaded and has not already sent.
  // Checked here, once both ends are known, so a name cannot be lifted from
  // somebody else's upload or reused to show a photo in a second thread.
  const threadKey = threadKeyOf(threadIdFor(us.handle, them.handle));
  if (photoNames.length > 0) {
    const store = await getPhotoStore();
    for (const name of photoNames) {
      const info = await store.privateInfo(name);
      if (!info || info.uploadedBy !== user.id || info.threadKey) {
        return error(400, 'invalid_photo', 'One of those photos is not yours to send. Add it again.');
      }
    }
    text ||= photoNames.length === 1 ? 'Sent a photo' : `Sent ${photoNames.length} photos`;
  }

  // A private deal, either way round. An offer is the shop's: an item made
  // for this buyer alone, bought like any other. A request is the buyer's:
  // what they want and roughly for how much, for the shop to answer with one.
  let deal: MessageDeal | null = null;
  if (body.deal?.kind === 'offer') {
    // Making a private deal is selling, whatever the listing behind it says.
    if (!user.capabilities.canSell) throw AuthError.verificationRequired(['sell']);
    const listing = body.deal.listingId ? await repository.getListing(body.deal.listingId) : null;
    if (!us.isStore || !listing || listing.privateFor !== them.userId || listing.sellerId !== us.userId) {
      return error(400, 'invalid_deal', 'Make the private deal for this buyer first.');
    }
    deal = offerOf(listing);
    text ||= `Private deal for you: ${listing.title}`;
  } else if (body.deal?.kind === 'request') {
    if (!them.isStore) return error(400, 'invalid_deal', 'Ask a shop for a private deal.');
    const title = clip(body.deal.title?.toString().trim(), 120);
    if (!title) return error(400, 'invalid_deal', 'Say what you are looking for.');
    deal = {
      kind: 'request', listingId: null, title,
      priceMinor: Math.max(0, Math.round(Number(body.deal.priceMinor) || 0)),
      quantity: Math.min(999, Math.max(1, Math.round(Number(body.deal.quantity) || 1))),
      photo: null,
    };
    text ||= `Asking for a private deal: ${title}`;
  } else if (body.deal) {
    return error(400, 'invalid_deal', 'A deal is an offer or a request.');
  }

  // An order the message is about: one between these two, and nobody else.
  // The button to it is written here, never taken from the sender, so it is
  // only ever this order's own page - the shop has it to hand when it replies.
  let item: MessageItem | null = null;
  let link: MessageLink | null = null;
  if (body.orderId) {
    const order = await repository.getOrder(String(body.orderId));
    const ends = new Set([us.userId, them.userId]);
    if (!order || !ends.has(order.buyerId) || !ends.has(order.sellerId)) {
      return error(404, 'not_found', 'That order is not one between the two of you.');
    }
    link = { href: `/order/${encodeURIComponent(order.id)}`, label: 'Open the order' };
    const listing = await repository.getListing(order.listingId);
    const photo = listing ? listing.photos.find((row) => row.isPrimary) ?? listing.photos[0] : null;
    item = {
      listingId: order.listingId, title: order.itemName, photo: photo?.url || null,
      priceMinor: order.unitPriceMinor, currency: order.currency, condition: listing?.condition ?? '',
    };
    text ||= `About my order: ${order.itemName}`;
  }

  // An item the message is about: one this chat's shop sells, and that the
  // writer can see - a private deal is its own buyer's and its shop's only.
  if (body.itemId && !item) {
    const listing = await repository.getListing(String(body.itemId));
    const sellers = new Set([us.userId, them.userId]);
    const visible = listing && listing.status !== 'draft' && listing.status !== 'archived'
      && sellers.has(listing.sellerId) && (!listing.privateFor || sellers.has(listing.privateFor));
    if (!listing || !visible) return error(404, 'not_found', 'That item is not one of theirs to ask about.');
    const photo = listing.photos.find((row) => row.isPrimary) ?? listing.photos[0];
    item = {
      listingId: listing.id, title: listing.title, photo: photo?.url || null,
      priceMinor: listing.priceMinor, currency: listing.currency, condition: listing.condition,
    };
    text ||= `About ${listing.title}`;
  }

  // Answering one message in particular: quoted, so the quote survives.
  const threadId = threadIdFor(us.handle, them.handle);
  let replyTo: Message['replyTo'] = null;
  if (typeof body.replyToId === 'string' && body.replyToId) {
    const original = await messageIn(repository, us, them, body.replyToId);
    if (!original) return error(404, 'not_found', 'That message is not in this conversation.');
    const line = original.body.replace(/\s+/g, ' ').trim();
    replyTo = {
      id: original.id,
      name: original.from.displayName,
      body: line.length > 80 ? `${clip(line, 77)}…` : line,
    };
  }

  const now = new Date().toISOString();
  const message: Message = {
    id: `msg_${randomUUID().slice(0, 12)}`,
    threadId,
    from: keptVoice(us),
    to: keptVoice(them),
    body: text,
    readAt: null,
    ...(photoNames.length > 0 ? { photos: photoNames } : {}),
    ...(deal ? { deal } : {}),
    ...(item ? { item } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(link ? { link } : {}),
    createdAt: now,
    updatedAt: now,
  };

  const saved = await repository.sendMessage(message);
  // Pinned to the thread only once the message exists, so a failed send leaves
  // the photo free to try again rather than stuck to a message that is not there.
  if (photoNames.length > 0) {
    const store = await getPhotoStore();
    await Promise.all(photoNames.map((name) => store.attachPrivate(name, threadKey)));
  }
  const [sent] = await withLiveItems([saved], repository);
  await announceMessage(message, us, them, user.id, repository);
  return json(201, { message: sent && shownMessage(sent, [us, them]) });
}

/** A name the private photo store gave out: a uuid and an extension, nothing else. */
const CHAT_PHOTO_NAME = /^[\w-]+\.(?:jpg|png|webp|gif)$/;
const MESSAGE_MAX_PHOTOS = 4;

/** What a photo is pinned to: the thread, hashed so the store never holds handles. */
function threadKeyOf(threadId: string): string {
  return createHash('sha256').update(threadId).digest('hex');
}

/**
 * POST /api/message-photos - a picture in, a name out, for a chat.
 *
 * The same data-URL contract and size cap as listing photos, but the picture
 * goes to the private store and comes back as a name with no address. It does
 * not appear anywhere until a message carries it.
 */
async function uploadChatPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const slow = await tooFast(user.id, 'chatphoto');
  if (slow) return slow;

  const read = await readPhotoRequest(request);
  if ('refusal' in read) return read.refusal;
  const photo = read.photo;
  const stored = await (await getPhotoStore()).uploadPrivate(photo.bytes, photo.contentType, user.id);
  return json(201, { ...stored, size: photo.bytes.byteLength, originalSize: photo.originalBytes });
}

/**
 * GET /api/messages/{handle}/photos/{name}?as=<handle> - a photo from a chat.
 *
 * Served only to someone speaking as one end of the thread the photo was sent
 * in. Everyone else, including other people in the same chat's neighbouring
 * threads, gets the same 404 as a name that does not exist.
 */
async function chatPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const other = request.params.handle;
  const name = request.params.name;
  const missing = { status: 404, body: 'Not found' };
  if (!other || !name || !CHAT_PHOTO_NAME.test(name)) return missing;

  const mine = await handlesFor(user.id, repository);
  const them = await partyFor(other, repository);
  if (mine.length === 0 || !them) return missing;
  const asHandle = request.query.get('as')?.toLowerCase();
  const us = asHandle
    ? voiceNamed(mine, asHandle)
    : await defaultVoice(mine, them.handle, repository);
  if (!us || us.handle === them.handle) return missing;

  const store = await getPhotoStore();
  const info = await store.privateInfo(name);
  if (!info || info.threadKey !== threadKeyOf(threadIdFor(us.handle, them.handle))) return missing;

  const found = await store.readPrivate(name);
  if (!found) return missing;
  return {
    status: 200,
    headers: {
      'Content-Type': found.contentType,
      // Private: a shared cache must not keep what only two people may see.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
    body: Buffer.from(found.bytes),
  };
}

/**
 * GET /api/messages/{handle}/items - the shop's own items, to make a deal from.
 *
 * Everything it has put up, sold out and expired included: an item that ran
 * out is exactly the one a buyer asks to have again. Not other buyers' private
 * deals, which are theirs.
 *
 * Each comes with what the shop filled in on it, so the deal form opens as the
 * item was listed - but not where it is or its delivery time, which the shop
 * answers afresh for every deal. What it cost goes only to whoever may list for the
 * shop: speaking for it in a chat is not a reason to see that.
 */
async function dealItems(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const mine = await handlesFor(user.id, repository);
  const asHandle = request.query.get('as')?.toLowerCase();
  const us = asHandle ? voiceNamed(mine, asHandle) : undefined;
  if (!us?.isStore) return error(403, 'forbidden', 'Make deals as one of your shops.');
  const owner = await repository.getUserById(us.userId);
  const seesCosts = Boolean(owner && can(owner, user.id, 'listings'));
  const listings = (await repository.listListings({ sellerId: us.userId, limit: 200, includeHidden: true }))
    .filter((listing) => (listing.status === 'active' || listing.status === 'sold_out') && !listing.privateFor)
    .map((listing) => ({ listing, state: stateOf(listing) }))
    .sort((a, b) => b.listing.createdAt.localeCompare(a.listing.createdAt));
  return json(200, {
    items: listings.map(({ listing, state }) => ({
      id: listing.id, title: listing.title, description: listing.description, category: listing.category,
      condition: listing.condition, priceMinor: listing.priceMinor, currency: listing.currency,
      quantityAvailable: listing.quantityAvailable, tags: listing.tags,
      photos: listing.photos.map((photo) => ({ blobName: photo.blobName, url: photo.url, isPrimary: photo.isPrimary })),
      attributes: listing.attributes, quantityMode: listing.quantityMode,
      shippingMinor: listing.shippingMinor, shippingBands: listing.shippingBands,
      advancePercent: listing.advancePercent, advanceFlatMinor: listing.advanceFlatMinor,
      offers: listing.offers ?? [],
      preLotSteps: listing.preLotRoute?.steps, lotRouteId: listing.lotRouteId,
      ...(seesCosts ? { costSheet: listing.costSheet } : {}),
      state,
    })),
  });
}

/**
 * POST /api/messages/{handle}/delete - take back a message you sent.
 *
 * Gone for both of you, and so are any photos it carried: they are removed from
 * the private store, since nothing else can ever show them. Only the handle
 * that wrote it can; you cannot delete what somebody sent you.
 */
async function deleteMessage(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const other = request.params.handle;
  if (!other) return error(400, 'invalid_handle', 'Name who the conversation is with.');

  let body: { messageId?: string; as?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (!body.messageId) return error(400, 'invalid_request', 'Say which message.');

  const mine = await handlesFor(user.id, repository);
  const them = await partyFor(other, repository);
  if (!them) return error(404, 'not_found', `Nobody holds @${other}.`);
  const us = body.as
    ? voiceNamed(mine, body.as)
    : await defaultVoice(mine, them.handle, repository);
  if (!us) return error(403, 'forbidden', 'That is not one of your handles.');

  const threadId = threadIdFor(us.handle, them.handle);
  const message = await messageIn(repository, us, them, body.messageId);
  if (!message) return error(404, 'not_found', 'That message is not in this conversation.');
  if (message.from.handle !== us.handle) return error(403, 'forbidden', 'You can only delete what you sent.');

  await repository.deleteMessage(threadId, message.id);
  await untellMessage(message, us, them, repository);
  if (message.photos?.length) {
    const store = await getPhotoStore();
    const key = threadKeyOf(threadId);
    for (const name of message.photos) {
      // Only a photo pinned to this very thread: the name alone proves nothing.
      const info = await store.privateInfo(name).catch(() => null);
      if (info?.threadKey === key) await store.remove('private', name).catch(() => false);
    }
  }
  return json(200, { deleted: message.id });
}

/**
 * POST /api/message-photos/discard - take back a chat photo picked and not sent.
 *
 * Only the uploader's, and only before a message carries it: once sent, a photo
 * goes with its message and nothing else.
 */
async function discardChatPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  let body: { blobName?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const name = typeof body.blobName === 'string' ? body.blobName : '';
  if (!CHAT_PHOTO_NAME.test(name)) return error(400, 'invalid_request', 'Say which photo.');
  const store = await getPhotoStore();
  const info = await store.privateInfo(name);
  if (!info || info.uploadedBy !== user.id || info.threadKey) return json(200, { discarded: false });
  return json(200, { discarded: await store.remove('private', name) });
}

/**
 * POST /api/messages/{handle}/react - react to one message, change it, or take it back.
 *
 * One reaction per handle, as everywhere else: the same reaction again takes
 * it back, a different one replaces it.
 */
async function reactToMessage(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const other = request.params.handle;
  if (!other) return error(400, 'invalid_handle', 'Name who the conversation is with.');

  let body: { messageId?: string; kind?: unknown; as?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (body.kind !== null && !isReaction(body.kind)) return error(400, 'invalid_reaction', 'No such reaction.');

  const mine = await handlesFor(user.id, repository);
  const them = await partyFor(other, repository);
  if (!them) return error(404, 'not_found', `Nobody holds @${other}.`);
  const us = body.as
    ? voiceNamed(mine, body.as)
    : await defaultVoice(mine, them.handle, repository);
  if (!us) return error(403, 'forbidden', 'That is not one of your handles.');

  const message = await messageIn(repository, us, them, body.messageId);
  if (!message) return error(404, 'not_found', 'That message is not in this conversation.');

  const kind = body.kind;
  // Taking a reaction back is always allowed; a new one is a word to somebody who may not want it.
  if (kind) {
    const slow = await tooFast(user.id, 'react');
    if (slow) return slow;
    const wall = await wallBetween(user.id, us, them, repository);
    if (wall) return wall;
  }
  let had: ReactionKind | null = null;
  const saved = await repository.mutateMessage(message.threadId, message.id, (now) => {
    const others = (now.reactions ?? []).filter((entry) => entry.handle !== us.handle);
    had = (now.reactions ?? []).find((entry) => entry.handle === us.handle)?.kind ?? null;
    return { ...now, reactions: kind && kind !== had ? [...others, { handle: us.handle, kind }] : others, updatedAt: new Date().toISOString() };
  });
  if (!saved) return error(404, 'not_found', 'That message is not in this conversation.');

  // A first reaction to somebody else's message is news to them; changing it
  // or taking it back is not.
  if (body.kind && !had && message.from.handle !== us.handle) {
    const reactor = actorName(us.displayName, nameOf(us));
    const theirs = whose(message.from.isStore ? message.from.displayName : null);
    const emoji = REACTION_META[body.kind].emoji;
    await notify(repository, await listenersFor(message.from, message.threadId, repository), {
      kind: 'message_reacted',
      title: `${reactor} reacted ${emoji} to ${theirs} message`,
      body: gistOf(message.body, 'A message'),
      link: `/messages/${encodeURIComponent(nameOf(us))}?as=${encodeURIComponent(nameOf(them))}`,
      group: {
        key: `msgr:${message.threadId}`,
        actor: reactor,
        title: ({ count }) => (count === 1
          ? `${reactor} reacted ${emoji} to ${theirs} message`
          : `${reactor} reacted to ${count} of ${theirs} messages`),
      },
    }, { except: user.id });
  }
  return json(200, { reactions: shownMessage(saved, [us, them]).reactions ?? [] });
}

/**
 * GET /api/u/{handle} - the public page behind a username.
 *
 * One route for people and shops alike, because `/<username>` is one namespace:
 * what comes back says which it was, and the page renders accordingly.
 */
async function publicProfile(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const handle = request.params.handle;
  if (!handle) return error(400, 'invalid_handle', 'A username is required.');

  const found = await repository.getByHandle(handle);
  if (!found) return error(404, 'not_found', `Nobody holds @${handle}.`);
  if (found.service) {
    // A forwarder's or studio's username opens its store page.
    const store = storeOf(found.user, found.service);
    if (!store) return error(404, 'not_found', `Nobody holds @${handle}.`);
    return json(200, { redirect: `/services/${found.service}/${store.directorySlug}` });
  }

  const { user, isStore }: { user: User; isStore: boolean } = found;
  // Suspended: the page is closed until that is lifted.
  if (user.suspended) return error(404, 'not_found', 'This page is not available right now.');
  const side = isStore ? 'store' : 'person';
  const followId = isStore ? user.id : personFollowId(user.id);
  const auth = await getAuthService();
  // Everything the page needs in one round trip: the shelf, the rating the
  // slab shows, and whether this viewer follows it.
  const [viewer, all, tradeReviews, pageReviews, moderated, sales, posts] = await Promise.all([
    auth.getCurrentUser(request),
    // Every item they have put up, not one page of it, including what sold
    // out or ran out of time: the shelf shows those too, stamped.
    isStore ? repository.listListings({ sellerId: user.id, limit: 200, includeHidden: true }) : Promise.resolve([]),
    repository.listReviewsAbout(user.id),
    repository.listStoreReviews(user.id),
    moderation(repository),
    // A shop's level counts what it did to bring people in: sales through
    // affiliate links and what it posted to its followers.
    isStore ? repository.listOrdersForSeller(user.id) : Promise.resolve([]),
    isStore ? repository.listPosts(user.id, 200) : Promise.resolve([]),
  ]);
  const following = viewer
    ? (await repository.listFollowsBy(viewer.id)).some((follow) => follow.sellerId === followId)
    : false;

  // A shop is rated as a seller and a person as a buyer, each with the page
  // ratings left on that page, merged into the one figure the slab shows.
  const direction = isStore ? 'buyer_to_seller' : 'seller_to_buyer';
  const rating = mergedRating(
    tradeReviews.filter((review) => review.direction === direction && reviewRevealed(review, false)).map((review) => review.rating),
    pageReviews
      .filter((review) => !moderated.isRemoved('store_review', review.id))
      .filter((review) => reviewSide(review, Boolean(user.sellerProfile)) === side)
      .map((review) => review.rating),
  );

  // A person's page is about them; a shop's is about the shop. The two carry
  // different names, pictures and words, and reading the wrong set is how a
  // storefront ends up with somebody's personal bio on it.
  const shop = isStore ? user.sellerProfile : null;

  const now = Date.now();
  // Out of stock only because a buyer says they paid and the shop has not
  // confirmed it: reserved, not sold - it comes back if the money never came.
  const checking = new Set(sales.filter(awaitingPaymentCheck).map((order) => order.listingId));
  const stateOf = (listing: Listing): 'active' | 'reserved' | 'closed' | 'sold' | 'expired' =>
    listing.status === 'sold_out' || listing.quantityAvailable === 0 ? (checking.has(listing.id) ? 'reserved' : 'sold')
      : isExpired(listing, new Date(now)) ? 'expired'
        // A pre-order past its cutoff: the Shop feed leaves it out, so it is not on sale here either.
        : isOffSale(listing, new Date(now)) ? 'closed' : 'active';
  const ORDER = { active: 0, reserved: 1, closed: 2, sold: 3, expired: 4 } as const;
  // Drafts, private deals and members-only drops are nobody else's business.
  const listings = all
    .filter((listing) => (listing.status === 'active' || listing.status === 'sold_out') && !listing.unlisted && !listing.feeHold && !listing.privateFor)
    .map((listing) => ({ listing, state: stateOf(listing) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const count = (state: string) => listings.filter((entry) => entry.state === state).length;
  // Counted from the follows, not the stored counter, which can drift.
  const followerCount = await realFollowerCount(repository, user, isStore)
    .catch(() => (isStore ? (shop?.followerCount ?? 0) : (user.followerCount ?? 0)));

  const facts = storeFactsFrom({
    user,
    all,
    sales,
    posts,
    rating,
    buyerReviews: tradeReviews.filter((review) => review.direction === 'buyer_to_seller' && reviewRevealed(review, false)),
    now,
  });
  const level = isStore ? storeLevel(facts, shop?.growth) : null;
  // Kept on the account so every name elsewhere can wear it without a recount.
  if (level && shop && shop.levelCache !== level.level) {
    shop.levelCache = level.level;
    // Only a remembered number: losing it to another write is no reason to refuse the page.
    await repository.updateUser(user).catch((err: unknown) => { if (!(err instanceof StaleWriteError)) throw err; });
  }

  // How many a shop has sold is for the shop alone: a visitor's copy leaves
  // out the order counts behind its level and stickers.
  const own = viewer?.id === user.id;
  return json(200, {
    handle: handle.toLowerCase(),
    isStore,
    displayName: shop?.storefrontName ?? user.displayName,
    bio: (isStore ? shop?.bio : user.bio) ?? '',
    // A person's own picture, falling back to their shop's for accounts that
    // only ever set the one.
    photoUrl: (isStore ? shop?.photoUrl : (user.photoUrl ?? shop?.photoUrl)) ?? null,
    coverUrl: (isStore ? shop?.coverUrl : user.coverUrl) ?? null,
    tags: (isStore ? shop?.tags : user.tags) ?? [],
    // What the shop is known for beyond its own tags, from what it lists;
    // and badges read off its orders, worked out here and never stored.
    identity: cleanIdentity(shop?.identity ?? []).map((tag) => ({ key: tag.k, label: tag.l, own: Boolean(tag.own) })),
    // The other categories the shop says it carries, beside what it is known for.
    alsoSells: isStore ? (shop?.alsoSells ?? []) : [],
    earned: isStore ? earnedTags(sales) : [],
    link: shop?.link ?? null,
    dispatchRegion: shop?.dispatchRegion ?? '',
    followerCount,
    following,
    rating,
    tier: shop ? sellerTierOf(user) : null,
    pro: isStore && isProActive(user.pro),
    // Open, paused (with when it lifts) or stopped for orders.
    orderStatus: isStore ? shopStatusOf(shop?.orderStatus) : null,
    // The owner's own handle, so a shop page can point at the person behind it.
    ownerHandle: isStore ? (user.username ?? null) : null,
    sellerId: user.id,
    // The same Trust a listing's "Posted by" card shows, so the two never disagree.
    // Null until an order with the shop has completed: before that the score
    // is nothing buyers said, exactly as the listing's card puts it.
    trustScore: isStore && (user.sellerTrust.completedTransactions ?? 0) > 0 ? user.sellerTrust.score : null,
    // "Finish 7 more orders" is a sales count too: the visitor sees the level, not why it waits.
    level: level && !own ? { ...level, heldBack: null, breakdown: level.breakdown.filter((line) => !SALES_LINES.has(line.label)) } : level,
    stickers: isStore ? storeStickers(facts).flatMap((sticker) => (own ? [sticker] : publicSticker(sticker))) : [],
    // The level and title shown beside the name: a shop's own, or the buyer's.
    levelTag: isStore ? storeTag(level?.level) : buyerTag(user.quest?.levelCache),
    memberSince: user.createdAt,
    lastSeenAt: user.lastSeenAt ?? null,
    // Which checks the account behind this page passed - a shop's are its owner's.
    verified: verifiedChecks(user),
    // What the person has won in competitions, debates and guesses: a person's page only.
    // A shop and its owner are one account: sale milestones are the shop's,
    // everything else - wins, accepted answers - is the person's.
    // A shop wears one sales badge - its highest step, Bronze to Diamond - which
    // says the step reached and never the count past it.
    gameBadges: (isStore
      ? [topSaleBadge(user.badges ?? [])].filter((badge): badge is Badge => Boolean(badge))
      : [...(user.badges ?? [])].filter((badge) => !SHOP_BADGES.has(badge.kind)))
      .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12)
      .map((badge) => ({ ...badge, detail: badgeDetail(badge) })),
    // How far toward the next sales step: the shop's own business, so only its own copy has it.
    salesCount: isStore && own ? sales.filter((order) => order.accepted).length : null,
    /** What the tabs and chips count, so neither has to guess. */
    counts: { listings: listings.length, onSale: count('active'), reserved: count('reserved'), closed: count('closed'), sold: count('sold'), expired: count('expired') },
    // Active first, then what cannot be bought: reserved, bookings closed, sold out, expired.
    listings: listings.map(({ listing, state }) => ({
      id: listing.id,
      title: listing.title,
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      condition: listing.condition,
      quantityAvailable: listing.quantityAvailable,
      likeCount: listing.likeCount,
      state,
      // Highlighted on the card when sharing it pays a commission.
      affiliate: listing.affiliate && state === 'active'
        ? { amountMinor: affiliateUnitMinor(listing.affiliate, listing.priceMinor) } : null,
      // The lead picture only: the grid shows one, and the rest is weight.
      photos: (listing.photos ?? []).filter((photo, i, list) => photo.isPrimary || (i === 0 && !list.some((p) => p.isPrimary))).slice(0, 1),
    })),
  });
}

/**
 * POST /api/me/username - claim or change your own handle.
 *
 * Separate from the storefront's, because they are two addresses: the shop is
 * followed and bought from, the person behind it is not the same party. An
 * account that predates handles has none at all, which is the case this exists
 * to close.
 */
async function setUsername(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  let body: { username?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');

  const wanted = (body.username ?? '').trim().toLowerCase();
  // Keeping the handle you have is never refused, even one a later rule reserves.
  const problem = wanted === record.username ? null : checkUsername(wanted);
  if (problem) return error(400, 'invalid_username', USERNAME_PROBLEMS[problem]);

  if (wanted !== record.username) {
    // The new one is held before the old is let go: a rename that frees first
    // can lose both if the name it wanted turns out to be taken.
    if (!(await repository.reserveHandle(wanted, record.id, false))) {
      return error(409, 'username_taken', `@${wanted} is already taken.`);
    }
    const was = record.username;
    keepAddress(record, was);
    record.username = wanted;
    record.updatedAt = new Date().toISOString();
    await savingRename(repository, record, was, wanted, () => repository.updateUser(record));
  }

  return json(200, { username: record.username });
}

export const inboxRoute = handler(inbox);
export const setUsernameRoute = handler(setUsername);
export const threadRoute = handler(thread);
export const sendMessageRoute = handler(send);
export const reactToMessageRoute = handler(reactToMessage);
export const deleteMessageRoute = handler(deleteMessage);
export const discardChatPhotoRoute = handler(discardChatPhoto);
export const blockRoute = handler(block);
export const muteRoute = handler(mute);
export const dealItemsRoute = handler(dealItems);
export const uploadChatPhotoRoute = handler(uploadChatPhoto);
export const chatPhotoRoute = handler(chatPhoto);
export const publicProfileRoute = handler(publicProfile);

const anon = { authLevel: 'anonymous' } as const;

export const blockedListRoute = handler(blockedList);
export const unblockRoute = handler(unblock);
app.http('messages-inbox', { ...anon, methods: ['GET'], route: 'messages', handler: inboxRoute });
app.http('messages-thread', { ...anon, methods: ['GET'], route: 'messages/{handle}', handler: threadRoute });
// A distinct template, not just a distinct method: the Functions host treats
// equivalent templates as a conflict regardless of verb.
app.http('messages-deal-items', { ...anon, methods: ['GET'], route: 'messages/{handle}/items', handler: dealItemsRoute });
app.http('messages-send', { ...anon, methods: ['POST'], route: 'messages/{handle}/send', handler: sendMessageRoute });
app.http('messages-photo-upload', { ...anon, methods: ['POST'], route: 'message-photos', handler: uploadChatPhotoRoute });
app.http('messages-photo', { ...anon, methods: ['GET'], route: 'messages/{handle}/photos/{name}', handler: chatPhotoRoute });
app.http('messages-delete', { ...anon, methods: ['POST'], route: 'messages/{handle}/delete', handler: deleteMessageRoute });
app.http('messages-photo-discard', { ...anon, methods: ['POST'], route: 'message-photos/discard', handler: discardChatPhotoRoute });
app.http('messages-react', { ...anon, methods: ['POST'], route: 'messages/{handle}/react', handler: reactToMessageRoute });
app.http('messages-block', { ...anon, methods: ['POST'], route: 'messages/{handle}/block', handler: blockRoute });
app.http('me-blocked', { ...anon, methods: ['GET'], route: 'me/blocked', handler: blockedListRoute });
app.http('me-unblock', { ...anon, methods: ['POST'], route: 'me/blocked/{id}/unblock', handler: unblockRoute });
app.http('messages-mute', { ...anon, methods: ['POST'], route: 'messages/{handle}/mute', handler: muteRoute });
app.http('public-profile', { ...anon, methods: ['GET'], route: 'u/{handle}', handler: publicProfileRoute });
app.http('me-username', { ...anon, methods: ['POST'], route: 'me/username', handler: setUsernameRoute });
