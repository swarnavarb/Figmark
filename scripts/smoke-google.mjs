/**
 * Continue with Google: the token check, who it signs in, who it refuses, and
 * the account it makes.
 *
 * Runs against the compiled API (`npm run build:api` first). Google's keys
 * cannot sign test tokens, so a key made here stands in for them and `fetch`
 * answers for Google's key address.
 */
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { fixtures, useFixtures } from './fixtures.mjs';

const CLIENT = '123-test.apps.googleusercontent.com';
process.env.FIGMARK_RATE_LIMITS = 'off';
process.env.GOOGLE_CLIENT_ID = CLIENT;

const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
let keyReads = 0;
let googleDown = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith('https://www.googleapis.com/oauth2/v3/certs')) return realFetch(url, options);
  if (googleDown) throw new Error('unreachable');
  keyReads += 1;
  return new Response(JSON.stringify({ keys: [{ ...google.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }),
    { headers: { 'cache-control': 'public, max-age=3600' } });
};

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { googleAuthRoute, signupRoute, loginRoute, meRoute, resetStartRoute, resetConfirmRoute } = await import(new URL('auth-routes.js', fns));
const { verifyStatusRoute, verifyPhoneNumberRoute } = await import(new URL('verify-routes.js', fns));
const { saveAboutRoute } = await import(new URL('profile-routes.js', fns));
const { healthRoute } = await import(new URL('health.js', fns));
await useFixtures();
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const repository = await getRepository();

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
const call = (route, body, token, method = 'POST') => route({
  method,
  headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}),
  query: new URLSearchParams(),
  params: {},
  json: async () => body,
  text: async () => JSON.stringify(body ?? {}),
}, ctx);

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
let nextSub = 1000;
const person = (email, extra = {}) => ({ sub: String(nextSub += 1), email, email_verified: true, name: 'Priya Nair', ...extra });
const token = (claims, { key = google.privateKey, header = {} } = {}) => {
  const now = Math.floor(Date.now() / 1000);
  const text = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...header })}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, iat: now, exp: now + 3600, ...claims })}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), key).toString('base64url')}`;
};

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};
const refuses = async (credential, status, code) => {
  const response = await call(googleAuthRoute, { credential, create: true, acceptTerms: true });
  assert.equal(response.status, status, JSON.stringify(response.jsonBody));
  assert.equal(response.jsonBody.error, code);
};
const passwordAccount = async (email, phone) => {
  const made = await call(signupRoute, { displayName: 'Dev Rao', email, phone, password: 'a long enough secret 91', acceptTerms: true });
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return repository.getUserById(made.jsonBody.user.id);
};

console.log('the token');

await check('the page is told the client ID, which is public', async () => {
  assert.equal((await call(healthRoute, undefined, undefined, 'GET')).jsonBody.auth.googleClientId, CLIENT);
});
await check('a token Google did not sign is refused', async () => {
  await refuses(token(person('forged@gmail.com'), { key: stranger.privateKey }), 401, 'google_invalid');
});
await check('a token changed after signing is refused', async () => {
  const [head, , signature] = token(person('a@gmail.com')).split('.');
  const now = Math.floor(Date.now() / 1000);
  await refuses(`${head}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, exp: now + 3600, ...person('victim@gmail.com') })}.${signature}`, 401, 'google_invalid');
});
await check('the token does not get to choose its own algorithm', async () => {
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT, exp: Date.now(), ...person('alg@gmail.com') };
  await refuses(`${b64({ alg: 'none', kid: 'k1' })}.${b64(claims)}.`, 401, 'google_invalid');
  const text = `${b64({ alg: 'HS256', kid: 'k1' })}.${b64(claims)}`;
  const mac = createHmac('sha256', google.publicKey.export({ type: 'spki', format: 'pem' })).update(text).digest('base64url');
  await refuses(`${text}.${mac}`, 401, 'google_invalid');
});
await check('a token made for another site, or by another issuer, is refused', async () => {
  await refuses(token({ ...person('b@gmail.com'), aud: 'someone-else.apps.googleusercontent.com' }), 401, 'google_invalid');
  await refuses(token({ ...person('b@gmail.com'), iss: 'https://evil.example' }), 401, 'google_invalid');
});
await check('an expired token is refused, and says so', async () => {
  await refuses(token({ ...person('c@gmail.com'), exp: Math.floor(Date.now() / 1000) - 300 }), 401, 'google_expired');
});
await check('an email Google has not confirmed is refused', async () => {
  await refuses(token(person('d@gmail.com', { email_verified: false })), 403, 'google_email_unverified');
});
await check('rubbish is refused, not crashed on', async () => {
  for (const junk of [undefined, '', 'a.b.c', 'x'.repeat(9000), { a: 1 }]) await refuses(junk, 401, 'google_invalid');
});
await check("Google's keys are read once and kept", () => assert.equal(keyReads, 1));

console.log('\na new person');

const priya = person('priya@gmail.com');
let made;
await check('the first call makes nothing: it says who, and waits for the Terms', async () => {
  const asked = await call(googleAuthRoute, { credential: token(priya) });
  assert.equal(asked.status, 200);
  assert.deepEqual(asked.jsonBody, { status: 'new', name: 'Priya Nair', email: 'priya@gmail.com' });
  assert.equal(await repository.getUserByIdentifier('priya@gmail.com'), null);
  const refused = await call(googleAuthRoute, { credential: token(priya), create: true });
  assert.equal(refused.status, 400);
});
await check('agreeing makes the account, signed in, with the email already proved', async () => {
  const response = await call(googleAuthRoute, { credential: token(priya), create: true, acceptTerms: true, displayName: 'Priya N' });
  assert.equal(response.status, 201, JSON.stringify(response.jsonBody));
  made = response.jsonBody;
  assert.equal(made.status, 'created');
  assert.equal(made.user.displayName, 'Priya N');
  assert.equal(made.user.hasPassword, false);
  assert.equal(made.user.phone, null);
  assert.ok(made.user.username);
  const status = (await call(verifyStatusRoute, undefined, made.token, 'GET')).jsonBody;
  assert.deepEqual((status.status ?? status).checks, { email: true, phone: false, aadhaar: false });
  assert.equal(made.user.capabilities.canBuy, false, 'the WhatsApp step still stands before buying');
});
await check("Google's id for them never leaves the server", async () => {
  const mine = await call(meRoute, undefined, made.token, 'GET');
  assert.ok(!JSON.stringify([made, mine.jsonBody]).includes(priya.sub));
});
await check('coming back signs in to the same account, even after their Google email changes', async () => {
  for (const claims of [priya, { ...priya, email: 'priya.new@gmail.com' }]) {
    const back = await call(googleAuthRoute, { credential: token(claims) });
    assert.equal(back.jsonBody.status, 'signed_in');
    assert.equal(back.jsonBody.user.id, made.user.id);
  }
});
await check('the WhatsApp number can be added afterwards', async () => {
  const response = await call(verifyPhoneNumberRoute, { phone: '98111 22334' }, made.token);
  assert.equal(response.status, 200, JSON.stringify(response.jsonBody));
  assert.equal((await repository.getUserById(made.user.id)).phone, '+919811122334');
});
await check('the welcome questions are kept, and tidied', async () => {
  const saved = await call(saveAboutRoute, { hereTo: ['sell', 'rob'], interests: ['Sneakers', 'Sneakers', 7], pincode: '411001' }, made.token);
  assert.equal(saved.status, 200);
  const { at, ...about } = saved.jsonBody.about;
  assert.ok(at);
  assert.deepEqual(about, { hereTo: ['sell'], interests: ['Sneakers'], pincode: '411001', dob: null, gender: null });
  assert.equal((await call(saveAboutRoute, { pincode: '12' }, made.token)).status, 400);
  const born = await call(saveAboutRoute, { dob: '1994-02-28', gender: 'female' }, made.token);
  assert.equal(born.jsonBody.about.dob, '1994-02-28');
  assert.equal(born.jsonBody.about.gender, 'female');
  assert.equal(born.jsonBody.about.pincode, '411001', 'what was left out is kept');
  for (const dob of ['1994-02-30', '2999-01-01', '28-02-1994']) {
    assert.equal((await call(saveAboutRoute, { dob }, made.token)).status, 400);
  }
});
await check('no password opens it, and one can be set with an emailed code', async () => {
  for (const password of ['', 'anything at all 9']) {
    assert.equal((await call(loginRoute, { identifier: 'priya@gmail.com', password })).status, 401);
  }
  const { devCode } = (await call(resetStartRoute, { identifier: 'priya@gmail.com' })).jsonBody;
  const set = await call(resetConfirmRoute, { identifier: 'priya@gmail.com', code: devCode, password: 'quiet harbour 47 lamps' });
  assert.equal(set.status, 200, JSON.stringify(set.jsonBody));
  assert.equal(set.jsonBody.user.hasPassword, true);
  assert.equal((await call(googleAuthRoute, { credential: token(priya) })).jsonBody.user.id, made.user.id, 'Google still works');
});
await check('an address Google does not run is not taken as proved', async () => {
  const outside = person('meera@studio.example');
  const response = await call(googleAuthRoute, { credential: token(outside), create: true, acceptTerms: true });
  assert.equal(response.status, 201);
  assert.equal(response.jsonBody.user.verification.email, 'pending');
  assert.equal(response.jsonBody.emailCode.sent, true);
});

console.log('\nsomebody who already has an account');

await check('a confirmed email opens it, and it keeps its password', async () => {
  const user = await passwordAccount('dev.rao@gmail.com', '9811100001');
  user.verification = { ...user.verification, email: 'verified', proofs: { email: { address: user.email, at: new Date().toISOString() } } };
  await repository.updateUser(user);
  const response = await call(googleAuthRoute, { credential: token(person('dev.rao@gmail.com')) });
  assert.equal(response.jsonBody.status, 'signed_in');
  assert.equal(response.jsonBody.user.id, user.id);
  assert.equal(response.jsonBody.user.hasPassword, true);
  // A second Google account carrying the same address is somebody else.
  await refuses(token(person('dev.rao@gmail.com')), 409, 'google_other_account');
});
await check('one waiting under an email nobody confirmed is not opened: it could be a trap', async () => {
  await passwordAccount('target@gmail.com', '9811100002');
  await refuses(token(person('target@gmail.com')), 409, 'google_password_first');
});
await check('a suspended account stays shut', async () => {
  const user = await repository.getUserByIdentifier('dev.rao@gmail.com');
  user.suspended = true;
  await repository.updateUser(user);
  const response = await call(googleAuthRoute, { credential: token({ ...person('x@gmail.com'), sub: user.googleSub }) });
  assert.equal(response.status, 403);
  user.suspended = false;
  await repository.updateUser(user);
});
await check('two-factor is still asked for', async () => {
  const user = await repository.getUserByIdentifier('dev.rao@gmail.com');
  user.mfa = { secret: 'JBSWY3DPEHPK3PXP', enabledAt: new Date().toISOString(), lastStep: null, recovery: [], pending: null };
  await repository.updateUser(user);
  const credential = token({ ...person('dev.rao@gmail.com'), sub: user.googleSub });
  const first = await call(googleAuthRoute, { credential });
  assert.equal(first.status, 401);
  assert.equal(first.jsonBody.error, 'mfa_required');
  const wrong = await call(googleAuthRoute, { credential, otp: '000000' });
  assert.equal(wrong.jsonBody.error, 'mfa_invalid');
});
await check('the demo account is untouched by all this', async () => {
  const response = await call(loginRoute, { identifier: fixtures.DEMO_EMAIL, password: fixtures.DEMO_PASSWORD });
  assert.equal(response.status, 200);
});

console.log(`\n${passed} checks passed`);
