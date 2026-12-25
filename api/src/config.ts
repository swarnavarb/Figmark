import { createHmac } from 'node:crypto';
import type { AuthMode } from '../../shared/contracts.js';
import { DATABASE_NAME } from '../../shared/containers.js';

/**
 * Runtime configuration, resolved once from the environment.
 *
 * Every backend choice degrades to an in-process implementation when its
 * credentials are absent, so the app boots and is browsable with nothing
 * provisioned. `/api/health` reports which implementation actually loaded, so a
 * degraded deployment is visible rather than silent.
 */

export interface CosmosConfig {
  endpoint: string;
  /** Null when using managed identity via DefaultAzureCredential. */
  key: string | null;
  database: string;
}

export interface StorageConfig {
  account: string;
  key: string | null;
  connectionString: string | null;
}

export interface AppConfig {
  version: string;
  authMode: AuthMode;
  sessionSecret: string;
  sessionSecretSource: SessionSecretSource;
  /**
   * Earlier keys a session may still be signed with. Accepted for reading a
   * session only, and a session found under one is reissued under
   * `sessionSecret` - so changing how the key is chosen (setting
   * AUTH_SESSION_SECRET where it was derived, adding a database) does not sign
   * everybody out.
   */
  previousSessionSecrets: string[];
  sessionTtlSeconds: number;
  /** Null when Cosmos is not configured; the in-memory repository is used instead. */
  cosmos: CosmosConfig | null;
  /** Null when Storage is not configured; the in-memory store is used instead. */
  storage: StorageConfig | null;
  /**
   * Accounts that operate the marketplace, by email.
   *
   * An explicit list rather than a flag on a row, because the admin panel
   * deletes accounts and hands out the right to hold other people's money -
   * granting that has to be a deliberate act of configuration, not something an
   * account can acquire by signing up or by a bug in a write path.
   *
   * Empty by default. A deployment with nobody in it has no admin panel at all,
   * which is the correct state for one nobody has configured.
   */
  adminEmails: string[];
  /**
   * Claude, for reading what is in a photo someone searches with. Null when
   * ANTHROPIC_API_KEY is unset; photo search then matches on the picture alone.
   */
  vision: VisionConfig | null;
  /**
   * Free-tier AI keys (no card needed) for "Scan with AI" and the coach chat,
   * so nobody has to sign in to Puter. Each is null until its key is set:
   * GEMINI_API_KEY (scan and chat) and GROQ_API_KEY (chat). See free-ai.ts.
   */
  freeAi: FreeAiConfig;
  /**
   * Where free-AI requests are sent from, when this API's own region is one the
   * services refuse (Hong Kong): the clock app's relay route (ai-relay.ts).
   * AI_RELAY_URL (e.g. https://func-figmark-clocks-dev.azurewebsites.net/api/ai-relay)
   * and AI_RELAY_SECRET, the same secret the clock app holds. Null: sent direct.
   */
  aiRelay: { url: string; secret: string } | null;
  /** Email, WhatsApp and Aadhaar verification. Each piece is null until configured. */
  verification: VerificationConfig;
  /**
   * Whether a new password is checked against known breaches (Have I Been
   * Pwned's range API - only a 5-character hash prefix leaves the server).
   * On by default when deployed to Azure, off on a laptop where tests make
   * accounts by the hundred; PASSWORD_BREACH_CHECK=on|off overrides it.
   */
  passwordBreachCheck: boolean;
  /**
   * Whether operators and community managers must have two-factor sign-in on
   * before they can act as such. On by default when deployed to Azure, off on
   * a laptop; STAFF_MFA=on|off overrides it.
   */
  staffMfa: boolean;
  /**
   * Cloudflare Turnstile on sign-up, when both keys are set
   * (TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY). Null: no CAPTCHA.
   */
  captcha: { siteKey: string; secretKey: string } | null;
  /**
   * Google's OAuth client ID for "Continue with Google" (GOOGLE_CLIENT_ID).
   * Public, not a secret, and served to the page at run time, because one
   * build is deployed to every environment. Null: no Google button.
   */
  googleClientId: string | null;
  /**
   * Whether a new shop's dispatch region is guessed from the IP address it
   * opens from (one lookup per address, at ipapi.co). On in Azure, off
   * locally; REGION_GUESS=on|off overrides it.
   */
  regionGuess: boolean;
  /**
   * Why `x-ms-client-principal` can be believed, under AUTH_MODE=swa.
   *
   * Static Web Apps sets that header, but nothing about the header says so:
   * anyone who can reach the Functions app other than through Static Web Apps
   * can send it and be whoever they like. So it is trusted only where the
   * deployment says why it cannot be forged (SWA_PRINCIPAL_TRUST):
   *
   * - `managed`: the API is Static Web Apps' own managed functions, which have
   *   no address of their own.
   * - `linked`: a linked Functions app whose App Service Authentication is on
   *   and restricted to the Static Web App, so it strips the header from
   *   anything else.
   *
   * Off Azure (the SWA CLI on a laptop) it is `local` and trusted. On Azure
   * with nothing declared it is null, and no principal is accepted at all.
   */
  swaPrincipalTrust: 'managed' | 'linked' | 'local' | null;
  /**
   * The addresses this site is served at, for the absolute links in share
   * cards and for fetching the page shell those cards are written into.
   *
   * `Host` and `x-forwarded-host` are whatever the caller typed, so a request
   * naming somebody else's server must not put that server into a card - or
   * have its `index.html` served here as ours. PUBLIC_ORIGIN lists the real
   * ones, comma-separated; the first is used for any request that names none
   * of them. An entry may hold one `*` for a single DNS label, which covers a
   * Static Web App's branch and preview environments.
   *
   * Unset on Azure, it is this repository's own Static Web App and its
   * environments. Unset on a laptop it is null, and the request's own host is
   * believed, so the dev server and the tests work at whatever address they
   * run on.
   */
  publicOrigins: string[] | null;
  /**
   * Which environment this deployment is (SITE_ENVIRONMENT), lower-cased:
   * `development`, `production`, or whatever else a deployment calls itself.
   * Anything but `production` puts a standing banner on every page and keeps
   * the pages out of search engines, so a test site is never mistaken for -
   * or found instead of - the real one. Null when unset: no banner.
   */
  siteEnvironment: string | null;
}

