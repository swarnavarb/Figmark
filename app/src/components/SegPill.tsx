import type { ReactNode } from 'react';

/**
 * The one Active / Completed switch: a dark pill with the chosen side lifted
 * and its count in a violet bubble. The parcel desk, the lots and a shop's
 * orders and shipments all use it, so it reads the same wherever work is split.
 */
export function SegPill<T extends string>({ label, value, onChange, options }: {
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: { id: T; label: ReactNode; count?: number }[];
}) {
  return (
    <div className="seg-pill" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id}
          className={value === option.id ? 'is-on' : ''} onClick={() => onChange(option.id)}>
          {option.label}{option.count !== undefined && <b>{option.count}</b>}
        </button>
      ))}
    </div>
  );
}
