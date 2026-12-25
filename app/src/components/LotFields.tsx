import { HAS_KEYBOARD } from '../keyboard';
import { LOT_NAME_MAX } from '@shared/routes';
import type { ReactNode } from 'react';
import type { Lot } from '@shared/models';
import { COUNTRY_CHOICES } from '@shared/countries';
import type { LotDetails } from '../api';
import { Modal as SharedModal } from './ui';
import { Select } from './Select';
import { DateField } from './DateField';

/**
 * The details that describe a lot, in one place.
 *
 * Creating a lot and correcting one later are the same form: every field is
 * editable afterwards, so having two definitions of what a lot has would only
 * be an opportunity for them to disagree.
 */
export function LotDetailFields({ value, onChange, compact = false }: {
  value: LotDetails;
  onChange: (next: LotDetails) => void;
  /**
   * Fold everything but the name and the origin away.
   *
   * Opening a lot is four decisions - what it is called, where it comes from,
   * who works it, and the route it climbs - and the supplier's invoice
   * reference is not one of them. It is still here, one tap away, and still the
   * same single definition of what a lot has: the edit screen asks for none
   * of this and gets all of it.
   */
  compact?: boolean;
}) {
  const set = <K extends keyof LotDetails>(key: K, next: LotDetails[K]) =>
    onChange({ ...value, [key]: next });

  return (
    <>
      <label className="field">
        <span>Lot name *</span>
        <input value={value.name} onChange={(e) => set('name', e.target.value)}
          placeholder="GZ Oct run" required autoFocus={HAS_KEYBOARD} aria-invalid={value.name.length > LOT_NAME_MAX ? true : undefined} />
        <span className="field__hint">
          {value.name.length > LOT_NAME_MAX
            ? <b>{value.name.length - LOT_NAME_MAX} characters too long - up to {LOT_NAME_MAX}.</b>
            : <>Up to {LOT_NAME_MAX} characters ({value.name.length} so far). Buyers never see it.</>}
        </span>
      </label>

      <label className="field">
        <span>Lot origin</span>
        <input value={value.origin ?? ''} onChange={(e) => set('origin', e.target.value)}
          placeholder="Guangzhou, CN" />
      </label>

      {/* The countries this lot travels between - every route step that names
          one reads these, so they are required before the route means anything. */}
      <div className="row" style={{ gap: 10 }}>
        <label className="field" style={{ flex: 1 }}>
          <span>Origin country *</span>
          <Select value={value.originCountry ?? ''} required
            onChange={(e) => set('originCountry', e.target.value)}>
            <option value="" disabled>Country</option>
            {COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{country}</option>)}
          </Select>
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>Destination country *</span>
          <Select value={value.destinationCountry ?? ''} required
            onChange={(e) => set('destinationCountry', e.target.value)}>
            <option value="" disabled>Country</option>
            {COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{country}</option>)}
          </Select>
        </label>
      </div>

      <Extras compact={compact}>
      <label className="field">
        <span>Est. dispatch</span>
        <DateField value={(value.estimatedDispatchAt ?? '').slice(0, 10)}
          onChange={(e) => set('estimatedDispatchAt', e.target.value ? new Date(e.target.value).toISOString() : null)} />
        <span className="field__hint">Buyers see this date on their order.</span>
      </label>

      <label className="field">
        <span>Notes</span>
        <input value={value.description ?? ''} onChange={(e) => set('description', e.target.value)}
          placeholder="Air freight, QC before repack" />
      </label>

      <div className="card card--pad stack">
        <div>
          <div style={{ fontWeight: 600 }}>Supplier</div>
          <span className="field__hint">
            Who you are buying this lot from at the origin — the overseas seller or agent, not your
            forwarder. Kept so you can reconcile the lot against their invoice later.
          </span>
        </div>
        <label className="field">
          <span>Name</span>
          <input value={value.supplierName ?? ''} onChange={(e) => set('supplierName', e.target.value)}
            placeholder="Baiyun Hobby Trading" />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Contact</span>
            <input value={value.supplierContact ?? ''} onChange={(e) => set('supplierContact', e.target.value)}
              placeholder="wechat / email / phone" />
          </label>
          <label className="field">
            <span>Their reference</span>
            <input value={value.supplierReference ?? ''} onChange={(e) => set('supplierReference', e.target.value)}
              placeholder="Invoice or order no." />
          </label>
        </div>
      </div>
      </Extras>
    </>
  );
}

/**
 * The fields that are not decisions, folded away when the screen is a form
 * somebody is filling in for the first time and left open when it is not.
 */
function Extras({ compact, children }: { compact: boolean; children: ReactNode }) {
  if (!compact) return <>{children}</>;
  return (
    <details className="extras">
      <summary>Supplier, notes and dates</summary>
      <div className="stack">{children}</div>
    </details>
  );
}

/** A blank set of details, so the two callers start from the same shape. */
export const emptyLotDetails = (): LotDetails => ({
  name: '',
  description: '',
  origin: '',
  originCountry: '',
  destinationCountry: '',
  estimatedDispatchAt: null,
  supplierName: '',
  supplierContact: '',
  supplierReference: '',
});

/** The details of an existing lot, ready to be edited. */
export const lotDetailsOf = (lot: Lot): LotDetails => ({
  name: lot.name,
  description: lot.description,
  origin: lot.origin ?? '',
  originCountry: lot.originCountry ?? '',
  destinationCountry: lot.destinationCountry ?? '',
  estimatedDispatchAt: lot.estimatedDispatchAt,
  supplierName: lot.supplier?.name ?? '',
  supplierContact: lot.supplier?.contact ?? '',
  supplierReference: lot.supplier?.reference ?? '',
});

/**
 * A centred panel over a scrim; on a phone it becomes a sheet from the bottom.
 * The one dialog in ui.tsx, in its panel layout - so it is portalled above the
 * tab bar and keeps keyboard focus like every other.
 */
export function Modal(props: { title: string; onClose: () => void; children: ReactNode }) {
  return <SharedModal {...props} layout="panel" />;
}
