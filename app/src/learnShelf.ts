import type { LearnDoc, LearnSection, LearnTab } from '@shared/learn';

/**
 * Which parts of the Learn guide this device has read: guide id to section ids.
 *
 * Kept on the device only. It is a toy shelf, not a record of anything: nobody
 * else sees it, it earns nothing, and clearing it costs nothing.
 */
export type LearnRead = Record<string, string[]>;

const KEY = 'figmark:learn:read';

export function loadRead(): LearnRead {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw)
      .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
      .map(([tab, ids]) => [tab, ids.filter((id): id is string => typeof id === 'string')]));
  } catch {
    return {};
  }
}

export function saveRead(read: LearnRead): void {
  try {
    if (Object.keys(read).length) localStorage.setItem(KEY, JSON.stringify(read));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage refused: it holds for this visit.
  }
}

/** The parts of a guide that are read, counting only ones it still has. */
export function readIn(read: LearnRead, tab: LearnTab): Set<string> {
  const ids = Object.prototype.hasOwnProperty.call(read, tab.id) ? read[tab.id]! : [];
  return new Set(tab.sections.filter((section) => ids.includes(section.id)).map((section) => section.id));
}

/** Every part read, so its toy is out of the box. A guide with no parts has nothing to free. */
export function isFree(read: LearnRead, tab: LearnTab): boolean {
  return tab.sections.length > 0 && readIn(read, tab).size === tab.sections.length;
}

/** The next guide whose toy is still in its box, going round from this one. */
export function nextStuck(doc: LearnDoc, read: LearnRead, from: string): LearnTab | null {
  const at = doc.tabs.findIndex((tab) => tab.id === from);
  const round = [...doc.tabs.slice(at + 1), ...doc.tabs.slice(0, Math.max(0, at))];
  return round.find((tab) => tab.sections.length > 0 && !isFree(read, tab)) ?? null;
}

export interface Word { word: string; means: string }

/**
 * The words a section explains, when it is a list of them ("- **Lot**: one big
 * shipment"). They make a quick game, so a meaning that gives its own word
 * away is left out, and too few to choose between make no game at all.
 */
export function wordsIn(section: LearnSection): Word[] {
  const words = [...section.body.matchAll(/^[-•] \*\*([^*]+)\*\*: (.+)$/gm)]
    .map((match) => {
      const means = match[2]!.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').split(/(?<=[.!?])\s/)[0]!;
      return { word: match[1]!.trim(), means: means.charAt(0).toUpperCase() + means.slice(1) };
    })
    .filter(({ word, means }) => !means.toLowerCase().includes(word.toLowerCase()));
  return words.length >= 4 ? words : [];
}
