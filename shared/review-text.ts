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

/** Short enough for "Well packed, arrived in 6 days", long enough to say something. */
export const REVIEW_MIN_CHARS = 20;
export const REVIEW_MIN_WORDS = 3;
export const REVIEW_MAX_CHARS = 2000;

/** Runs of four keys side by side on a keyboard: what a hand mashing the keys leaves behind. */
const MASH = [
  'qwer', 'wert', 'asdf', 'sdfg', 'dfgh', 'fghj', 'ghjk', 'hjkl', 'zxcv', 'xcvb', 'cvbn', 'vbnm', 'yuio', 'uiop',
  'poiu', 'lkjh', 'kjhg', 'jhgf', 'hgfd', 'gfds', 'fdsa', 'mnbv', 'nbvc', 'bvcx', 'vcxz', 'rewq', 'qazw', 'wsxe',
];

/** Words that mean "I had nothing to say", on their own. */
const FILLER = new Set([
  'test', 'testing', 'tested', 'abc', 'xyz', 'na', 'nil', 'none', 'nothing', 'ok', 'okay', 'k', 'hmm', 'hm', 'lol',
  'blah', 'bla', 'etc', 'aaa', 'xxx', 'yes', 'no', 'good', 'bad', 'nice', 'fine', 'review', 'comment', 'text',
  'lorem', 'ipsum', 'dolor', 'sit', 'amet',
]);

const LETTER = /[\p{L}\p{M}]/u;

function wordsOf(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{M}\p{N}']+/u).filter(Boolean);
}

/**
 * Why these words cannot be posted as a review, in a line the box can show -
 * or null when they are fine.
 */
export function reviewTextProblem(raw: string | null | undefined): string | null {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return 'Write a few words about how it went - stars alone do not tell the next person anything.';
  if (text.length > REVIEW_MAX_CHARS) return `Keep it under ${REVIEW_MAX_CHARS} characters.`;
  if (text.length < REVIEW_MIN_CHARS) {
    return `A little more, please - at least ${REVIEW_MIN_CHARS} characters about what you got and how it went.`;
  }

  const visible = [...text.replace(/\s/g, '')];
  const letters = visible.filter((ch) => LETTER.test(ch)).length;
  // Emoji and punctuation are welcome alongside words, not instead of them.
  if (letters < REVIEW_MIN_CHARS * 0.6 || letters / visible.length < 0.55) {
    return 'Say it in words - symbols, numbers and emoji alone cannot be read as a review.';
  }

  const words = wordsOf(text).filter((word) => [...word].some((ch) => LETTER.test(ch)));
  const real = words.filter((word) => word.length >= 2);
  if (real.length < REVIEW_MIN_WORDS) return `Use at least ${REVIEW_MIN_WORDS} words - what arrived, how it was packed, how it was dealt with.`;

  if (/(\p{L})\1{3,}/u.test(text)) return 'That has a letter held down. Write it the way you would say it.';

  const distinct = new Set(real);
  if (distinct.size < REVIEW_MIN_WORDS || (real.length >= 4 && distinct.size / real.length < 0.4)) {
    return 'That repeats itself. Say what was good or bad about it, in your own words.';
  }
  if ([...distinct].every((word) => FILLER.has(word))) {
    return 'That does not say anything about this trade yet. What did you get, and how was it?';
  }

  if (real.some((word) => MASH.some((run) => word.includes(run)))) {
    return 'That looks like keys pressed at random. Write a real sentence about it.';
  }

  // Latin-script words of five letters or more with no vowel at all are not words in English or Hinglish.
  const latin = real.filter((word) => /^[a-z']+$/.test(word) && word.length >= 5);
  const voweless = latin.filter((word) => !/[aeiouy]/.test(word)).length;
  if (latin.length > 0 && voweless / Math.max(latin.length, real.length * 0.5) > 0.34) {
    return 'Some of that is not words. Write a real sentence about it.';
  }
  return null;
}

/** Tidy a review comment for keeping: one space between words, trimmed, capped. */
export function cleanReviewText(raw: string | null | undefined, max = REVIEW_MAX_CHARS): string {
  return (raw ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
