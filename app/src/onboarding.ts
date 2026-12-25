/**
 * What this browser remembers about whoever uses it, so the front page opens
 * on the right thing.
 *
 * A first-time visitor lands on /welcome: the tour, then Google, WhatsApp,
 * Aadhaar and the profile. Leaving the tour, to sign in or just to browse,
 * is having seen it - nobody wants the pitch twice. Somebody who has signed in
 * here never needs it, and stays known as a member after logging out. Kept in
 * localStorage so it outlives the tab; a private window that refuses storage
 * simply sees the tour again.
 *
 * The page asks the same before the app is here: keep vite.config.ts in step.
 */
const SEEN_KEY = 'figmark.onboarded';
/** Signed in now, as far as this browser knows before the session answers. */
const MEMBER_KEY = 'figmark:member';
/** Somebody has signed in here at some point. Never who: the phone may be shared. */
const RETURNING_KEY = 'figmark.returning';
const DRAFT_KEY = 'figmark.welcome.draft';

/** Seen since the page loaded, so a browser that refuses storage can still leave the tour. */
let seenNow = false;

function isSet(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** Whether somebody has had an account on this browser, signed in or not. */
export function isReturning(): boolean {
  // A session that ended while they were away still says member until rememberMember() runs.
  return isSet(RETURNING_KEY) || isSet(MEMBER_KEY);
}

export function hasOnboarded(): boolean {
  return seenNow || isSet(SEEN_KEY) || isReturning();
}

/** Opening the front page for the first time, as far as this browser knows before the session answers. */
export function atTheDoor(): boolean {
  return window.location.pathname === '/' && !hasOnboarded();
}

export function markOnboarded(): void {
  seenNow = true;
  try {
    window.localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage refused: the slides come back next visit, nothing breaks */
  }
}

/** The session has answered: which first screen the next visit opens on. */
export function rememberMember(signedIn: boolean): void {
  try {
    if (signedIn || isReturning()) window.localStorage.setItem(RETURNING_KEY, '1');
    if (signedIn) window.localStorage.setItem(MEMBER_KEY, '1');
    else window.localStorage.removeItem(MEMBER_KEY);
  } catch {
    /* storage refused: every visit opens on a newcomer's */
  }
}

/** The account part-way through the steps, and which of them it put off, so a reload carries on. */
export interface WelcomeProgress<Step extends string = string> { userId: string; later: Step[] }

export function readWelcomeStep<Step extends string>(userId: string): WelcomeProgress<Step> | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? 'null') as WelcomeProgress<Step> | null;
    return saved?.userId === userId && Array.isArray(saved.later) ? saved : null;
  } catch {
    return null;
  }
}

export function saveWelcomeStep(progress: WelcomeProgress | null): void {
  try {
    if (progress === null) window.localStorage.removeItem(DRAFT_KEY);
    else window.localStorage.setItem(DRAFT_KEY, JSON.stringify(progress));
  } catch {
    /* best effort */
  }
}
