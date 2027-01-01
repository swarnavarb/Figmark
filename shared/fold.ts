/** Letters that are not a plain one with a mark on it, as people write them without. */
const SPELT: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', ł: 'l', þ: 'th', ı: 'i' };

/** Spell out the letters in SPELT. Expects lowercase. */
export const spellOut = (text: string): string => text.replace(/[ßæœøđðłþı]/g, (letter) => SPELT[letter]!);

/**
 * Text as searches compare it: lowercase, without the accents and the curly
 * quotes people leave off, so "pokemon" finds "Pokémon" and "levi's" finds
 * "Levi’s", whichever way round either was typed.
 *
 * Only the accents of European letters go. The marks of other scripts are part
 * of the word - a Hindi vowel sign, the two strokes that make カ into ガ - and
 * stay. Both sides of a comparison must come through here.
 */
export function foldText(text: string): string {
  return spellOut(text.replace(/[‘’‛ʼ´`]/g, "'").replace(/[“”„]/g, '"').replace(/[‐‑‒–—]/g, '-')
    .toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]+/g, '').normalize('NFC'));
}
