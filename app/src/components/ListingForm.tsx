import { daysUntil as daysLeft } from '../format';
import type { ReactNode } from 'react';
import type { PreOrderFullRule, PreOrderShortRule } from '@shared/models';
import {
  MAX_CUTOFF_DAYS, MAX_THRESHOLD, SHORT_RULES, SHORT_RULE_LABELS, FULL_RULE_LABELS, WAITLIST_PAY_CHOICES, WAITLIST_LATE_PAY_HOURS, waitlistPayLabel,
  monthIso, monthLabel, releaseLine, releaseMonths, releaseProblem,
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
  allowMultiple, onAllowMultiple, release, onRelease, released, onReleased, delivery, eta, notice, onShowOffers,
  waitlistPayHours, onWaitlistPayHours, slipRefund, onSlipRefund,
}: {
  /** How long accepted waitlist buyers get to pay, in hours after bookings close; 0 is until they close. */
  waitlistPayHours: number;
  onWaitlistPayHours: (next: number) => void;
  /** Buyers may take a refund instead when the release moves later. */
  slipRefund: boolean;
  onSlipRefund: (next: boolean) => void;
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
  /** Whether one buyer may book more than one place. */
  allowMultiple: boolean;
  onAllowMultiple: (next: boolean) => void;
  /** Tentative release month, as "2026-11", or empty. */
  release: string;
  onRelease: (next: string) => void;
  /** The item is already out: no release date. */
  released: boolean;
  onReleased: (next: boolean) => void;
  /**
   * The item's delivery time, moved in here while it is a pre-order so the
   * form asks it once, next to the release it depends on. Drawn as a row.
   */
  delivery?: ReactNode;
  /** The delivery time as buyers read it, "41–48 days", for the preview line. */
  eta?: string | null;
  /** Something the form did because this was switched on, such as an offer it took away. */
  notice?: ReactNode;
  /** Opens the item's offers, for the reach tip. */
  onShowOffers?: () => void;
}) {
  const releaseIssue = released ? null : releaseProblem(release ? monthIso(release) : '');
  const preview = releaseIssue ? null : releaseLine({ released, releaseAt: release ? monthIso(release) : null }, eta);
  return (
    <div id="sell-preorder">
      <LBox icon="📅" title="Pre-order" hint="Buyers book first; you order once enough are in."
        right={<Switch checked={on} onChange={onToggle} label="Take pre-orders" />}>
        {/* One labelled row per question, so the whole campaign reads at a
            glance. Every rule is changeable later from the item's page. */}
        {on && (
          <div className="pob">
            <div className="pob__stats">
              <label className="pob__stat">
                <span className="pob__eyebrow">Spots needed</span>
                <span className="pob__statval">
                  <input className="pob__big" type="number" inputMode="numeric" min="2" max={MAX_THRESHOLD} aria-label="Spots needed"
                    value={units} style={{ width: `${Math.max(2, units.length) + 0.6}ch` }} onChange={(e) => onUnits(e.target.value)} />
                  <span className="pob__dim">spots</span>
                </span>
              </label>
              <label className="pob__stat">
                <span className="pob__eyebrow">Bookings close in</span>
                <span className="pob__statval">
                  <input className="pob__big" type="number" inputMode="numeric" min="1" max={MAX_CUTOFF_DAYS} aria-label="Bookings close in (days)"
                    value={closes} style={{ width: `${Math.max(2, closes.length) + 0.6}ch` }} onChange={(e) => onCloses(e.target.value)} />
                  <span className="pob__dim">days</span>
                </span>
              </label>
            </div>

            <div className="pob__group">
              <div className="pob__row">
                <span className="pob__label">Release</span>
                <ReleaseMonth release={release} onRelease={onRelease} released={released} onReleased={onReleased} />
              </div>
              {delivery}
            </div>

            {preview && (
              <p className="pob__preview">
                <span className="pob__eyebrow">👀 Buyers see</span>
                {preview}.
              </p>
            )}

            <div className="pob__group">
              <div className="pob__row">
                <span className="pob__label">If short</span>
                <Select value={whenShort} aria-label="If it is short when bookings close" onChange={(e) => onWhenShort(e.target.value as PreOrderShortRule)}>
                  {SHORT_RULES.map((rule) => <option key={rule} value={rule}>{SHORT_RULE_LABELS[rule]}</option>)}
                </Select>
              </div>
            </div>

            <div className="pob__group">
              <FullRuleRow whenFull={whenFull} onWhenFull={onWhenFull} />
              {whenFull === 'waitlist' && <WaitlistPayRow hours={waitlistPayHours} onHours={onWaitlistPayHours} />}
            </div>

            <div className="pob__toggles">
              <MultipleToggle allowMultiple={allowMultiple} onAllowMultiple={onAllowMultiple} />
              <SlipRefundToggle slipRefund={slipRefund} onSlipRefund={onSlipRefund} />
            </div>

            {notice}
            <p className="pob__tip">
              <span aria-hidden="true">💡</span>
              <span>
                Fill it faster with a <b>wholesale price</b>, <b>affiliate commission</b> or <b>Spread the word</b>.{' '}
                {onShowOffers && (
                  <a href="#sell-offers" onClick={(e) => { e.preventDefault(); onShowOffers(); }}>Set up offers →</a>
                )}
              </span>
            </p>
          </div>
        )}
      </LBox>
    </div>
  );
}

