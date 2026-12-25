/**
 * Wire contracts shared by the API and the browser app. Keeping them here means
 * a change to a response shape breaks the typecheck on both sides at once.
 */

import type { CancelFlag, ProState } from './billing.js';
import type { UserCapabilities } from './capabilities.js';
import type {
  ForwarderProfile,
  ManagerRights,
  SellerProfile,
  SellerTrustSignals,
  TrustSignals,
  VerificationState,
} from './models.js';

/**
 * The authenticated principal, as every part of the app sees it.
 *
 * This is deliberately provider-agnostic: the mock provider builds it from a
 * seeded user, and a real provider (Entra External ID, Auth0, Clerk) will build
 * the same shape from its own claims. Feature code depends on this type and
 * never on the provider.
 */
export interface AuthUser {
  id: string;
  displayName: string;
  /** The whole name, when only the first is shown to others; null when `displayName` is it. */
  fullName?: string | null;
  /**
   * This person's own handle - their page at `/username`, and the voice they
   * speak in. Null for accounts created before handles existed, which is why
   * there is a screen to claim one.
   */
  username: string | null;
  email: string;
  phone: string | null;
  /**
   * Derived server-side and sent down, so the client never re-implements the
   * rules. Authoritative checks still happen on the API - this is for deciding
   * what to render, not what to permit.
   */
  capabilities: UserCapabilities;
  verification: VerificationState;
  buyerTrust: TrustSignals;
  sellerTrust: SellerTrustSignals;
  /** Non-null once the account has listed something. */
  sellerProfile: SellerProfile | null;
  /** Non-null for accounts that also operate as freight forwarders. */
  forwarderProfile: ForwarderProfile | null;
  /**
   * Non-null when an operator has appointed this account a community manager.
   * The app reads it to offer the Community Service desk; the API checks the
   * row again on every request that acts on it.
   */
  managerRights: ManagerRights | null;
  /** Pro, while this account has it (every store it owns is Pro). */
  pro?: ProState | null;
  /** Set while platform fees are overdue: the account's shop and stores are hidden until paid. */
  feeLock?: { since: string; overdueMinor: number } | null;
  cancelFlag?: CancelFlag | null;
  /** Buying or selling an operator has paused, with the reason they gave. */
  tradePause?: {
    buy: boolean; sell: boolean; reason: string; appealedAt?: string | null;
    /** Who is reviewing the appeal: 'Figmark', or the community manager's name. */
    appealWith?: string | null;
    /** Whether their next appeal is the free one. */
    freeAppeal?: boolean;
  } | null;
  /** Warning signs over a limit (by label), and when this account appealed them; null when none stand. */
  standing?: { warnings: string[]; appealedAt: string | null; appealWith?: string | null; freeAppeal?: boolean } | null;
  /** Whether sign-in asks this account for an authenticator code. */
  mfaEnabled: boolean;
  /** False for an account made with Google that has not set a password. */
  hasPassword: boolean;
  /**
   * Operators and community managers must turn two-factor on before they can
   * act as such; true while this one has not. The app says so where it matters.
   */
  mfaRequired: boolean;
  /** This person's own page, as distinct from their shop's. */
  bio: string;
  photoUrl: string | null;
  coverUrl: string | null;
  tags: string[];
}

export interface LoginRequest {
  /** Email, phone or username; the server normalises and resolves any of them. */
  identifier: string;
  password: string;
  /** For an account with two-factor on: the authenticator code, or a recovery code. */
  otp?: string;
}

export interface SignupRequest {
  displayName: string;
  /** Optional: suggested from the name when left blank. */
  username?: string;
  /**
   * The username is the form's own suggestion, not something typed: a clash
   * found at the last moment is settled with a short tail, not refused.
   */
  usernameSuggested?: boolean;
  email: string;
  password: string;
  /** Ticked "I agree to the Terms and the Privacy Policy". Sign-up is refused without it. */
  acceptTerms?: boolean;
  /** The Turnstile token, when the server asks for a CAPTCHA. */
  captchaToken?: string;
}

export interface LoginResponse {
  user: AuthUser;
  /** Set when the account was created on a store that will not keep it. */
  warning?: string;
  /** Bearer token, for clients that cannot use the session cookie. */
  token: string;
  expiresAt: string;
}

