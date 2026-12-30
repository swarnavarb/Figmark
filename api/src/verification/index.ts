import { clip } from '../../../shared/clip.js';
import { setName } from '../../../shared/names.js';
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { BusinessIdKind, BusinessRegistration, Gender, ReviewRequest, ReviewStep, User, VerificationState } from '../../../shared/models.js';
import { deriveCapabilities } from '../../../shared/capabilities.js';
import {
  BUSINESS_IDS, cleanBusinessId, fullyVerified, maskMobile, mobileDigits, normalizeIndianMobile, verifiedChecks, type VerifiedChecks,
} from '../../../shared/verification.js';
import { config } from '../config.js';
import { runLater } from '../jobs.js';
import { logError } from '../log.js';
import { EmailUnavailableError, sendEmail, type EmailMessage } from './email-providers.js';
import type { Repository } from '../data/repository.js';
import {
  AadhaarError, aadhaarMobileHash, parseSecureQr, signedByAny, uidaiKeys,
} from './aadhaar.js';

/**
 * Email, phone and Aadhaar verification: the three checks that open buying and
 * selling (see shared/verification.ts for what each one proves).
 *
 * All three are free to run. Email goes out through Brevo's free tier; the
 * phone is proved by the person messaging Figmark on WhatsApp, which costs
 * nothing to receive; the Aadhaar QR is checked offline against UIDAI's
 * certificate. Each piece switches on when its settings are present, and says
 * so plainly when they are not.
 */

const EMAIL_CODE_MINUTES = 15;
const EMAIL_CODE_ATTEMPTS = 5;
const PHONE_CODE_MINUTES = 30;
/** No 0/O or 1/I/L, so a code read off a screen is typed back right. */
const PHONE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class VerificationError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const hashCode = (userId: string, code: string) =>
  createHash('sha256').update(`${userId}:${code.trim().toUpperCase()}`).digest('hex');

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const now = () => new Date().toISOString();

/** What the verification screens need to know about this server and this account. */
export interface VerificationStatus {
  checks: VerifiedChecks;
  email: string;
  phone: string | null;
  /** Set while a WhatsApp code is waiting to be messaged in. */
  phoneChallenge: { expiresAt: string; error: string | null } | null;
  emailCodePending: boolean;
  aadhaar: { name: string; dob: string; gender: string; last4: string; at: string } | null;
  /** Date of birth and gender: typed, until the Aadhaar's replace them. */
  details: { dob: string | null; gender: Gender | null };
  /** Which pieces this deployment can actually run. */
  ready: { email: boolean; whatsapp: boolean; aadhaar: boolean };
  /** A manual review the person asked for and no operator has decided yet. */
  review: ReviewRequest | null;
  /** The business registration they sent, if any, and where it stands. */
  business: (Omit<BusinessRegistration, 'decidedBy'> & { status: VerificationState['businessRegistration'] }) | null;
  /**
   * What the account may do now, and whether that is an operator's decision
   * rather than its checks - so the page can say "an operator let you sell"
   * instead of showing someone stuck who is not.
   */
  access: { canBuy: boolean; canSell: boolean; byOperator: boolean };
}

export function statusOf(user: User): VerificationStatus {
  const { decidedBy: _operator, ...business } = user.verification.business ?? { decidedBy: null };
  const phone = user.challenges?.phone;
  const aadhaar = user.verification.proofs?.aadhaar;
  const capabilities = deriveCapabilities(user);
  return {
    checks: verifiedChecks(user),
    email: user.email,
    phone: user.phone,
    phoneChallenge: phone ? { expiresAt: phone.expiresAt, error: phone.error ?? null } : null,
    emailCodePending: Boolean(user.challenges?.email && Date.parse(user.challenges.email.expiresAt) > Date.now()),
    aadhaar: aadhaar ? { name: aadhaar.name, dob: aadhaar.dob, gender: aadhaar.gender, last4: aadhaar.last4, at: aadhaar.at } : null,
    details: { dob: user.about?.dob ?? null, gender: user.about?.gender ?? null },
    ready: {
      email: config.verification.email !== null || devCodesAllowed(),
      whatsapp: config.verification.whatsapp !== null,
      aadhaar: aadhaarReady(),
    },
    review: user.reviewRequest ?? null,
    business: 'legalName' in business ? { ...business, status: user.verification.businessRegistration } : null,
    access: {
      canBuy: capabilities.canBuy,
      canSell: capabilities.canSell,
      byOperator: Boolean(user.tradeOverride && (user.tradeOverride.buy !== 'auto' || user.tradeOverride.sell !== 'auto')),
    },
  };
}

