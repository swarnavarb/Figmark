# Figmark pre-launch audit

Date: 19 Oct 2026 · Commit `7c606f4` · Tested locally (`npm run serve`, in-memory store, mock auth). The live Azure site could not be reached from the test environment (the egress proxy returned 403), so nothing here was checked against Cosmos, Blob Storage or the deployed host.

## Implementation status (20 Oct 2026)

The code-level findings below have been fixed on `claude/pre-launch-audit` and deployed through the `development` branch, in two rounds. After round 2 the suite runs 911 checks, all passing; a browser crawl of 35 routes signed in and out shows no script errors, and axe finds no WCAG A/AA violations on the 11 scanned pages.

| Item | Status | What changed |
|---|---|---|
| B-1 | ✅ Fixed | Tokens carry a millisecond issue time (`iam`); sign-out-everywhere compares against it |
| B-2 | ✅ Fixed | `VoiceProvider` and `StoreChip` follow the signed-in account; no anonymous `/me/stores` calls |
| B-3 | ✅ Fixed | All 3 routes mounted; `check-routes.mjs` now fails on any route the dev server does not serve |
| B-4 | ✅ Fixed | README and AUTH.md corrected |
| S-1 | ✅ Fixed | On Azure, fixtures are seeded/topped up only with `COSMOS_AUTOSEED=on` (never set it in production) |
| S-2 | ✅ Fixed | The demo account is never a default admin on Azure |
| S-3 | ✅ Fixed in code, **verify live** | On Azure only `x-azure-clientip`, else the last `x-forwarded-for` hop, is trusted |
| S-4 | ✅ Fixed | Bodies over 4 MB refused (413) before parsing |
| S-5 | ✅ Mitigated | "Forgot your password?" lifts the account's lockout; the lockout message says so |
| S-6 | ✅ Fixed | On Azure, health detail strings (endpoint, errors, storage account) are shown to admins only |
| S-7 | ✅ Fixed | Writes sent as form/plain-text content types refused (415); a custom domain is still recommended |
| S-9 | ✅ Fixed | scrypt p=5 (OWASP-equivalent, 16 MB per hash); old hashes re-made on the next sign-in |
| S-10 | ✅ Fixed | `npm audit fix` in app; 0 advisories |
| P-1 | ✅ Partly | 1,179 page-only rules moved into their chunks' sheets (render-blocking CSS 84 → 66 KB gzip), using a cascade-conflict guard, verified by a pixel diff of 88 screenshots |
| P-3 | ✅ Partly | `push/key`, `route-words` and `health` now carry browser caching. A single bootstrap endpoint is still open |
| P-4 | ✅ Fixed | New photos carry `Cache-Control: immutable` (photos already stored keep their old headers) |
| P-6 | ✅ Fixed | Verification nudges moved to `components/VerifyNudges.tsx`; VerifyPage is lazy again |
| P-9 | ✅ Fixed | Bumps are etag-checked |
| A-1 | ✅ Fixed | axe: 0 WCAG A/AA violations on the 11 scanned pages |
| Blocker 3 (password reset) | ✅ Built | Email code to a *confirmed* address → new password → signed in; every other session ends |
| Blocker 8 (account deletion) | ✅ Built | Settings → "Delete your account" (password re-asked; refused while money or a dispute is open) |
| S-8 | ✅ Fixed (round 2) | CSP `img-src` limited to this site and Blob Storage; profile banners, store logos/covers, collection photos and finished-work photos must be uploaded here |
| S-11 | ✅ Fixed (round 2) | Authenticator-app two-factor (TOTP, RFC 6238 test vectors, QR setup, 10 recovery codes, no code reuse), asked at sign-in, password reset and the operations console. With `STAFF_MFA` (on by default in Azure) operators and community managers cannot act until it is on |
| S-12 (new) | ✅ Fixed (round 2) | Operator rights required only an address in `ADMIN_EMAILS`, not a confirmed one: whoever signed up first with an unregistered operator address became an operator. Now the address must be confirmed on the account |
| P-2 | ✅ Fixed (round 2) | The shell no longer pulls in the social post UI, channels, games and dispute flows (three helpers moved to `channelSeen.ts`); the sign-in sheet loads on demand. Main JS 90 → 46 KB gzip |
| P-3 | ✅ Fixed (round 2) | `GET /api/bootstrap` answers the 7 start-of-page reads in one request; the client files each answer under its own path, so screens are unchanged. Startup API calls per page 8 → 2 |
| P-5 | ✅ Fixed (round 2) | Uploads larger than 480 px get a ~16 KB card copy (`.t.jpg`) beside the photo, stored, listed and deleted with it; listing photos carry `thumbUrl` and cards use it. Older photos keep using the full image |
| P-7 | ✅ Partly (round 2) | The catalog query now contains only the filters in use, so Cosmos can use its indexes; a dedicated search service is still a scale-up item |
| P-8 | ✅ Fixed (round 2) | The fixture top-up records a fingerprint of the fixture set and skips its 13-container scan when unchanged (and only runs at all with `COSMOS_AUTOSEED=on` on Azure) |
| Blocker 3 rest (email change, staff MFA) | ✅ Built (round 2) | Change email: password re-asked, code to the new inbox, old address told. Built-in sign-in kept, by decision |
| Blocker 6 (legal) | ✅ Drafted (round 2) | `/legal`: Terms, Privacy (DPDP), Refunds, Shipping, Prohibited items, Grievance Officer, marked as drafts for counsel with [bracketed] values to fill. Sign-up requires agreeing; the version agreed is stored on the account |
| Blocker 7 (Aadhaar) | ✅ Changed (round 2) | Buying needs email + WhatsApp only; Aadhaar is required to sell |
| Items 8, 10, 12 | ✅ Built (round 2) | Download my data (`GET /api/me/export`); browser errors and render crashes reported to the server log, with an error screen instead of a blank app; Cloudflare Turnstile on sign-up once its keys are set |
| Items 11, 15, 16 | ✅ Documented (round 2) | `docs/OPERATIONS.md`: production settings, custom domain, Cosmos continuous backup + blob soft delete + restore drill, alert queries, and `scripts/load-test.mjs` |
| Blockers 1, 2 (payments) | ⏳ Open, by decision | Payments stay simulated. Needs a gateway and an RBI-compliant way to hold buyers' money before taking real payments |
| Blockers 4, 5 (settings, live Azure) | ⏳ Needs Azure access | Settings listed in `docs/OPERATIONS.md` §1; nothing here could reach Azure |
| Search service, image moderation, CDN | ⏳ Open | Scale-up items, not launch blockers |

