/**
 * Whether this is a mouse-and-keyboard machine. A field that takes the focus
 * as it appears saves a click there; on a phone it throws the keyboard over
 * the screen the person was about to read.
 */
export const HAS_KEYBOARD = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