/* ── Manual review ─────────────────────────────────────────────────────── */

const REVIEW_STEPS: readonly ReviewStep[] = ['email', 'whatsapp', 'aadhaar'];
const REVIEW_NOTE_MIN = 10;
const REVIEW_NOTE_MAX = 500;
/** Said wherever a check cannot be finished, so nobody is left without a next step. */
export const ASK_FOR_REVIEW = 'You can ask for a manual review at the bottom of the Verification page.';

/**
 * The person cannot finish a check and asks an operator to look.
 *
 * This records the request and nothing else: no check is marked passed, and
 * the account's ticks stay as they are. An operator who is satisfied grants
 * buying or selling in the console (`tradeOverride`, with a reason), which is
 * what clears the request. Asking again replaces the note rather than queueing
 * a second request.
 */
export async function requestReview(repository: Repository, user: User, stuckOn: unknown, note: unknown): Promise<void> {
  if (fullyVerified(user)) {
    throw new VerificationError(409, 'already_verified', 'You are fully verified, so there is nothing to review.');
  }
  if (!REVIEW_STEPS.includes(stuckOn as ReviewStep)) {
    throw new VerificationError(400, 'invalid_step', 'Choose the step you are stuck on.');
  }
  const text = typeof note === 'string' ? note.trim().replace(/\s+/g, ' ') : '';
  if (text.length < REVIEW_NOTE_MIN) {
    throw new VerificationError(400, 'note_required', 'Say in a line what is stopping you, so an operator knows what to check.');
  }
  user.reviewRequest = { stuckOn: stuckOn as ReviewStep, note: clip(text, REVIEW_NOTE_MAX), at: now() };
  user.updatedAt = now();
  await repository.updateUser(user);
}

/**
 * A shop run by a registered business sends its registration to be checked.
 *
 * Only on top of the person's own checks: the green tick says all of them. An
 * operator looks the number up in its public register and decides. Sending new
 * details puts them back in the queue, and a tick given for the old ones goes.
 */
export async function requestBusiness(repository: Repository, user: User, body: Record<string, unknown>): Promise<void> {
  if (!fullyVerified(user)) {
    throw new VerificationError(409, 'verify_first', 'Verify your email, WhatsApp number and Aadhaar first.');
  }
  const words = (value: unknown, max: number) => (typeof value === 'string' ? clip(value.trim().replace(/\s+/g, ' '), max) : '');
  const legalName = words(body.legalName, 120);
  const address = words(body.address, 300);
  if (legalName.length < 3) throw new VerificationError(400, 'name_required', 'Enter the business name as it is registered.');
  if (typeof body.idKind !== 'string' || !Object.hasOwn(BUSINESS_IDS, body.idKind)) {
    throw new VerificationError(400, 'invalid_id_kind', 'Choose which registration number you have.');
  }
  const idKind = body.idKind as BusinessIdKind;
  const idNumber = cleanBusinessId(idKind, typeof body.idNumber === 'string' ? body.idNumber : '');
  if (!idNumber) {
    throw new VerificationError(400, 'invalid_id', `That does not look like a ${BUSINESS_IDS[idKind].label}. It should look like ${BUSINESS_IDS[idKind].example}.`);
  }
  if (address.length < 10) throw new VerificationError(400, 'address_required', 'Enter the registered address of the business.');
  user.verification = {
    ...user.verification,
    businessRegistration: 'pending',
    business: { legalName, idKind, idNumber, address, askedAt: now(), decidedAt: null, decidedBy: null, note: null },
  };
  user.updatedAt = now();
  await repository.updateUser(user);
}

