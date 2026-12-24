import { forgetCards } from './cardMemory';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AuthUser, GoogleAuthRequest, GoogleAuthResponse, SignupResponse } from '@shared/contracts';
import { disablePush } from './push';
import { api, setSessionRejectedHandler, setVerificationRequiredHandler } from './api';
import { motionFollowsAccount } from './motion';

/**
 * The signed-in user, resolved once and shared.
 *
 * Everything reads the session through this context, never through the auth
 * endpoints directly - the same discipline the API keeps behind `AuthService`.
 */
interface SessionValue {
  user: AuthUser | null;
  loading: boolean;
  /** Non-null when the signed-in account is not durably stored. */
  warning: string | null;
  /** True when sessions are signed with the key published in this repository. */
  sessionsInsecure: boolean;
  /**
   * Containers the schema declares that the database does not hold.
   *
   * Every feature reading one is broken, and the only symptom is an error on
   * that one screen — which is how a missing `messages` container went two
   * rounds undiagnosed. Said out loud, in the same banner as the session key.
   */
  missingContainers: string[];
  /** True when a hosted deployment keeps its data in each worker's memory. */
  dataPerWorker: boolean;
  /** The deployment's SITE_ENVIRONMENT, when it names a test site; null on production and when unset. */
  testEnvironment: string | null;
  signIn: (identifier: string, password: string, otp?: string) => Promise<void>;
  /** Sets a new password with an emailed code and signs in with it. */
  resetPassword: (identifier: string, code: string, password: string, otp?: string) => Promise<void>;
  signUp: (body: { displayName: string; username?: string; usernameSuggested?: boolean; email: string; phone: string; password: string; acceptTerms: boolean; captchaToken?: string }) => Promise<void>;
  /** Google's ID token: signs in, makes an account when `create` is sent, or answers `new` and changes nothing. */
  withGoogle: (body: GoogleAuthRequest) => Promise<GoogleAuthResponse>;
  /** Google's client ID for this deployment; null when Google sign-in is off here, undefined until known. */
  googleClientId: string | null | undefined;
  /** True once this visit made the account, so the welcome steps carry on from there. */
  newAccount: boolean;
  signOut: () => Promise<void>;
  /** Sign out on every device this account is signed in on, this one included. */
  signOutEverywhere: () => Promise<void>;
  /** Re-read the principal, after something on it has changed server-side. */
  refresh: () => Promise<void>;
  /**
   * Ask a guest to sign in, in a popup over the page they are on. Anything
   * that needs an account calls this instead of hiding itself; once they are
   * in, the popup closes and they are still on the same page.
   */
  /** `mode` picks the tab it opens on: a "Log in" button opens on Sign in. */
  promptAuth: (reason?: string, mode?: 'signin' | 'signup') => void;
  /**
   * `fn` for somebody signed in; the sign-in popup for a guest. For wrapping
   * the handler of anything interactive.
   */
  gate: <A extends unknown[]>(fn: (...args: A) => unknown, reason?: string) => (...args: A) => void;
  /** Non-null while the sign-in popup is open: why it was asked for. */
  authPrompt: { reason: string | null; mode?: 'signin' | 'signup' } | null;
  closeAuth: () => void;
  /** How the email code went out with a sign-up just made; null otherwise. */
  signupEmail: SignupResponse['emailCode'] | null;
  /**
   * Non-null when the server refused a purchase or a listing because this
   * account has not finished verifying: the message to show with the way out.
   */
  verifyPrompt: VerifyPromptState | null;
  closeVerifyPrompt: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Why buying or selling was refused: verification to finish, or a pause by Figmark's team. */
export interface VerifyPromptState { message: string; paused: boolean }

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  /** Set when sign-up succeeded on a store that will not keep the account. */
  const [warning, setWarning] = useState<string | null>(null);
  const [sessionsInsecure, setSessionsInsecure] = useState(false);
  const [missingContainers, setMissingContainers] = useState<string[]>([]);
  const [dataPerWorker, setDataPerWorker] = useState(false);
  const [testEnvironment, setTestEnvironment] = useState<string | null>(null);
  const [authPrompt, setAuthPrompt] = useState<{ reason: string | null; mode?: 'signin' | 'signup' } | null>(null);
  const [signupEmail, setSignupEmail] = useState<SignupResponse['emailCode'] | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null | undefined>(undefined);
  const [newAccount, setNewAccount] = useState(false);
  const [verifyPrompt, setVerifyPrompt] = useState<VerifyPromptState | null>(null);

