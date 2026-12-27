import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { FeatureFilm } from './FeatureFilm';
import type { Film } from './FilmKit';
import { Icon, type IconName } from './Icon';
import { ProBadge } from './ProBadge';
import { BackLink } from './ScrollManager';
import { useReducedMotion } from '../motion';
import '../styles/Tour.css';

/**
 * A tour of one side of Figmark: selling, buying, or Discover and Social.
 * Why, then the main features one screen at a time, then everything else,
 * each thing shown happening in a little film.
 *
 * Every line on a tour says something the app does today, except Buyer
 * Protection: it is priced but cannot be paid into yet (see OrderPage), so
 * wherever it is named it says so. When it opens, drop UPCOMING from it.
 */

interface Feature { film: Film; title: string; text: string; pro?: boolean }
export interface Chapter { id: string; short: string; title: string; sky: string; features: Feature[] }
/** One part of a main feature, and the film (or the stretch of one, in steps) that shows it. */
interface Point { name: string; text: string; film: Film; part?: [from: number, to: number]; pro?: boolean }
/** One of the main features, at more length: what it is, then each part of it. */
export interface Spotlight { id: string; short: string; title: string; text: string; sky: string; pro?: boolean; points: Point[] }
/** One answer to why, with its demo. */
export interface Role { icon: IconName; film: Film; sky: string; name: string; text: string }
/** A block of the tour's own making, with its place on the bar. Its section's id is the tour's prefix, then this id. */
export interface Extra { id: string; short: string; section: ReactNode }

/** A block's own colour, which the stylesheet mixes into its ground. */
export const tint = (sky: string) => ({ '--sky': sky }) as CSSProperties;

/** Watches a list go by, and says which item is being read. */
function useReadLine(read: (at: number) => void) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!list.current || typeof IntersectionObserver === 'undefined') return;
    const items = Array.from(list.current.children);
    // A line across the screen: on a phone it has to be below the resting film.
    const line = window.matchMedia('(min-width: 720px)').matches ? 42 : 64;
    const watch = new IntersectionObserver((entries) => {
      const on = entries.find((entry) => entry.isIntersecting);
      if (on) read(items.indexOf(on.target));
    }, { rootMargin: `-${line}% 0px -${100 - line}%` });
    items.forEach((item) => watch.observe(item));
    return () => watch.disconnect();
  }, [read]);
  return list;
}

/**
 * Why. The whole block takes the colour of the reason being shown, so its demo
 * sits straight on the ground. Reasons play one after another until somebody
 * picks one or scrolls down to them; then the demo stays put and shows the
 * one being read.
 */
