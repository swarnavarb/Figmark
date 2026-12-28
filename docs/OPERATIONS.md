# Operations

What has to be true before real people use Figmark, and how to keep it that
way. Resource names follow `docs/AZURE.md` (`rg-figuremarket-dev`,
`cosmos-figmark-dev`, `stfiguremarketdev`, `stapp-figuremarket-dev`);
use the production ones in their place.

## 1. Production settings

Set these as Static Web App application settings
(`az staticwebapp appsettings set --name … --setting-names KEY=value …`).

| Setting | Value | Why |
|---|---|---|
| `AUTH_SESSION_SECRET` | 64+ random characters (`openssl rand -hex 32`) | Signs sessions. Without it a deployment with no database refuses sign-in. |
| `COSMOS_ENDPOINT`, `COSMOS_KEY`, `COSMOS_DATABASE` | from the Cosmos account | Durable data. |
| `STORAGE_ACCOUNT`, `STORAGE_KEY` | from the storage account | Photos. |
| `ADMIN_EMAILS` | comma-separated operator emails | Nobody operates the site otherwise. Each must confirm that email on their account, and turn on two-factor sign-in, before the console opens. |
| `STAFF_MFA` | leave unset (on by default in Azure) | Operators and community managers must use two-factor sign-in. |
| `PUBLIC_ORIGIN` | `https://your-domain` first, then the azurestaticapps.net address | Share cards and preview links use the first one. |
| `BREVO_API_KEY` / `MAILJET_*` / `RESEND_API_KEY`, `EMAIL_FROM` | from the providers | Verification, password reset and email-change codes. **Without one, nobody can verify an email, so nobody new can buy.** |
| `GOOGLE_CLIENT_ID` | Google Cloud console, production's own client ([AUTH.md](AUTH.md#google-sign-in)) | "Continue with Google", and then the only way in. Without it, sign-in is email and password only. Not a secret. |
| `WHATSAPP_BUSINESS_NUMBER`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | from Meta | Phone verification, needed to buy. |
| `WHATSAPP_UPDATES_TEMPLATE`, `WHATSAPP_UPDATES_LANG` (default `en`), `SITE_ORIGIN` if `PUBLIC_ORIGINS` is unset | a Meta-approved template with two body variables: {{1}} the update ("Your item from Shop: Customs cleared"), {{2}} the order link | Shipment updates on WhatsApp when a lot moves. Needs the access token and phone number id above. Off until set; buyers can turn it off in their notification settings. |
| `AADHAAR_QR_CERT` | UIDAI's offline-verification certificate | Needed to sell. |
| `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` | `npm run push:keys` | Lock-screen notifications. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare dashboard → Turnstile | CAPTCHA on sign-up. Off when unset. |
| `ANTHROPIC_API_KEY` | optional | Photo search by what is in the picture. |
| `GEMINI_API_KEY` | optional | Free key from Google AI Studio (no card). Behind Puter: "Scan with AI" and the coach chat. `GEMINI_MODEL` overrides `gemini-flash-lite-latest`; `GEMINI_DAILY_LIMIT` (450) is the site's own daily budget for it. |
| `GROQ_API_KEY` | optional | Free key from console.groq.com (no card). Behind Puter: the coach chat. `GROQ_MODEL` overrides `openai/gpt-oss-120b`; `GROQ_DAILY_LIMIT` (900). |
| `FREE_AI_<n>_URL`, `_KEY`, `_MODEL` | optional | Any more free OpenAI-compatible APIs, `n` = 1-20 (OpenRouter, Cerebras, Mistral, Cloudflare...). Optional `_NAME`, `_DAILY` (100), `_VISION` (`on` if it reads photos), `_CHAT` (on). Set `_DAILY` a little under the plan's free limit. |
| `AI_RELAY_URL`, `AI_RELAY_SECRET` | optional | Send the free-AI calls through the clock app's relay, because Gemini and Groq refuse this API's region (Hong Kong). The clock app needs the same `AI_RELAY_SECRET`. See AZURE.md, "The AI relay". |