/** Takes the registration off the account, and with it the green tick. */
export async function withdrawBusiness(repository: Repository, user: User): Promise<void> {
  if (!user.verification.business) return;
  user.verification = { ...user.verification, businessRegistration: 'unverified', business: null };
  user.updatedAt = now();
  await repository.updateUser(user);
}

/** Takes back a request that is no longer needed, for example once the check went through. */
export async function withdrawReview(repository: Repository, user: User): Promise<void> {
  if (!user.reviewRequest) return;
  user.reviewRequest = null;
  user.updatedAt = now();
  await repository.updateUser(user);
}

/**
 * Showing the code on screen instead of emailing it - only for a throwaway
 * local run on the in-memory store, where there is nobody to protect and no
 * email service to send through. Never with a real database.
 */
function devCodesAllowed(): boolean {
  return config.cosmos === null && config.verification.email === null && config.sessionSecretSource === 'development';
}

/* ── Email ─────────────────────────────────────────────────────────────── */

/** Sends a fresh six-digit code to the account's email. Returns the code only where dev codes are allowed. */
export async function startEmail(repository: Repository, user: User): Promise<{ sentTo: string; devCode?: string }> {
  if (verifiedChecks(user).email) throw new VerificationError(409, 'already_verified', 'Your email is already verified.');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  user.challenges = {
    ...user.challenges,
    email: { hash: hashCode(user.id, code), address: user.email, expiresAt: minutesFromNow(EMAIL_CODE_MINUTES), sentAt: now(), attempts: 0 },
  };
  user.verification = { ...user.verification, email: 'pending' };

  if (devCodesAllowed()) {
    user.updatedAt = now();
    await repository.updateUser(user);
    return { sentTo: user.email, devCode: code };
  }

  try {
    await sendEmail(repository, {
      to: user.email,
      subject: `${code} is your Figmark code`,
      text: `Your Figmark verification code is ${code}. It expires in ${EMAIL_CODE_MINUTES} minutes. If you did not sign up, ignore this email.`,
      html: `<p>Your Figmark verification code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>` +
        `<p>It expires in ${EMAIL_CODE_MINUTES} minutes. If you did not sign up for Figmark, ignore this email.</p>`,
    });
  } catch (err) {
    if (err instanceof EmailUnavailableError) {
      throw new VerificationError(503, 'email_unavailable', 'Email codes are not going out right now. Try again later, or tomorrow.');
    }
    throw err;
  }
  user.updatedAt = now();
  await repository.updateUser(user);
  return { sentTo: user.email };
}

export async function confirmEmail(repository: Repository, user: User, code: string): Promise<void> {
  const challenge = user.challenges?.email;
  if (!challenge || Date.parse(challenge.expiresAt) < Date.now() || challenge.address !== user.email) {
    throw new VerificationError(410, 'code_expired', 'That code has expired. Send a new one.');
  }
  if (challenge.attempts >= EMAIL_CODE_ATTEMPTS) {
    throw new VerificationError(429, 'too_many_attempts', 'Too many wrong codes. Send a new one.');
  }
  if (!/^\d{6}$/.test(code.trim()) || !sameHash(challenge.hash, hashCode(user.id, code))) {
    challenge.attempts += 1;
    await repository.updateUser(user);
    throw new VerificationError(400, 'wrong_code', 'That code is not right. Check the email and try again.');
  }
  user.challenges = { ...user.challenges, email: null };
  user.verification = {
    ...user.verification,
    email: 'verified',
    proofs: { ...user.verification.proofs, email: { address: user.email, at: now() } },
  };
  user.updatedAt = now();
  await repository.updateUser(user);
}

/* ── Changing the email ────────────────────────────────────────────────── */

const EMAIL_CHANGE_ATTEMPTS = 5;

/**
 * Sends a code to the address the account wants to move to. Nothing changes
 * until the code comes back: whoever asks has to hold the new inbox.
 */
