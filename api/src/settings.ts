import { DEFAULT_SETTINGS, cleanSettings, type MarketSettings } from '../../shared/settings.js';
import type { getRepository } from './data/index.js';

/**
 * The live marketplace settings, as the operators last saved them.
 *
 * Read from the store on every call rather than cached: it is one point read,
 * and a cached copy would keep the old number on every warm worker until it
 * happened to restart - which is exactly the kind of "I changed it and nothing
 * happened" an operator cannot see from the console.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export const SETTINGS_ID = 'settings';

/**
 * The decision window used to default to five days, and saving any setting
 * stored that five with the rest. A copy from before the default became two
 * is read as the default; five saved since is an operator's choice and stands.
 */
const OLD_DECISION_DAYS = 5;
const DECISION_DAYS_CHANGED = '2026-12-25T00:00:00.000Z';

export async function marketSettings(repository: Repo): Promise<MarketSettings> {
  const saved = await repository.getSiteContent(SETTINGS_ID);
  if (!saved) return { ...DEFAULT_SETTINGS, updatedAt: null, updatedBy: null };
  // Re-checked on the way out: a copy that no longer passes (the range
  // tightened since it was saved) falls back to the default, never to nothing.
  const cleaned = cleanSettings(saved.data);
  if ('error' in cleaned) return { ...DEFAULT_SETTINGS, updatedAt: null, updatedBy: null };
  if (cleaned.settings.decisionDays === OLD_DECISION_DAYS && (saved.updatedAt ?? '') < DECISION_DAYS_CHANGED) {
    cleaned.settings.decisionDays = DEFAULT_SETTINGS.decisionDays;
  }
  return { ...cleaned.settings, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy };
}

export async function autoReleaseDays(repository: Repo): Promise<number> {
  return (await marketSettings(repository)).autoReleaseDays;
}