export interface VerificationConfig {
  /**
   * Email codes, through free tiers in order: Brevo, then Mailjet, then Resend,
   * each until its daily (or monthly) allowance is spent. Null when no provider
   * is configured; then codes cannot be emailed.
   */
  email: { from: string; fromName: string; providers: EmailProviderConfig[] } | null;
  /**
   * WhatsApp Cloud API. People message `businessNumber`; Meta posts each message
   * to the webhook, signed with `appSecret`. Verifying a
   * number sends nothing back; the access token is only for shipment updates.
   */
  whatsapp: {
    businessNumber: string;
    verifyToken: string;
    appSecret: string;
    accessToken: string | null;
    phoneNumberId: string | null;
  } | null;
  /**
   * Extra UIDAI Secure QR certificates (PEM blocks, or base64 DER separated by commas), on top of the ones
   * shipped in api/assets/uidai. Null: only the shipped ones are used.
   */
  aadhaarCertificate: string | null;
}

/**
 * One free-tier AI service the site holds a key for. `daily` is how many
 * requests the site lets itself send it per day (Pacific time, when free
 * plans reset) - set a little under the plan's own limit, so it is never hit.
 */
export interface FreeAiProvider {
  id: string;
  /** Gemini's own API, or any OpenAI-compatible chat completions API (Groq, OpenRouter, Cerebras, Mistral...). */
  kind: 'gemini' | 'openai';
  /** Gemini: unused. OpenAI-compatible: the full chat completions URL. */
  url: string;
  apiKey: string;
  model: string;
  /** Reads photos ("Scan with AI"). */
  vision: boolean;
  /** Answers the coach chat. */
  chat: boolean;
  daily: number;
}

export type FreeAiConfig = FreeAiProvider[];

/** How many numbered FREE_AI_<n>_* services are looked for. */
const MAX_EXTRA_PROVIDERS = 20;

function flag(name: string, fallback: boolean): boolean {
  const value = env(name)?.toLowerCase();
  if (!value) return fallback;
  return value === 'on' || value === 'true' || value === '1' || value === 'yes';
}