export interface SignupResponse extends LoginResponse {
  /**
   * Whether the email code went out with the account. `devCode` only on a
   * local in-memory run with no email service, where it is shown on screen.
   */
  emailCode: { sent: boolean; devCode?: string; error?: string };
}

export interface GoogleAuthRequest {
  /** The ID token Google's button gave the page. Checked on the server. */
  credential: string;
  /** For an account with two-factor on. */
  otp?: string;
  /** Make the account when there is none: sent once the person has agreed to the Terms. */
  create?: boolean;
  displayName?: string;
  acceptTerms?: boolean;
}

/** Signed in, or `new`: nobody has this Google account yet, so ask before making one. */
export type GoogleAuthResponse =
  | ({ status: 'signed_in' } & LoginResponse)
  | ({ status: 'created' } & SignupResponse)
  | { status: 'new'; name: string; email: string };

export interface MeResponse {
  /** Null when no valid session is present, rather than a 401 - callers render a logged-out view. */
  user: AuthUser | null;
  authMode: AuthMode;
}

export type AuthMode = 'mock' | 'swa';

export type BackendKind = 'cosmos' | 'memory';

/** `/api/health` - proves the frontend -> API -> data/storage path end to end. */
export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  /** Left out for anyone but an operator on a hosted deployment. */
  version?: string;
  /**
   * The deployment's SITE_ENVIRONMENT (`development`, `production`, ...), or
   * null when unset. Anything but `production` is a test site: the app says so
   * on every page and asks search engines not to index it.
   */
  environment: string | null;
  /** ISO-8601 server time. */
  time: string;
  auth: {
    /** Left out for anyone but an operator on a hosted deployment. */
    mode?: AuthMode;
    /** Seeded logins, exposed only while the mock provider is active. */
    demoAccounts: DemoAccount[];
    /** Cloudflare Turnstile's public site key when sign-up asks for a CAPTCHA; null when it does not. */
    captchaSiteKey: string | null;
    /** Google's public client ID when "Continue with Google" is on here; null when it is not. */
    googleClientId: string | null;
    /**
     * Where the session signing key came from. 'development' means the constant
     * published in this repository - sessions are forgeable and this must never
     * be the value in a real deployment. 'missing' means a deployment with no
     * key at all: sign-in is switched off until AUTH_SESSION_SECRET is set.
     */
    sessionSecretSource: 'configured' | 'derived' | 'development' | 'missing';
    /** False when accounts are held in memory and will not survive a restart. */
    accountsDurable: boolean;
  };
  data: {
    backend: BackendKind;
    /**
     * True when a hosted deployment runs on the in-memory store. Each worker
     * then keeps its own copy: an account, listing or order made on one is
     * missing on the rest, so testers see things appear and vanish between
     * page loads. Shared environments belong on Cosmos.
     */
    perWorker?: boolean;
    connected: boolean;
    database: string | null;
    detail: string;
    /**
     * Accounts that can be signed into. Zero means sign-in cannot succeed for
     * anyone, whatever they type; null means the store could not be asked.
     * On a hosted deployment, anyone but an operator sees at most 1: whether
     * there are accounts, not how many.
     */
    signInAccounts: number | null;
    /**
     * Containers the schema declares that the store does not hold. Every
     * request reading one of these fails, so this is the first thing to check
     * when one feature is broken and the rest of the app is fine.
     */
    missingContainers: string[] | null;
  };
  storage: {
    backend: 'azure_blob' | 'memory';
    connected: boolean;
    account: string | null;
    detail: string;
  };
  /**
   * Photo search. Without vision it still finds the same picture, but not the
   * same item in a different one - a narrower feature, not a broken one, so it
   * does not make the deployment degraded.
   */
  photoSearch: {
    vision: boolean;
    detail: string;
  };
  /** Free-tier AI on the site's own keys; without it the app asks Puter (a sign-in). */
  freeAi?: {
    scan: boolean;
    chat: boolean;
    /** Which keys are set and which models answer - for the people running the site. */
    detail?: string;
  };
}

/** A seeded sign-in hint, shown only while the mock provider is active. */
export interface DemoAccount {
  identifier: string;
  label: string;
}

export interface ApiError {
  error: string;
  message: string;
}
