/**
 * A half-filled form kept on this device - in the browser's own storage,
 * never sent to Figmark - so a person who closes the tab can pick up where
 * they left off. Each copy expires after a few days and is dropped on read.
 */

const PREFIX = 'figmark:draft:';
export const LOCAL_DRAFT_DAYS = 7;

interface Stored<T> { savedAt: number; value: T }

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // Private mode or storage switched off: nothing is kept.
  }
}

/** The copy saved under `key`, unless there is none or it has expired. */
export function readLocalDraft<T>(key: string, days = LOCAL_DRAFT_DAYS): { value: T; savedAt: number } | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored<T>;
    if (!parsed || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > days * 86_400_000) {
      store.removeItem(PREFIX + key);
      return null;
    }
    return { value: parsed.value, savedAt: parsed.savedAt };
  } catch {
    store.removeItem(PREFIX + key);
    return null;
  }
}

export function writeLocalDraft<T>(key: string, value: T): void {
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), value } satisfies Stored<T>));
  } catch {
    // Full or refused: the form still works, it just is not kept.
  }
}

export function clearLocalDraft(key: string): void {
  try {
    storage()?.removeItem(PREFIX + key);
  } catch {
    /* nothing to clear */
  }
}

/** Expired copies from any form, cleared now and then so they do not pile up. */
export function sweepLocalDrafts(days = LOCAL_DRAFT_DAYS): void {
  const store = storage();
  if (!store) return;
  for (let index = store.length - 1; index >= 0; index -= 1) {
    const key = store.key(index);
    if (key?.startsWith(PREFIX)) readLocalDraft(key.slice(PREFIX.length), days);
  }
}
