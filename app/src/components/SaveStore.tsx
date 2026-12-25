import { useEffect, useState } from 'react';
import { savedStoreKey, type SavedStoreKind } from '@shared/feed';
import { ApiRequestError, api } from '../api';
import { useSession } from '../session';
import { useToast } from './Feedback';
import { Icon } from './Icon';

/**
 * Favourite shops, forwarders and studios: which ones this person saved.
 *
 * Read once per visit and shared by every Save button on screen, so opening a
 * shop does not ask the server again. The Saves page tells it when something
 * is let go from there.
 */
let keys: Set<string> | null = null;
let pending: Promise<Set<string>> | null = null;
let loadedFor: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function load(userId: string): Promise<Set<string>> {
  if (loadedFor !== userId) { keys = null; pending = null; loadedFor = userId; }
  if (keys) return Promise.resolve(keys);
  pending ??= api.savedStores()
    .then((result) => { keys = new Set(result.stores.map((store) => store.key)); tell(); return keys; })
    .catch(() => { pending = null; return new Set<string>(); });
  return pending;
}

/** Note a save or an unsave made elsewhere (the Saves page), so buttons on screen agree. */
export function noteStoreSaved(key: string, saved: boolean) {
  if (!keys) return;
  if (saved) keys.add(key); else keys.delete(key);
  tell();
}

function useSavedStore(kind: SavedStoreKind, ownerId: string) {
  const { user } = useSession();
  const key = savedStoreKey(kind, ownerId);
  const [, bump] = useState(0);
  useEffect(() => {
    const listener = () => bump((n) => n + 1);
    listeners.add(listener);
    if (user) void load(user.id);
    return () => { listeners.delete(listener); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account, not per refresh of it
  }, [user?.id]);
  return { saved: Boolean(user && loadedFor === user.id && keys?.has(key)), key };
}

const NOUN: Record<SavedStoreKind, string> = { shop: 'shop', forwarder: 'forwarder', artist: 'artist' };

/**
 * The heart on a shop, forwarder or studio. Saves it to the Shops tab of
 * Saves on the profile; a second tap lets it go. Not the same as following:
 * a save is a shortlist, following fills the feed.
 */
export function SaveStoreButton({ kind, ownerId, variant = 'btn' }: {
  kind: SavedStoreKind;
  ownerId: string;
  /** `icon`: a round button beside Follow on a shop; `btn`: a labelled ghost button on a store page. */
  variant?: 'icon' | 'btn';
}) {
  const { gate } = useSession();
  const toast = useToast();
  const { saved, key } = useSavedStore(kind, ownerId);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    const next = !saved;
    setBusy(true);
    noteStoreSaved(key, next);
    try {
      const result = await api.toggleSavedStore(kind, ownerId, next);
      noteStoreSaved(key, result.saved);
      toast(result.saved ? `Saved. Find it under Saves → Shops.` : `Removed from your saves.`, 'ok');
    } catch (err) {
      noteStoreSaved(key, !next);
      toast(err instanceof ApiRequestError ? err.message : 'That did not save.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const label = saved ? `Remove this ${NOUN[kind]} from your saves` : `Save this ${NOUN[kind]}`;
  const onClick = gate(() => void toggle(), `Sign in to save this ${NOUN[kind]}.`);
  if (variant === 'icon') {
    return (
      <button type="button" className={`pbtn pbtn--icon savestore${saved ? ' is-on' : ''}`} aria-pressed={saved}
        aria-label={label} title={label} disabled={busy} onClick={onClick}>
        <Icon name="heart" size={17} />
      </button>
    );
  }
  return (
    <button type="button" className={`btn btn--ghost savestore${saved ? ' is-on' : ''}`} aria-pressed={saved}
      aria-label={label} disabled={busy} onClick={onClick}>
      <Icon name="heart" size={14} /> {saved ? 'Saved' : 'Save'}
    </button>
  );
}
