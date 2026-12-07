import { useState } from 'react';
import { PLACE_NAMES, boardInfo, medalKey, seasonLabel } from '@shared/boards';
import { useSession } from '../session';
import { ShareSheet, type ShareSpec } from './ShareKit';
import { Modal } from './ui';
import type { PodiumFinish } from './WinStrip';

/**
 * One of your leaderboard medals, up close, with the ways to show it off.
 *
 * Where the news of a medal opens ("You finished 1st on the Action figures
 * board"), and where a medal in the strip above the boards opens. Sharing
 * goes through the same sheet as everything else: a picture of the medal,
 * WhatsApp, the phone's share sheet, Save and Copy for outside Figmark, and
 * Post in Figmark for your feed, a forum or a shop's channel.
 */

const TONE = { 1: 'gold', 2: 'silver', 3: 'bronze' } as const;
const MEDAL_EMOJI = { 1: '🥇', 2: '🥈', 3: '🥉' } as const;

export function medalShareSpec(finish: PodiumFinish, handle: string | null): ShareSpec {
  const board = boardInfo(finish.board);
  const label = board?.label ?? 'hobby';
  const place = PLACE_NAMES[finish.place];
  const month = seasonLabel(finish.season);
  return {
    kind: 'medal',
    moment: {
      headline: `I finished ${place} on the ${label} board`,
      title: label,
      detail: `${month} · Monthly leaderboard`,
      medal: { place: finish.place, glyph: board?.glyph ?? null },
    },
    link: handle ? { to: 'page', handle } : { to: 'invite' },
    caption: `${MEDAL_EMOJI[finish.place]} I finished ${place} on the ${label} leaderboard on Figmark for ${month}!`,
    target: medalKey(finish.board, finish.season),
    // The page's own card cannot show the medal, so a post carries the picture.
    postPicture: true,
  };
}

export function MedalDialog({ finish, onClose, onSeeBoard }: {
  finish: PodiumFinish;
  onClose: () => void;
  /** Opens the board the medal was won on, at that month. */
  onSeeBoard?: () => void;
}) {
  const { user } = useSession();
  const [sharing, setSharing] = useState<null | 'out' | 'in'>(null);
  const board = boardInfo(finish.board);
  const place = PLACE_NAMES[finish.place];
  const month = seasonLabel(finish.season);

  if (sharing) {
    return <ShareSheet spec={medalShareSpec(finish, user?.username ?? null)} startPosting={sharing === 'in'} onClose={onClose} />;
  }

  return (
    <Modal title="Your medal" onClose={onClose}>
      <div className="medalpop">
        <div className={`medalcard medalcard--${TONE[finish.place]} medalpop__card`}>
          <span className="medalcard__ribbon" aria-hidden="true" />
          <span className="medalcard__medal" aria-hidden="true"><b>{finish.place}</b></span>
          <span className="medalcard__place">{place} place</span>
          <strong className="medalcard__board">{board?.glyph ?? '#'} {board?.label ?? finish.board.replace(/^\w+:/, '')}</strong>
          <small className="medalcard__season">{month} · Monthly</small>
        </div>
        <p className="medalpop__note">
          You finished <b>{place}</b> on the {board?.label ?? 'hobby'} leaderboard in {month}.
          {' '}It is in the board's Hall of Fame and counts toward your Season Podium honour.
        </p>
        <div className="medalpop__acts">
          <button type="button" className="btn" onClick={() => setSharing('out')}>Share outside Figmark</button>
          {user && <button type="button" className="btn btn--ghost" onClick={() => setSharing('in')}>Post in Figmark</button>}
          {onSeeBoard && <button type="button" className="btn btn--quiet" onClick={onSeeBoard}>See {month}'s board</button>}
        </div>
      </div>
    </Modal>
  );
}