export async function startEmailChange(repository: Repository, user: User, address: string): Promise<{ sentTo: string; devCode?: string }> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  user.challenges = {
    ...user.challenges,
    emailChange: { hash: hashCode(user.id, code), address, expiresAt: minutesFromNow(EMAIL_CODE_MINUTES), attempts: 0 },
  };
  if (!devCodesAllowed()) {
    try {
      await sendEmail(repository, {
        to: address,
        subject: `${code} is your Figmark code`,
        text: `Enter ${code} in Figmark to make this your account's email. It expires in ${EMAIL_CODE_MINUTES} minutes. If you did not ask for this, ignore this email.`,
        html: `<p>Enter this code in Figmark to make this your account's email:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>` +
          `<p>It expires in ${EMAIL_CODE_MINUTES} minutes. If you did not ask for this, ignore this email.</p>`,
      });
    } catch (err) {
      if (err instanceof EmailUnavailableError) {
        throw new VerificationError(503, 'email_unavailable', 'Email codes are not going out right now. Try again later.');
      }
      throw err;
    }
  }
  user.updatedAt = now();
  await repository.updateUser(user);
  return devCodesAllowed() ? { sentTo: address, devCode: code } : { sentTo: address };
}

/**
 * Moves the account to the address the code was sent to, verified, and tells
 * the old address it happened - so an account taken over this way does not
 * change hands in silence.
 */
export async function confirmEmailChange(repository: Repository, user: User, code: string): Promise<void> {
  const challenge = user.challenges?.emailChange;
  if (!challenge || Date.parse(challenge.expiresAt) < Date.now()) {
    throw new VerificationError(410, 'code_expired', 'That code has expired, or none was sent. Start again.');
  }
  if (challenge.attempts >= EMAIL_CHANGE_ATTEMPTS) {
    throw new VerificationError(429, 'too_many_attempts', 'Too many wrong codes. Start again.');
  }
  if (!/^\d{6}$/.test(code.trim()) || !sameHash(challenge.hash, hashCode(user.id, code))) {
    challenge.attempts += 1;
    await repository.updateUser(user);
    throw new VerificationError(400, 'wrong_code', 'That code is not right. Check the email and try again.');
  }
  const previous = user.email;
  user.challenges = { ...user.challenges, emailChange: null, email: null, reset: null };
  if (!(await repository.changeEmail(user, challenge.address))) {
    throw new VerificationError(409, 'email_taken', 'That email is already on another Figmark account.');
  }
  user.verification = {
    ...user.verification,
    email: 'verified',
    proofs: { ...user.verification.proofs, email: { address: challenge.address, at: now() } },
  };
  user.updatedAt = now();
  await repository.updateUser(user);
  if (!devCodesAllowed() && previous && previous !== challenge.address) {
    // Written down and tried until it goes: this is how the real owner finds out.
    await runLater(repository, 'email', {
      to: previous,
      subject: 'Your Figmark email was changed',
      text: `The email on your Figmark account was changed to ${challenge.address}. If this was not you, reply to this email or contact Figmark support now.`,
      html: `<p>The email on your Figmark account was changed to <b>${challenge.address.replace(/[<>&"]/g, '')}</b>.</p>` +
        '<p>If this was not you, reply to this email or contact Figmark support now.</p>',
    } satisfies EmailMessage).catch((err: unknown) => logError('The notice of a changed email was not written down', err));
  }
}

/* ── Password reset ────────────────────────────────────────────────────── */

const RESET_CODE_MINUTES = 15;
const RESET_CODE_ATTEMPTS = 5;

/**
 * Emails a code that lets the account set a new password.
 *
 * Only to an address the account has proved it holds: a code sent to an
 * unconfirmed address - a typo, somebody else's inbox - would hand that
 * person the account. The caller answers the same either way, so nobody can
 * use this to learn which addresses have accounts.
 */
export async function startPasswordReset(repository: Repository, user: User): Promise<{ sent: boolean; devCode?: string }> {
  if (!verifiedChecks(user).email || user.suspended) return { sent: false };
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  user.challenges = {
    ...user.challenges,
    reset: { hash: hashCode(user.id, code), address: user.email, expiresAt: minutesFromNow(RESET_CODE_MINUTES), attempts: 0 },
  };

  if (!devCodesAllowed()) {
    try {
      await sendEmail(repository, {
        to: user.email,
        subject: `${code} is your Figmark password reset code`,
        text: `Someone asked to reset the password for your Figmark account. The code is ${code}. It expires in ${RESET_CODE_MINUTES} minutes. ` +
          'If it was not you, ignore this email: your password stays as it is.',
        html: `<p>Someone asked to reset the password for your Figmark account. The code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>` +
          `<p>It expires in ${RESET_CODE_MINUTES} minutes. If it was not you, ignore this email: your password stays as it is.</p>`,
      });
    } catch (err) {
      if (err instanceof EmailUnavailableError) {
        throw new VerificationError(503, 'email_unavailable', 'Reset codes are not going out right now. Try again later.');
      }
      throw err;
    }
  }
  user.updatedAt = now();
  await repository.updateUser(user);
  return devCodesAllowed() ? { sent: true, devCode: code } : { sent: true };
}

