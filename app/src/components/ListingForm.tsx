import { daysUntil as daysLeft } from '../format';
import type { ReactNode } from 'react';
import type { PreOrderFullRule, PreOrderShortRule } from '@shared/models';
import {
  FULL_RULES, FULL_RULE_LABELS, MAX_CUTOFF_DAYS, MAX_DELIVERY_DAYS, MAX_THRESHOLD, SHORT_RULES, SHORT_RULE_LABELS,
  deliveryDaysProblem, releaseProblem,
} from '@shared/preorder';
import { Select } from './Select';

/**
 * The pieces every listing form is built from - the sell page, a private
 * deal, a power sale's items, and editing an item - so listing looks and asks
 * the same wherever it happens.
 *
 * Each question is a box of its own with a small icon and a short title;
 * choices are big tiles or switches rather than bare checkboxes, and the
 * explaining is one short line at most.
 */
export function LBox({ icon, title, hint, right, children, tone }: {
  icon: string;
  title: string;
  hint?: ReactNode;
  /** Something on the title row, such as a switch. */
  right?: ReactNode;
  children?: ReactNode;
  /** A PRO box wears gold. */
  tone?: 'pro' | Shade;
}) {
  return (
    <section className={`lbox lbox--${tone ?? SHADE_BY_ICON[icon] ?? 'violet'}`}>
      <header className="lbox__head">
        <span className="lbox__icon" aria-hidden="true">{icon}</span>
        <span className="lbox__titles">
          <b className="lbox__title">{title}</b>
          {hint && <span className="lbox__hint">{hint}</span>}
        </span>
        {right}
      </header>
      {children && <div className="lbox__body">{children}</div>}
    </section>
  );
}

/** Each kind of question keeps its own tint, so a long form reads as distinct boxes. */
type Shade = 'violet' | 'aqua' | 'coral' | 'lime' | 'gold' | 'rose' | 'sky';
const SHADE_BY_ICON: Record<string, Shade> = {
  '⚡': 'gold', '📸': 'sky', '🏷️': 'violet', '📝': 'violet', '💰': 'lime', '🚚': 'aqua', '📅': 'rose',
  '📦': 'lime', '⏳': 'coral', '📣': 'sky', '⏱️': 'aqua', '👋': 'rose', '🧾': 'gold',
};

/** An ISO time `days` from now, or null for no number. */
export function isoInDays(days: string | number): string {
  return new Date(Date.now() + Math.max(0.01, Number(days) || 0) * 86_400_000).toISOString();
}

/** Whole days until an ISO time, at least 1. */
export function daysUntil(iso: string | null | undefined, fallback = 2): number {
  return iso ? Math.max(1, daysLeft(iso)) : fallback;
}

/** An on/off switch, labelled. */
export function Switch({ checked, onChange, label }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className={`lswitch${checked ? ' is-on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="lswitch__knob" />
    </button>
  );
}

/** A switch with a title and a line under it - one row of a box. */
export function ToggleRow({ checked, onChange, title, hint, icon }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  hint?: string;
  icon?: string;
}) {
  return (
    <div className={`ltoggle${checked ? ' is-on' : ''}`}>
      {icon && <span className="ltoggle__icon" aria-hidden="true">{icon}</span>}
      <span className="ltoggle__text" onClick={() => onChange(!checked)}>
        <b>{title}</b>
        {hint && <span>{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

/** One choice out of a few, as tiles with an icon and a line each. */
export function OptionTiles<T extends string>({ value, onChange, options, label }: {
  value: T;
  onChange: (next: T) => void;
  options: { id: T; icon: string; title: string; note?: string }[];
  label: string;
}) {
  return (
    <div className="ltiles" role="radiogroup" aria-label={label}
      style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 3)}, minmax(0, 1fr))` }}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id}
          className={`ltile${value === option.id ? ' is-on' : ''}`} onClick={() => onChange(option.id)}>
          <span className="ltile__icon" aria-hidden="true">{option.icon}</span>
          <b className="ltile__title">{option.title}</b>
          {option.note && <span className="ltile__note">{option.note}</span>}
        </button>
      ))}
    </div>
  );
}

/** How an item is sold, which is the same question as where it is. */
export type Shape = 'single' | 'waiting' | 'lot';

