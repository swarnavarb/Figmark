import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { haptic } from '../haptics';
import { reducedMotion } from '../motion';
import '../styles/ListingCoach.css';

/**
 * Listing strength: how ready this listing is to sell, as one number, and
 * the next thing that would help most - said while the form is filled in,
 * not after it is published to nobody.
 *
 * Every tip is something buyers actually weigh: photos first, then a title
 * they can search for, a price, the details they filter by, and a delivery
 * time. Tapping a tip takes the seller to the field it is about.
 */

export interface CoachInput {
  photos: number;
  title: string;
  priceMinor: number;
  /** Required category questions still unanswered. */
  missingDetails: number;
  description: string;
  tags: number;
  hasEta: boolean;
  /** Any offer, or free shipping. */
  hasPerk: boolean;
}

interface Tip {
  id: string;
  /** Where the field lives on the form. */
  target: string;
  weight: number;
  done: boolean;
  /** Part of the weight already earned: one photo of three still counts for something. */
  part?: number;
  title: string;
  why: string;
}

export function coachTips(input: CoachInput): Tip[] {
  const title = input.title.trim();
  const words = title.split(/\s+/).filter(Boolean).length;
  return [
    {
      id: 'photos', target: 'sell-photos', weight: 22, done: input.photos >= 3, part: Math.min(3, input.photos) / 3,
      title: input.photos === 0 ? 'Add a clear lead photo' : `Add ${3 - input.photos} more photo${3 - input.photos === 1 ? '' : 's'}`,
      why: 'Front, back, the box and any marks. Listings with 3+ photos get far more taps.',
    },
    {
      id: 'title', target: 'sell-title', weight: 16, done: title.length >= 18 && words >= 3, part: title.length >= 3 ? 0.5 : 0,
      title: 'Make the title searchable',
      why: 'Brand, character or model, and scale or size - e.g. "Hot Toys Iron Man Mk 85 1/6".',
    },
    {
      id: 'price', target: 'sell-pricebox', weight: 16, done: input.priceMinor >= 100,
      title: 'Set your price',
      why: 'A round, fair number. Check similar items - priced right, it sells in days, not weeks.',
    },
    {
      id: 'details', target: 'sell-details', weight: 14, done: input.missingDetails === 0,
      title: 'Answer condition and details',
      why: 'Buyers filter by condition and original or copy. Unanswered, you do not show up.',
    },
    {
      id: 'desc', target: 'sell-desc', weight: 12, done: input.description.trim().length >= 60,
      part: Math.min(1, input.description.trim().length / 60) * 0.6,
      title: 'Describe what is in the box',
      why: 'Accessories, flaws, how it is packed. Honest detail means fewer questions and no disputes.',
    },
    {
      id: 'tags', target: 'sell-tags', weight: 8, done: input.tags >= 3, part: Math.min(3, input.tags) / 3,
      title: 'Add 3 tags',
      why: 'Words buyers search for: sealed, resin, 1/7 scale, the series name.',
    },
    {
      id: 'eta', target: 'sell-eta', weight: 7, done: input.hasEta,
      title: 'Say when it arrives',
      why: 'A delivery time is the first thing buyers ask. Saying it up front builds trust.',
    },
    {
      id: 'perk', target: 'sell-offers', weight: 5, done: input.hasPerk,
      title: 'Add an offer or free shipping',
      why: 'A small reason to buy now - free shipping on 2+, or a first-order discount.',
    },
  ];
}

export function coachScore(tips: Tip[]): number {
  return Math.round(tips.reduce((sum, tip) => sum + tip.weight * (tip.done ? 1 : tip.part ?? 0), 0));
}

function levelOf(score: number): { label: string; tone: 'low' | 'mid' | 'good' | 'top' } {
  if (score >= 90) return { label: 'Ready to sell', tone: 'top' };
  if (score >= 70) return { label: 'Strong listing', tone: 'good' };
  if (score >= 40) return { label: 'Getting there', tone: 'mid' };
  return { label: 'Just started', tone: 'low' };
}

