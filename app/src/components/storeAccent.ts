import { type CSSProperties } from 'react';


/**
 * The pieces every service-store screen is built from.
 *
 * A store wears one of the app's six hues as its accent, set as custom
 * properties on the element so every child - the mark, the cover, a ticket's
 * stub - takes it without being told. Nothing here invents a colour.
 */

const TEXT_INK: Record<string, string> = {
  violet: 'var(--violet-text)', blue: 'var(--blue-text)', pink: 'var(--pink-text)',
  aqua: 'var(--aqua)', lime: 'var(--lime)', coral: 'var(--coral)',
};

/** A store's accent, as the custom properties its screens read. */
export function accentStyle(accent: string | null | undefined): CSSProperties {
  const hue = accent && TEXT_INK[accent] ? accent : 'violet';
  return {
    '--sk': `var(--${hue === 'violet' ? 'violet-lit' : hue})`,
    '--sk-soft': `var(--${hue}-soft)`,
    '--sk-line': `var(--${hue}-line)`,
    '--sk-text': TEXT_INK[hue],
  } as CSSProperties;
}
