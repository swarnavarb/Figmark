/**
 * Whether this browser has been through the welcome tour.
 *
 * A first-time visitor lands on /welcome: the tour, then Google, WhatsApp,
 * Aadhaar and the profile. Once they have seen the tour, coming back to sign
 * in shows only the sign-in step - nobody wants the pitch twice. Kept in
 * localStorage so it outlives the tab; a private window that refuses storage
 * simply sees the slides again.
 */
const SEEN_KEY = 'figmark.onboarded';
const DRAFT_KEY = 'figmark.welcome.draft';

export function hasOnboarded(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Opening the front page for the first time, as far as this browser knows before the session answers. */
export function atTheDoor(): boolean {
  try {
    return window.location.pathname === '/' && window.localStorage.getItem('figmark:member') !== '1' && !hasOnboarded();
  } catch {
    return false;
  }
}

export function markOnboarded(): void {
  try {
    window.localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage refused: the slides come back next visit, nothing breaks */
  }
}

/** Asked for the tour again: the next /welcome starts with it. */
export function forgetOnboarded(): void {
  try {
    window.localStorage.removeItem(SEEN_KEY);
  } catch {
    /* storage refused: there was nothing to forget */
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
