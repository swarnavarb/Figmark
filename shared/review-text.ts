import { clip } from './clip.js';

/**
 * What a review has to say, in words.
 *
 * Stars alone tell the next buyer nothing they can check: a five with no
 * reason is indistinguishable from a friend's five, and a one with no reason
 * cannot be answered. So every review - after an order, on a shop's or a
 * person's page, on a forwarder's or a studio's parcel, on a product - carries
 * a comment, and the comment has to be something a person wrote about the
 * trade: not "asdf", not "good good good good", not a row of dots.
 *
 * One check, used by the API (which refuses) and the app (which says why under
 * the box as you type), so the button is never offered for words the server
 * would turn down.
 */

export const REVIEW_MAX_CHARS = 2000;

/** Runs of four keys side by side on a keyboard: what a hand mashing the keys leaves behind. */
const MASH = [
  'qwer', 'wert', 'asdf', 'sdfg', 'dfgh', 'fghj', 'ghjk', 'hjkl', 'zxcv', 'xcvb', 'cvbn', 'vbnm', 'yuio', 'uiop',
  'poiu', 'lkjh', 'kjhg', 'jhgf', 'hgfd', 'gfds', 'fdsa', 'mnbv', 'nbvc', 'bvcx', 'vcxz', 'rewq', 'qazw', 'wsxe',
];

/** A letter or a digit in any script: something that can be read. */
const READABLE = /[\p{L}\p{M}\p{N}]/u;

function wordsOf(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{M}\p{N}']+/u).filter(Boolean);
}

/**
 * Why these words cannot be posted as a review, in a line the box can show -
 * or null when they are fine.
 *
 * Any language, any length: "Good", "बढ़िया" and a page-long story all pass.
 * What is refused is a box left empty or filled with noise - only symbols or
 * emoji, a key held down, the same word over and over, or keys mashed at random.
 */
export function reviewTextProblem(raw: string | null | undefined): string | null {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return 'Write something about how it went - stars alone do not tell the next person anything.';
  if (text.length > REVIEW_MAX_CHARS) return `Keep it under ${REVIEW_MAX_CHARS} characters.`;
  if (![...text].some((ch) => READABLE.test(ch))) {
    return 'Say it in words - symbols and emoji alone cannot be read as a review.';
  }
  if (/(\p{L})\1{4,}/u.test(text)) return 'That has a key held down. Write it the way you would say it.';

  const words = wordsOf(text);
  if (words.length >= 4 && new Set(words).size / words.length < 0.4) {
    return 'That repeats itself. Say what was good or bad about it, in your own words.';
  }
  if (words.some((word) => MASH.some((run) => word.includes(run)))) {
    return 'That looks like keys pressed at random. Write what you thought of it.';
  }
  return null;
}

/** Tidy a review comment for keeping: one space between words, trimmed, capped. */
export function cleanReviewText(raw: string | null | undefined, max = REVIEW_MAX_CHARS): string {
  return clip((raw ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(), max);
}