/**
 * Whether a reset code is right, counting the attempt when it is not. Does not
 * spend it - `spendPasswordResetCode` does, once the rest of the form is good
 * too - and says only yes or no: "expired" and "too many tries" are things only
 * an account can be, and this form is not to say which addresses have one.
 */
export async function passwordResetCodeIsRight(repository: Repository, user: User, code: string): Promise<boolean> {
  const challenge = user.challenges?.reset;
  if (!challenge || Date.parse(challenge.expiresAt) < Date.now() || challenge.address !== user.email) return false;
  if (challenge.attempts >= RESET_CODE_ATTEMPTS) return false;
  if (/^\d{6}$/.test(code.trim()) && sameHash(challenge.hash, hashCode(user.id, code))) return true;
  challenge.attempts += 1;
  await repository.updateUser(user);
  return false;
}

/** Ends the reset code, so it opens nothing twice. The caller saves the account. */
export function spendPasswordResetCode(user: User): void {
  user.challenges = { ...user.challenges, reset: null };
}

/* ── Phone, over WhatsApp ──────────────────────────────────────────────── */

/**
 * The words the person sends: the code, then their account id without its
 * `usr_`, which is how the webhook finds the account without a search.
 */
const phoneMessage = (userId: string, code: string) =>
  `Verify my number for my Figmark account: ${code}-${userId.replace(/^usr_/, '')}`;

const PHONE_MESSAGE_PATTERN = /figmark[^:]*:\s*([A-Z0-9]{6})-([A-Za-z0-9_-]+)/i;

export async function startPhone(repository: Repository, user: User): Promise<{ link: string; message: string; businessNumber: string; expiresAt: string }> {
  const whatsapp = config.verification.whatsapp;
  if (!whatsapp) {
    throw new VerificationError(503, 'whatsapp_unconfigured', `WhatsApp verification is not set up on this server yet. ${ASK_FOR_REVIEW}`);
  }
  if (verifiedChecks(user).phone) throw new VerificationError(409, 'already_verified', 'Your WhatsApp number is already verified.');
  let code = '';
  for (let i = 0; i < 6; i += 1) code += PHONE_CODE_ALPHABET[randomInt(0, PHONE_CODE_ALPHABET.length)];
  const expiresAt = minutesFromNow(PHONE_CODE_MINUTES);
  user.challenges = { ...user.challenges, phone: { hash: hashCode(user.id, code), expiresAt, error: null } };
  user.verification = { ...user.verification, phone: 'pending' };
  user.updatedAt = now();
  await repository.updateUser(user);

  const message = phoneMessage(user.id, code);
  return {
    link: `https://wa.me/${whatsapp.businessNumber}?text=${encodeURIComponent(message)}`,
    message,
    businessNumber: `+${whatsapp.businessNumber}`,
    expiresAt,
  };
}

/**
 * Corrects the account's number before it is verified.
 *
 * Only before: once a number is verified it is what the Aadhaar was matched
 * against, so changing it would leave a verification standing for a number
 * nobody checked. Changing it resets both.
 */
export async function changePhone(repository: Repository, user: User, raw: string): Promise<void> {
  const phone = normalizeIndianMobile(raw);
  if (!phone) throw new VerificationError(400, 'invalid_phone', 'Enter a 10-digit Indian mobile number.');
  if (phone === user.phone) return;
  if (!(await repository.changePhone(user, phone))) {
    throw new VerificationError(409, 'phone_taken', 'That number is already on another Figmark account.');
  }
  user.challenges = { ...user.challenges, phone: null };
  user.verification = {
    ...user.verification,
    phone: 'unverified',
    governmentId: user.verification.proofs?.aadhaar ? 'unverified' : user.verification.governmentId,
    proofs: { ...user.verification.proofs, phone: null, aadhaar: null },
  };
  user.updatedAt = now();
  await repository.updateUser(user);
}

