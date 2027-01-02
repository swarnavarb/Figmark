import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../motion';
import type { StoryTheme } from './Story';
import carnivalStill from '../assets/stories/carnival.webp';
import carnivalFilm from '../assets/stories/carnival.mp4';
import carnivalPhone from '../assets/stories/carnival-phone.mp4';
import labStill from '../assets/stories/lab.webp';
import labFilm from '../assets/stories/lab.mp4';
import labPhone from '../assets/stories/lab-phone.mp4';
import oceanStill from '../assets/stories/ocean.webp';
import oceanFilm from '../assets/stories/ocean.mp4';
import oceanPhone from '../assets/stories/ocean-phone.mp4';
import diverStill from '../assets/stories/ocean-diver.webp';
import diver from '../assets/stories/ocean-diver.json';
import stageStill from '../assets/stories/stage.webp';
import stageFilm from '../assets/stories/stage.mp4';
import stagePhone from '../assets/stories/stage-phone.mp4';
import mapStill from '../assets/stories/map.webp';
import mapFilm from '../assets/stories/map.mp4';
import mapPhone from '../assets/stories/map-phone.mp4';
import cinemaStill from '../assets/stories/cinema.webp';
import cinemaFilm from '../assets/stories/cinema.mp4';
import cinemaPhone from '../assets/stories/cinema-phone.mp4';
import nightStill from '../assets/stories/night.webp';
import nightFilm from '../assets/stories/night.mp4';
import nightPhone from '../assets/stories/night-phone.mp4';
import streetStill from '../assets/stories/street.webp';
import streetFilm from '../assets/stories/street.mp4';
import streetPhone from '../assets/stories/street-phone.mp4';
import { inFront, type Front } from './storyFront';
import '../styles/StoryFilm.css';

/**
 * A chapter's film, along the foot of its band (Story.tsx), and the one on the
 * street the shops for you stand in (ShopCards.tsx).
 *
 * Everything hard was done beforehand (design/stories): the page shows a
 * picture of the whole band, and over it a short silent film, which a phone's
 * video chip decodes without troubling the rest of it. A film's end runs into
 * its beginning, so it goes round and round without a stop for as long as any
 * of it can be seen, and is paused the moment none of it can. Most are only the
 * foot of the band; the night and the street are all of it, because their skies
 * take part.
 *
 * The diver in the sea swims in front of the cards: they are in the film too, and
 * taken out of it onto a sheet of their own, over everything (storyFront.ts).
 *
 * What costs a phone is not playing a film but every new picture it puts on the
 * screen, so they are made at twelve a second, as drawn films are, and where nothing in one moves
 * there is no new picture at all. They rest under an open box, and when nobody
 * has touched the page for a while: some phones will not go to sleep as long
 * as a film is playing.
 *
 * What keeps it light is how little there is of it: a film is fetched only as
 * its band comes near, once however many bands show it, and the player is
 * taken away again when the band is far off, so a long page never holds more
 * than the few that are close (a phone has only so many players to give, and
 * leaves the others standing still). With reduced motion, data saver or a phone
 * too small for it, the picture is all there is.
 */
interface Film {
  still: string;
  film: string;
  /** The middle of it, which is all a phone has room for: a third less to fetch and to draw. */
  phone: string;
  /** How much of the band's foot it covers, in pixels. */
  tall: number;
  /** For a film with a night in it: when that begins and ends, in seconds. */
  dark?: [number, number];
  /** Who swims in front of the cards, and a picture of them for when the film is not on: where its top left is from the middle of the foot, and how wide it is. */
  front?: Front & { still: string; at: [number, number, number] };
}
const FILMS: Record<StoryTheme | 'street', Film> = {
  carnival: { still: carnivalStill, film: carnivalFilm, phone: carnivalPhone, tall: 96 },
  lab: { still: labStill, film: labFilm, phone: labPhone, tall: 96 },
  ocean: { still: oceanStill, film: oceanFilm, phone: oceanPhone, tall: 96, front: { ...(diver as unknown as Front & { at: [number, number, number] }), still: diverStill } },
  stage: { still: stageStill, film: stageFilm, phone: stagePhone, tall: 96 },
  map: { still: mapStill, film: mapFilm, phone: mapPhone, tall: 96 },
  cinema: { still: cinemaStill, film: cinemaFilm, phone: cinemaPhone, tall: 117 },
  night: { still: nightStill, film: nightFilm, phone: nightPhone, tall: 480 },
  street: { still: streetStill, film: streetFilm, phone: streetPhone, tall: 416, dark: [17.5, 33.5] },
};
/** The widest screen the phone's cut fills, in pixels: `PHONE` in design/stories/cut.py. */
const NARROW = '(max-width: 448px)';
/** How often a film that ought to be moving is looked at, to see that it is. */
const CHECK_MS = 2500;
/** How long after the last touch the films go on: the street's whole day, twice over. */
const ALONE_MS = 90_000;
/** The end of a touch and a click are the two an iPhone saving its battery will start a film on. */
const TOUCHES = ['pointerdown', 'pointermove', 'touchmove', 'touchend', 'click', 'wheel', 'scroll', 'keydown'];
/** A sheet or a box is open over the page: they all hold the page still, in one of two ways. */
const covered = () => document.body.classList.contains('is-locked') || document.body.style.overflow === 'hidden';

function tooMuchToAsk(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (nav.deviceMemory !== undefined && nav.deviceMemory <= 1) || nav.connection?.saveData === true
    || typeof IntersectionObserver === 'undefined';
}

/**
 * Fetched whole rather than streamed: they are small, and Safari will not
 * stream from a host that does not answer for parts of a file. Kept for the
 * visit, so four rows of sea are one download.
 */
