import type { SellerTier } from './enums.js';
import type { BusinessIdKind, VerificationState } from './models.js';

/**
 * The three checks that unlock buying and selling, and what passing them means.
 *
 * Email: a code sent to the address was typed back.
 * Phone: the number messaged Figmark on WhatsApp with the account's code, so
 *   the person holds that SIM.
 * Aadhaar: a UIDAI-signed Secure QR whose linked mobile matches that same
 *   WhatsApp-verified number - which is what ties the Aadhaar to this person
 *   rather than to whoever had a photo of the card. Legacy QRs are matched on
 *   a hash of the whole number; 2022+ QRs carry only its last four digits, so
 *   those are matched (a weaker tie, recorded as `mobileMatch: 'last4'`).
 *
 * Each needs its proof as well as its status. Accounts made before real
 * verification existed were marked verified at sign-up with nothing checked;
 * the missing proof is what keeps them from passing for verified now.
 */
export interface VerifiedChecks {
  email: boolean;
  phone: boolean;
  aadhaar: boolean;
}

export function verifiedChecks(subject: { verification: VerificationState }): VerifiedChecks {
  const { verification } = subject;
  const proofs = verification.proofs ?? {};
  return {
    email: verification.email === 'verified' && Boolean(proofs.email),
    phone: verification.phone === 'verified' && Boolean(proofs.phone),
    aadhaar: verification.governmentId === 'verified' && Boolean(proofs.aadhaar),
  };
}

/** All three, which is the bar for selling. */
export function fullyVerified(subject: { verification: VerificationState }): boolean {
  const checks = verifiedChecks(subject);
  return checks.email && checks.phone && checks.aadhaar;
}

/**
 * What a shop's tick stands for: blue for its owner's own checks, green for a
 * registered business on top of them. Read from the proofs every time, so a
 * tick goes the moment a check no longer holds (a changed number, say).
 */
export function sellerTierOf(subject: { verification: VerificationState }): SellerTier {
  if (!fullyVerified(subject)) return 'unverified';
  const { businessRegistration, business } = subject.verification;
  return businessRegistration === 'verified' && business ? 'pro' : 'verified';
}

/** The numbers a business can be checked by, and what each looks like. */
export const BUSINESS_IDS: Record<BusinessIdKind, { label: string; example: string; pattern: RegExp }> = {
  gstin: { label: 'GSTIN', example: '29ABCDE1234F1Z5', pattern: /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/ },
  udyam: { label: 'Udyam number', example: 'UDYAM-KA-01-0012345', pattern: /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/ },
  cin: { label: 'CIN (company)', example: 'U12345KA2020PTC123456', pattern: /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/ },
};

/** A registration number as its register writes it, or null if it cannot be one. */
export function cleanBusinessId(kind: BusinessIdKind, raw: string): string | null {
  const value = raw.toUpperCase().replace(/\s+/g, '');
  return BUSINESS_IDS[kind].pattern.test(value) ? value : null;
}

/**
 * Email and a WhatsApp-verified phone: the bar for buying.
 *
 * Aadhaar is not asked of buyers. A private business may not make Aadhaar a
 * condition of a service it can provide without it, and a buyer's payment is
 * held under Buyer Protection, so their identity carries far less risk than a
 * seller's. Selling still needs all three.
 */
export function buyerVerified(subject: { verification: VerificationState }): boolean {
  const checks = verifiedChecks(subject);
  return checks.email && checks.phone;
}

/**
 * An Indian mobile number as one canonical string, `+91XXXXXXXXXX`, or null.
 *
 * Accepts what people actually type - spaces, dashes, a leading 0, 91 or +91 -
 * and refuses anything that is not ten digits starting 6 to 9, which is every
 * Indian mobile and nothing else. Aadhaar carries an Indian mobile, so a
 * number outside India could never complete verification anyway.
 */
export function normalizeIndianMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

/** The ten digits after +91, as Aadhaar hashes them. */
export function mobileDigits(e164: string): string {
  return e164.replace(/^\+91/, '');
}

/** `+91 ••••• •3210`, for saying which number without printing it all. */
export function maskMobile(e164: string | null | undefined): string {
  if (!e164) return 'no number';
  const digits = mobileDigits(e164);
  return `+91 ••••• •${digits.slice(-4)}`;
}

/** Shown wherever a number is asked for, so the mismatch is caught before it happens. */
export const AADHAAR_MOBILE_RULE =
  'Use the mobile number linked to your Aadhaar, on WhatsApp. Aadhaar verification only passes when your ' +
  'WhatsApp number and your Aadhaar-linked mobile are the same number.';

