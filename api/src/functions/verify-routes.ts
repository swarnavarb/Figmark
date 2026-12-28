import { renameEverywhere } from '../public-name.js';
import { fullNameOf } from '../../../shared/names.js';
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import type { User } from '../../../shared/models.js';
import { getAuthService } from '../auth/index.js';
import { config } from '../config.js';
import { getRepository } from '../data/index.js';
import { tooFast } from '../rate-limit.js';
import {
  VerificationError, changePhone, confirmEmail, confirmEmailChange, handleWhatsAppMessage, inboundMessages, startEmail,
  requestBusiness, requestReview, startEmailChange, startPhone, statusOf, verifyAadhaar, whatsappSignatureValid, withdrawBusiness, withdrawReview,
} from '../verification/index.js';
import { MockAuthProvider } from '../auth/mock-provider.js';
import { aadhaarTestAllowed, testAadhaarQr } from '../verification/aadhaar-test.js';
import { forgetIndex } from '../shop-identity.js';
import { error, handler, json } from './http.js';
import { logError } from '../log.js';

/**
 * Verification: email by code, phone over WhatsApp, Aadhaar by its signed QR.
 * The logic is in api/src/verification; this is the HTTP around it.
 */

/** The signed-in account's full row - verification reads and writes fields the session does not carry. */
async function signedInRow(request: HttpRequest): Promise<User> {
  const auth = await getAuthService();
  const principal = await auth.requireAuth(request);
  const repository = await getRepository();
  const user = await repository.getUserById(principal.id);
  if (!user) throw new VerificationError(404, 'not_found', 'Your account could not be found.');
  return user;
}

/** Wraps a route so a VerificationError becomes its own status and message. */
function verifying(fn: (request: HttpRequest) => Promise<HttpResponseInit>) {
  return handler(async (request: HttpRequest, _context: InvocationContext) => {
    try {
      return await fn(request);
    } catch (err) {
      if (err instanceof VerificationError) return error(err.status, err.code, err.message);
      throw err;
    }
  });
}

