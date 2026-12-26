import type { ReactNode } from 'react';

/**
 * The icon set, drawn.
 *
 * One family, one stroke weight, one viewBox, taking `currentColor` so an icon
 * is the colour of the thing it sits in. That is the whole reason this exists
 * rather than a library: the app is built around six hues that icons have to
 * inherit, and emoji cannot inherit anything.
 *
 * The alternative considered was @phosphor-icons/react. It is a better set than
 * this one, but it is a dependency in an app whose only runtime dependencies
 * are React and the router, for perhaps thirty glyphs. Drawing them costs one
 * file and no bytes at install time.
 *
 * Paths are laid out on a 24-grid with a 1.7 stroke, which matches the tab bar
 * glyphs that were already drawn this way.
 */
export type IconName =
  | 'search' | 'play' | 'eye' | 'target' | 'compose' | 'heart' | 'plus' | 'back' | 'check' | 'close' | 'chevron'
  | 'tag' | 'bolt' | 'lock' | 'bell' | 'message' | 'mail' | 'megaphone'
  | 'plane' | 'bank' | 'star' | 'grip' | 'up' | 'down' | 'left' | 'right'
  | 'box' | 'truck' | 'users' | 'spark' | 'forum' | 'send' | 'image' | 'camera'
  | 'trash' | 'sort' | 'filter' | 'settings' | 'external' | 'home' | 'phone'
  | 'share' | 'repost' | 'more' | 'poll' | 'smile' | 'link' | 'copy' | 'rising'
  | 'bookmark' | 'trophy' | 'mute' | 'hide' | 'dna'
  | 'bag' | 'wallet' | 'layers' | 'wrench' | 'scale' | 'receipt' | 'ticket' | 'book' | 'file' | 'logout' | 'motion' | 'user' | 'undo';

