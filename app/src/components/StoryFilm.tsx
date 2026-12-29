import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../motion';
import type { StoryTheme } from './Story';
import carnivalStill from '../assets/stories/carnival.webp';
import carnivalFilm from '../assets/stories/carnival.mp4';
import labStill from '../assets/stories/lab.webp';
import labFilm from '../assets/stories/lab.mp4';
import oceanStill from '../assets/stories/ocean.webp';
import oceanFilm from '../assets/stories/ocean.mp4';
import stageStill from '../assets/stories/stage.webp';
import stageFilm from '../assets/stories/stage.mp4';
import mapStill from '../assets/stories/map.webp';
import mapFilm from '../assets/stories/map.mp4';
import cinemaStill from '../assets/stories/cinema.webp';
import cinemaFilm from '../assets/stories/cinema.mp4';
import nightStill from '../assets/stories/night.webp';
import nightFilm from '../assets/stories/night.mp4';
import streetStill from '../assets/stories/street.webp';
import streetFilm from '../assets/stories/street.mp4';
import '../styles/StoryFilm.css';

/**
 * A chapter's film, along the foot of its band (Story.tsx), and the one on the
 * street the shops for you stand in (ShopCards.tsx).
 *
 * Everything hard was done beforehand (design/stories): the page shows a
 * picture of the whole band, and over its foot a short silent film of the only
 * part that moves, which a phone's video chip decodes without troubling the
 * rest of it. The picture is the film's own last moment, so the film fades in
 * over it, tells its story, and is gone again when it gets back there.
 *
 * The night's film is the whole band, because its sky takes part.
 *
 * It asks for little: it is fetched only as the band comes near, plays only on
 * screen, twice at most each time the band is looked at, and in between
 * nothing runs at all. With reduced motion, data saver, a phone too small for
 * it or one that will not play by itself (iOS in Low Power Mode), the picture
 * is all there is, and it is the happy ending.
 */
const FILMS: Record<StoryTheme | 'street', { still: string; film: string; tall: number; whole?: number }> = {
  carnival: { still: carnivalStill, film: carnivalFilm, tall: 72 },
  lab: { still: labStill, film: labFilm, tall: 68 },
  ocean: { still: oceanStill, film: oceanFilm, tall: 90 },
  stage: { still: stageStill, film: stageFilm, tall: 68 },
  map: { still: mapStill, film: mapFilm, tall: 92 },
  cinema: { still: cinemaStill, film: cinemaFilm, tall: 116 },
  night: { still: nightStill, film: nightFilm, tall: 80, whole: 500 },
  street: { still: streetStill, film: streetFilm, tall: 64 },
};
const TIMES = 2;
const REST_MS = 9000;

function tooMuchToAsk(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (nav.deviceMemory !== undefined && nav.deviceMemory <= 1) || nav.connection?.saveData === true
    || typeof IntersectionObserver === 'undefined';
}

export function StoryFilm({ theme }: { theme: keyof typeof FILMS }) {
  const { still, film, tall, whole = tall } = FILMS[theme];
  const box = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLSpanElement>(null);
  const screen = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const [reel, setReel] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [playing, setPlaying] = useState(false);

  // Fetched whole rather than streamed: it is small, and Safari will not
  // stream from a host that does not answer for parts of a file.
  useEffect(() => {
    if (reduced || tooMuchToAsk() || !box.current) return undefined;
    const gone = new AbortController();
    let made: string | null = null;
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      fetch(film, { signal: gone.signal })
        .then((answer) => (answer.ok ? answer.blob() : Promise.reject(new Error('no film'))))
        .then((blob) => {
          if (gone.signal.aborted) return;
          made = URL.createObjectURL(new Blob([blob], { type: 'video/mp4' }));
          setReel(made);
        })
        .catch(() => undefined); // The picture stays, which is what it is for.
    }, { rootMargin: '500px 0px' });
    near.observe(box.current);
    return () => {
      gone.abort();
      near.disconnect();
      setReel(null);
      setPlaying(false);
      if (made) URL.revokeObjectURL(made);
    };
  }, [film, reduced]);

  // It is the foot of the band that has to be on screen, not the band: a story
  // should not have started before there is anything of it to see.
  useEffect(() => {
    if (!reel || !foot.current) return undefined;
    const watch = new IntersectionObserver((entries) => setLive(entries[entries.length - 1]!.isIntersecting), { threshold: 0.6 });
    watch.observe(foot.current);
    return () => watch.disconnect();
  }, [reel]);

  useEffect(() => {
    const video = screen.current;
    if (!video || !reel || !live) return undefined;
    let told = 0, again = 0;
    const show = () => {
      // Refused means the phone is saving its battery: leave it be.
      video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    };
    const rest = () => {
      told += 1;
      setPlaying(false);
      if (told < TIMES) again = window.setTimeout(() => { video.currentTime = 0; show(); }, REST_MS);
    };
    // Coming back to the app, an iPhone leaves a film it stopped where it was.
    const back = () => { if (!document.hidden && video.paused && !video.ended && video.currentTime > 0) show(); };
    video.addEventListener('ended', rest);
    document.addEventListener('visibilitychange', back);
    if (video.ended) video.currentTime = 0;
    show();
    return () => {
      video.removeEventListener('ended', rest);
      document.removeEventListener('visibilitychange', back);
      window.clearTimeout(again);
      video.pause();
    };
  }, [reel, live]);

  return (
    <div ref={box} className={`storyfilm storyfilm--${theme}`} aria-hidden="true">
      <img className="storyfilm__still" src={still} alt="" loading="lazy" decoding="async" />
      <span ref={foot} className="storyfilm__foot" style={{ height: tall }} />
      {reel && (
        <video ref={screen} className={`storyfilm__screen${playing ? ' is-playing' : ''}`} style={{ height: whole }}
          src={reel} muted playsInline disablePictureInPicture disableRemotePlayback preload="auto" tabIndex={-1} />
      )}
    </div>
  );
}