export const SHAPE_OPTIONS: { id: Shape; icon: string; title: string; note: string }[] = [
  { id: 'single', icon: '🏠', title: 'In hand', note: 'Ships from your shelf' },
  { id: 'waiting', icon: '✈️', title: 'Import', note: 'Lot added later' },
  { id: 'lot', icon: '📦', title: 'In a lot', note: 'Pick the lot now' },
];

/**
 * Pre-order: how many bookings it needs, and when bookings close.
 *
 * The close date is the item's expiry too - one date, not two - and a
 * pre-order has no fixed stock count, so the quantity and expiry questions
 * step aside while this is on.
 */
export function PreOrderBox({
  on, onToggle, units, onUnits, closes, onCloses, whenShort, onWhenShort, whenFull, onWhenFull,
  release, onRelease, released, onReleased, deliveryDays, onDeliveryDays, notice, onShowOffers,
}: {
  on: boolean;
  onToggle: (next: boolean) => void;
  units: string;
  onUnits: (next: string) => void;
  /** Days from now. */
  closes: string;
  onCloses: (next: string) => void;
  whenShort: PreOrderShortRule;
  onWhenShort: (next: PreOrderShortRule) => void;
  whenFull: PreOrderFullRule;
  onWhenFull: (next: PreOrderFullRule) => void;
  /** Tentative release date, as a date input holds it (YYYY-MM-DD), or empty. */
  release: string;
  onRelease: (next: string) => void;
  /** The item is already out: no release date. */
  released: boolean;
  onReleased: (next: boolean) => void;
  /** Delivery time in days, or empty. */
  deliveryDays: string;
  onDeliveryDays: (next: string) => void;
  /** Something the form did because this was switched on, such as an offer it took away. */
  notice?: ReactNode;
  /** Opens the item's offers, for the reach tip. */
  onShowOffers?: () => void;
}) {
  return (
    <div id="sell-preorder">
      <LBox icon="📅" title="Pre-order" hint="Buyers book first; you order once enough are in."
        right={<Switch checked={on} onChange={onToggle} label="Take pre-orders" />}>
        {on && (
          <>
            <div className="field-row">
              <label className="field">
                <span>Bookings needed</span>
                <input type="number" inputMode="decimal" min="2" max={MAX_THRESHOLD} value={units} onChange={(e) => onUnits(e.target.value)} />
              </label>
              <label className="field">
                <span>Bookings close in (days)</span>
                <input type="number" inputMode="decimal" min="1" max={MAX_CUTOFF_DAYS} value={closes} onChange={(e) => onCloses(e.target.value)} />
              </label>
            </div>
            {/* Both answerable later from the item's page; asked here so nobody
                finds out what happens at the cutoff by watching it happen. */}
            <ReleaseFields release={release} onRelease={onRelease} released={released} onReleased={onReleased}
              deliveryDays={deliveryDays} onDeliveryDays={onDeliveryDays} />
            <div className="field-row">
              <PreOrderRules whenShort={whenShort} onWhenShort={onWhenShort} whenFull={whenFull} onWhenFull={onWhenFull} />
            </div>
            {notice}
            <p className="notice notice--info">
              💡 Fill it faster: add a <b>wholesale price</b> so shops book several at once, pay an <b>affiliate commission</b> so
              others share it, or start <b>Spread the word</b> for new buyers.{' '}
              {onShowOffers && (
                <a href="#sell-offers" onClick={(e) => { e.preventDefault(); onShowOffers(); }}>Set up offers</a>
              )}
            </p>
          </>
        )}
      </LBox>
    </div>
  );
}

/**
 * When a pre-order's item comes out, and how long it then takes to arrive.
 *
 * Said as "around": a launch is not the seller's to promise, but buyers
 * booking ahead deserve to know roughly when it arrives. An item that is
 * already out has no date to wait for, so the date steps aside.
 */