/** A number that eases to its new value rather than jumping. */
function useEased(target: number): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reducedMotion()) { setShown(target); from.current = target; return; }
    const start = performance.now();
    const begin = from.current;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 520);
      const eased = 1 - (1 - t) ** 3;
      const value = Math.round(begin + (target - begin) * eased);
      setShown(value);
      from.current = value;
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/** Scroll to a field and make it glow for a moment, so the eye lands on it. */
export function goToField(id: string, beforeGo?: (id: string) => void) {
  haptic('tap');
  beforeGo?.(id);
  // A field just unfolded is drawn on the next frame, so it is looked for then.
  requestAnimationFrame(() => requestAnimationFrame(() => flash(id)));
}

function flash(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  el.classList.remove('lcoach-flash');
  // Restart the glow even when the same tip is tapped twice.
  void el.offsetWidth;
  el.classList.add('lcoach-flash');
  window.setTimeout(() => el.classList.remove('lcoach-flash'), 1600);
  const field = el.matches('input, textarea, select') ? el : el.querySelector<HTMLElement>('input:not([type=file]), textarea');
  window.setTimeout(() => field?.focus({ preventScroll: true }), reducedMotion() ? 0 : 420);
}

export function ListingCoach({ input, className = '', compact = false, beforeGo }: {
  input: CoachInput;
  /** Called before going to a field, to unfold whatever it sits in. */
  beforeGo?: (target: string) => void;
  className?: string;
  /** On a phone: the ring and the next step, with the rest one tap away. */
  compact?: boolean;
}) {
  const tips = coachTips(input);
  const score = coachScore(tips);
  const shown = useEased(score);
  const level = levelOf(score);
  const todo = tips.filter((tip) => !tip.done).sort((a, b) => b.weight - a.weight);
  const next = todo[0] ?? null;
  const [open, setOpen] = useState(!compact);
  const gradId = `lcoach-${useId().replace(/:/g, '')}`;
  const R = 26;
  const C = 2 * Math.PI * R;

  // A small cheer the moment it crosses into "ready".
  const was = useRef(score);
  const [cheer, setCheer] = useState(false);
  useEffect(() => {
    if (was.current < 90 && score >= 90) {
      setCheer(true);
      haptic('success');
      const timer = window.setTimeout(() => setCheer(false), 1400);
      was.current = score;
      return () => window.clearTimeout(timer);
    }
    was.current = score;
    return undefined;
  }, [score]);

  return (
    <section className={`lcoach lcoach--${level.tone}${cheer ? ' is-cheer' : ''} ${className}`} aria-label="Listing strength">
      <div className="lcoach__top">
        <div className="lcoach__ring" role="img" aria-label={`Listing strength ${score} out of 100`}>
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--coach-a)" />
                <stop offset="100%" stopColor="var(--coach-b)" />
              </linearGradient>
            </defs>
            <circle className="lcoach__track" cx="32" cy="32" r={R} />
            <circle className="lcoach__arc" cx="32" cy="32" r={R} stroke={`url(#${gradId})`}
              strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} />
          </svg>
          <b className="lcoach__num">{shown}</b>
        </div>
        <div className="lcoach__head">
          <span className="lcoach__kicker">Listing strength</span>
          <b className="lcoach__level">{level.label}</b>
          {next ? (
            <button type="button" className="lcoach__next" onClick={() => goToField(next.target, beforeGo)}>
              <span className="lcoach__nextlabel">Next:</span> {next.title}
              <span className="lcoach__gain">+{Math.round(next.weight * (1 - (next.part ?? 0)))}</span>
            </button>
          ) : (
            <span className="lcoach__done">Everything buyers look for is here. ✨</span>
          )}
        </div>
        {compact && todo.length > 0 && (
          <button type="button" className="lcoach__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : `${todo.length} tip${todo.length === 1 ? '' : 's'}`}
          </button>
        )}
      </div>
      <div className={`lcoach__fold${open ? ' is-open' : ''}`}>
        <ul className="lcoach__list">
          {tips.map((tip, index) => (
            <li key={tip.id} className={`lcoach__tip${tip.done ? ' is-done' : ''}`} style={{ '--i': index } as CSSProperties}>
              <button type="button" onClick={() => goToField(tip.target, beforeGo)} tabIndex={open ? 0 : -1}>
                <span className="lcoach__check" aria-hidden="true">{tip.done ? '✓' : ''}</span>
                <span className="lcoach__tiptext">
                  <b>{tip.title}</b>
                  {!tip.done && <span>{tip.why}</span>}
                </span>
                {!tip.done && <span className="lcoach__gain">+{Math.round(tip.weight * (1 - (tip.part ?? 0)))}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
