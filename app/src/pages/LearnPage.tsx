import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import type { LearnDoc, LearnTab } from '@shared/learn';
import { ApiRequestError, api } from '../api';
import { PageLoading } from '../components/Feedback';
import { Icon } from '../components/Icon';
import { LearnPart, type LearnPicture } from '../components/LearnParts';
import { LearnStage } from '../components/LearnStage';
import { LearnText } from '../components/LearnText';
import { BoxedToy, toyName, toyTone } from '../components/LearnToys';
import { Lightbox } from '../components/Lightbox';
import { TourBlocks } from '../components/TourBlocks';
import { PageError } from '../components/ui';
import { haptic } from '../haptics';
import { isFree, loadRead, nextStuck, readIn, saveRead, type LearnRead } from '../learnShelf';
import { reducedMotion } from '../motion';
import '../styles/LearnPage.css';

/**
 * Learn: how to use Figmark, as a shelf of toys stuck in their boxes.
 *
 * Each guide is one toy, and each part of the guide is one of the twist ties
 * holding it. Reading a part cuts a tie; the whole guide read sets the toy
 * free. That is the play, and it never stands between anyone and the answer:
 * every part opens at a tap, in any order, and a link straight to one opens it.
 *
 * The words are written by the operators in the admin console (with a full
 * guide shipped as the default), so nothing here depends on what they say or
 * how many there are. The chosen guide lives in the URL so a link can open
 * straight onto it.
 */
