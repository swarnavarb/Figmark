import type { VerifiedChecks } from '@shared/verification';
import { BlueTick } from './BlueTick';
import { BUSINESS_TICK } from './businessTick';

/**
 * Email, WhatsApp and Aadhaar, as a row of chips on a person's or a shop's page.
 *
 * A shop's are its owner's: there is one person behind both, and that person
 * is who the checks are about. Only whether each passed - never the values.
 */
export function VerifiedChips({ checks, passedOnly = false }: {
  checks: VerifiedChecks | undefined;
  /** A public page shows only what passed; your own settings show what is left to do. */
  passedOnly?: boolean;
}) {
  if (!checks) return null;
  const items = ([['Email', checks.email], ['WhatsApp', checks.phone], ['Aadhaar', checks.aadhaar]] as const)
    .filter(([, ok]) => ok || !passedOnly);
  if (items.length === 0) return null;
  const all = fullyVerified(checks);
  return (
    <div className="vfychips" aria-label={all ? 'Verified: email, WhatsApp and Aadhaar' : 'Verification'}>
      {items.map(([label, ok]) => (
        <span key={label} className={`vfychip${ok ? ' is-ok' : ''}`} title={ok ? `${label} verified` : `${label} not verified`}>
          <span aria-hidden="true">{ok ? '✓' : '○'}</span> {label}
        </span>
      ))}
    </div>
  );
}

/** All three passed: email, WhatsApp and Aadhaar. */
export function fullyVerified(checks: VerifiedChecks | null | undefined): boolean {
  return Boolean(checks?.email && checks.phone && checks.aadhaar);
}

/**
 * The blue tick beside a name, once all three checks have passed. Nothing
 * otherwise. A tap says what it stands for.
 */
export function VerifiedTick({ checks, size = 20, business = false }: {
  checks: VerifiedChecks | null | undefined;
  size?: number;
  /** On a shop's page, when the shop is a checked registered business: the green tick instead. */
  business?: boolean;
}) {
  if (!fullyVerified(checks)) return null;
  if (business) return <BlueTick size={size} {...BUSINESS_TICK} />;
  return <BlueTick size={size} label="Verified: email, WhatsApp and Aadhaar"
    note="Verified: email, WhatsApp and Aadhaar have all been checked." />;
}