const PATHS: Record<IconName, ReactNode> = {
  // Two strands and their rungs, for a product's DNA.
  dna: (<><path d="M7 3c0 6 10 6 10 12s-10 3-10 6M17 3c0 6-10 6-10 12s10 3 10 6" /><path d="M8.6 7h6.8M8.6 17h6.8M10 12h4" /></>),
  // A ribbon marker, for keeping a post to read again.
  bookmark: <path d="M6.4 3.6h11.2v17l-5.6-4-5.6 4Z" />,
  // A cup, for the week's best.
  trophy: (<><path d="M7.6 4h8.8v5.2a4.4 4.4 0 0 1-8.8 0Z" /><path d="M7.6 6H4.4a3.2 3.2 0 0 0 3.6 4.4M16.4 6h3.2a3.2 3.2 0 0 1-3.6 4.4M12 13.6V17M8.4 20.4h7.2M9.6 17h4.8" /></>),
  // A speaker with a cross, for hearing less of somebody.
  mute: (<><path d="M4 9.6h3.6L12.4 5.6v12.8L7.6 14.4H4Z" /><path d="m15.6 9.6 4.8 4.8M20.4 9.6l-4.8 4.8" /></>),
  // An eye with a stroke through it, for putting a post out of sight.
  hide: (<><path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6Z" /><circle cx="12" cy="12" r="2.6" /><path d="M4 20 20 4" /></>),
  play: <path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.4-7.2a.8.8 0 0 0 0-1.4L8.2 4.1a.8.8 0 0 0-1.2.7Z" />,
  eye: (<><path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6Z" /><circle cx="12" cy="12" r="2.6" /></>),
  search: (<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
  heart: <path d="M12 20s-7-4.5-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.5-7 9-7 9Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M15 19l-7-7 7-7" />,
  // An arrow turning back on itself, for taking a step back.
  undo: (<><path d="M9 14 4.4 9.4 9 4.8" /><path d="M4.8 9.4h9.6a5.4 5.4 0 0 1 0 10.8h-3.6" /></>),
  check: <path d="m5 13 4 4L19 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  // A price tag, for listing something.
  tag: (<><path d="M3.6 11.2V4.4a.8.8 0 0 1 .8-.8h6.8L20.4 12l-7.6 7.6Z" /><circle cx="8" cy="8" r="1.6" /></>),
  // A bolt, for power selling.
  bolt: <path d="M13.4 2.6 4.8 13.4h6L10.6 21.4 19.2 10.6h-6Z" />,
  lock: (<><rect x="4.4" y="10.4" width="15.2" height="10.4" rx="2" /><path d="M8 10.4V7.2a4 4 0 0 1 8 0v3.2" /></>),
  bell: (<><path d="M18.4 15.2V10.6a6.4 6.4 0 1 0-12.8 0v4.6L4 17.6h16Z" /><path d="M9.8 20.4a2.4 2.4 0 0 0 4.4 0" /></>),
  message: <path d="M20 11.8a7 7 0 0 1-9.9 6.4L5 19.8l1.6-4.4A7 7 0 1 1 20 11.8Z" />,
  mail: (<><rect x="3" y="5.2" width="18" height="13.6" rx="2" /><path d="m3.6 6.6 8.4 6.2 8.4-6.2" /></>),
  megaphone: (<><path d="M4 10v4a1.6 1.6 0 0 0 1.6 1.6H8l7.6 4.2V4.2L8 8.4H5.6A1.6 1.6 0 0 0 4 10Z" /><path d="M18.6 9.2a4 4 0 0 1 0 5.6" /></>),
  plane: <path d="M20.6 3.4 3.8 10.2l5.6 2.2m11.2-9-9 11.4m9-11.4-6 15.2-2.2-5.2-2.8 3.4v-4.6" />,
  bank: (<><path d="M3.6 9.6 12 4.4l8.4 5.2M5.2 9.6v8.8m4.4-8.8v8.8m4.8-8.8v8.8m4.4-8.8v8.8M3.4 20h17.2" /></>),
  star: <path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8Z" />,
  grip: <path d="M4 8h16M4 12h16M4 16h16" />,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  left: <path d="m15 6-6 6 6 6" />,
  right: <path d="m9 6 6 6-6 6" />,
  box: (<><path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z" /><path d="m4 8.5 8 4.5 8-4.5M12 13v7" /></>),
  // A handset, for calling a customer.
  phone: <path d="M5.2 3.6h3.4l1.6 4.2-2.2 1.4a11 11 0 0 0 6.8 6.8l1.4-2.2 4.2 1.6v3.4a1.6 1.6 0 0 1-1.6 1.6A16.6 16.6 0 0 1 3.6 5.2a1.6 1.6 0 0 1 1.6-1.6Z" />,
  truck: (<><path d="M3 6.6h10.4v10H3ZM13.4 10h3.8l2.8 3v3.6h-6.6" /><circle cx="7" cy="18" r="1.8" /><circle cx="16.6" cy="18" r="1.8" /></>),
  users: (<><circle cx="9" cy="8.4" r="3.2" /><path d="M3.6 19.4a5.4 5.4 0 0 1 10.8 0" /><path d="M16 5.6a3.2 3.2 0 0 1 0 6M17.4 19.4a5.4 5.4 0 0 0-2-4.2" /></>),
  // A six-point spark, for "everything" and for anything new.
  spark: <path d="M12 3v18M3 12h18M6 6l12 12M18 6 6 18" />,
  forum: (<><path d="M4 5.6h12.8v8.8H8.8L4 17.6Z" /><path d="M8.4 17.6v1.2h7.2l4 2.8v-9.2h-2.8" /></>),
  send: <path d="M4.4 12 20 4.4l-4 15.2-4-6.2Zm7.6 1.4L20 4.4" />,
  image: (<><rect x="3.4" y="5" width="17.2" height="14" rx="2" /><circle cx="8.6" cy="10" r="1.6" /><path d="m4.4 17.4 5-4.6 4.4 3.6 2.8-2.4 4 3.4" /></>),
  // A camera, for searching with a photo.
  camera: (<><path d="M4.4 8.2a1.6 1.6 0 0 1 1.6-1.6h2.2l1.6-2.2h4.4l1.6 2.2H18a1.6 1.6 0 0 1 1.6 1.6v9.6A1.6 1.6 0 0 1 18 19.4H6a1.6 1.6 0 0 1-1.6-1.6Z" /><circle cx="12" cy="12.6" r="3.4" /></>),
  trash: (<><path d="M4.8 7.2h14.4M9.6 7.2V5.4a1.2 1.2 0 0 1 1.2-1.2h2.4a1.2 1.2 0 0 1 1.2 1.2v1.8" /><path d="M6.6 7.2 7.6 19a1.6 1.6 0 0 0 1.6 1.4h5.6A1.6 1.6 0 0 0 16.4 19l1-11.8" /></>),
  sort: <path d="M7 4.6v14.8M7 19.4l-3-3M17 19.4V4.6M17 4.6l3 3" />,
  settings: (<><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.4" /><circle cx="8" cy="17" r="2.4" /></>),
  filter: <path d="M3.6 5.4h16.8l-6.6 7.6v6l-3.6 2v-8Z" />,
  external: (<><path d="M14 4.6h5.4V10" /><path d="m19.4 4.6-8 8" /><path d="M18 14v4.6a1.4 1.4 0 0 1-1.4 1.4H5.6a1.4 1.4 0 0 1-1.4-1.4V7.4A1.4 1.4 0 0 1 5.6 6H10" /></>),
  home: (<><path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v9.4h12V10" /><path d="M10 19.4v-6h4v6" /></>),
  share: (<><path d="M12 15V3.6" /><path d="m7.6 8 4.4-4.4L16.4 8" /><path d="M5 12.4v6.2A1.4 1.4 0 0 0 6.4 20h11.2a1.4 1.4 0 0 0 1.4-1.4v-6.2" /></>),
  repost: (<><path d="M5 10.4V9a3 3 0 0 1 3-3h11" /><path d="m16 3 3 3-3 3" /><path d="M19 13.6V15a3 3 0 0 1-3 3H5" /><path d="m8 21-3-3 3-3" /></>),
  more: (<><circle cx="5.6" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="18.4" cy="12" r="1.3" /></>),
  poll: (<><path d="M4.4 19.6h15.2" /><path d="M7 16.4V10M12 16.4V5.4M17 16.4v-3.6" /></>),
  smile: (<><circle cx="12" cy="12" r="8.4" /><path d="M8.6 14.2a4 4 0 0 0 6.8 0" /><path d="M9.2 9.6h.01M14.8 9.6h.01" /></>),
  link: (<><path d="M10.4 13.6a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.2 1.2" /><path d="M13.6 10.4a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.2-1.2" /></>),
  copy: (<><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></>),
  /** In search of: a crosshair, since the magnifier already means "search this site". */
  target: (<><circle cx="12" cy="12" r="7.6" /><circle cx="12" cy="12" r="2.4" /><path d="M12 2.4v3.4M12 18.2v3.4M2.4 12h3.4M18.2 12h3.4" /></>),
  compose: (<><path d="M4.4 19.6h15.2" /><path d="M14.8 5.2l3.2 3.2-8.8 8.8H6v-3.2Z" /></>),
  /** A new post climbing: a line going up and to the right. */
  rising: (<><path d="m3.6 17.4 5.6-5.6 3.8 3.8 7.4-7.4" /><path d="M14.6 8.2h5.8v5.8" /></>),
  // The profile menu's set (AppShell ProfileMenu).
  bag: (<><path d="M5.2 8h13.6l-1 11.2a1.6 1.6 0 0 1-1.6 1.4H7.8a1.6 1.6 0 0 1-1.6-1.4Z" /><path d="M9 10.4V6.8a3 3 0 0 1 6 0v3.6" /></>),
  wallet: (<><path d="M4 7.2A2.4 2.4 0 0 1 6.4 4.8h10.4v2.4" /><rect x="4" y="7.2" width="16" height="12" rx="2.4" /><path d="M20 11.2h-3.6a2 2 0 0 0 0 4H20" /></>),
  layers: (<><path d="m12 3.6 8.4 4.4-8.4 4.4L3.6 8Z" /><path d="m3.6 12 8.4 4.4 8.4-4.4M3.6 16l8.4 4.4 8.4-4.4" /></>),
  wrench: <path d="M14.6 4.2a4.6 4.6 0 0 0-5 6.2L4.4 15.6a2.1 2.1 0 0 0 3 3l5.2-5.2a4.6 4.6 0 0 0 6.2-5l-2.8 2.8-2.6-.6-.6-2.6Z" />,
  scale: (<><path d="M12 4v16M8 20h8M5.6 7.2h12.8M12 4.8v2.4" /><path d="m5.6 7.2-2.4 6a2.6 2.6 0 0 0 4.8 0ZM18.4 7.2l-2.4 6a2.6 2.6 0 0 0 4.8 0Z" /></>),
  receipt: (<><path d="M6 3.6h12v16.8l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4Z" /><path d="M9 8.4h6M9 12h6M9 15.6h3.6" /></>),
  ticket: (<><path d="M3.6 9.6V8a1.6 1.6 0 0 1 1.6-1.6h13.6A1.6 1.6 0 0 1 20.4 8v1.6a2.4 2.4 0 0 0 0 4.8V16a1.6 1.6 0 0 1-1.6 1.6H5.2A1.6 1.6 0 0 1 3.6 16v-1.6a2.4 2.4 0 0 0 0-4.8Z" /><path d="M14.4 8.4v1.2M14.4 11.4v1.2M14.4 14.4v1.2" /></>),
  book: (<><path d="M12 6.4c-1.8-1.4-4.4-2-7.6-1.6v13.6c3.2-.4 5.8.2 7.6 1.6 1.8-1.4 4.4-2 7.6-1.6V4.8c-3.2-.4-5.8.2-7.6 1.6Z" /><path d="M12 6.4V20" /></>),
  file: (<><path d="M13.6 3.6H7.2a1.6 1.6 0 0 0-1.6 1.6v13.6a1.6 1.6 0 0 0 1.6 1.6h9.6a1.6 1.6 0 0 0 1.6-1.6V8.4Z" /><path d="M13.6 3.6v4.8h4.8M9.2 12.8h5.6M9.2 16h4" /></>),
  logout: (<><path d="M14 4.4H7.2a1.6 1.6 0 0 0-1.6 1.6v12a1.6 1.6 0 0 0 1.6 1.6H14" /><path d="M10.4 12h9.6M16.8 8.4 20.4 12l-3.6 3.6" /></>),
  motion: (<><path d="M3.6 9.2c2.8-2.4 5.6-2.4 8.4 0s5.6 2.4 8.4 0" /><path d="M3.6 14.8c2.8-2.4 5.6-2.4 8.4 0s5.6 2.4 8.4 0" /></>),
  user: (<><circle cx="12" cy="8.4" r="3.6" /><path d="M4.8 20c.8-3.6 3.6-5.6 7.2-5.6s6.4 2 7.2 5.6" /></>),
};

/** Glyphs that read better filled than stroked. */
const FILLED: ReadonlySet<IconName> = new Set<IconName>(['heart', 'star', 'bolt', 'filter']);

export function Icon({ name, size = 16, className }: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const filled = FILLED.has(name);
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? 1.2 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
