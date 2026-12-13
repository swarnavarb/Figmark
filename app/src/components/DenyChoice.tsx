import { MAX_DENIED_CLAIMS } from '@shared/orders';

export type DenyOutcome = 'chance' | 'release';

/**
 * What a "the payment never arrived" first default to: a second chance the
 * first time on this order, putting the item back on sale after that.
 */
export function defaultDenyOutcome(deniedBefore: number): DenyOutcome {
  return deniedBefore === 0 ? 'chance' : 'release';
}

/** Whether this denial is past the last chance, so the item goes back on sale whatever is picked. */
export function lastDenyChance(deniedBefore: number): boolean {
  return deniedBefore + 1 >= MAX_DENIED_CLAIMS;
}

/**
 * The seller's choice when a buyer's payment has not arrived and nothing was
 * ever paid on the order: let the buyer try again (the item stays reserved
 * for them), or close the order and put the item back on sale.
 */
export function DenyChoice({ deniedBefore, value, onChange, name }: {
  deniedBefore: number;
  value: DenyOutcome;
  onChange: (next: DenyOutcome) => void;
  /** Unique per form, so two forms on one screen keep their own radios. */
  name: string;
}) {
  if (lastDenyChance(deniedBefore)) {
    return (
      <p className="notice notice--warn" style={{ margin: 0 }}>
        This buyer's payment has not arrived {deniedBefore + 1} times. The order will close and the item goes back on sale.
      </p>
    );
  }
  const options: { id: DenyOutcome; title: string; hint: string }[] = [
    {
      id: 'chance',
      title: deniedBefore === 0 ? 'Give the buyer a second chance' : 'Give the buyer another chance',
      hint: 'The item stays reserved for them while they send the payment again.',
    },
    {
      id: 'release',
      title: 'Close the order and put the item back on sale',
      hint: 'Whoever is in line is told; the first in line gets first pick.',
    },
  ];
  return (
    <div role="radiogroup" aria-label="What happens to the order" className="stack" style={{ gap: 8 }}>
      {deniedBefore > 0 && (
        <p className="faint" style={{ margin: 0 }}>
          This buyer already had a second chance on this order.
        </p>
      )}
      {options.map((option) => (
        <label key={option.id} className="row" style={{ gap: 9, alignItems: 'flex-start' }}>
          <input type="radio" name={name} checked={value === option.id} onChange={() => onChange(option.id)} />
          <span>
            {option.title}
            {(value === option.id && defaultDenyOutcome(deniedBefore) === option.id) && <span className="badge" style={{ marginLeft: 6 }}>Suggested</span>}
            <small className="faint" style={{ display: 'block' }}>{option.hint}</small>
          </span>
        </label>
      ))}
    </div>
  );
}
