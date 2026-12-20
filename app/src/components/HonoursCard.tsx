import { useState, type ReactNode } from 'react';
import type { StickerView } from '@shared/quest';
import { Glyph, LevelRing, ShowcaseModal, Sticker, StickerSheet, XpBar, type HonourPage } from './Quest';

/**
 * The level ring, the XP bar, and every honour in a row - earned ones lit,
 * the rest greyed - with "n/m earned" opening the whole showcase.
 *
 * A shop's page and a person's page show the same card, so a buyer reads
 * both the same way. `how` is the "How levels work" body: a shop's carries
 * where every point came from.
 */
export function HonoursCard({ level, title, progress, line, stickers, whose = 'theirs', how, note, page = null, lead = null, empty }: {
  level: number;
  title: string;
  progress: number;
  /** Under the title: points or XP, and what the next level needs. */
  line: string;
  stickers: StickerView[];
  whose?: 'mine' | 'theirs';
  /** What goes under "How levels work". */
  how?: ReactNode;
  /** One line under the stickers - XP lost, top-3 finishes. */
  note?: ReactNode;
  /** Whose page, so an earned honour can be shared from its sheet. */
  page?: HonourPage | null;
  /** Shown first in the honours row: a shop's sales badge. */
  lead?: ReactNode;
  /** What to say while nothing is earned. */
  empty?: string;
}) {
  const [open, setOpen] = useState<StickerView | null>(null);
  const [showcase, setShowcase] = useState(false);
  const earned = stickers.filter((sticker) => sticker.earned).length;
  // Earned first, highest tier first; a stable sort keeps the server's order within that.
  const sorted = [...stickers].sort((a, b) => Number(b.earned) - Number(a.earned) || b.tier - a.tier);
  return (
    <section className="slevel" aria-label="Level and honours">
      <div className="slevel__head">
        <span className="slevel__ring"><LevelRing level={level} progress={progress} size={58} /></span>
        <span className="slevel__who">
          <b>Level {level} · {title}</b>
          <small className="faint">{line}</small>
          <XpBar progress={progress} tone="gold" />
        </span>
        <button type="button" className="slevel__count" onClick={() => setShowcase(true)}
          aria-label={`${earned} of ${stickers.length} honours earned. Open all honours`}>
          <b>{earned}</b><small>of {stickers.length}<br />honours</small>
        </button>
      </div>
      <h3 className="slevel__bartitle"><Glyph name="crown" size={14} /> Honours</h3>
      {(stickers.length > 0 || lead) && (
        <div className="qstickers qstickers--row slevel__stickers" role="group" aria-label="Honours" tabIndex={0}>
          {lead}
          {sorted.map((sticker) => <Sticker key={sticker.id} sticker={sticker} onOpen={() => setOpen(sticker)} />)}
        </div>
      )}
      {earned === 0 && (
        <p className="faint slevel__empty">{empty ?? 'Nothing earned yet. Honours come from buying, reviewing, backing pre-orders, winning and trading well.'}</p>
      )}
      {note}
      {how && (
        <details className="slevel__how">
          <summary>How levels work</summary>
          {how}
        </details>
      )}
      {open && <StickerSheet sticker={open} whose={whose} page={page} onClose={() => setOpen(null)} />}
      {showcase && <ShowcaseModal stickers={stickers} whose={whose} page={page} onClose={() => setShowcase(false)} />}
    </section>
  );
}

