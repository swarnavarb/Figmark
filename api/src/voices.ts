import { storeChatHandle, storeOf, type StoreKind } from '../../shared/service-stores.js';
import type { Message, MessageParty, User } from '../../shared/models.js';
import { StaleWriteError } from './data/concurrency.js';
import type { getRepository } from './data/index.js';

/**
 * Who somebody is in chat.
 *
 * A conversation is kept under the two ends' chat addresses, and an address
 * never changes: it is the username the person, shop or store had when they
 * first took one. A later username is only what is shown. So renaming loses
 * no chat, and nobody who picks up a name somebody let go finds that person's
 * chats behind it. The address stays reserved to its account for good.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

const party = (address: string, now: string | null | undefined, rest: Omit<MessageParty, 'handle' | 'username'>): MessageParty => {
  const handle = address.trim().toLowerCase();
  const username = now?.trim().toLowerCase();
  return { ...rest, handle, ...(username && username !== handle ? { username } : {}) };
};

/** A person speaking as themselves, or null when they have no username. */
export function personVoice(user: User): MessageParty | null {
  const address = user.chatAddress ?? user.username;
  return address ? party(address, user.username, { userId: user.id, isStore: false, displayName: user.displayName }) : null;
}

/** An account's shop speaking, or null when it has none with a username. */
export function shopVoice(user: User): MessageParty | null {
  const shop = user.sellerProfile;
  const address = shop?.chatAddress ?? shop?.username;
  return shop && address
    ? party(address, shop.username, { userId: user.id, isStore: true, displayName: shop.storefrontName || user.displayName })
    : null;
}

/** A forwarder's or studio's own voice in chat, or null if it has no store of that kind. */
export function serviceVoice(owner: User, kind: StoreKind): MessageParty | null {
  const store = storeOf(owner, kind);
  if (!store) return null;
  const now = storeChatHandle(kind, store);
  return party(store.chatAddress ?? now, now, {
    userId: owner.id, isStore: true, displayName: store.companyName,
    service: { kind, ownerId: owner.id, slug: store.directorySlug },
  });
}

/** How a side of an order speaks: the seller as their shop, the buyer as themselves, by id when they have no username. */
export function orderVoice(user: User, sellerId: string): MessageParty {
  return (user.id === sellerId ? shopVoice(user) : null)
    ?? personVoice(user)
    ?? { handle: user.id, userId: user.id, isStore: false, displayName: user.displayName };
}

/** The username to show for a voice: the one it has now. */
export const nameOf = (voice: MessageParty): string => voice.username ?? voice.handle;

/** The voice of `mine` that answers to a name, by its username now or the address its chats are kept under. */
export function voiceNamed(mine: readonly MessageParty[], name: string): MessageParty | undefined {
  const wanted = name.trim().toLowerCase();
  return mine.find((voice) => nameOf(voice) === wanted) ?? mine.find((voice) => voice.handle === wanted);
}

/** A voice as a page sees it: under its username now. */
export function shownVoice(voice: MessageParty): MessageParty {
  const { username, ...rest } = voice;
  return username ? { ...rest, handle: username } : rest;
}

/** A voice as a message keeps it: the address, with no copy of a username that can change again. */
export function keptVoice(voice: MessageParty): MessageParty {
  const { username: _now, ...rest } = voice;
  return rest;
}

/**
 * Whether a message is between these two accounts.
 *
 * Names used to be free the moment they were let go, so a conversation can
 * hold what an earlier owner of a name wrote or was sent. That is theirs.
 */
export function between(message: Message, us: Pick<MessageParty, 'userId'>, them: Pick<MessageParty, 'userId'>): boolean {
  return (message.from.userId === us.userId && message.to.userId === them.userId)
    || (message.from.userId === them.userId && message.to.userId === us.userId);
}

/** Whether a message was written by or to one of these voices, and not to an earlier owner of the name. */
export function involves(message: Message, voices: readonly Pick<MessageParty, 'handle' | 'userId'>[]): boolean {
  return voices.some((voice) => (message.from.handle === voice.handle && message.from.userId === voice.userId)
    || (message.to.handle === voice.handle && message.to.userId === voice.userId));
}

/** A message as its two ends see it: under the names they go by now. */
export function shownMessage(message: Message, ends: readonly MessageParty[]): Message {
  const now = (end: MessageParty): MessageParty => {
    const voice = ends.find((entry) => entry.handle === end.handle);
    return voice ? { ...shownVoice({ ...end, username: voice.username }), displayName: voice.displayName } : end;
  };
  return {
    ...message, from: now(message.from), to: now(message.to),
    ...(message.reactions ? {
      reactions: message.reactions.map((entry) => {
        const voice = ends.find((end) => end.handle === entry.handle);
        return voice ? { ...entry, handle: nameOf(voice) } : entry;
      }),
    } : {}),
  };
}

/** The conversation addresses one account has, as itself, its shop and its service stores. */
export function voicesOf(user: User): MessageParty[] {
  return [personVoice(user), shopVoice(user), serviceVoice(user, 'forwarder'), serviceVoice(user, 'artist')]
    .filter((voice): voice is MessageParty => voice !== null);
}

/** Notes the address chats are kept under, before a username changes for the first time. */
export function keepAddress(holder: { chatAddress?: string }, was: string | null | undefined): void {
  if (was) holder.chatAddress ??= was.toLowerCase();
}

/**
 * Finishes a rename once it is saved, or takes it back when the save failed.
 * The name let go is free again unless chats are kept under it.
 */
export async function savingRename<T>(
  repository: Repo, holder: { chatAddress?: string }, was: string | null | undefined, now: string | null | undefined, save: () => Promise<T>,
): Promise<T> {
  const renamed = Boolean(now) && now !== was;
  try {
    const saved = await save();
    if (renamed && was && was.toLowerCase() !== holder.chatAddress) await repository.releaseHandle(was).catch(() => undefined);
    return saved;
  } catch (err) {
    // Only when it certainly was not saved: a name held for nothing is better than one lost.
    if (err instanceof StaleWriteError && renamed && now!.toLowerCase() !== holder.chatAddress) await repository.releaseHandle(now!).catch(() => undefined);
    throw err;
  }
}

/** Every username an account holds, to give back when it is deleted. */
export function namesHeld(user: User): string[] {
  const names = [
    user.username, user.chatAddress, user.sellerProfile?.username, user.sellerProfile?.chatAddress,
    user.forwarderProfile?.handle, user.forwarderProfile?.chatAddress, user.artistProfile?.handle, user.artistProfile?.chatAddress,
  ];
  return [...new Set(names.filter((name): name is string => Boolean(name)))];
}