function chatUrl(base: string): string {
  const trimmed = base.replace(/\/+$/, '');
  return /\/chat\/completions$/.test(trimmed) ? trimmed : `${trimmed}/chat/completions`;
}

/**
 * The free AI services, from GEMINI_API_KEY and GROQ_API_KEY and any number
 * of numbered extras - FREE_AI_1_URL, _KEY, _MODEL, and optionally _NAME,
 * _DAILY, _VISION, _CHAT - so another free API is a few settings, not code.
 */
function resolveFreeAi(): FreeAiConfig {
  const providers: FreeAiProvider[] = [];
  const geminiKey = env('GEMINI_API_KEY');
  if (geminiKey) {
    providers.push({
      id: 'gemini', kind: 'gemini', url: '', apiKey: geminiKey,
      // Flash-Lite: the free plan's largest daily allowance, and it answers with boxes.
      model: env('GEMINI_MODEL') ?? 'gemini-flash-lite-latest',
      vision: true, chat: true, daily: limit('GEMINI_DAILY_LIMIT', 450),
    });
  }
  const groqKey = env('GROQ_API_KEY');
  if (groqKey) {
    providers.push({
      id: 'groq', kind: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', apiKey: groqKey,
      model: env('GROQ_MODEL') ?? 'openai/gpt-oss-120b',
      vision: false, chat: true, daily: limit('GROQ_DAILY_LIMIT', 900),
    });
  }
  for (let n = 1; n <= MAX_EXTRA_PROVIDERS; n += 1) {
    const url = env(`FREE_AI_${n}_URL`); const apiKey = env(`FREE_AI_${n}_KEY`); const model = env(`FREE_AI_${n}_MODEL`);
    if (!url || !apiKey || !model) continue;
    providers.push({
      id: (env(`FREE_AI_${n}_NAME`) ?? `free-${n}`).toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      kind: 'openai', url: chatUrl(url), apiKey, model,
      vision: flag(`FREE_AI_${n}_VISION`, false), chat: flag(`FREE_AI_${n}_CHAT`, true),
      daily: limit(`FREE_AI_${n}_DAILY`, 100),
    });
  }
  return providers;
}

export interface VisionConfig {
  apiKey: string;
  model: string;
}

function env(name: string): string | null {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? null : value.trim();
}

function resolveCosmos(): CosmosConfig | null {
  const endpoint = env('COSMOS_ENDPOINT');
  if (!endpoint) return null;
  return {
    endpoint,
    key: env('COSMOS_KEY'),
    database: env('COSMOS_DATABASE') ?? DATABASE_NAME,
  };
}

/**
 * Who operates the marketplace: the accounts ADMIN_EMAILS names, and nobody
 * else, wherever it runs.
 */