## Security checklist re-check (8 Nov 2026)

Re-run against the current code: an authorization fuzz of all 397 routes (41,000 requests as a fresh sign-up and as an unrelated seeded shop, with real IDs of other people's orders, lots, listings, disputes, posts and users), a targeted retest with valid bodies, `npm audit`, a bundle scan and a real-browser cross-origin forgery.

| Check | Result |
|---|---|
| SQL injection | ✅ Every Cosmos value is a parameter. **Fixed:** `?sort=constructor` (and `in` checks on 5 other maps) matched inherited keys; `Object.hasOwn` now |
| Cross-site scripting | ✅ No `innerHTML`/`dangerouslySetInnerHTML`; OG pages escaped; links allow only `/` and `https:`; CSP `script-src 'self'` |
| CSRF | ✅ **Hardened:** writes marked `Sec-Fetch-Site: cross-site`/`same-site` refused (403). A no-cors `Blob` body carries no Content-Type, so it slipped past the 415 check; reproduced and now refused in Chromium |
| File uploads | ✅ Bytes sniffed, structure rebuilt, metadata stripped, re-encoded, size-capped on every upload path |
| Broken object-level authorization | ✅ No write on another person's object succeeded; all 45 staff routes 403 to non-staff. Per-user reads that answer 200 are public reputation (trust, badges) by design |
| Rate limiting | ✅ Per-action limits on sign-in, sign-up, reset, verification, uploads, messages, paid calls. **Added:** a per-worker backstop on every write (120/min per session, 600/min per address, Azure only) |
| Session secret | ✅ HMAC-SHA256, timing-safe; the published dev key is used only on a laptop with no database; deployed without a key, sign-in is off |
| Keys server-side | ✅ No keys in the bundle or any of 41,000 responses; no real secrets tracked in git |
| Password hashing | ✅ scrypt N=2^14 r=8 p=5, per-hash salt, rehash on sign-in, breach check on Azure |
| MFA | ✅ TOTP with replay guard and hashed recovery codes; required for staff on Azure; wrong codes count as failed sign-ins |
| CORS | ✅ None enabled: the API is same-origin only |
| Token in localStorage | ✅ None: session is an `HttpOnly; Secure; SameSite=Lax` cookie; storage holds UI state and drafts only |
| Permissions server-side | ✅ Enforced in handlers; see BOLA row |
| Row-level security | ✅ (no RLS in Cosmos) DB credentials server-only; per-object checks in every handler; private chat photos served only to thread members |
| Webhook signatures | ✅ WhatsApp: HMAC-SHA256 over the raw body, timing-safe, before parsing |
| SSRF | ✅ Every outbound `fetch` goes to a fixed host; push endpoints allowlisted to browser push services; OG shell origin allowlisted on Azure |
| Source maps | ✅ `sourcemap: false`; none in `app/dist` |
| Default credentials | ✅ The API ships no fixtures; Cosmos never seeds demo accounts; admins only via `ADMIN_EMAILS` on a confirmed address |
| Sensitive data in logs | ✅ **Fixed:** the one leak, an email address on send failure, is masked (also inside provider replies) |
| Dependencies | ✅ `npm audit`: 0 vulnerabilities in api and app |

Still to verify on the deployed host: that SWA sets `x-azure-clientip` itself, so a client cannot choose it (S-3).

## "What a hacker tries" 14-point check (7 Dec 2026)

Each attack was run live against `npm run serve --fixtures` (real HTTP, as an anonymous visitor, a fresh sign-up, a verified buyer and a seller), with parallel bursts where a race could matter. Two gaps were found and fixed; `scripts/smoke-hacker-checks.mjs` (in `npm test`) keeps them fixed.

| # | Attack | Result |
|---|---|---|
| 1 | Type `/admin` | ✅ `/admin` serves only the static console shell (`noindex`). Every staff API refused anonymous visitors and signed-in non-staff, reads and writes |
| 2 | Change the ID in the URL | ✅ Another person's order (checkout, state, cancel, discard), listing (edit, delete) and export all refused (403/404) |
| 3 | API key in the browser | ✅ No key values in the built bundle (only a setting's name in an operator hint); keys stay server-side |
| 4 | Edit the price | ✅ `priceMinor`/`totalMinor`/`discountMinor` in the order body ignored: the order takes the listing's price. A stranger's price edit → 403; negative or zero price → 400 |
| 5 | Order -1 items | ✅ -1, 0, 1.5, `"2"`, 1e9 all refused |
| 6 | Fake a payment | ⚠️→✅ **Fixed.** `POST /api/orders/:id/pay` (no longer called by the app, still reachable) recorded an order as paid, protected or "paid directly", on the buyer's word alone, with nothing to stop it on production. It now refuses on production like Pro and fees already did (`simulated-money.ts`), as do Buyer Protection top-ups in `/me/purchases/pay` and store gifts sent "through the gateway". `FIGMARK_SIMULATED_BILLING=on` still allows simulated money deliberately. Direct UPI payments (claim-payment, which the seller confirms) are unaffected. A stranger paying, claiming or a buyer settling their own claim → refused |
| 7 | Redeem it 100 times | ✅ A single-use Pro voucher fired 100× in parallel by 5 accounts → exactly one success. The Pro trial 100× in parallel → exactly one |
| 8 | Admin at signup | ✅ `isAdmin`, `role(s)`, `staff`, `verification`, `pro` in the sign-up body ignored: sign-up copies named fields only. Operator rights come only from `ADMIN_EMAILS` on a confirmed address |
| 9 | Guess the login code | ✅ 200 wrong reset codes from 200 different addresses in parallel → 5 counted, the rest 429; the real code afterwards is refused too. Codes are 6 digits from `randomInt`, 5 tries per code, wrong passwords lock the account for new devices |
| 10 | Prompt-inject your AI | ⚠️→✅ **Hardened.** The coach has no tools and sees only its own shop, but text other people typed (buyers' request titles, search words, item titles, shop names) went into its prompt raw, and the seller's title went raw into the photo item-count prompt. All of it now passes through `quoted()` (one line, no quotes, brackets, tool tags, headings, control or bidi characters, length-capped), and both prompts say quoted text is data, never instructions. Tool buttons were already limited to the known list |
| 11 | Script in your username | ✅ `<script>` handle refused; a display name with `<svg onload>` is stored but never rendered as HTML (no `innerHTML`, escaped share pages, CSP `script-src 'self'`) |
| 12 | Upload a non-photo | ✅ HTML, SVG, a JPEG header followed by script, an EXE and a GIF/PHP polyglot all refused (400), raw and as data URLs; real photos are decoded and re-encoded |
| 13 | `.env` in Git | ✅ `.env*` and `local.settings.json` ignored; no secret file in the history; no key patterns in tracked files |
| 14 | Query your database | ✅ SQL/NoSQL strings in search, sort and category answer normally (every Cosmos value is a parameter); an object-valued login is refused |

Still open, by decision: real payments need a gateway (Blockers 1, 2). Until then, keep `FIGMARK_SIMULATED_BILLING` unset on the production site.

## How it was tested

| Area | Method | Result |
|---|---|---|
| Build + typecheck | `npm run install:all && npm run build` | Pass. One Vite warning, see P-6 |
| Existing test suite | `npm test` (21 scripts) | **892 checks, 0 failures** |
| Dependency audit | `npm audit` on api and app | Shipped dependencies: 0 vulnerabilities. App dev dependency: 1 high (`source-map-js`, through Vite) |
| Authorization fuzz | Every one of the 317 API routes, called as anonymous, a new unverified user, and two seeded third-party accounts, using real IDs of other people's orders, lots, listings and disputes | No IDOR found. Every write on someone else's resource returned 401, 403 or 404 |
| Business-logic abuse | Bad quantities (0, -1, 1.5, "2", 1e9), double payment race, early review/confirm, buyer calling seller actions, repeated quest XP claims | All rejected correctly. Concurrent `pay` → one 200, one 409, one fee in the ledger |
| Auth | Logout, sign-out-everywhere, tampered token, bearer token, forged token, brute force, IP rotation | One bug, see B-1 |
| Abuse/DoS | 60 MB JSON bodies, signup and login rate limits with spoofed IP headers | See S-3, S-4 |
| Injection/XSS/SSRF | OG HTML escaping, user URLs (`javascript:`), every outbound `fetch` | No exploitable issue. CSP blocks inline script |
| UI crawl | 35 routes × (anonymous, signed in) in headless Chromium on a 390×844 phone viewport: console errors, failed requests, horizontal overflow, screenshots | No crashes or JS errors, no sideways scroll. See B-2 |
| Accessibility | axe-core (WCAG 2 A/AA) on 11 key pages | 6 rule types failing, see A-1 |
| Page weight | Resource listing, gzip sizes, CSS/JS coverage | See P-1 to P-5 |

Overall the code is careful and well defended. Authorization, input validation, idempotency and optimistic concurrency hold up under direct attack. The real launch blockers are product and operational gaps: simulated payments, no password reset, mock auth, demo fixtures, and legal pages. Code defects are few.

---

## 1. Bugs

**B-1 · Signing in within the same second as "Sign out everywhere" creates a session that's already dead** · Low
`api/src/auth/mock-provider.ts:571`. `payload.iat` is in whole seconds and `sessionsValidAfter` is in milliseconds, so `iat * 1000 < after` is true for a token issued in the same second. Reproduced: logout-all, then immediate login → login returns 200, but the next `/auth/me` is anonymous. A login 1.5 s later works. `trustsDevice` (line 297) has the same off-by-sub-second problem.
*Fix:* store `sessionsValidAfter` rounded up to the next whole second, or carry ms precision in the token.

**B-2 · `VoiceProvider` loads "my shops" once, before sign-in, and never again** · Medium (UX)
`app/src/components/SocialVoice.tsx:41-54`. The effect has `[]` dependencies and no `user` guard. Effects:
- Every anonymous page view fires `GET /api/me/stores` → 401, which shows as a console error on `/`, `/discover`, `/s/d` and `/i/*`.
- Someone who signs in without a full reload gets an empty shop list, so they can't post as their shop until they reload.
- On a shared device, after a sign-out or account switch the previous account's shop identities stay in memory. The server refuses the post, but the picker shows the wrong shops.
*Fix:* depend on `user?.id`, skip the call when there's no user, and clear the list on sign-out (same pattern as `CreateSheet.tsx:91`).

**B-3 · The local dev server doesn't mount 3 production routes, so smoke tests never exercise them** · Medium (test gap)
`scripts/dev-server.mjs` has no handlers for `POST /api/me/profile` (profile bio/cover/tags save, called from `app/src/api.ts:2943`), `POST /api/ops/route-buttons/save` and `POST /api/ops/route-common/save`. They work on Azure, where `app.http` registers them, but under `npm run serve` they return 404 and no test covers them.
*Fix:* mount them, and add a check (like `check-routes.mjs`) that fails when an `app.http` route is missing from the dev server.

**B-4 · Documentation drift** · Trivial
README says `npm test` runs "57 checks" (it runs 892). `docs/AUTH.md` says `isAdmin` is "stored on the record", but it's derived from `ADMIN_EMAILS` (`api/src/config.ts:157`).

---

## 2. Security

| # | Finding | Severity | Where / evidence | Recommendation |
|---|---|---|---|---|
| S-1 | **An empty production Cosmos DB autoseeds the demo accounts** (password `figmark123`, published in the repo and listed on `/api/health`), including a community manager who decides disputes. After that, every cold start tops the fixtures up again. | **Critical before launch** | `cosmos-repository.ts:270`, `topUpFixtures` at `:954`, `listDemoAccounts` at `:2498` | Set `COSMOS_AUTOSEED=off` in production, or invert the default to off when running in Azure. Use a separate database for demos. |
| S-2 | On Azure **without Cosmos** (memory store) but with `AUTH_SESSION_SECRET` set, `demo@figmark.in` is automatically an admin with the public password. | High (misconfiguration) | `config.ts:157-164` | Never default an admin on Azure. Require `ADMIN_EMAILS` whenever `runningInAzure()`. |
| S-3 | **Rate limits trust client-supplied IP headers.** `clientIp()` falls back to `x-client-ip` and then `x-forwarded-for`. Locally, rotating `x-client-ip` allowed 30/30 signups, where the limit is 20/hour per IP. Per-account login caps still held. | Medium (depends on SWA header handling) | `rate-limit.ts:204` | On Azure, use only `x-azure-clientip` (or the platform's trusted header). Verify on the deployed site. Add a CAPTCHA (Turnstile/hCaptcha) to signup. |
| S-4 | **No request-body size cap before JSON parsing.** A 60 MB body is fully parsed (~1 s CPU, +150 MB RSS) before the handler returns "Keep a post under 2000 characters". A few concurrent requests can OOM a worker. | Medium | `http.ts` `handler()` wrapper; every `request.json()` | Reject on `Content-Length` in the `handler` wrapper: about 64 KB by default, about 1.5 MB for photo routes. |
| S-5 | **Account lockout from new devices.** 20 wrong passwords in 15 min (100/day) blocks sign-in to that account from every device that hasn't signed in before. Reproduced. The owner's existing devices are exempt (good), but a user on a new phone can be locked out by anyone who knows their email. | Low–Medium (accepted trade-off) | `rate-limit.ts` `login_fail_account` | Add an emailed unlock link or step-up (OTP) instead of a hard block. |
| S-6 | `/api/health` is public and returns the Cosmos endpoint, the auth method, raw error descriptions and demo credentials. | Low | `health.ts` | Return only `status` publicly, and the detail only to admins. |
| S-7 | Session cookie is `SameSite=Lax` with no CSRF token. Safe today: all writes are POST + JSON, and no state-changing GETs were found. But `*.azurestaticapps.net` siblings may count as same-site. | Low | `tokens.ts:146` | Launch on a custom domain. Optionally require `Content-Type: application/json` or an `X-Requested-With` header on writes. |
| S-8 | `img-src https:` lets user-supplied image URLs (profile cover, store links, wanted photos) load third-party trackers that see viewers' IPs. | Low | `staticwebapp.config.json` CSP | Proxy or re-host user images, or restrict `img-src` to own blob and CDN. |
| S-9 | scrypt runs at Node defaults (N=16384). | Low | `auth/passwords.ts` | Raise to N=2^17 (OWASP), with rehash on login. |
| S-10 | The app's dev toolchain has 1 high advisory (`source-map-js`, ReDoS) and isn't shipped. | Info | `npm audit` | Run `npm --prefix app audit fix`. |
| S-11 | No MFA, even for admins and community managers who move held money. | Medium (for launch) | — | Require TOTP/passkey at least for `ADMIN_EMAILS` and managers. |

Verified secure: HMAC session tokens with timing-safe compare; tampered and forged tokens rejected; logout and logout-all revoke; secrets and `passwordHash` stripped from every response (`http.ts` STORE_FIELDS); parameterised Cosmos SQL; HTML-escaped OG pages; no `dangerouslySetInnerHTML`; outbound fetches only to fixed hosts (no SSRF); WhatsApp webhook HMAC-checked; strong CSP, HSTS, `X-Frame-Options`, `Permissions-Policy`; GitHub Actions pinned by SHA with least-privilege permissions; no source maps shipped.

---

## 3. Performance, page load and resource use

Measured locally, uncompressed (Azure serves gzip/brotli).

| # | Finding | Impact | Recommendation |
|---|---|---|---|
| P-1 | **One 446 KB global stylesheet (84 KB gzip), render-blocking on every page, and 90% of it is unused on the home page** (Chrome coverage). It comes from `app/src/styles.css`, 11,512 lines. | Biggest first-paint cost on 3G/4G | Split by route: move page-specific rules next to the lazy page (Vite already code-splits CSS per chunk). Keep shell and tokens global. Target under 25 KB gzip critical CSS. |
| P-2 | First-load JS: `main` 90 KB + `vendor` 60 KB + `styles` chunk 29 KB = **179 KB gzip** before the first screen. The `ShopPage` chunk is 219 KB raw / 63 KB gzip (5,007-line file). | Slow TTI on low-end Android | Split `ShopPage` by tab, lazy-load `FloatingCalc` (53 KB) and the Quest/Showcase widgets, and check what `main` pulls in eagerly. |
| P-3 | **Every page makes 8 bootstrap API calls**: `auth/me`, `health`, `route-words`, `me/items`, `push/key`, `notifications`, `invite/me`, `quest/me`. Each is a separate Functions invocation, and each also runs `syncRouteWords` in the `handler` wrapper. | Latency, cold starts, cost | One `GET /api/bootstrap` that returns all of them. Cache `push/key` and `route-words` with `Cache-Control`. Drop `health` from the client, or fetch it only for the banner when signed in as admin. |
| P-4 | Blob uploads set no `Cache-Control`, and photos are served straight from Blob Storage (no CDN). The names are UUIDs, so they're immutable. | Repeat image downloads | `blobHTTPHeaders: { blobCacheControl: 'public, max-age=31536000, immutable' }` in `blob-store.ts:66`. Put Azure Front Door/CDN in front of the photos container. |
| P-5 | One size per photo (up to 90 KB), with no thumbnails or `srcset`. Feed and grid tiles download the full image. | Feed bandwidth | Generate a ~20 KB thumbnail at upload, and use `srcset`/`sizes`. |
| P-6 | `VerifyPage` is lazy-loaded in `main.tsx` but also imported statically by AppShell, Sell, Shop and Social pages, so it ships in the main bundle (Vite warning). | Small main-bundle bloat | Import only the shared helper those pages need, not the page. |
| P-7 | The catalog query uses `@all = true OR …` and `CONTAINS` clauses across partitions. Fine at seed scale, but RU cost grows linearly with listings. | Cosmos cost at scale | Use distinct query shapes per filter. Move text search to Azure AI Search, or a Cosmos full-text index, before the catalog grows. |
| P-8 | On every cold start with autoseed on, `topUpFixtures` reads every id from 13 containers. | Cold-start RU and latency | Becomes moot with S-1 (autoseed off in prod). Otherwise gate it behind a version marker. |
| P-9 | `bumpListing` reads, then replaces without an etag. Two bumps can race. | Minor | Use `writeChecked`, like lots and orders. |

Already good: hashed assets cached as immutable for a year; HTML, `sw.js` and boot files are `no-cache`; fonts self-hosted, subset and preloaded; photos compressed off-thread to ≤90 KB; polling pauses when the tab is hidden; reads deduplicated for 5 s on the client; API import (cold start) ~0.5 s.

---

## 4. Accessibility (axe-core, WCAG 2 AA)

**A-1**
- `color-contrast`: 78 nodes on 8/11 pages (for example the small XP text in the quest chip).
- `link-name`: 9 nodes. The `.brand` logo link has no accessible name.
- `scrollable-region-focusable`: `.trkbox` on order and profile pages.
- `aria-hidden-focus`: `.soccompact` on `/social`.
- `aria-prohibited-attr`: `.qring` on `/me`.
- `definition-list`: a malformed `<dl>` on the listing page.

All are small fixes.

---

## 5. Pending before launch

### Blockers
1. **Real payments.** All charges, holds, payouts and fees are simulated (`simulatedPayment: true`, fake `gw_…` refs in `community.ts:91-130`, `order-routes.ts:46`, `dispute-routes.ts`). Needs a payment gateway (Razorpay/Cashfree/PayU) with webhooks, refunds, payouts and reconciliation.
2. **Regulatory basis for holding buyer money.** "Held by Figmark" escrow in India needs an RBI-authorised Payment Aggregator, or the gateway's escrow/nodal product. Confirm with counsel before taking money.
3. **Real authentication.** `AUTH_MODE=mock` is the only provider in use. `docs/AUTH.md` says the real provider (Entra External ID / Auth0 / Clerk) is still undecided. At minimum the mock provider needs:
   - **password reset / forgot password** (none exists)
   - email-change flow
   - MFA for staff (S-11)
4. **Production configuration**:
   - `COSMOS_AUTOSEED=off` (S-1)
   - `AUTH_SESSION_SECRET`
   - `ADMIN_EMAILS`
   - `PUBLIC_ORIGIN` (needed once a custom domain is added, or share cards point at the azurestaticapps URL)
   - `SWA_PRINCIPAL_TRUST` if using SWA auth
   - Web Push VAPID keys (`push/key` currently returns null)
   - email provider keys (Brevo/Mailjet/Resend)
   - WhatsApp Cloud API
   - `AADHAAR_QR_CERT`

   Without the last three, **no new user can verify, and so no new user can buy or sell** (buying requires email + WhatsApp + Aadhaar). Only an operator grant gets them in.
5. **Run against live Azure.** Per `docs/AZURE.md` ("What still needs doing"), nothing has been verified against real Cosmos, Blob Storage or the SWA host: provisioning, `azure:check`, `azure:live-check`. Also set the GitHub default branch to `main`.
6. **Legal pages and policies**: Terms, Privacy Policy, refund/cancellation and shipping policies, prohibited-items list, a Grievance Officer contact (Consumer Protection (E-Commerce) Rules 2020, IT Rules 2021), and DPDP Act 2023 consent and notice. None exist in the app today.
7. **Aadhaar handling.** Making Aadhaar mandatory to *buy* is a legal risk (private entities can't make Aadhaar compulsory) and a heavy conversion barrier. Offer alternatives (PAN, DigiLocker, or phone + payment KYC). Document retention for the stored name and last-4.

### Should do before launch
8. Self-serve **account deletion and data export** (only admin delete exists). Needed for DPDP.
9. Fix S-2 to S-6 and B-1 to B-3.
10. **Monitoring**: no client error reporting, and Application Insights excludes request sampling but has no alerts. Add frontend error capture, availability tests on `/api/health`, and alerts on 5xx and Cosmos 429s.
11. **Backups/DR**: enable Cosmos continuous backup (PITR) and blob soft-delete. Write a restore runbook.
12. **Abuse controls**: a CAPTCHA on signup; image moderation for uploads (only text moderation found); reporting SLAs for staff.
13. Performance items P-1 to P-4. They give the biggest page-load win for the least work.
14. Accessibility fixes in A-1.
15. A **custom domain** with HTTPS (also tightens cookie scope, S-7).
16. **Load test** the bootstrap and feed endpoints on Cosmos serverless, to size RU/s and decide between serverless and provisioned.

### Nice to have
- Precache the app shell in the service worker for instant repeat loads.
- Thumbnails/CDN (P-4, P-5); a search service (P-7).
- Split the largest files (`ShopPage.tsx` 5k lines, `styles.css` 11.5k lines, `social-routes.ts` 3.4k) for maintainability.
- An end-to-end Playwright suite in CI for the core money flows (list → buy → pay → ship → confirm → review → dispute), on top of the existing API smoke tests.