function Why({ title, lead, acts, roles }: { title: string; lead: ReactNode; acts: ReactNode; roles: Role[] }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const next = useCallback(() => setAt((now) => (now + 1) % roles.length), [roles]);
  const pick = useCallback((n: number) => { setAt(n); setPicked(true); }, []);
  const list = useReadLine(pick);
  const role = roles[at]!;
  return (
    <section className="sellb__hero" style={{ backgroundColor: role.sky }}>
      <div className="sellb__pitch">
        <h1>{title.split(' ').map((word, n) => <span key={word} style={{ animationDelay: `${n * 70}ms` }}>{word} </span>)}</h1>
        <p>{lead}</p>
        <div className="sellb__acts">{acts}</div>
      </div>
      <div className="sellb__stage"><FeatureFilm film={role.film} title={role.name} sky={role.sky} onEnd={picked ? undefined : next} /></div>
      <ul className="sellb__roles" ref={list}>
        {roles.map(({ icon, name, text }, n) => (
          <li key={name}>
            <button type="button" className="sellb__role" aria-pressed={n === at} onClick={() => pick(n)}>
              <Icon name={icon} size={24} /><b>{name}</b><span>{text}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A main feature. Its screen stays put while its points scroll past, and
 * shows whichever point is being read; pressing a point shows it at once.
 */
function Spot({ prefix, id, title, text, sky, pro, points }: Spotlight & { prefix: string }) {
  const [at, setAt] = useState(0);
  const list = useReadLine(setAt);
  const point = points[at]!;
  return (
    <section id={`${prefix}-${id}`} tabIndex={-1} className="sellb__spot" style={tint(sky)} aria-labelledby={`${prefix}-${id}-title`}>
      <div className="sellb__side">
        <div className="sellb__spottext">
          {pro && <p className="sellb__pro"><ProBadge size="md" title="Part of Pro" /></p>}
          <h2 id={`${prefix}-${id}-title`}>{title}</h2>
          <p className="sellb__lede">{text}</p>
        </div>
        <div className="sellb__screen"><FeatureFilm film={point.film} part={point.part} title={point.name} sky={sky} /></div>
      </div>
      <ul className="sellb__points" ref={list}>
        {points.map((each, n) => (
          <li key={each.name}>
            <button type="button" className="sellb__pick" aria-pressed={n === at} onClick={() => setAt(n)}>
              <b>{each.name}{each.pro && <> <ProBadge title="Part of Pro" /></>}</b><span>{each.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every feature's name in two rows that slide apart as the page scrolls. Said again below, so not read out. */
function Drift({ chapters }: { chapters: Chapter[] }) {
  const names = chapters.flatMap((chapter) => chapter.features.map(({ title }) => ({ title, sky: chapter.sky })));
  const half = Math.ceil(names.length / 2);
  return (
    <div className="sellb__drift" aria-hidden="true">
      {[names.slice(0, half), names.slice(half)].map((row, n) => (
        <div key={n} className="sellb__driftrow">
          {row.map(({ title, sky }) => <span key={title} style={tint(sky)}>{title}</span>)}
        </div>
      ))}
    </div>
  );
}

/** Which part of the page is being read, for the bar at the top. */
function useReading(prefix: string, ids: string[]) {
  const [reading, setReading] = useState('');
  const key = ids.join();
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target.id.replace(`${prefix}-`, '');
        setReading((now) => (entry.isIntersecting ? id : now === id ? '' : now));
      }
    }, { rootMargin: '-40% 0px -60%' });
    key.split(',').forEach((id) => { const el = document.getElementById(`${prefix}-${id}`); if (el) watch.observe(el); });
    return () => watch.disconnect();
  }, [prefix, key]);
  return reading;
}

export function Tour({ prefix, label, title, lead, acts, roles, spots, before = {}, after = [], chapters = [], note, end }: {
  /** Starts every section's id, so a link can open on one. */
  prefix: string;
  /** What the bar at the top is called. */
  label: string;
  title: string; lead: ReactNode; acts: ReactNode; roles: Role[]; spots: Spotlight[];
  /** Blocks put in front of a main feature, by its id. */
  before?: Record<string, Extra>;
  /** Blocks after the main features. */
  after?: Extra[];
  chapters?: Chapter[]; note?: ReactNode; end: ReactNode;
}) {
  const reduced = useReducedMotion();
  const at = (id: string) => `${prefix}-${id}`;
  const fromLearn = useLocation().pathname.startsWith('/learn/');
  const parts = [
    ...spots.flatMap(({ id, short }) => [...(before[id] ? [before[id]!] : []), { id, short }]),
    ...after,
    ...(chapters.length ? [{ id: 'all', short: 'More features' }] : []),
  ];
  const reading = useReading(prefix, parts.map(({ id }) => id));
  const bar = useRef<HTMLElement>(null);
  const jump = (id: string) => {
    const part = document.getElementById(at(id));
    part?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    part?.focus({ preventScroll: true });
  };

  // Keep the part being read in view on the bar, which scrolls sideways on a phone.
  useEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-current]');
    if (on && bar.current) bar.current.scrollTo({ left: on.offsetLeft - 60, behavior: reduced ? 'auto' : 'smooth' });
  }, [reading, reduced]);

  return (
    <main className="page sellb">
      {fromLearn && <BackLink to="/learn">Learn</BackLink>}
      <Why title={title} lead={lead} acts={acts} roles={roles} />

      <div className="sellb__bar">
        <nav ref={bar} className="sellb__jump" aria-label={label}>
          {parts.map(({ id, short }) => (
            <button key={id} type="button" aria-current={reading === id ? 'true' : undefined} onClick={() => jump(id)}>{short}</button>
          ))}
        </nav>
        <span className="sellb__read" aria-hidden="true" />
      </div>

      {spots.map((spot) => <Fragment key={spot.id}>{before[spot.id]?.section}<Spot prefix={prefix} {...spot} /></Fragment>)}
      {after.map((extra) => <Fragment key={extra.id}>{extra.section}</Fragment>)}

      {chapters.length > 0 && <Drift chapters={chapters} />}
      {chapters.length > 0 && (
        <section id={at('all')} tabIndex={-1} className="sellb__all" aria-labelledby={at('all') + '-title'}>
          <h2 id={at('all') + '-title'} className="sellb__more">More features</h2>
          {note && <p className="sellb__note">{note}</p>}
          <nav className="sellb__filter" aria-label="More features">
            {chapters.map(({ id, short }) => <button key={id} type="button" onClick={() => jump(id)}>{short}</button>)}
          </nav>
          {chapters.map((chapter) => (
            <section key={chapter.id} id={at(chapter.id)} tabIndex={-1} className="sellb__chapter" style={tint(chapter.sky)} aria-labelledby={at(chapter.id) + '-title'}>
              <h3 id={at(chapter.id) + '-title'} className="sellb__chapterhead">{chapter.title}</h3>
              <ul className="sellb__grid" data-over={chapter.features.length % 3}>
                {chapter.features.map(({ film, title: name, text, pro }) => (
                  <li key={name} className="sellb__item">
                    <FeatureFilm film={film} title={name} sky={chapter.sky} />
                    <div className="sellb__itemtext">
                      <h4>{name}{pro && <> <ProBadge title="Part of Pro" /></>}</h4>
                      <p>{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      )}

      <section className="sellb__end">{end}</section>
    </main>
  );
}
