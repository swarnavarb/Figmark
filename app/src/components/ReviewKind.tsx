import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

import type { ReviewKind } from '@shared/notifications';

export type { ReviewKind };

const KINDS: Record<ReviewKind, { icon: IconName; label: string }> = {
  shop: { icon: 'bag', label: 'Shop' },
  profile: { icon: 'user', label: 'Profile' },
  forwarder: { icon: 'plane', label: 'Freight forwarder' },
  artist: { icon: 'image', label: 'Artist' },
};

/**
 * The small mark beside a review's or notice's time saying which kind of page
 * it is about - a profile, a shop, a forwarder or an artist - one colour each. Sized in `em`, so it is as tall as the time next to it.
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