const reels = new Map<string, Promise<string>>();
function reelOf(film: string): Promise<string> {
  let reel = reels.get(film);
  if (!reel) {
    reel = fetch(film)
      .then((answer) => (answer.ok ? answer.blob() : Promise.reject(new Error('no film'))))
      .then((blob) => URL.createObjectURL(new Blob([blob], { type: 'video/mp4' })));
    // The picture stays for now, and the next band to come by asks again.
    reel.catch(() => reels.delete(film));
    reels.set(film, reel);
  }
  return reel;
}

export function StoryFilm({ theme }: { theme: keyof typeof FILMS }) {
  const { still, tall, dark, front, ...cuts } = FILMS[theme];
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  const film = narrow ? cuts.phone : cuts.film;
  const box = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLVideoElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [reel, setReel] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [night, setNight] = useState(false);
  const [swimming, setSwimming] = useState(false);

  // A phone turned on its side wants the whole of it.
  useEffect(() => {
    const size = window.matchMedia(NARROW);
    const turned = () => setNarrow(size.matches);
    turned();
    size.addEventListener('change', turned);
    return () => size.removeEventListener('change', turned);
  }, []);

  // A player for it while the band is near, and none once it is not.
  useEffect(() => {
    if (reduced || tooMuchToAsk() || !box.current) return undefined;
    let near = false, gone = false;
    const watch = new IntersectionObserver((entries) => {
      near = entries[entries.length - 1]!.isIntersecting;
      if (!near) setReel(null);
      else reelOf(film).then((url) => { if (near && !gone) setReel(url); }).catch(() => undefined);
    }, { rootMargin: '400px 0px' });
    watch.observe(box.current);
    return () => {
      gone = true;
      watch.disconnect();
      setReel(null);
    };
  }, [film, reduced]);

  useEffect(() => {
    const video = screen.current;
    if (!video || !reel) return undefined;
    // The clean-up below empties it, and React may run this again on the same player.
    if (!video.getAttribute('src')) video.src = reel;
    let live = false, last = -1, stuck = 0, check = 0, touchedAt = Date.now();
    const resting = () => !live || document.hidden || covered() || Date.now() - touchedAt > ALONE_MS;
    const play = () => {
      if (resting()) return;
      // Refused (an iPhone saving its battery wants to be touched first), it is asked again below.
      video.play().then(() => setPlaying(true)).catch(() => undefined);
    };
    // Browsers stop films for reasons of their own - a call, a trip to another
    // app, a player taken back - and do not always start them again. So: is it
    // where it was the last time? Ask it to play; and if that does nothing,
    // hand it the film afresh.
    const look = () => {
      if (resting()) { last = -1; video.pause(); return; }
      if (video.currentTime !== last) { last = video.currentTime; stuck = 0; return; }
      stuck += 1;
      if (stuck % 3 === 0) video.load();
      play();
    };
    const turned = () => { if (resting()) video.pause(); else play(); };
    const touched = () => { touchedAt = Date.now(); if (live && video.paused) play(); };
    const cover = new MutationObserver(turned);
    const turn = () => { if (dark) setNight(video.currentTime >= dark[0] && video.currentTime < dark[1]); };
    // Any of it at all: a film may be paused only where nobody can see it standing still.
    const watch = new IntersectionObserver((entries) => {
      live = entries[entries.length - 1]!.isIntersecting;
      window.clearInterval(check);
      if (live) { play(); check = window.setInterval(look, CHECK_MS); }
      else video.pause();
    });
    watch.observe(video);
    if (dark) video.addEventListener('timeupdate', turn);
    document.addEventListener('visibilitychange', turned);
    cover.observe(document.body, { attributeFilter: ['class', 'style'] });
    for (const touch of TOUCHES) window.addEventListener(touch, touched, { passive: true, capture: true });
    window.addEventListener('pageshow', play);
    return () => {
      watch.disconnect();
      window.clearInterval(check);
      video.removeEventListener('timeupdate', turn);
      document.removeEventListener('visibilitychange', turned);
      cover.disconnect();
      for (const touch of TOUCHES) window.removeEventListener(touch, touched, { capture: true });
      window.removeEventListener('pageshow', play);
      setPlaying(false);
      setNight(false);
      // Emptied, or Safari keeps the player for a film nobody is showing.
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [reel, dark]);

  useEffect(() => {
    const video = screen.current;
    return (reel && front && video && over.current && inFront(video, over.current, front, setSwimming)) || undefined;
  }, [reel, front]);

  const scene = (
    <div ref={box} className={`storyfilm storyfilm--${theme}${night ? ' is-night' : ''}`} aria-hidden="true">
      <img className="storyfilm__still" src={still} alt="" loading="lazy" decoding="async" />
      {reel && (
        <video ref={screen} className={`storyfilm__screen${narrow ? ' storyfilm__screen--phone' : ''}${playing ? ' is-playing' : ''}`} style={{ height: tall }}
          src={reel} loop muted playsInline disablePictureInPicture disableRemotePlayback preload="auto" tabIndex={-1} />
      )}
      <i className="storyfilm__hem storyfilm__hem--top" />
      <i className="storyfilm__hem storyfilm__hem--foot" />
    </div>
  );
  if (!front) return scene;
  const [x, y, wide] = front.at;
  return (
    <>
      {scene}
      <div ref={over} className={`storyfront${swimming ? ' is-swimming' : ''}`} aria-hidden="true">
        <img className="storyfront__still" src={front.still} alt="" loading="lazy" decoding="async" style={{ width: wide / 1.5, transform: `translate(${x / 1.5}px, ${y / 1.5}px)` }} />
      </div>
    </>
  );
}
