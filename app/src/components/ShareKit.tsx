import { Suspense, useCallback, useState, type ReactNode } from 'react';
import type { ShareKind } from '@shared/models';
import { api } from '../api';
import { inviteCodeFor } from './inviteCode';
import type { Moment, MomentBadge } from './momentCard';
import { onDemand } from '../onDemand';

export { inviteCodeFor };

/** The sheet and the drawing of its picture, fetched when somebody shares. */
const Sheet = onDemand(() => import('./ShareSheet').then((module) => module.ShareSheet), 'box');

/*
 * Sharing out of the app, in one place.
 *
 * Anything worth showing off - a spot booked in a pre-order, a haul, a
 * delivery, a sale, a level, a pull, a shop, an invite - opens the same sheet:
 * a picture drawn for it on the spot, and ways out. Share hands the phone
 * the picture and the message with the link together, so a WhatsApp chat gets
 * both; WhatsApp sends the message alone, and its link unfolds into a preview
 * card with the item's photo; Save keeps the picture; Copy takes the link.
 * Post in Figmark puts it on your feed, in a forum or in a shop's channel,
 * without leaving the app: an item or a page goes as its link alone, drawn
 * there as its card (see `LinkCard`) rather than stored again as a picture;
 * a level or a pull, which no card can show, goes with its picture.
 * Every link carries the sharer's invite or affiliate code, so whoever it
 * reaches - and whatever they buy - counts for them.
 */

/**
 * Where the link should lead. `drive` is a running Spread the word (its
 * `driveTag`): a new account made through the link counts toward it.
 */
export type ShareLink =
  | { to: 'item'; listingId: string; moment?: ShareKind; affiliate?: boolean; own?: boolean; drive?: string }
  | { to: 'page'; handle: string; drive?: string }
  | { to: 'invite'; seller?: boolean };

export interface ShareSpec {
  kind: ShareKind;
  /**
   * Everything the picture says. The byline and the badge at its foot default
   * to the sharer and their level; an item's picture passes its shop instead.
   */
  moment: Omit<Moment, 'byline' | 'kind'> & { byline?: string };
  link: ShareLink;
  /** What WhatsApp and the share sheet send with it; the link is added at the end. */
  caption: string;
  /** The item, shop or code, for the share log. */
  target?: string | null;
  /** The shop this counts for, when the sharer runs it. */
  storeId?: string | null;
  /** Post the picture in Figmark even when the link draws a card of its own: a medal, which the page's card cannot show. */
  postPicture?: boolean;
  /**
   * Where people in Figmark can take part, posted in place of the share link:
   * a medal's board. A post in Figmark is read by people already on it, so
   * the invite link means nothing there; this is shown as a pressable line.
   */
  join?: string;
}

/* ── Links ──────────────────────────────────────────────────────────────── */

/** The full address a share link opens, with the sharer's invite (and affiliate or drive) on it. */
export async function linkFor(link: ShareLink, userId: string | null): Promise<string> {
  const origin = window.location.origin;
  const code = await inviteCodeFor(userId);
  const withInvite = (path: string, extra: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
    if (code) query.set('i', code);
    const suffix = query.toString();
    return `${origin}${path}${suffix ? `?${suffix}` : ''}`;
  };

  if (link.to === 'item') {
    // An item that pays whoever shares it goes out on the sharer's own
    // affiliate link: the same preview, and a sale through it earns.
    // A drive counts sign-ups through the invite, so a drive link stays one.
    if (link.affiliate && userId && !link.own && !link.drive) {
      try {
        const { path } = await api.affiliateLink(link.listingId);
        return `${origin}${path}${link.moment ? `?m=${link.moment}` : ''}`;
      } catch {
        // Fall through to the plain link.
      }
    }
    return withInvite(`/s/l/${encodeURIComponent(link.listingId)}`, { m: link.moment, d: link.drive });
  }
  if (link.to === 'page') return withInvite(`/s/p/${encodeURIComponent(link.handle)}`, { d: link.drive });
  if (!code) return origin;
  return `${origin}/i/${code}${link.seller ? '?as=seller' : ''}`;
}

/** The shop at the foot of an item's picture: its name, picture and level. */
export function shopBadge(
  seller: { storefrontName?: string | null; photoUrl?: string | null; level?: { level: number; title: string } | null } | null | undefined,
  fallback: string,
): MomentBadge {
  return {
    name: seller?.storefrontName || fallback,
    photo: seller?.photoUrl ?? null,
    level: seller?.level?.level ?? null,
    title: seller?.level?.title ?? null,
    shop: true,
  };
}

export function ShareSheet(props: { spec: ShareSpec; onClose: () => void }) {
  return <Suspense fallback={null}><Sheet {...props} /></Suspense>;
}

/* ── Doors into the sheet ───────────────────────────────────────────────── */

/** `open(spec)` shows the sheet; render `sheet` anywhere in the component. */
export function useShareSheet(): { open: (spec: ShareSpec) => void; sheet: ReactNode } {
  const [spec, setSpec] = useState<ShareSpec | null>(null);
  const close = useCallback(() => setSpec(null), []);
  return { open: setSpec, sheet: spec ? <ShareSheet spec={spec} onClose={close} /> : null };
}

/** A button that opens the sheet. */
export function ShareButton({ spec, className = 'btn btn--sm', children }: {
  spec: ShareSpec | (() => ShareSpec);
  className?: string;
  children?: ReactNode;
}) {
  const { open, sheet } = useShareSheet();
  return (
    <>
      <button type="button" className={className} onClick={() => open(typeof spec === 'function' ? spec() : spec)}>
        {children ?? 'Share'}
      </button>
      {sheet}
    </>
  );
}
