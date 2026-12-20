import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/** Where a review comes from: a shop order, a person's page, a freight forwarder or an artist. */
export type ReviewKind = 'shop' | 'profile' | 'forwarder' | 'artist';

const KINDS: Record<ReviewKind, { icon: IconName; label: string }> = {
  shop: { icon: 'bag', label: 'Shop review' },
  profile: { icon: 'user', label: 'Profile review' },
  forwarder: { icon: 'plane', label: 'Freight forwarder review' },
  artist: { icon: 'image', label: 'Artist review' },
};

/**
 * The small mark beside a review's time saying where it comes from,
 * one colour per kind. Sized in `em`, so it is as tall as the time next to it.
 */
export function ReviewKindIcon({ kind }: { kind: ReviewKind }) {
  const { icon, label } = KINDS[kind];
  return (
    <span className={`revkind revkind--${kind}`} role="img" aria-label={label} title={label}>
      <Icon name={icon} size={12} />
    </span>
  );
}

/** A review's time with the kind mark before it. */
export function ReviewWhen({ kind, children }: { kind: ReviewKind; children: ReactNode }) {
  return <span className="revwhen"><ReviewKindIcon kind={kind} />{children}</span>;
}
