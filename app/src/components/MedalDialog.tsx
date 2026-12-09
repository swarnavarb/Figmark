import { useState } from 'react';
import { PLACE_NAMES, boardInfo, boardJoinPath, medalKey, seasonLabel } from '@shared/boards';
import { useSession } from '../session';
import { ShareSheet, type ShareSpec } from './ShareKit';
import { Modal } from './ui';
import type { PodiumFinish } from './WinStrip';

/**
 * One of your leaderboard medals, up close, with the ways to show it off.
 *
 * Where the news of a medal opens ("You finished 1st on the Action figures
 * board"), and where a medal in the strip above the boards opens. One
 * button shares it, through the same sheet as everything else: a picture of
 * the medal, WhatsApp, the phone's share sheet, Save, Copy, and Post in
 * Figmark for your feed, a forum or a shop's channel.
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
      detail: month,
      medal: { place: finish.place, glyph: board?.glyph ?? null },
    },
    link: handle ? { to: 'page', handle } : { to: 'invite' },
    caption: `${MEDAL_EMOJI[finish.place]} I finished ${place} on the ${label} leaderboard on Figmark in ${month}!`,
    target: medalKey(finish.board, finish.season),
    // The page's own card cannot show the medal, so a post carries the picture.
    postPicture: true,
    // A post in Figmark points at the board itself, where anyone can join and compete.
    join: boardJoinPath(finish.board),
  };
}

/** What a place means, said with some pride. */
function brag(place: 1 | 2 | 3, label: string, month: string): { title: string; line: string } {
  if (place === 1) return { title: 'Champion', line: `Nobody did more on the ${label} board in ${month}. You came out on top.` };
  if (place === 2) return { title: 'Runner-up', line: `Only one collector beat you on the ${label} board in ${month}.` };
  return { title: 'On the podium', line: `You made the top three on the ${label} board in ${month}.` };
}

export function MedalDialog({ finish, onClose }: { finish: PodiumFinish; onClose: () => void }) {
  const { user } = useSession();
  const [sharing, setSharing] = useState(false);
  const board = boardInfo(finish.board);
  const label = board?.label ?? finish.board.replace(/^\w+:/, '');
  const place = PLACE_NAMES[finish.place];
  const month = seasonLabel(finish.season);
  const words = brag(finish.place, label, month);

  if (sharing) return <ShareSheet spec={medalShareSpec(finish, user?.username ?? null)} onClose={onClose} />;

  return (
    <Modal title="You won a medal!" onClose={onClose} onShare={() => setSharing(true)}>
      <div className={`medalpop medalpop--${TONE[finish.place]}`}>
        <div className={`medalcard medalcard--${TONE[finish.place]} medalpop__card`}>
          <span className="medalcard__ribbon" aria-hidden="true" />
          <span className="medalcard__medal" aria-hidden="true"><b>{finish.place}</b></span>
          <span className="medalcard__place">{place} place · {words.title}</span>
          <strong className="medalcard__board">{board?.glyph ?? '#'} {label}</strong>
          <small className="medalcard__season">{month}</small>
        </div>
        <p className="medalpop__note">
          {words.line} Your name is in the Hall of Fame for good.
        </p>
        <button type="button" className="btn btn--block medalpop__share" onClick={() => setSharing(true)}>
          {MEDAL_EMOJI[finish.place]} Share my medal
        </button>
      </div>
    </Modal>
  );
}