/** Meta signs each webhook body with the app secret; anything else is not from WhatsApp. */
export function whatsappSignatureValid(rawBody: string, header: string | null): boolean {
  const whatsapp = config.verification.whatsapp;
  if (!whatsapp || !header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', whatsapp.appSecret).update(rawBody, 'utf8').digest('hex');
  const given = header.slice(7).trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(given) && sameHash(expected, given);
}

interface InboundMessage {
  from: string;
  text: string;
}

/** The text messages in a WhatsApp Cloud API webhook body. */
export function inboundMessages(body: unknown): InboundMessage[] {
  const found: InboundMessage[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return found;
  for (const entry of entries) {
    for (const change of (entry as { changes?: unknown[] })?.changes ?? []) {
      const messages = (change as { value?: { messages?: unknown[] } })?.value?.messages ?? [];
      for (const message of messages) {
        const m = message as { from?: unknown; type?: unknown; text?: { body?: unknown } };
        if (m.type === 'text' && typeof m.from === 'string' && typeof m.text?.body === 'string') {
          found.push({ from: m.from, text: m.text.body });
        }
      }
    }
  }
  return found;
}

/**
 * One message someone sent Figmark on WhatsApp.
 *
 * WhatsApp has already proved the sender holds that number, so a message
 * carrying a live code for an account verifies the number it came from. That
 * number becomes the account's, whatever was typed before, unless another
 * account has verified it. What went wrong is said on the screen they are waiting on;
 * nothing is sent back in the chat, because WhatsApp charges for replies.
 */
export async function handleWhatsAppMessage(repository: Repository, message: InboundMessage): Promise<'verified' | 'ignored' | 'refused'> {
  const sender = normalizeIndianMobile(message.from);
  const match = PHONE_MESSAGE_PATTERN.exec(message.text);
  if (!match) return 'ignored';
  const user = await repository.getUserById(`usr_${match[2] ?? ''}`);
  const challenge = user?.challenges?.phone;
  if (!user || !challenge) return 'refused';

  const refuse = async (why: string) => {
    challenge.error = why;
    user.updatedAt = now();
    await repository.updateUser(user);
    return 'refused' as const;
  };

  if (!sameHash(challenge.hash, hashCode(user.id, match[1] ?? ''))) {
    return refuse('that message is an old one. Open WhatsApp from this page and send the new message.');
  }
  if (Date.parse(challenge.expiresAt) < Date.now()) return refuse('that message has expired. Get a new one below.');
  if (!sender) return refuse('only Indian mobile numbers (+91) can be verified, because Aadhaar carries an Indian mobile.');
  // Older accounts kept the number as typed (spaces, no +91), so compare canonical forms.
  if (sender !== normalizeIndianMobile(user.phone)) {
    // Typed in on another account but never proved there: it belongs to whoever just proved it.
    const holder = await repository.getUserByIdentifier(sender);
    if (holder && holder.id !== user.id && !verifiedChecks(holder).phone) await repository.dropPhone(holder);
    try {
      await changePhone(repository, user, sender);
    } catch (err) {
      if (!(err instanceof VerificationError)) throw err;
      return refuse(`${maskMobile(sender)} is already on another Figmark account. Sign in to that account, or send the message from another number.`);
    }
  }

  user.challenges = { ...user.challenges, phone: null };
  user.verification = {
    ...user.verification,
    phone: 'verified',
    proofs: { ...user.verification.proofs, phone: { number: sender, via: 'whatsapp', at: now() } },
  };
  user.updatedAt = now();
  await repository.updateUser(user);
  return 'verified';
}

/* ── Aadhaar Secure QR ─────────────────────────────────────────────────── */

const AADHAAR_GENDERS: Record<string, Gender> = { M: 'male', F: 'female', T: 'transgender' };

/** The name, date of birth and gender on the account become the Aadhaar's, over anything typed before. */
function fillFromAadhaar(user: User, qr: { name: string; dob: string; gender: string }): void {
  const name = clip(qr.name.trim(), 80);
  if (name) setName(user, name);
  // Older cards carry only a year, which is no date to keep.
  const day = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(qr.dob.trim());
  user.about = {
    ...(user.about ?? { hereTo: [], interests: [], pincode: null, at: now() }),
    dob: day ? `${day[3]}-${day[2]}-${day[1]}` : null,
    gender: AADHAAR_GENDERS[qr.gender.trim().toUpperCase()] ?? null,
  };
}

/** Whether there is any UIDAI key to check a QR against. */
function aadhaarReady(): boolean {
  return uidaiKeys(config.verification.aadhaarCertificate).length > 0;
}

export async function verifyAadhaar(repository: Repository, user: User, qrText: string, consent: boolean): Promise<void> {
  if (!consent) {
    throw new VerificationError(400, 'consent_required', 'Tick the consent box to let Figmark read your Aadhaar QR.');
  }
  const keys = uidaiKeys(config.verification.aadhaarCertificate);
  if (keys.length === 0) {
    throw new VerificationError(503, 'aadhaar_unconfigured', `Aadhaar verification is not set up on this server yet. ${ASK_FOR_REVIEW}`);
  }
  const checks = verifiedChecks(user);
  if (checks.aadhaar) throw new VerificationError(409, 'already_verified', 'Your Aadhaar is already verified.');
  const mobile = normalizeIndianMobile(user.phone);
  if (!checks.phone || !mobile) {
    throw new VerificationError(409, 'phone_first', 'Verify your WhatsApp number first: your Aadhaar is matched against it.');
  }

  try {
    const qr = parseSecureQr(qrText);
    if (!signedByAny(qr, keys)) {
      throw new AadhaarError('aadhaar_signature', 'This QR is not signed by UIDAI, or it has been altered. Scan the QR on your original Aadhaar.');
    }
    // Legacy QRs carry a hash of the whole linked number; 2022+ QRs carry only
    // its last four digits, so those are what can be matched.
    if (!qr.hasMobile || (qr.versioned ? !qr.mobileLast4 : !qr.mobileHash)) {
      throw new AadhaarError(
        'aadhaar_no_mobile',
        'No mobile number is linked to this Aadhaar, so it cannot be matched to your WhatsApp number. ' +
          'Link your mobile at an Aadhaar centre, download a fresh e-Aadhaar, and try again. ' +
          'If you cannot, ask for a manual review at the bottom of this page.',
      );
    }
    const mobileMatches = qr.versioned
      ? mobile.endsWith(qr.mobileLast4 ?? '-')
      : aadhaarMobileHash(mobileDigits(mobile), qr.last4) === qr.mobileHash;
    if (!mobileMatches) {
      const hint = qr.mobileLast4 ? ` Your Aadhaar is linked to a number ending ${qr.mobileLast4};` : '';
      throw new AadhaarError(
        'aadhaar_mobile_mismatch',
        `The mobile linked to this Aadhaar is not your verified WhatsApp number (${maskMobile(user.phone)}).${hint} ` +
          'They must be the same number. Change your number in Verification to your Aadhaar-linked mobile, verify it on WhatsApp, then scan again.',
      );
    }

    user.verification = {
      ...user.verification,
      governmentId: 'verified',
      proofs: {
        ...user.verification.proofs,
        aadhaar: {
          name: clip(qr.name, 120), dob: qr.dob.slice(0, 20), gender: qr.gender.slice(0, 10), last4: qr.last4,
          mobile, mobileMatch: qr.versioned ? 'last4' : 'hash', qrVersion: qr.version, via: 'secure_qr', at: now(),
        },
      },
    };
    fillFromAadhaar(user, qr);
    // All three passed on their own: a review asked for earlier has nothing left to decide.
    if (fullyVerified(user)) user.reviewRequest = null;
    user.updatedAt = now();
    await repository.updateUser(user);
  } catch (err) {
    if (err instanceof AadhaarError) {
      throw new VerificationError(err.code === 'aadhaar_unconfigured' ? 503 : 400, err.code, err.message);
    }
    throw err;
  }
}