After setting them, open `/api/health` signed in as an operator: every line
should read connected, `sessionSecretSource` should be `configured`, and
`status` should be `ok`.

Payments are still simulated (`simulatedPayment: true` on every payment
response). Do not take real money until a payment gateway and an
RBI-compliant arrangement for holding buyers' money are in place.

## 2. Custom domain

1. `az staticwebapp hostname set --name stapp-figuremarket-prod --resource-group rg-figuremarket-prod --hostname www.example.in`
   (add the CNAME the command asks for first; an apex domain needs a TXT
   validation and an ALIAS/ANAME record).
2. Put the new origin first in `PUBLIC_ORIGIN`.
3. Optionally redirect the azurestaticapps.net address to the domain.

On its own domain the session cookie is no longer shared with other
`*.azurestaticapps.net` sites as "same-site" (the API also refuses form-encoded
writes, so cross-site form posts are blocked either way).

## 3. Backups and restore

As read from Azure on 28 December 2026: production's database has continuous
backup on the free 7-day tier, and its photos have 30-day soft delete, without
versioning. Development has the default backups only (every 4 hours, kept 8).
The commands below are how to go further.

### Cosmos DB: continuous backup

```bash
az cosmosdb update \
  --name cosmos-figmark-prod --resource-group rg-figmark-prod \
  --backup-policy-type Continuous --continuous-tier Continuous30Days
```

This keeps a restorable point for every second of the last 30 days. Moving to
continuous backup cannot be undone, which is fine.

**Restore** (into a new account; the live one is never overwritten):

```bash
az cosmosdb restore \
  --target-database-account-name cosmos-figmark-restore \
  --account-name cosmos-figmark-prod --resource-group rg-figmark-prod \
  --restore-timestamp 2026-11-01T10:00:00Z --location centralindia
```

Then point `COSMOS_ENDPOINT` / `COSMOS_KEY` at the restored account, check
`/api/health`, and only then retire the old one.

### Blob Storage: soft delete and versioning

```bash
az storage account blob-service-properties update \
  --account-name stfigmarkprod --resource-group rg-figmark-prod \
  --enable-delete-retention true --delete-retention-days 30 \
  --enable-container-delete-retention true --container-delete-retention-days 30 \
  --enable-versioning true
```

A photo deleted by mistake (or by the unused-photo cleanup) can be undeleted
for 30 days from the portal or with `az storage blob undelete`.

### Restore drill

Once before launch and then every quarter: restore Cosmos to a scratch account,
point a development deployment at it, sign in, open an order, and time it.
Write the time down. That is the number to quote when something goes wrong.

## 4. Monitoring and alerts

The API logs every unhandled error, and browsers report theirs to
`POST /api/client-errors`, which logs them as `Client error: {…}`. Both reach
Application Insights.

**Finding one request.** Every answer carries `X-Request-Id`, and the message
of an unexpected failure ends with the start of it: `(Ref 0a1b2c3d)`. Its log
lines are JSON with that id in `requestId`:

```kusto
union requests, traces, exceptions
| where operation_Id == "<id>" or message has "0a1b2c3d" or tostring(customDimensions.InvocationId) == "<id>"
| order by timestamp asc
```

Failures, reads over 2 seconds and every write get a line with the route,
method, status and time taken; quick reads do not. Never the query string, the
body or who asked.

**How fast the site is.** The console's Action centre shows a Speed line: the
P95 (what 95 answers in 100 beat) for today and yesterday, with the slowest
routes when it is over 2 seconds. It is counted by the API itself
(`api/src/latency.ts`), so it needs no Application Insights, and it leaves out
the time Azure takes to start a new copy and the network. For those too:

```kusto
requests | where timestamp > ago(1d)
| summarize answers = count(), p50 = percentile(duration, 50), p95 = percentile(duration, 95) by name
| order by p95 desc
```

**Outside services that are down.** After three failures in a row a service
(email, WhatsApp, captcha, AI and the rest) is left alone for 30 seconds and
its fallback used at once (`api/src/outside.ts`). It logs
`An outside service is not answering`, with the service's name.

Create, in Application Insights for the Static Web App:

1. **Availability test**: standard test, `GET https://your-domain/api/health`,
   every 5 minutes from 3 locations, alert when 2 locations fail.
2. **Server errors**: log alert on
   `requests | where resultCode startswith "5" | summarize count() by bin(timestamp, 5m)`,
   threshold 10 in 5 minutes.
3. **Browser errors**: log alert on
   `traces | where message startswith "Client error" | summarize count() by bin(timestamp, 15m)`,
   threshold 20 in 15 minutes.
4. **Cosmos throttling**: metric alert on the Cosmos account,
   `Total Requests` filtered to `StatusCode = 429`, more than 0 for 5 minutes.

Send all of them to an action group that pages a person, not only an inbox.

### Work done behind an answer

Telling a shop's followers about an announcement, and the email that warns an
old address its account moved, are written down as `job-…` rows in
`siteContent` and started at once. What does not finish is picked up by the
clock app within five minutes and tried six times over about seventeen hours.
`A job was given up` in the logs names one that never worked. A new kind of job
is a function in `api/src/job-kinds.ts` and a call to `runLater`. Emailed codes
stay in the request, so whoever is waiting for one hears if it did not go.

## 5. Load test

`scripts/load-test.mjs` drives the pages every visit starts with
(`/api/bootstrap`, `/api/feed`, `/api/social/discover`, a listing) at a set
rate and reports latency percentiles and errors:

```bash
node scripts/load-test.mjs https://your-dev-deployment 20 60
#                           base URL                    rps duration (s)
```

Run it against the development deployment on Cosmos, never production. Watch
Cosmos "Normalized RU Consumption" while it runs: above 70% at your expected
peak, move from serverless to provisioned throughput (autoscale), or add
indexes for the queries that cost most (Cosmos Insights → Top queries by RU).

One machine is held to 3,000 API reads a minute by the read backstop (§5a),
so above about 50 requests per second from one address the test measures
the backstop, not the site. Spread a bigger test over several machines.

## 5a. Runaway bills: bots, loops and messages

Four guards against the bill that arrives overnight, each in the code:

- **Bots.** `robots.txt` turns away AI-training and SEO crawlers and keeps
  every crawler off `/api/`. The API also refuses outright the scrapers that
  name themselves in their user agent (`isScraper` in `api/src/rate-limit.ts`);
  link previews and search engines are not refused, so shared links unfurl.
- **Bandwidth.** A read backstop beside the write one: 600 reads a minute per
  session, 3,000 per address, per worker (Azure only, same
  `FIGMARK_WRITE_BACKSTOP` switch). Refusals are 429s, so the 429 alert in §4
  also catches a scraper.
- **Loops.** The app stops sending any one request after 60 in 10 seconds and
  logs `Runaway request loop stopped`, so a screen stuck re-asking cannot run
  all night. The wake queue's trigger never throws a message back for
  redelivery. Nothing on the server calls itself.
- **Messages.** WhatsApp shipment updates go only to people who turned them on
  in Settings. The time and the exact words they agreed to are stored on the
  account (`notificationPrefs.whatsappUpdatesConsent`); turning them off
  drops it. A verified number alone is never treated as a yes.

None of these replaces the **budget alarm** in `docs/ENVIRONMENTS.md` §1: set
it, with alerts at 50%, 90% and 100%, before launch. Static Web Apps,
Functions and Blob Storage have no hard spending cap of their own, so the
alarm is what tells a person in time.

## 6. Launch checklist

- [ ] Section 1 settings set; `/api/health` is `ok`
- [ ] Custom domain live; `PUBLIC_ORIGIN` updated
- [ ] Continuous backup on; blob soft delete on; restore drill done and timed
- [ ] Alerts created and tested (break `/api/health` on a development deployment)
- [ ] Load test run at 2x the expected peak with no errors
- [ ] Legal pages (`/legal`) reviewed by counsel; [bracketed] values filled; `LEGAL_VERSION` bumped
- [ ] Grievance Officer named and reachable
- [ ] Payment gateway live and reconciled, or launch without taking payments
- [ ] GitHub default branch set to `main`