export function ReleaseFields({ release, onRelease, released, onReleased, deliveryDays, onDeliveryDays }: {
  release: string;
  onRelease: (next: string) => void;
  released: boolean;
  onReleased: (next: boolean) => void;
  deliveryDays: string;
  onDeliveryDays: (next: string) => void;
}) {
  const releaseIssue = released ? null : releaseProblem(release ? releaseIso(release) : '');
  const deliveryIssue = deliveryDaysProblem(deliveryDays === '' ? '' : Number(deliveryDays));
  const days = Math.round(Number(deliveryDays));
  const preview = releaseIssue || deliveryIssue ? null
    : released
      ? `already released${deliveryDays ? `, delivery time ${days} day${days === 1 ? '' : 's'}` : ''}`
      : release && deliveryDays
        ? `expected around ${fmtDay(releaseIso(release))}, delivered by about ${fmtDay(new Date(Date.parse(releaseIso(release)) + days * 86_400_000).toISOString())}`
        : null;
  return (
    <>
      <div className="field-row">
        <div className="field">
          <span>Expected release (tentative)</span>
          <input type="date" value={released ? '' : release} min={new Date().toISOString().slice(0, 10)} disabled={released}
            aria-label="Expected release (tentative)" aria-invalid={Boolean(releaseIssue)} onChange={(e) => onRelease(e.target.value)} />
          <label className="row" style={{ gap: 8, marginTop: 6 }}>
            <input type="checkbox" checked={released} onChange={(e) => onReleased(e.target.checked)} />
            <span>Already released</span>
          </label>
        </div>
        <label className="field">
          <span>Delivery time (days)</span>
          <input type="number" inputMode="numeric" min="1" max={MAX_DELIVERY_DAYS} placeholder="e.g. 7" value={deliveryDays}
            aria-invalid={Boolean(deliveryIssue)} onChange={(e) => onDeliveryDays(e.target.value)} />
          <span className="field__hint">{released ? 'From the pre-order going ahead to the buyer.' : 'From release to the buyer.'}</span>
        </label>
      </div>
      {(releaseIssue || deliveryIssue) && <p className="notice notice--error">{releaseIssue ?? deliveryIssue}</p>}
      {preview && <p className="field__hint">Buyers will see: {preview}.</p>}
    </>
  );
}

/** A date input's day as an ISO time at midday, so no timezone moves it to another day. */
export function releaseIso(day: string): string {
  const at = new Date(`${day}T12:00:00`);
  return Number.isFinite(at.getTime()) ? at.toISOString() : day;
}

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Opens the item's offers from elsewhere on the form. */
export function showOffers(): void {
  const box = document.querySelector<HTMLElement>('#sell-offers');
  if (!box) return;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  box.querySelector<HTMLButtonElement>('.ofc-open')?.click();
}

/**
 * Brings the pre-order switch into view and draws the eye to it - for a
 * note elsewhere on the form that only applies to pre-orders.
 */
export function showPreOrderSwitch(): void {
  const toggle = document.querySelector<HTMLElement>('#sell-preorder [role="switch"]');
  if (!toggle) return;
  toggle.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toggle.focus({ preventScroll: true });
  toggle.classList.remove('is-flash');
  void toggle.offsetWidth;
  toggle.classList.add('is-flash');
  window.setTimeout(() => toggle.classList.remove('is-flash'), 1800);
}

/** The two choices a seller makes about a pre-order: when it is short, and once it is full. */
export function PreOrderRules({ whenShort, onWhenShort, whenFull, onWhenFull, disabled }: {
  whenShort: PreOrderShortRule;
  onWhenShort: (next: PreOrderShortRule) => void;
  whenFull: PreOrderFullRule;
  onWhenFull: (next: PreOrderFullRule) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <label className="field">
        <span>If it is short when bookings close</span>
        <Select value={whenShort} disabled={disabled} onChange={(e) => onWhenShort(e.target.value as PreOrderShortRule)}>
          {SHORT_RULES.map((rule) => <option key={rule} value={rule}>{SHORT_RULE_LABELS[rule]}</option>)}
        </Select>
      </label>
      <label className="field">
        <span>Once it fills, new people</span>
        <Select value={whenFull} disabled={disabled} onChange={(e) => onWhenFull(e.target.value as PreOrderFullRule)}>
          {FULL_RULES.map((rule) => <option key={rule} value={rule}>{FULL_RULE_LABELS[rule]}</option>)}
        </Select>
      </label>
    </>
  );
}