function resolveAdmins(): string[] {
  const configured = (env('ADMIN_EMAILS') ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return configured;
}

function resolveStorage(): StorageConfig | null {
  const connectionString = env('STORAGE_CONNECTION_STRING');
  const account = env('STORAGE_ACCOUNT');
  if (!connectionString && !account) return null;
  return {
    account: account ?? '(from connection string)',
    key: env('STORAGE_KEY'),
    connectionString,
  };
}

function resolveVision(): VisionConfig | null {
  const apiKey = env('ANTHROPIC_API_KEY');
  if (!apiKey) return null;
  return { apiKey, model: env('PHOTO_SEARCH_MODEL') ?? 'claude-opus-5-5' };
}

export interface EmailProviderConfig {
  name: 'brevo' | 'mailjet' | 'resend';
  apiKey: string;
  /** Mailjet only: its API secret. */
  secretKey: string | null;
  /** This provider's own verified sender, when it differs from EMAIL_FROM. */
  from: string | null;
  dailyLimit: number;
  monthlyLimit: number | null;
}

function limit(name: string, fallback: number): number {
  const value = Number(env(name));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/**
 * Free allowances as published in 2026: Brevo 300 a day; Mailjet 200 a day and
 * 6,000 a month; Resend 100 a day and 3,000 a month. Each can be overridden
 * (`<NAME>_DAILY_LIMIT`, `<NAME>_MONTHLY_LIMIT`) if a plan changes.
 */
function resolveEmailProviders(): EmailProviderConfig[] {
  const providers: EmailProviderConfig[] = [];
  const brevo = env('BREVO_API_KEY');
  if (brevo) {
    providers.push({
      name: 'brevo', apiKey: brevo, secretKey: null, from: env('BREVO_FROM'),
      dailyLimit: limit('BREVO_DAILY_LIMIT', 300), monthlyLimit: env('BREVO_MONTHLY_LIMIT') ? limit('BREVO_MONTHLY_LIMIT', 9000) : null,
    });
  }
  const mailjetKey = env('MAILJET_API_KEY');
  const mailjetSecret = env('MAILJET_SECRET_KEY');
  if (mailjetKey && mailjetSecret) {
    providers.push({
      name: 'mailjet', apiKey: mailjetKey, secretKey: mailjetSecret, from: env('MAILJET_FROM'),
      dailyLimit: limit('MAILJET_DAILY_LIMIT', 200), monthlyLimit: limit('MAILJET_MONTHLY_LIMIT', 6000),
    });
  }
  const resend = env('RESEND_API_KEY');
  if (resend) {
    providers.push({
      name: 'resend', apiKey: resend, secretKey: null, from: env('RESEND_FROM'),
      dailyLimit: limit('RESEND_DAILY_LIMIT', 100), monthlyLimit: limit('RESEND_MONTHLY_LIMIT', 3000),
    });
  }
  return providers;
}

function resolveVerification(): VerificationConfig {
  const providers = resolveEmailProviders();
  const from = env('EMAIL_FROM');
  const businessNumber = env('WHATSAPP_BUSINESS_NUMBER');
  const verifyToken = env('WHATSAPP_VERIFY_TOKEN');
  const appSecret = env('WHATSAPP_APP_SECRET');
  return {
    // A provider with its own sender can run without EMAIL_FROM; one without needs it.
    email: providers.some((provider) => provider.from ?? from)
      ? {
          from: from ?? '',
          fromName: env('EMAIL_FROM_NAME') ?? 'Figmark',
          providers: providers.filter((provider) => provider.from ?? from),
        }
      : null,
    whatsapp:
      businessNumber && verifyToken && appSecret
        ? {
            // Digits only, as wa.me wants them: 919876543210.
            businessNumber: businessNumber.replace(/\D/g, ''),
            verifyToken,
            appSecret,
            accessToken: env('WHATSAPP_ACCESS_TOKEN'),
            phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
          }
        : null,
    aadhaarCertificate: env('AADHAAR_QR_CERT'),
  };
}

function resolveAuthMode(): AuthMode {
  return env('AUTH_MODE') === 'swa' ? 'swa' : 'mock';
}

/**
 * The signing secret for sessions.
 *
 * Anyone holding it can mint a session for any account, so it must be secret
 * and the same on every worker (requests are spread across them, and a key
 * that differs per worker signs people out on every other request).
 *
 * In order: AUTH_SESSION_SECRET; else a key derived from a credential the
 * deployment already holds (stable, never published); else - only on a
 * developer's machine with no database - the constant below, which is in this
 * repository and therefore forgeable by anyone. Anywhere else with no key
 * material, sessions are switched off ('missing') and sign-in says why, rather
 * than signing tokens with a published value.
 *
 * `/api/health` reports which case is in force.
 */
export type SessionSecretSource = 'configured' | 'derived' | 'development' | 'missing';

const DEV_SESSION_SECRET = 'figmark-dev-insecure-session-secret';

/** True on Azure: App Service and Functions hosts set these, a laptop does not. */
export function runningInAzure(): boolean {
  return Boolean(env('WEBSITE_INSTANCE_ID') ?? env('WEBSITE_SITE_NAME') ?? env('WEBSITE_HOSTNAME'));
}

function resolveSessionSecret(hasRealBackend: boolean): {
  secret: string;
  source: SessionSecretSource;
} {
  const configured = env('AUTH_SESSION_SECRET');
  if (configured) return { secret: configured, source: 'configured' };

  const material = env('COSMOS_KEY') ?? env('STORAGE_KEY') ?? env('STORAGE_CONNECTION_STRING');
  if (material) return { secret: deriveSessionSecret(material), source: 'derived' };

  // A throwaway local run: in-memory data, nobody else can reach it.
  if (!hasRealBackend && !runningInAzure()) return { secret: DEV_SESSION_SECRET, source: 'development' };

  // Deployed with nothing to sign with. Never fall back to the published
  // constant here: the secret is left empty and the auth provider refuses to
  // issue or accept sessions until AUTH_SESSION_SECRET is set.
  return { secret: '', source: 'missing' };
}

function deriveSessionSecret(material: string): string {
  return createHmac('sha256', material).update('figmark-session-v1').digest('hex');
}

/**
 * Every key a session could have been signed with before, other than the
 * current one: AUTH_SESSION_SECRET_PREVIOUS (comma-separated, for a deliberate
 * rotation), the key derived from each credential the deployment holds (any of
 * them may have been the one in force before AUTH_SESSION_SECRET was set or a
 * database was added), and on a developer's machine the development constant.
 * The published constant is never accepted on a deployment.
 */
function resolvePreviousSessionSecrets(current: string, hasRealBackend: boolean): string[] {
  if (!current) return [];
  const keys = [
    ...(env('AUTH_SESSION_SECRET_PREVIOUS') ?? '').split(',').map((key) => key.trim()),
    ...[env('COSMOS_KEY'), env('STORAGE_KEY'), env('STORAGE_CONNECTION_STRING')]
      .filter((material): material is string => Boolean(material))
      .map(deriveSessionSecret),
    !hasRealBackend && !runningInAzure() ? DEV_SESSION_SECRET : '',
  ];
  return [...new Set(keys)].filter((key) => key && key !== current);
}

// Above `config`: a const is unreadable until its line has run, and `config`
// calls resolvePublicOrigins() while it is built. Declared below it, this threw
// on Azure only - the one place the default is read - so the API failed to
// load and every /api route answered 404.
const DEFAULT_PUBLIC_ORIGINS = [
  'https://icy-stone-0498a9900.6.azurestaticapps.net',
  'https://icy-stone-0498a9900-*.6.azurestaticapps.net',
];

const cosmos = resolveCosmos();
const session = resolveSessionSecret(cosmos !== null);

export const config: AppConfig = {
  version: env('BUILD_VERSION') ?? '0.1.0',
  authMode: resolveAuthMode(),
  sessionSecret: session.secret,
  sessionSecretSource: session.source,
  previousSessionSecrets: resolvePreviousSessionSecrets(session.secret, cosmos !== null),
  sessionTtlSeconds: 60 * 60 * 12,
  cosmos,
  storage: resolveStorage(),
  adminEmails: resolveAdmins(),
  vision: resolveVision(),
  freeAi: resolveFreeAi(),
  aiRelay: env('AI_RELAY_URL') && env('AI_RELAY_SECRET')
    ? { url: env('AI_RELAY_URL')!.replace(/\/+$/, ''), secret: env('AI_RELAY_SECRET')! }
    : null,
  verification: resolveVerification(),
  passwordBreachCheck: env('PASSWORD_BREACH_CHECK') ? env('PASSWORD_BREACH_CHECK') === 'on' : runningInAzure(),
  staffMfa: env('STAFF_MFA') ? env('STAFF_MFA') === 'on' : runningInAzure(),
  captcha: env('TURNSTILE_SITE_KEY') && env('TURNSTILE_SECRET_KEY')
    ? { siteKey: env('TURNSTILE_SITE_KEY')!, secretKey: env('TURNSTILE_SECRET_KEY')! }
    : null,
  googleClientId: env('GOOGLE_CLIENT_ID')?.trim() || null,
  regionGuess: env('REGION_GUESS') ? env('REGION_GUESS') === 'on' : runningInAzure(),
  swaPrincipalTrust: resolveSwaTrust(),
  publicOrigins: resolvePublicOrigins(),
  siteEnvironment: env('SITE_ENVIRONMENT')?.toLowerCase() ?? null,
};

function resolvePublicOrigins(): string[] | null {
  const configured = (env('PUBLIC_ORIGIN') ?? '')
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
  if (configured.length > 0) return configured;
  return runningInAzure() ? DEFAULT_PUBLIC_ORIGINS : null;
}

function resolveSwaTrust(): AppConfig['swaPrincipalTrust'] {
  const declared = env('SWA_PRINCIPAL_TRUST')?.toLowerCase();
  if (declared === 'managed' || declared === 'linked') return declared;
  return runningInAzure() ? null : 'local';
}