  useEffect(() => {
    setVerificationRequiredHandler((message, paused) => setVerifyPrompt({ message, paused: paused === true }));
    return () => setVerificationRequiredHandler(null);
  }, []);
  // Which first screen the next visit opens on: a guest's or a member's (/boot/pages.js).
  useEffect(() => {
    if (loading) return;
    try {
      if (user) localStorage.setItem('figmark:member', '1');
      else localStorage.removeItem('figmark:member');
    } catch {
      // Storage refused: every visit opens on the guest's.
    }
  }, [user, loading]);
  // What one account did to the posts on this device is not the next one's.
  const userId = user?.id ?? null;
  useEffect(() => () => forgetCards(), [userId]);
  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  const loadingRef = useRef(true);
  loadingRef.current = loading;
  /** Set by signing in here, as opposed to a session restored on page load. */
  const justSignedIn = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // Only a clean answer of "nobody" means signed out. A network blip or a 500
    // is the server failing to tell us, not the session ending - retry once,
    // and never turn an error into a logout.
    const resolveSession = async (): Promise<void> => {
      try {
        const result = await api.me();
        if (!cancelled) setUser(result.user);
      } catch {
        try {
          const retry = await api.me();
          if (!cancelled) setUser(retry.user);
        } catch {
          if (!cancelled) setUser(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void resolveSession();

    void api
      .health()
      .then((h) => {
        if (cancelled) return;
        setSessionsInsecure(h.auth.sessionSecretSource === 'development');
        setMissingContainers(h.data.missingContainers ?? []);
        setDataPerWorker(h.data.perWorker === true);
        setGoogleClientId(h.auth.googleClientId ?? null);
        setTestEnvironment(h.environment && h.environment !== 'production' ? h.environment : null);
      })
      .catch(() => { if (!cancelled) setGoogleClientId(null); });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * A single 401 is not proof the session is gone.
   *
   * Requests are spread across workers, and one of them answering 401 while the
   * rest are fine must not destroy a working session - that turns a transient
   * error into "clicking this link logs me out". So confirm with the server
   * before clearing anything: only when /api/auth/me also reports nobody is
   * the session actually over.
   */
  useEffect(() => {
    let checking = false;
    setSessionRejectedHandler((method) => {
      // A guest pressing something that needs an account: ask them to sign
      // in, rather than showing "Authentication required" on the page.
      if (!userRef.current && !loadingRef.current) {
        if (method !== 'GET') setAuthPrompt({ reason: null });
        return;
      }
      if (checking) return;
      checking = true;
      void api
        .me()
        .then((result) => {
          if (result.user) return; // Still signed in; the 401 was not ours to act on.
          setUser(null);
          setWarning(null);
          // They pressed something: offer the way back in there and then,
          // rather than leaving only a refusal on the page.
          if (method !== 'GET') setAuthPrompt({ reason: "You've been signed out. Sign in again to carry on." });
        })
        .catch(() => undefined)
        .finally(() => {
          checking = false;
        });
    });
    return () => setSessionRejectedHandler(null);
  }, []);

  const signIn = useCallback(async (identifier: string, password: string, otp?: string) => {
    // The warning belongs to the account it was raised for, so signing in as
    // someone else must clear it.
    setWarning(null);
    const result = await api.login(identifier, password, otp);
    justSignedIn.current = true;
    setUser(result.user);
    // The sign-in response can carry only the session cookie; this hands out
    // the device cookie that keeps this browser trusted for the account.
    void api.me().catch(() => undefined);
  }, []);

  const resetPassword = useCallback(async (identifier: string, code: string, password: string, otp?: string) => {
    setWarning(null);
    const result = await api.confirmPasswordReset({ identifier, code, password, ...(otp ? { otp } : {}) });
    justSignedIn.current = true;
    setUser(result.user);
    void api.me().catch(() => undefined);
  }, []);

  const signUp = useCallback(async (body: Parameters<SessionValue['signUp']>[0]) => {
    const result = await api.signup(body);
    setWarning(result.warning ?? null);
    setSignupEmail(result.emailCode ?? null);
    setNewAccount(true);
    justSignedIn.current = true;
    setUser(result.user);
    void api.me().catch(() => undefined);
  }, []);

  const withGoogle = useCallback(async (body: GoogleAuthRequest) => {
    const result = await api.google(body);
    if (result.status === 'new') return result;
    setWarning(result.warning ?? null);
    if (result.status === 'created') {
      setSignupEmail(result.emailCode ?? null);
      setNewAccount(true);
    }
    justSignedIn.current = true;
    setUser(result.user);
    void api.me().catch(() => undefined);
    return result;
  }, []);

  const refresh = useCallback(async () => {
    // Only a clean answer replaces the principal: a failure here means the
    // server could not tell us, not that the account changed underneath.
    try {
      const result = await api.me();
      if (result.user) setUser(result.user);
    } catch {
      /* keep what we have */
    }
  }, []);

  const signOut = useCallback(async () => {
    // While still signed in, so the account can let go of this device: the
    // next person to use it must not get this account's notifications.
    await disablePush().catch(() => undefined);
    await api.logout();
    setUser(null);
    setWarning(null);
    setSignupEmail(null);
    setNewAccount(false);
  }, []);

  const signOutEverywhere = useCallback(async () => {
    await disablePush().catch(() => undefined);
    await api.logoutAll();
    setUser(null);
    setWarning(null);
    setSignupEmail(null);
    setNewAccount(false);
  }, []);

  // Motion follows the signed-in account's own choice, else the phone's
  // setting. Waits for the session, so a signed-in reload doesn't flicker.
  const accountId = user?.id ?? null;
  useEffect(() => {
    if (!loading) motionFollowsAccount(accountId);
  }, [accountId, loading]);

  // Signed in: whatever asked for it is now allowed, so the popup goes.
  useEffect(() => {
    if (user) setAuthPrompt(null);
  }, [user]);

  // Just signed in: the page now shows the account's view of it, so it opens
  // at the top rather than wherever the guest view was scrolled to. Once the
  // popup is gone, since it holds the page still while open. A session
  // restored on load is left alone, so a reload keeps its place.
  useEffect(() => {
    if (!user || authPrompt || !justSignedIn.current) return;
    justSignedIn.current = false;
    window.scrollTo(0, 0);
  }, [user, authPrompt]);

  const promptAuth = useCallback((reason?: string, mode?: 'signin' | 'signup') => setAuthPrompt({ reason: reason ?? null, mode }), []);
  const closeAuth = useCallback(() => setAuthPrompt(null), []);
  const closeVerifyPrompt = useCallback(() => setVerifyPrompt(null), []);
  const gate = useCallback(<A extends unknown[]>(fn: (...args: A) => unknown, reason?: string) => (...args: A) => {
    if (userRef.current) {
      void fn(...args);
      return;
    }
    // A click on a link or inside a form must not go on to do the thing anyway.
    const event = args[0] as { preventDefault?: () => void; stopPropagation?: () => void } | undefined;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    setAuthPrompt({ reason: reason ?? null });
  }, []);

  const value = useMemo(
    () => ({
      user, loading, warning, sessionsInsecure, missingContainers, dataPerWorker, testEnvironment, signIn, resetPassword, signUp, withGoogle, googleClientId, newAccount, signOut, signOutEverywhere, refresh,
      promptAuth, gate, authPrompt, closeAuth, signupEmail, verifyPrompt, closeVerifyPrompt,
    }),
    [user, loading, warning, sessionsInsecure, missingContainers, dataPerWorker, testEnvironment, signIn, resetPassword, signUp, withGoogle, googleClientId, newAccount, signOut, signOutEverywhere, refresh,
      promptAuth, gate, authPrompt, closeAuth, signupEmail, verifyPrompt, closeVerifyPrompt],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside a SessionProvider.');
  return value;
}
