/**
 * Keeps the site's API from falling asleep.
 *
 * Azure puts an API nobody has used for a while to sleep, and the next visitor
 * waits for it to start: seven to ten seconds, measured on the live sites. A
 * request every five minutes is enough to stop that, so the clock makes one.
 *
 * The address is written into the clock app's package.json when it is
 * deployed (see the clock deploys in the workflow). Anywhere else there is
 * none and nothing is asked.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Longer than a start takes, so the run that finds the API asleep sees it wake. */
const WAKE_TIMEOUT_MS = 20_000;

/** The site this clock belongs to, or null where the deploy named none. */
export function siteAddress(packageFile = join(__dirname, '../../../package.json')): string | null {
  try {
    const { figmarkSite } = JSON.parse(readFileSync(packageFile, 'utf8')) as { figmarkSite?: unknown };
    return typeof figmarkSite === 'string' && figmarkSite.startsWith('https://') ? figmarkSite.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

/** Ask the site's API for its health. Throws if it does not answer well. */
export async function keepAwake(site: string | null, timeoutMs = WAKE_TIMEOUT_MS): Promise<void> {
  if (!site) return;
  const answer = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
  await answer.arrayBuffer();
  if (!answer.ok) throw new Error(`the site answered ${answer.status}`);
}
