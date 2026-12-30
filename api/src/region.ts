import { clip } from '../../shared/clip.js';
import { config } from './config.js';
import { askOutside } from './outside.js';

/**
 * Where a request probably comes from, as a dispatch region: "Pune, MH".
 *
 * Read from the IP address on the server, so the browser never asks to share
 * a location - the app's Permissions-Policy switches geolocation off entirely.
 * It is only ever a pre-filled guess the seller can change.
 *
 * One lookup per address: answers (and failures) are kept for a day, so a
 * shop opened twice from the same network costs nothing the second time.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; region: string | null }>();

/** Addresses that say nothing about a place: loopback, private, link-local. */
export function isPrivateIp(ip: string): boolean {
  if (!ip || ip === 'unknown') return true;
  if (ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(ip.replace(/^::ffff:/, ''));
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** The lookup's answer as a region: city and state code in India, city and country elsewhere. */
export function regionFrom(answer: {
  error?: boolean; city?: string | null; region_code?: string | null; region?: string | null;
  country_code?: string | null; country_name?: string | null;
} | null): string | null {
  if (!answer || answer.error) return null;
  const city = answer.city?.trim();
  if (!city) return null;
  const tail = answer.country_code === 'IN'
    ? answer.region_code?.trim() || answer.region?.trim()
    : answer.country_name?.trim();
  return clip(tail ? `${city}, ${tail}` : city, 60);
}

/**
 * The address to place a request by - not the one to rate-limit by.
 *
 * Behind Static Web Apps the last `x-forwarded-for` hop is the platform's own
 * front end, which sits in the app's Azure region: placing that address
 * pre-filled the data centre's city (Hong Kong) for everyone. The first public hop is the visitor's own connection.
 * A caller could forge it, but all it buys them is a wrong guess in their own
 * pre-filled box, so here (unlike `clientIp`) it is the one to believe.
 */
export function placeIp(headers: { get(name: string): string | null }, fallback: string): string {
  const hops = (headers.get('x-forwarded-for') ?? '').split(',')
    .map((hop) => hop.trim().replace(/^\[([^\]]+)\](?::\d+)?$/, '$1').replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, '$1'))
    .filter(Boolean);
  return hops.find((hop) => !isPrivateIp(hop)) ?? fallback;
}

export async function guessRegion(ip: string): Promise<string | null> {
  if (!config.regionGuess || isPrivateIp(ip)) return null;
  const hit = cache.get(ip);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.region;
  let region: string | null = null;
  try {
    const response = await askOutside('ipapi', `https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
      headers: { 'user-agent': 'figmark' },
    }, 2000);
    if (response.ok) region = regionFrom(await response.json() as Parameters<typeof regionFrom>[0]);
  } catch {
    region = null;
  }
  if (cache.size > 5000) cache.clear();
  cache.set(ip, { at: Date.now(), region });
  return region;
}
