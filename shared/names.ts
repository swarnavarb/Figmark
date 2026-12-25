/**
 * The name other people see. An account that ticked "Show only my first name"
 * keeps its whole name in `fullName`, and `displayName` - which every public
 * page, post and notification reads - holds only the first.
 */

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'shri', 'sri', 'smt', 'kumari']);

/** The first real word of a name: "Dr. K. Priya Nair" is Priya, and "R K" is R. */
export function firstNameOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const bare = (word: string) => word.replace(/[^\p{L}\p{M}]/gu, '');
  return words.find((word) => bare(word).length > 1 && !TITLES.has(bare(word).toLowerCase())) ?? words[0] ?? '';
}

type Named = { displayName: string; fullName?: string | null };

/** Their whole name, for themselves and for operators. */
export const fullNameOf = (user: Named): string => user.fullName ?? user.displayName;

/** Give an account a new name, keeping its choice of what others see. */
export function setName(user: Named, name: string): void {
  const short = user.fullName != null;
  user.fullName = short ? name : null;
  user.displayName = short ? firstNameOf(name) : name;
}

export function showFirstNameOnly(user: Named, on: boolean): void {
  const name = fullNameOf(user);
  user.fullName = on ? name : null;
  user.displayName = on ? firstNameOf(name) : name;
}