export function LearnPage() {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const navigationType = useNavigationType();
  const shelf = useRef<HTMLUListElement>(null);
  const shown = useRef<string | null>(null);
  const [doc, setDoc] = useState<LearnDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<LearnPicture | null>(null);
  const [read, setRead] = useState<LearnRead>(loadRead);

  useEffect(() => {
    void api.learn()
      .then(setDoc)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the guide.'));
  }, []);

  // A link straight to a section ("How it works" beside Buy) lands on it: the
  // browser looked for it before the guide had loaded. A link from one guide
  // to another starts at its top - except going back, which returns to where
  // you were (ScrollManager).
  const asked = params.get('tab');
  useEffect(() => {
    if (!doc) return;
    const moved = shown.current !== null && shown.current !== (asked ?? '');
    shown.current = asked ?? '';
    if (hash) document.getElementById(sectionIn(hash))?.scrollIntoView({ block: 'start' });
    else if (moved && navigationType !== 'POP') window.scrollTo({ top: 0 });
    // On a phone the shelf scrolls sideways: keep the chosen toy in view.
    const row = shelf.current;
    const on = row?.querySelector<HTMLElement>('.is-on');
    if (row && on) row.scrollLeft += on.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - on.offsetWidth) / 2;
  }, [doc, asked, hash, navigationType]);

  if (error) return <PageError message={error} />;
  if (!doc) return <PageLoading label="Loading the guide" shape="learn" />;

  const tab: LearnTab | undefined = doc.tabs.find((entry) => entry.id === asked) ?? doc.tabs[0];
  if (!tab) return <main className="page"><p className="muted">Nothing to learn here yet.</p></main>;

  const choose = (id: string) => setParams({ tab: id }, { replace: true });
  const keep = (next: LearnRead) => { setRead(next); saveRead(next); };
  // A guide with nothing in it yet has no ties, so its toy was never stuck.
  const boxed = doc.tabs.filter((entry) => entry.sections.length > 0);
  const freed = boxed.filter((entry) => isFree(read, entry)).length;

  return (
    <main className="page learn learn--live" style={{ '--toy': toyTone(tab.id) } as CSSProperties}>
      <nav className="learn__shelf" aria-label="Guides">
        <div className="learn__sign">
          <p><b>Set the toys free!</b> Each guide is a toy stuck in its box. Read a part to cut a tie.</p>
          <span className="learn__score">{freed} of {boxed.length} free</span>
        </div>
        <ul ref={shelf} className="learn__row">
          {doc.tabs.map((entry) => {
            const done = readIn(read, entry).size;
            const free = isFree(read, entry);
            return (
              <li key={entry.id} className="learn__spot">
                <button type="button" aria-current={entry.id === tab.id ? 'page' : undefined}
                  className={`learn__pick${entry.id === tab.id ? ' is-on' : ''}`} onClick={() => choose(entry.id)}>
                  <span className="learn__mini"><BoxedToy id={entry.id} icon={entry.icon} total={entry.sections.length} done={done} where={free || !entry.sections.length ? 'loose' : 'box'} /></span>
                  <span className="learn__ticket">{entry.title}{free && <span className="sr-only"> (toy free)</span>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* The first guide opens with all the tours; the others end with their own. */}
      {tab === doc.tabs[0] && <TourBlocks tab={tab.id} first />}

      <Guide key={tab.id} tab={tab} first={tab === doc.tabs[0]} read={readIn(read, tab)}
        next={nextStuck(doc, read, tab.id)} updatedAt={doc.updatedAt}
        onRead={(id) => keep({ ...read, [tab.id]: [...readIn(read, tab), id] })} onChoose={choose} onPicture={setPhoto}
        onReset={Object.keys(read).length > 0 ? () => { keep({}); window.scrollTo({ top: 0 }); } : null} />

      {photo && (
        <Lightbox photos={[photo.url]} start={0} onClose={() => setPhoto(null)} title={photo.title} caption={photo.caption} />
      )}
    </main>
  );
}

function sectionIn(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return '';
  }
}

/** The parts left open in each guide this visit, so coming back finds the page as long as it was. */
const lastOpen = new Map<string, string[]>();

/** How long the scissors take to cross (LearnPage.css, .lcut). */
const CUT_MS = 460;

function Guide({ tab, first, read, next, updatedAt, onRead, onChoose, onPicture, onReset }: {
  tab: LearnTab; first: boolean; read: Set<string>; next: LearnTab | null; updatedAt: string | null;
  onRead: (section: string) => void; onChoose: (tab: string) => void; onPicture: (picture: LearnPicture) => void;
  /** Every toy back in its box, or null when none has had a tie cut. */
  onReset: (() => void) | null;
}) {
  const { hash } = useLocation();
  const navigationType = useNavigationType();
  const stage = useRef<HTMLElement>(null);
  const goTo = useRef<string | null>(null);
  const timer = useRef<number>();
  const [cutting, setCutting] = useState<string | null>(null);
  // The last tie waits for the reader to be back in front of the toy.
  const [held, setHeld] = useState(false);
  const [away, setAway] = useState(false);
  const [sure, setSure] = useState(false);
  const [open, setOpen] = useState<string[]>(() => {
    const kept = navigationType === 'POP' ? lastOpen.get(tab.id) : undefined;
    const asked = tab.sections.find((section) => section.id === sectionIn(hash));
    const start = kept ?? [asked ?? tab.sections.find((section) => !read.has(section.id))].flatMap((section) => (section ? [section.id] : []));
    return asked && !start.includes(asked.id) ? [...start, asked.id] : start;
  });

  useEffect(() => { lastOpen.set(tab.id, open); }, [tab.id, open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // A link to another part of the guide already on screen opens it too.
  useEffect(() => {
    const id = sectionIn(hash);
    if (id && tab.sections.some((section) => section.id === id)) setOpen((list) => (list.includes(id) ? list : [...list, id]));
  }, [hash, tab]);

  // One part closes and the next opens in its place, under the reader's eyes.
  useLayoutEffect(() => {
    const part = goTo.current && document.getElementById(goTo.current);
    goTo.current = null;
    if (!part) return;
    part.scrollIntoView({ block: 'start' });
    part.querySelector<HTMLElement>('.learn__partbtn')?.focus({ preventScroll: true });
  }, [open]);

  // Scrolled past the toy on a phone, a small one stays under the header.
  useEffect(() => {
    if (!stage.current || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) => { if (entry) setAway(!entry.isIntersecting && entry.boundingClientRect.top < 0); }, { rootMargin: '-70px 0px 0px' });
    watch.observe(stage.current);
    return () => watch.disconnect();
  }, []);

  const total = tab.sections.length;
  const done = held ? read.size - 1 : read.size;
  const free = total > 0 && done >= total;
  const all = open.length >= total;

  const toStage = () => window.scrollTo({ top: Math.max(0, window.scrollY + (stage.current?.getBoundingClientRect().top ?? 0) - 80), behavior: reducedMotion() ? 'auto' : 'smooth' });

  const cut = (id: string) => {
    if (cutting) return;
    const at = tab.sections.findIndex((section) => section.id === id);
    const target = [...tab.sections.slice(at + 1), ...tab.sections.slice(0, at)].find((section) => !read.has(section.id));
    haptic('tap');
    setCutting(id);
    if (!target) setHeld(true);
    onRead(id);
    timer.current = window.setTimeout(() => {
      setCutting(null);
      if (target) {
        goTo.current = target.id;
        setOpen((list) => [...list.filter((entry) => entry !== id && entry !== target.id), target.id]);
        return;
      }
      const near = (stage.current?.getBoundingClientRect().top ?? 0) >= 0;
      if (!near) toStage();
      timer.current = window.setTimeout(() => { setHeld(false); haptic('success'); }, near || reducedMotion() ? 0 : 550);
    }, reducedMotion() ? 0 : CUT_MS);
  };

  return (
    <div className="learn__guide">
      <LearnStage stageRef={stage} id={tab.id} icon={tab.icon} total={total} done={done}
        heading={(
          <div className="learn__head">
            <h1><span className="sr-only">Learn: </span>{tab.title}</h1>
            <LearnText text={tab.intro} />
          </div>
        )}>
        {free && (next
          ? <button type="button" className="btn" onClick={() => { onChoose(next.id); }}>Free {toyName(next.id)} next</button>
          : <Link to="/" className="btn">All free! Open the Shop</Link>)}
      </LearnStage>

      <button type="button" className={`learn__pin${away ? ' is-on' : ''}`} tabIndex={away ? undefined : -1} aria-hidden={!away} onClick={toStage}>
        <span className="learn__pintoy"><BoxedToy id={tab.id} icon={tab.icon} total={total} done={done} where={free ? 'loose' : 'box'} /></span>
        <b>{tab.title}</b>
        <span>{free ? `${toyName(tab.id)} is free!` : `${done} of ${total} ties cut`}</span>
        <Icon name="up" size={18} />
      </button>

      <div className="learn__body">
        {total > 1 && (
          <div className="learn__tools">
            <span>{total} parts</span>
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => setOpen(all ? [] : tab.sections.map((section) => section.id))}>{all ? 'Close all' : 'Open all'}</button>
          </div>
        )}
        {tab.sections.map((section, index) => (
          <LearnPart key={section.id} tab={tab} section={section} index={index}
            open={open.includes(section.id)} read={read.has(section.id)} cutting={cutting === section.id} last={read.size >= total - 1}
            onToggle={() => setOpen((list) => (list.includes(section.id) ? list.filter((id) => id !== section.id) : [...list, section.id]))}
            onFound={() => setOpen((list) => (list.includes(section.id) ? list : [...list, section.id]))}
            onCut={() => cut(section.id)} onPicture={onPicture} />
        ))}
        {!first && <TourBlocks tab={tab.id} first={false} />}
        {(updatedAt || onReset) && (
          <div className="learn__foot">
            {updatedAt && <p className="faint learn__updated">Last updated {new Date(updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
            {onReset && (sure
              ? <><span>Put every toy back in its box?</span><button type="button" className="btn btn--ghost btn--sm" onClick={() => { setSure(false); onReset(); }}>Yes, start over</button><button type="button" className="btn btn--quiet btn--sm" onClick={() => setSure(false)}>No</button></>
              : <button type="button" className="btn btn--quiet btn--sm" onClick={() => setSure(true)}>Start over</button>)}
          </div>
        )}
      </div>
    </div>
  );
}