/**
 * The release month, or "Already released": a month, never a day.
 *
 * A launch is not the seller's to promise to the day, so buyers are told a
 * two-month window ("Nov–Dec 2026"). An item that is already out has nothing
 * to wait for, so the month steps aside.
 */
function ReleaseMonth({ release, onRelease, released, onReleased }: {
  release: string;
  onRelease: (next: string) => void;
  released: boolean;
  onReleased: (next: boolean) => void;
}) {
  const releaseIssue = released ? null : releaseProblem(release ? monthIso(release) : '');
  const months = releaseMonths();
  // A month already chosen that has since gone by stays listed, so the picker never shows something else.
  const options = release && !months.includes(release) ? [release, ...months] : months;
  return (
    <div className="pob__ctl">
      <div className="pob__release">
        <Select value={released ? '' : release} disabled={released} aria-label="Expected release month (tentative)"
          onChange={(e) => onRelease(e.target.value)}>
          <option value="">{released ? '—' : 'Month (tentative)'}</option>
          {options.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </Select>
        <button type="button" className={`pob__pill${released ? ' is-on' : ''}`} aria-pressed={released}
          onClick={() => onReleased(!released)}>
          {released && <span aria-hidden="true">✓ </span>}Already released
        </button>
      </div>
      {releaseIssue && <span className="pob__error">{releaseIssue}</span>}
    </div>
  );
}

/**
 * The release, for changing a running pre-order: the same picker as the sell
 * form, and the line buyers will read.
 */
export function ReleaseFields({ release, onRelease, released, onReleased, eta = null }: {
  /** The month, as "2026-11", or empty. */
  release: string;
  onRelease: (next: string) => void;
  released: boolean;
  onReleased: (next: boolean) => void;
  /** The item's delivery time, "41–48 days", for the preview. */
  eta?: string | null;
}) {
  const releaseIssue = released ? null : releaseProblem(release ? monthIso(release) : '');
  const preview = releaseIssue ? null : releaseLine({ released, releaseAt: release ? monthIso(release) : null }, eta);
  return (
    <div className="pob">
      <div className="pob__group">
        <div className="pob__row">
          <span className="pob__label">Release</span>
          <ReleaseMonth release={release} onRelease={onRelease} released={released} onReleased={onReleased} />
        </div>
      </div>
      {preview && <p className="pob__preview"><span className="pob__eyebrow">👀 Buyers see</span>{preview}.</p>}
    </div>
  );
}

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

/** The two choices a seller makes about a pre-order: when it is short, and the waitlist once it is full. */
export function PreOrderRules({ whenShort, onWhenShort, whenFull, onWhenFull, allowMultiple, onAllowMultiple, disabled, waitlistPayHours, onWaitlistPayHours, slipRefund, onSlipRefund }: {
  waitlistPayHours: number;
  onWaitlistPayHours: (next: number) => void;
  slipRefund: boolean;
  onSlipRefund: (next: boolean) => void;
  whenShort: PreOrderShortRule;
  onWhenShort: (next: PreOrderShortRule) => void;
  whenFull: PreOrderFullRule;
  onWhenFull: (next: PreOrderFullRule) => void;
  allowMultiple: boolean;
  onAllowMultiple: (next: boolean) => void;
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
      <FullRuleRow whenFull={whenFull} onWhenFull={onWhenFull} />
      {whenFull === 'waitlist' && <WaitlistPayRow hours={waitlistPayHours} onHours={onWaitlistPayHours} />}
      <MultipleToggle allowMultiple={allowMultiple} onAllowMultiple={onAllowMultiple} />
      <SlipRefundToggle slipRefund={slipRefund} onSlipRefund={onSlipRefund} />
    </>
  );
}

/** More than one place per buyer, on by default. */
export function MultipleToggle({ allowMultiple, onAllowMultiple }: {
  allowMultiple: boolean;
  onAllowMultiple: (next: boolean) => void;
}) {
  return (
    <ToggleRow icon="🛒" title="Allow buying more than one" checked={allowMultiple} onChange={onAllowMultiple}
      hint="A buyer can book several spots at once. Off, it is one spot per buyer." />
  );
}

/**
 * The waitlist, on by default: once every place is booked before bookings
 * close, buyers join a waitlist instead of buying, and the seller accepts or
 * rejects each of them. Off, it keeps taking bookings until the close.
 */
export function WaitlistToggle({ whenFull, onWhenFull }: {
  whenFull: PreOrderFullRule;
  onWhenFull: (next: PreOrderFullRule) => void;
}) {
  return (
    <ToggleRow icon="⏳" title="Enable join the waitlist" checked={whenFull === 'waitlist'}
      onChange={(on) => onWhenFull(on ? 'waitlist' : 'keep_open')}
      hint="When every spot is booked before bookings close, buyers join a waitlist instead of buying. You accept or reject each one." />
  );
}


const FULL_RULE_HINTS: Record<PreOrderFullRule, string> = {
  waitlist: 'Newcomers join a waitlist. You accept or reject each one, and accepted buyers pay within the time you set.',
  keep_open: 'Keeps selling spots past the number until bookings close.',
  close: 'Stops taking anyone the moment every spot is booked.',
};

/** What happens once every spot is booked: a waitlist, keep selling, or stop. */
export function FullRuleRow({ whenFull, onWhenFull }: {
  whenFull: PreOrderFullRule;
  onWhenFull: (next: PreOrderFullRule) => void;
}) {
  return (
    <div className="pob__row pob__row--stack">
      <span className="pob__label">When full</span>
      <Select value={whenFull} aria-label="Once every spot is booked" onChange={(e) => onWhenFull(e.target.value as PreOrderFullRule)}>
        {(['waitlist', 'keep_open', 'close'] as const).map((rule) => <option key={rule} value={rule}>{FULL_RULE_LABELS[rule]}</option>)}
      </Select>
      <span className="field__hint">{FULL_RULE_HINTS[whenFull]}</span>
    </div>
  );
}

/** How long an accepted waitlist buyer has to pay: until bookings close, or some days more. */
export function WaitlistPayRow({ hours, onHours }: { hours: number; onHours: (next: number) => void }) {
  return (
    <div className="pob__row pob__row--stack">
      <span className="pob__label">Waitlist pays by</span>
      <Select value={String(hours)} aria-label="Accepted waitlist buyers pay by" onChange={(e) => onHours(Number(e.target.value))}>
        {WAITLIST_PAY_CHOICES.map((choice) => <option key={choice} value={choice}>{waitlistPayLabel(choice)}</option>)}
      </Select>
      <span className="field__hint">
        Unpaid accepted spots go back automatically and the next in line can be accepted. Anyone you accept after that gets {WAITLIST_LATE_PAY_HOURS} hours. They get a reminder {6} hours before.
      </span>
    </div>
  );
}

/** Whether a later release lets buyers take a refund instead of waiting. */
export function SlipRefundToggle({ slipRefund, onSlipRefund }: { slipRefund: boolean; onSlipRefund: (next: boolean) => void }) {
  return (
    <ToggleRow icon="📅" title="Refund if the release date changes" checked={slipRefund} onChange={onSlipRefund}
      hint={slipRefund
        ? 'If the item doesn\'t get released on the release date and you update the new date, your customers will be notified and will have the option to cancel their order and claim a refund. If the date moves earlier, they can\'t cancel.'
        : 'If you update the release date, your customers will be notified of the new date, but cannot cancel their order for it.'} />
  );
}
