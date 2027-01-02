/**
 * Requests no screen of ours sends: words where a list belongs, a body that is
 * just `null`, a megabyte of text in a payment reference, a file name that is
 * a formula. Each is refused or cut to size; none is stored to break the page
 * of whoever opens it next, and none is answered with a crash.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { useFixtures } from './fixtures.mjs';
import { verifiedSignup } from './verified-signup.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const A = await import(new URL('auth-routes.js', fns));
const O = await import(new URL('order-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const P = await import(new URL('profile-routes.js', fns));
const W = await import(new URL('want-routes.js', fns));
const F = await import(new URL('fulfilment-routes.js', fns));
const S = await import(new URL('seller-routes.js', fns));
const G = await import(new URL('og-routes.js', fns));
const { PAGE_HEADERS } = await import(new URL('api/src/page-headers.js', dist));
const { getAuthService } = await import(new URL('api/src/auth/index.js', dist));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const repository = await getRepository();

let crashes = [];
const ctx = { error: (...a) => crashes.push(a.map((x) => x?.stack ?? String(x)).join(' ').slice(0, 400)), log: () => {}, warn: () => {}, info: () => {} };
const req = ({ headers = {}, body, params = {}, url = 'http://localhost/api/t' } = {}) => ({
  method: body === undefined ? 'GET' : 'POST', url, headers: new Headers(headers),
  query: new URL(url).searchParams, params, json: async () => { if (body === undefined) throw new Error('no body'); return body; },
});
const call = (route, who, id, body) => route(req({ headers: who?.headers, params: id ? { id } : {}, body }), ctx);
const good = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const signIn = async (identifier) => {
  const { jsonBody } = await A.loginRoute(req({ body: { identifier, password: 'figmark123' } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const seller = await signIn('demo@figmark.in');
const joined = await verifiedSignup(A.signupRoute)(req({ body: {
  acceptTerms: true, displayName: 'Odd Input', email: 'odd@figmark.example', phone: '+919000091234', password: 'longenough1',
} }), ctx);
const buyer = { id: joined.jsonBody.user.id, headers: { authorization: `Bearer ${joined.jsonBody.token}` } };
const SHOT = 'data:image/png;base64,iVBORw0KGgo=';
const HUGE = 'x'.repeat(1_500_000);
const item = {
  title: 'Odd item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'in_hand', category: 'Figures', deliveryEta: { minDays: 20, maxDays: 25 },
};
const listing = async () => (await good(call(C.createListingRoute, seller, null, item))).listing;
const placed = async () => {
  const id = (await good(call(C.createOrderRoute, buyer, null, { listingId: (await listing()).id, quantity: 1 }))).order.id;
  await good(call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT }));
  return id;
};

console.log('Bodies of the wrong shape');
const existing = await listing();
const orderId = await placed();
const lot = [...repository.lots.values()].find((entry) => entry.sellerId === seller.id);
const FIELDS = [
  [A.loginRoute, null, null, ['identifier', 'password', 'otp']],
  [A.signupRoute, null, null, ['displayName', 'email', 'password', 'username']],
  [A.resetStartRoute, null, null, ['identifier']],
  [A.resetConfirmRoute, null, null, ['identifier', 'code', 'password', 'otp']],
  [C.createListingRoute, seller, null, ['title', 'description', 'condition', 'tags', 'category']],
  [C.editListingRoute, seller, existing.id, ['title', 'description', 'tags']],
  [C.createOrderRoute, buyer, null, ['listingId']],
  [O.claimPaymentRoute, buyer, orderId, ['reference', 'screenshot']],
  [O.settleClaimRoute, seller, orderId, ['reason']],
  [O.reviewRoute, buyer, orderId, ['body', 'photoUrls']],
  [O.cancelOrderRoute, seller, orderId, ['reason', 'message']],
  [P.saveProfileRoute, buyer, null, ['bio', 'photoUrl', 'coverUrl', 'tags']],
  [P.saveReversalDetailsRoute, buyer, null, ['method', 'identifier', 'accountName']],
  [W.wantPostRoute, buyer, null, ['title', 'category', 'details']],
  [F.updateLotDetailsRoute, seller, lot?.id, ['name', 'description', 'origin', 'originCountry']],
  [S.updateStorefrontRoute, seller, null, ['storefrontName', 'bio', 'coverUrl', 'tags', 'dispatchRegion']],
];
await check('are refused, never answered with a crash', async () => {
  const shapes = [null, 7, true, { x: {} }, ['a', { b: 1 }]];
  for (const [route, who, id, fields] of FIELDS) {
    assert.equal(typeof route, 'function', `no route for ${fields.join()}`);
    for (const body of [null, [], 'text', 7]) {
      crashes = [];
      const { status } = await call(route, who, id, body);
      assert.ok(status < 500, `${JSON.stringify(body)} for ${fields.join()}: ${status} ${crashes[0]}`);
    }
    for (const field of fields) {
      for (const shape of shapes) {
        crashes = [];
        // The rest as it should be, so the odd field is reached.
        const base = route === C.createListingRoute ? item : route === O.cancelOrderRoute ? { reason: '' } : {};
        const { status } = await call(route, who, id, { ...base, [field]: shape });
        assert.ok(status < 500, `${field} = ${JSON.stringify(shape)}: ${status} ${crashes[0]}`);
      }
    }
  }
});
await check('never leave a listing with a condition or tags its page cannot draw', async () => {
  for (const wrong of [{ condition: { x: 1 } }, { tags: [{ a: 1 }] }, { tags: 'one' }]) {
    const { status } = await call(C.createListingRoute, seller, null, { ...item, ...wrong });
    assert.equal(status, 400, JSON.stringify(wrong));
  }
  const { listing: odd } = await good(call(C.createListingRoute, seller, null, { ...item, condition: 'SHINY' }));
  assert.ok(['MISB', 'MIB', 'BIB', 'LOOSE'].includes(odd.condition), odd.condition);
  for (const entry of repository.listings.values()) {
    assert.equal(typeof entry.condition, 'string');
    assert.ok(entry.tags.every((tag) => typeof tag === 'string'));
  }
});

console.log('Far too much text');
await check('never reaches the order it was sent with', async () => {
  const id = (await good(call(C.createOrderRoute, buyer, null, { listingId: existing.id, quantity: 1 }))).order.id;
  assert.equal((await call(O.claimPaymentRoute, buyer, id, { reference: HUGE, screenshot: SHOT })).status, 400);
  // Under the net for every field, and still cut to what a reference is.
  await good(call(O.claimPaymentRoute, buyer, id, { reference: 'R'.repeat(15_000), screenshot: SHOT }));
  await call(O.settleClaimRoute, seller, id, { accept: false, reason: HUGE });
  await good(call(O.settleClaimRoute, seller, id, { accept: false, reason: 'N'.repeat(15_000) }));
  const cancelled = await placed();
  await good(call(O.settleClaimRoute, seller, cancelled, { accept: true }));
  await good(call(O.cancelOrderRoute, seller, cancelled, { reason: 'C'.repeat(15_000), message: 'M'.repeat(15_000), restock: true }));
  for (const sent of [id, cancelled]) {
    const size = JSON.stringify(await repository.getOrder(sent)).length;
    assert.ok(size < 12_000, `the order is ${size} characters`);
  }
});

console.log('Password reset');
await check('answers a wrong code the same for an account, one with two-factor on, and nobody', async () => {
  const auth = await getAuthService();
  await auth.requestPasswordReset('odd@figmark.example');
  const user = await repository.getUserById(buyer.id);
  const answers = [];
  const ask = async (identifier, code) => {
    for (const password of ['short', 'a-long-new-passphrase-9']) {
      const refused = await auth.resetPassword({ identifier, code, password }, { ip: '203.0.113.50' }).catch((err) => err);
      answers.push(`${refused.status} ${refused.code} ${refused.message}`);
    }
  };
  await ask('odd@figmark.example', 'nope');
  await repository.updateUser({ ...user, mfa: { secret: 'JBSWY3DPEHPK3PXP', enabledAt: new Date().toISOString(), lastStep: null, recovery: [] } });
  await ask('odd@figmark.example', 'nope');
  await ask('nobody-here@figmark.example', 'nope');
  assert.equal(new Set(answers).size, 1, [...new Set(answers)].join(' | '));
});
await check('stops counting out authenticator codes, from any network', async () => {
  const auth = await getAuthService();
  const { devCode } = await auth.requestPasswordReset('odd@figmark.example');
  const codes = [];
  for (let i = 0; i < 14; i += 1) {
    const refused = await auth.resetPassword(
      { identifier: 'odd@figmark.example', code: devCode, password: 'a-long-new-passphrase-9', otp: String(100_000 + i) }, { ip: `203.0.113.${60 + i}` },
    ).catch((err) => err);
    codes.push(refused.code);
  }
  assert.ok(codes.includes('mfa_invalid'));
  assert.equal(codes.at(-1), 'too_many_attempts');
});

console.log('What is sent back');
await check('a page the API answers cannot be framed or run foreign scripts', async () => {
  const answer = await G.ogRoute(req({ url: 'http://localhost/api/og', headers: { 'x-ms-original-url': 'http://localhost/s/l/nothing', 'user-agent': 'WhatsApp/2' } }), ctx);
  const headers = new Headers(answer.headers);
  for (const [name, value] of Object.entries(PAGE_HEADERS)) assert.equal(headers.get(name), value, name);
  assert.match(headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
});
await check('every JSON answer says it is JSON and nothing else', async () => {
  const { headers } = await call(A.loginRoute, null, null, {});
  assert.equal(new Headers(headers).get('X-Content-Type-Options'), 'nosniff');
});
await check('a name that is a formula does not run in a downloaded spreadsheet', async () => {
  const ts = createRequire(new URL('../app/package.json', import.meta.url))('typescript');
  const source = readFileSync(new URL('../app/src/csv.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  const { csvCell, csvFile, plainCell, sheetText } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  for (const risky of ['+1', '@SUM(A1)', '-2+3', '\tx']) assert.equal(plainCell(risky), `'${risky}`);
  for (const plain of ['-250', '-12.50', 'Asha, "K"', 42, '']) assert.equal(plainCell(plain), String(plain));
  // A file opens with the mark Excel needs, or it reads "Pokémon" as gibberish.
  const bytes = new Uint8Array(await csvFile([['Name'], ['=1+1'], ['Pokémon']]).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(new TextDecoder().decode(bytes), '"Name"\r\n"\'=1+1"\r\n"Pokémon"\r\n');
  // And one saved by Excel reads right whichever way it was saved.
  for (const saved of [Buffer.from('Pokémon'), Buffer.from('\uFEFFPokémon'), Buffer.from('Pokémon', 'latin1'), Buffer.from('\uFEFFPokémon', 'utf16le')]) {
    assert.equal(await sheetText(new Blob([saved])), 'Pokémon');
  }
  // Every download goes through it.
  for (const page of ['ListingPage', 'StoreConsolePage', 'ProfitBook', 'SalesPanel', 'LotsPage']) {
    const text = readFileSync(new URL(`../app/src/pages/${page}.tsx`, import.meta.url), 'utf8');
    assert.match(text, /csvFile\(/, page);
    assert.doesNotMatch(text, /type: 'text\/csv/, page);
  }
});

console.log(`\n${passed} bad-input checks passed`);
process.exit(0);