async function readJson(request: HttpRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** GET /api/verify/status - where each check stands, and what this server can run. */
async function status(request: HttpRequest) {
  return json(200, statusOf(await signedInRow(request)));
}

/** POST /api/verify/email/send - a fresh code to the account's email. */
async function emailSend(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_email');
  if (slow) return slow;
  const repository = await getRepository();
  const sent = await startEmail(repository, user);
  return json(200, { ...sent, status: statusOf(user) });
}

/** POST /api/verify/email/confirm - { code }. */
async function emailConfirm(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_code');
  if (slow) return slow;
  const body = await readJson(request);
  await confirmEmail(await getRepository(), user, String(body.code ?? ''));
  return json(200, { status: statusOf(user) });
}

/**
 * POST /api/verify/email/change - { email, credential or password }: a code to the new address.
 *
 * Who it is is asked again, so a session left open somewhere cannot move
 * the account to an inbox somebody else holds - and with it every reset code.
 */
async function emailChangeStart(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_email');
  if (slow) return slow;
  const body = await readJson(request);
  const address = String(body.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) {
    throw new VerificationError(400, 'invalid_email', 'Enter a valid email address.');
  }
  if (address === user.email.trim().toLowerCase()) {
    throw new VerificationError(400, 'same_email', 'That is already your email.');
  }
  const auth = await getAuthService();
  if (!(auth instanceof MockAuthProvider)) {
    throw new VerificationError(501, 'not_implemented', 'Your email is managed by the identity provider. Change it there.');
  }
  await auth.confirmOwner(user.id, body);
  const repository = await getRepository();
  const holder = await repository.getUserByIdentifier(address);
  if (holder && holder.id !== user.id) {
    throw new VerificationError(409, 'email_taken', 'That email is already on another Figmark account.');
  }
  const sent = await startEmailChange(repository, user, address);
  return json(200, { ...sent, status: statusOf(user) });
}

/** POST /api/verify/email/change/confirm - { code }: move to the new address. */
async function emailChangeConfirm(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_code');
  if (slow) return slow;
  const body = await readJson(request);
  await confirmEmailChange(await getRepository(), user, String(body.code ?? ''));
  return json(200, { status: statusOf(user) });
}

/** POST /api/verify/phone/start - the WhatsApp message to send, and the link that opens it. */
async function phoneStart(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_phone');
  if (slow) return slow;
  const started = await startPhone(await getRepository(), user);
  return json(200, { ...started, status: statusOf(user) });
}

/** POST /api/verify/phone/number - { phone }: correct the number before verifying it. */
async function phoneNumber(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_phone');
  if (slow) return slow;
  const body = await readJson(request);
  await changePhone(await getRepository(), user, String(body.phone ?? ''));
  return json(200, { status: statusOf(user) });
}

/** POST /api/verify/aadhaar - { qr, consent }: the Secure QR's number, as scanned. */
async function aadhaar(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_aadhaar');
  if (slow) return slow;
  const body = await readJson(request);
  const repository = await getRepository();
  const before = [user.displayName, fullNameOf(user)];
  await verifyAadhaar(repository, user, String(body.qr ?? ''), body.consent === true);
  // Verified either way: an old post still under the name typed before is no reason to say it failed.
  await renameEverywhere(repository, user, before).catch((err: unknown) => logError('Renaming old posts failed', err));
  return json(200, { status: statusOf(user) });
}

/**
 * POST /api/verify/aadhaar/test - { qr, phone, email? }. TEMPORARY test page
 * support (see verification/aadhaar-test.ts): reads and checks a QR, saves nothing.
 */
async function aadhaarTest(request: HttpRequest) {
  if (!aadhaarTestAllowed()) return error(404, 'not_found', 'Not available here.');
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_aadhaar');
  if (slow) return slow;
  const body = await readJson(request);
  return json(200, testAadhaarQr(String(body.qr ?? ''), String(body.phone ?? ''), String(body.email ?? '')));
}

/**
 * POST /api/verify/review - { stuckOn, note }: ask an operator to look, or
 * { withdraw: true } to take the request back. Marks nothing verified.
 */
async function review(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_review');
  if (slow) return slow;
  const body = await readJson(request);
  const repository = await getRepository();
  if (body.withdraw === true) await withdrawReview(repository, user);
  else await requestReview(repository, user, body.stuckOn, body.note);
  return json(200, { status: statusOf(user) });
}

/**
 * POST /api/verify/business - { legalName, idKind, idNumber, address }: send a
 * business registration to be checked, or { withdraw: true } to remove it.
 */
async function business(request: HttpRequest) {
  const user = await signedInRow(request);
  const slow = await tooFast(user.id, 'verify_review');
  if (slow) return slow;
  const body = await readJson(request);
  const repository = await getRepository();
  if (body.withdraw === true) await withdrawBusiness(repository, user);
  else await requestBusiness(repository, user, body);
  forgetIndex();
  return json(200, { status: statusOf(user) });
}

/**
 * GET|POST /api/verify/whatsapp/webhook - WhatsApp Cloud API.
 *
 * GET is Meta's one-time subscription handshake: echo the challenge when the
 * verify token matches. POST is each incoming message, signed with the app
 * secret; an unsigned or wrongly signed body is refused before it is read.
 * Always 200 on a signed body, even when a message does not verify, because
 * Meta retries anything else and the person has already been told why.
 */
async function whatsappWebhook(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const whatsapp = config.verification.whatsapp;
  if (!whatsapp) return error(503, 'whatsapp_unconfigured', 'WhatsApp verification is not configured.');

  if (request.method === 'GET') {
    const mode = request.query.get('hub.mode');
    const token = request.query.get('hub.verify_token');
    const challenge = request.query.get('hub.challenge') ?? '';
    if (mode === 'subscribe' && token === whatsapp.verifyToken) {
      return { status: 200, headers: { 'Content-Type': 'text/plain' }, body: challenge };
    }
    return error(403, 'forbidden', 'Verify token does not match.');
  }

  const raw = await request.text();
  if (!whatsappSignatureValid(raw, request.headers.get('x-hub-signature-256'))) {
    return error(401, 'bad_signature', 'Webhook signature does not match.');
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const results: string[] = [];
  for (const message of inboundMessages(body)) {
    try {
      results.push(await handleWhatsAppMessage(repository, message));
    } catch (err) {
      context.error('WhatsApp verification failed', err);
      results.push('failed');
    }
  }
  return json(200, { ok: true, results });
}

export const verifyStatusRoute = verifying(status);
export const verifyEmailSendRoute = verifying(emailSend);
export const verifyEmailConfirmRoute = verifying(emailConfirm);
export const verifyEmailChangeRoute = verifying(emailChangeStart);
export const verifyEmailChangeConfirmRoute = verifying(emailChangeConfirm);
export const verifyPhoneStartRoute = verifying(phoneStart);
export const verifyPhoneNumberRoute = verifying(phoneNumber);
export const verifyAadhaarRoute = verifying(aadhaar);
export const verifyReviewRoute = verifying(review);
export const verifyBusinessRoute = verifying(business);
export const verifyAadhaarTestRoute = verifying(aadhaarTest);
export const whatsappWebhookRoute = handler(whatsappWebhook);

const anon = { authLevel: 'anonymous' as const };
app.http('verify-status', { ...anon, methods: ['GET'], route: 'verify/status', handler: verifyStatusRoute });
app.http('verify-email-send', { ...anon, methods: ['POST'], route: 'verify/email/send', handler: verifyEmailSendRoute });
app.http('verify-email-confirm', { ...anon, methods: ['POST'], route: 'verify/email/confirm', handler: verifyEmailConfirmRoute });
app.http('verify-email-change', { ...anon, methods: ['POST'], route: 'verify/email/change', handler: verifyEmailChangeRoute });
app.http('verify-email-change-confirm', { ...anon, methods: ['POST'], route: 'verify/email/change/confirm', handler: verifyEmailChangeConfirmRoute });
app.http('verify-phone-start', { ...anon, methods: ['POST'], route: 'verify/phone/start', handler: verifyPhoneStartRoute });
app.http('verify-phone-number', { ...anon, methods: ['POST'], route: 'verify/phone/number', handler: verifyPhoneNumberRoute });
app.http('verify-aadhaar', { ...anon, methods: ['POST'], route: 'verify/aadhaar', handler: verifyAadhaarRoute });
app.http('verify-aadhaar-test', { ...anon, methods: ['POST'], route: 'verify/aadhaar/test', handler: verifyAadhaarTestRoute });
app.http('verify-review', { ...anon, methods: ['POST'], route: 'verify/review', handler: verifyReviewRoute });
app.http('verify-business', { ...anon, methods: ['POST'], route: 'verify/business', handler: verifyBusinessRoute });
app.http('verify-whatsapp-webhook', { ...anon, methods: ['GET', 'POST'], route: 'verify/whatsapp/webhook', handler: whatsappWebhookRoute });
