/**
 * The words Figmark itself writes under a share card: a medal, a level, an
 * invite, a shop. A post that starts with one of them
 * carries a picture Figmark drew - an achievement or a card, never a photo of
 * something for sale - so it gets no Product DNA, and nobody is asked about it.
 *
 * Posts made from the share sheet since cards were marked say so as they are
 * posted; these words are how the ones from before are known, without doubt.
 * Each line here matches one caption in the app; `scripts/smoke-dna.mjs` checks them.
 */
const SHARE_CAPTIONS: readonly RegExp[] = [
  // MedalDialog: "🥇 I finished 1st on the Action figures leaderboard on Figmark in November 2026!"
  /^\S{0,4}\s*I finished (?:1st|2nd|3rd) on the .{1,60} leaderboard on Figmark in /u,
  // Quest: "Just hit level 4 (Collector) on Figmark ⭐ Come play - …"
  /^Just hit level \d+ \(.{1,40}\) on Figmark ⭐/u,
  // A shop's card: "We're on Figmark 🏪 Follow …", "Follow … on Figmark 🏪 for pre-orders and new drops."
  /^We're on Figmark 🏪 Follow /u,
  /^Follow .{1,80} on Figmark 🏪 for pre-orders and new drops\./u,
  /^Check out .{1,80} on Figmark - my go-to for imports 🏪/u,
  // Invites, for shops and for buyers.
  /^Selling imports\? (?:Run your pre-orders|Open a shop) on Figmark/,
  /^Join me on Figmark - pre-orders from verified/,
];

/** Whether a post's words are a caption Figmark wrote for one of its own share cards. */
export function isShareCaption(text: string | null | undefined): boolean {
  const start = (text ?? '').trimStart().slice(0, 400);
  return start.length > 0 && SHARE_CAPTIONS.some((pattern) => pattern.test(start));
}

/** What a share card is called where its Product DNA would be. */
export const CARD_NOTE = 'Figmark achievement card · no Product DNA';
