import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { LearnSection, LearnTab } from '@shared/learn';
import { wordsIn } from '../learnShelf';
import { Icon } from './Icon';
import { ConditionGame, WordGame } from './LearnGames';
import { LearnText } from './LearnText';

export interface LearnPicture { url: string; title: string; caption: string }

/** Scissors, blades drawn apart so the stylesheet can snip them. */
function Scissors() {
  return (
    <svg className="lcut__scissors" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g className="lcut__blade lcut__blade--a"><circle cx="5" cy="7" r="2.6" /><path d="M7.3 8.4 21 16.5" /></g>
      <g className="lcut__blade lcut__blade--b"><circle cx="5" cy="17" r="2.6" /><path d="M7.3 15.6 21 7.5" /></g>
    </svg>
  );
}

/**
 * One part of a guide: its name, which opens it, and what it says.
 *
 * Closed, its words are still in the page (hidden="until-found"), so the
 * browser's own search finds them and opens the part it lands in.
 */
export function LearnPart({ tab, section, index, open, read, cutting, last, onToggle, onFound, onCut, onPicture }: {
  tab: LearnTab; section: LearnSection; index: number;
  open: boolean; read: boolean; cutting: boolean;
  /** The one tie left in the box. */
  last: boolean;
  onToggle: () => void; onFound: () => void; onCut: () => void; onPicture: (picture: LearnPicture) => void;
}) {
  const textId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const found = useRef(onFound);
  found.current = onFound;

  // React 18 only knows `hidden` as on or off, so the value is set by hand.
  useLayoutEffect(() => {
    if (open) panel.current?.removeAttribute('hidden');
    else panel.current?.setAttribute('hidden', 'until-found');
  }, [open]);
  useEffect(() => {
    const node = panel.current;
    const show = () => found.current();
    node?.addEventListener('beforematch', show);
    return () => node?.removeEventListener('beforematch', show);
  }, []);

  const words = wordsIn(section);
  let game: ReactNode = null;
  if (section.id === 'conditions') game = <ConditionGame toy={tab.id} />;
  else if (words.length) game = <WordGame words={words} toy={tab.id} icon={tab.icon} />;

  return (
    <section id={section.id} className={`learn__part${open ? ' is-open' : ''}${read ? ' is-read' : ''}`}>
      <h2 className="learn__parthead">
        <button type="button" className="learn__partbtn" aria-expanded={open} aria-controls={textId} onClick={onToggle}>
          <span className="learn__partnum" aria-hidden="true">{read ? <Icon name="check" size={18} /> : index + 1}</span>
          <span>{section.title}{read && <span className="sr-only"> (read)</span>}</span>
          <span className="learn__partgo" aria-hidden="true"><Icon name="down" size={20} /></span>
        </button>
      </h2>
      <div ref={panel} id={textId}>
        <div className="learn__partbody">
          <LearnText text={section.body} />
          {section.steps.length > 0 && (
            <ol className="learn__steps">
              {section.steps.map((entry, at) => (
                <li key={at} className={`learn__step${entry.image ? ' has-shot' : ''}`}>
                  <span className="learn__num" aria-hidden="true">{at + 1}</span>
                  <div className="learn__stepbody">
                    <h3>{entry.title}</h3>
                    <LearnText text={entry.body} />
                  </div>
                  {entry.image && (
                    <figure className="learn__figure">
                      <button type="button" className="learn__shot" aria-label={`Enlarge the picture for ${entry.title}`}
                        onClick={() => onPicture({ url: entry.image!, title: entry.title, caption: entry.caption })}>
                        <img src={entry.image} alt={entry.caption || entry.title} loading="lazy" />
                        <span className="learn__zoom" aria-hidden="true"><Icon name="search" size={16} /></span>
                      </button>
                      {entry.caption && <figcaption>{entry.caption}</figcaption>}
                    </figure>
                  )}
                </li>
              ))}
            </ol>
          )}
          {game}
          {(!read || cutting) && (
            <div className={`lcut${cutting ? ' is-cutting' : ''}`}>
              <span className="lcut__line" aria-hidden="true"><span className="lcut__run"><Scissors /></span></span>
              <button type="button" className="btn btn--lg" onClick={onCut}>{last ? 'Got it, cut the last tie' : 'Got it, cut a tie'}</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
