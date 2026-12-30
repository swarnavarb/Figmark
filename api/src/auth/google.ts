import { clip } from '../../../shared/clip.js';
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';
import { config } from '../config.js';
import { AuthError } from './errors.js';
import { logError } from '../log.js';
import { askOutside } from '../outside.js';

/**
 * "Continue with Google": checking the ID token Google's button hands the page.
 *
 * The browser only carries it; nothing in it is believed until Google's own
 * signature over it holds, it was made for this site's client ID, and it has
 * not expired. No client secret is involved: an ID token is checked with
 * Google's published keys, so there is nothing here to leak.
 */

const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
/** Clocks on two machines are never quite the same. */
const SKEW_SECONDS = 60;
/** An unknown key id asks Google again at most this often, so junk tokens cannot make us hammer it. */
const REFETCH_MS = 60_000;

export interface GoogleIdentity {
  /** Google's permanent id for the person. Their email can change; this does not. */
  sub: string;
  email: string;
  name: string;
  /**
   * Whether Google itself runs the mailbox (Gmail, or a Workspace domain).
   * For any other address Google only knows it was confirmed once, some time
   * ago, so it is not proof enough to open an existing account by itself.
   */
  ownsMailbox: boolean;
  /** When Google signed it, in ms: a confirmation of something risky has to be fresh. */
  issuedAt: number;
}

let cache: { keys: Map<string, KeyObject>; until: number; fetchedAt: number } | null = null;

async function googleKey(kid: string): Promise<KeyObject | null> {
  const now = Date.now();
  const known = cache && now < cache.until ? cache.keys.get(kid) : undefined;
  if (known) return known;
  if (!cache || now >= cache.until || now - cache.fetchedAt > REFETCH_MS) {
    const response = await askOutside('google-keys', KEYS_URL, {}, 5000);
    if (!response.ok) throw new Error(`Google's keys answered ${response.status}.`);
    const body = (await response.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
    const keys = new Map<string, KeyObject>();
    for (const key of body.keys ?? []) if (key.kid) keys.set(key.kid, createPublicKey({ key, format: 'jwk' }));
    const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    cache = { keys, until: now + maxAge * 1000, fetchedAt: now };
  }
  return cache.keys.get(kid) ?? null;
}

const part = (text: string) => JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Record<string, unknown>;
const refused = () => new AuthError(401, 'google_invalid', 'Google sign-in did not go through. Please try again.');

/** The person behind a Google ID token, or a refusal. */
export async function verifyGoogleToken(credential: unknown): Promise<GoogleIdentity> {
  const clientId = config.googleClientId;
  if (!clientId) throw new AuthError(503, 'google_unconfigured', 'Google sign-in is not switched on here yet. Use your email and password.');
  if (typeof credential !== 'string' || credential.length > 8192) throw refused();
  const pieces = credential.split('.');
  if (pieces.length !== 3) throw refused();
  const [head, body, signature] = pieces as [string, string, string];

  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = part(head);
    claims = part(body);
  } catch {
    throw refused();
  }
  // The algorithm is ours to choose, never the token's.
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw refused();

  let key: KeyObject | null;
  try {
    key = await googleKey(header.kid);
  } catch (err) {
    logError('Google sign-in: could not read Google\'s keys.', err);
    throw new AuthError(503, 'google_unreachable', 'We could not reach Google just now. Please try again in a moment.');
  }
  if (!key || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) throw refused();

  const now = Date.now() / 1000;
  if (!ISSUERS.includes(String(claims.iss)) || claims.aud !== clientId) throw refused();
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_SECONDS < now) {
    throw new AuthError(401, 'google_expired', 'That Google sign-in has expired. Tap Continue with Google again.');
  }
  if (typeof claims.sub !== 'string' || !/^\d{1,64}$/.test(claims.sub)) throw refused();
  const email = String(claims.email ?? '').trim().toLowerCase();
  if (!email.includes('@') || email.length > 254 || claims.email_verified !== true) {
    throw new AuthError(403, 'google_email_unverified', 'Google has not confirmed the email on that account. Confirm it with Google, or use another account.');
  }
  return {
    sub: claims.sub,
    email,
    name: clip(String(claims.name ?? '').trim(), 80),
    issuedAt: typeof claims.iat === 'number' ? claims.iat * 1000 : 0,
    ownsMailbox: email.endsWith('@gmail.com') || (typeof claims.hd === 'string' && claims.hd !== ''),
  };
}
