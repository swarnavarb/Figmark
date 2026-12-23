import { Link, useSearchParams } from 'react-router-dom';
import { useCallback, useState } from 'react';
import {
  BADGE_META, SALE_MILESTONES, SALE_TIER_NAMES, badgeDetail, isSaleBadge, saleStepOf, topSaleBadge, type Badge, type BadgeKind,
} from '@shared/play';
import { formatDate } from '../format';
import { Spin, XpBar } from './Quest';
import { ShareSheet, type ShareSpec } from './ShareKit';
import { Modal } from './ui';

/**
 * One badge, up close: a shop's sales badge, or something a person won.
 *
 * Opened by tapping it on a page, and by the news that it was won - which
 * lands on the page it sits on with `?badge=<id>`. The share button sits in
 * the head, just before the close button, like every badge and honour.
 *
 * A shop wears one sales badge that climbs Bronze to Diamond - "First sale",
 * "10th sale", "50th sale" - so its sheet shows the whole ladder. Only the
 * shop itself sees how far it is toward the next step: a visitor sees the
 * step reached, never the count past it.
 */

/** The colour a won badge's hexagon wears. */
const HUE: Record<BadgeKind, 'gold' | 'violet' | 'aqua' | 'lime' | 'coral'> = {
  contest_winner: 'gold',
  challenge_winner: 'gold',
  debate_winner: 'violet',
  guess_winner: 'aqua',
  helpful_answer: 'lime',
  helpful_10: 'lime',
  helpful_50: 'lime',
  first_sale: 'coral',
  sales_10: 'coral',
  sales_50: 'coral',
  hundred_sales: 'coral',
  sales_500: 'coral',
};

/** Whose page the badge is on. */
export interface BadgeOwner {
  handle: string;
  name: string;
  isStore: boolean;
}

/**
 * The badge `?badge=<id>` asks for on a page, and ways to open and close it.
 * A shop wears only its highest sales step, so the news of an older step
 * opens the one it wears now.
 */
export function useBadgeParam(badges: readonly Badge[]): {
  asked: Badge | null;
  open: (id: string) => void;
  close: () => void;
} {
  const [params, setParams] = useSearchParams();
  const id = params.get('badge');
  const sale = SALE_MILESTONES.some((step) => `bdg_${step.kind}` === id);
  const asked = id ? badges.find((badge) => badge.id === id) ?? (sale ? topSaleBadge(badges.filter(isSaleBadge)) : null) : null;
  const open = useCallback((next: string) => setParams((current) => {
    current.set('badge', next);
    return current;
  }, { replace: true }), [setParams]);
  const close = useCallback(() => setParams((current) => {
    current.delete('badge');
    return current;
  }, { replace: true }), [setParams]);
  return { asked, open, close };
}

export function badgeShareSpec(badge: Badge, owner: BadgeOwner, isMe: boolean): ShareSpec {
  const meta = BADGE_META[badge.kind];
  const step = saleStepOf(badge);
  const tier = step ? SALE_TIER_NAMES[step.tier - 1] : null;
  const headline = isMe
    ? step ? `My shop just hit its ${meta.label.toLowerCase()}` : `I earned the ${meta.label} badge`
    : `${owner.name} earned the ${meta.label} badge`;
  return {
    kind: 'badge',
    moment: {
      headline,
      title: meta.label,
      detail: tier ? `${tier} · ${owner.name}` : badgeDetail(badge),
      emblem: meta.emoji,
    },
    link: { to: 'page', handle: owner.handle },
    caption: `${meta.emoji} ${headline} on Figmark!`,
    target: badge.id,
    // The page's own card cannot show the badge, so a post carries the picture.
    postPicture: true,
  };
}

export function BadgeDialog({ badge, owner, isMe, salesCount = null, onClose }: {
  badge: Badge;
  owner: BadgeOwner;
  isMe: boolean;
  /** Orders the shop has accepted: its own page only. */
  salesCount?: number | null;
  onClose: () => void;
}) {
  const [sharing, setSharing] = useState(false);
  if (sharing) return <ShareSheet spec={badgeShareSpec(badge, owner, isMe)} onClose={onClose} />;

  const meta = BADGE_META[badge.kind];
  const step = saleStepOf(badge);
  const next = step ? SALE_MILESTONES.find((entry) => entry.tier === step.tier + 1) ?? null : null;

  return (
    <Modal title={meta.label} onClose={onClose} onShare={() => setSharing(true)}>
      <div className="qsheet">
        <Spin spinKey={badge.id}>
          <span className={`qsticker__hex qsticker__hex--big qhue--${HUE[badge.kind]}${step ? ` qtier--${step.tier}` : ''}`}>
            <span className="badgesheet__emoji" aria-hidden="true">{meta.emoji}</span>
          </span>
        </Spin>
        <p className="qsheet__state">
          {step
            ? <><b className={`qtiertext--${step.tier}`}>{SALE_TIER_NAMES[step.tier - 1]}</b> · {isMe ? 'your shop' : owner.name}</>
            : <b>Won {formatDate(badge.at)}</b>}
        </p>
        <section className="qsheet__block">
          <h4>What it means</h4>
          <p>{badgeDetail(badge)}.</p>
        </section>

        {step && (
          <>
            <section className="qsheet__block">
              <h4>How it grows</h4>
              <p>
                One badge that changes as the shop sells: it starts at the first sale and steps up at each
                milestone, all the way to Diamond.
              </p>
            </section>
            <div className="qtiers">
              {SALE_MILESTONES.map((entry) => (
                <span key={entry.kind} className={`qtiers__step${entry.tier <= step.tier ? ' is-done' : ''}`}>
                  <b className={`qtiertext--${entry.tier}`}>{SALE_TIER_NAMES[entry.tier - 1]}</b>
                  <small>{entry.count === 1 ? '1st' : `${entry.count}th`}</small>
                </span>
              ))}
            </div>
            {next === null ? (
              <p className="faint qsheet__progress">Top step reached.</p>
            ) : isMe && salesCount !== null ? (
              <>
                <p className="faint qsheet__progress">
                  {Math.min(salesCount, next.count)} of {next.count} sales towards {SALE_TIER_NAMES[next.tier - 1]}.
                </p>
                <XpBar progress={Math.min(1, salesCount / next.count)} tone="gold" />
              </>
            ) : (
              <p className="faint qsheet__progress">Next: {SALE_TIER_NAMES[next.tier - 1]} at the {next.count}th sale.</p>
            )}
          </>
        )}

        {!step && badge.link && (
          <Link to={badge.link} className="btn btn--ghost btn--block" onClick={onClose}>See where it was won</Link>
        )}
        {step && <p className="faint qsheet__note">Reached {formatDate(badge.at)}.</p>}
      </div>
    </Modal>
  );
}
