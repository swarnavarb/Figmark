import { HAS_KEYBOARD } from '../keyboard';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { DemoAccount } from '@shared/contracts';
import { checkUsername, suggestUsername, USERNAME_PROBLEMS } from '@shared/handles';
import { ApiRequestError, api } from '../api';
import { ErrorNotice, Icon, useDialog } from '../components/ui';
import { useSession } from '../session';
import { Captcha } from '../components/Captcha';
import { PasswordInput } from '../components/PasswordInput';
import { useToast } from '../components/Feedback';
import { haptic } from '../haptics';
import { AuthTour } from '../components/AuthTour';
import { hasOnboarded } from '../onboarding';

type Mode = 'signin' | 'signup';

/**
 * The single entry point for signed-out visitors.
 *
 * Sign-in takes an email, a phone number or a username - the server normalises
 * and resolves any of them. Sign-up collects the minimum that makes an account usable; ID and
 * bank verification are deferred to the point they actually matter.
 */
export function AuthPage() {
  const [tour, setTour] = useTour();
  return (
    <div className="auth">
      <div className={`auth__panel${tour ? ' auth__panel--tour' : ''}`}>
        {tour ? <AuthTour onSkip={() => setTour(false)} /> : <AuthBrand />}
        <AuthCard />
      </div>
    </div>
  );
}

const TOUR_KEY = 'figmark.authTourSkipped';

/**
 * Whether the slides are showing. Skipped once, they stay skipped for the rest
 * of the visit: somebody who has already read them wants the form, not the
 * pitch, the next time something asks them to sign in.
 */
function useTour(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    // Seen the welcome slides already: signing back in is just the form.
    if (hasOnboarded()) return false;
    try {
      return window.sessionStorage.getItem(TOUR_KEY) !== '1';
    } catch {
      return true;
    }
  });
  return [on, (next: boolean) => {
    setOn(next);
    try {
      if (next) window.sessionStorage.removeItem(TOUR_KEY);
      else window.sessionStorage.setItem(TOUR_KEY, '1');
    } catch {
      // Private windows can refuse storage; the slides just come back next time.
    }
  }];
}

function AuthBrand() {
  return (
    <div className="auth__brand">
      <span className="brand__mark" style={{ width: 44, height: 44, borderRadius: 13 }} aria-hidden="true" />
      <div>
        <h1>Figmark</h1>
        <p className="auth__tag">Pre-orders, verified sellers, tracking you can see.</p>
      </div>
    </div>
  );
}

/**
 * Sign in or sign up, over whatever page the guest is on.
 *
 * Opened by anything that needs an account. It closes itself once they are
 * in (see session.tsx), and since the address never changed they are still
 * on the page they were reading, now able to do the thing they pressed.
 */
export function AuthModal({ reason, mode = 'signup', onClose }: { reason: string | null; mode?: Mode; onClose: () => void }) {
  // Escape, focus kept inside, the page still behind: what every dialog does.
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  const [tour, setTour] = useTour();
  const panel = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheet = useBottomSheet(tour, panel, sheetRef);

  return (
    <div ref={box} tabIndex={-1} className="authpop" role="dialog" aria-modal="true" aria-label="Sign in or create an account"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      onPointerDownCapture={sheet.noteInput} onKeyDownCapture={sheet.noteInput}>
      <div ref={panel} className={`authpop__panel${tour ? ' authpop__panel--tour' : ''}${sheet.active && sheet.open ? ' is-sheet-open' : ''}`}>
        {tour && <AuthTour onSkip={() => setTour(false)} still={sheet.active && sheet.open} />}
        <div ref={sheetRef} className={`authpop__sheet${sheet.active ? ' is-sheet' : ''}${sheet.open ? ' is-open' : ''}${sheet.dragging ? ' is-dragging' : ''}`}
          style={sheet.style} {...sheet.handlers}>
          <div className="authpop__sheethead">
            {tour && (sheet.active ? (
              <button type="button" className="authpop__grip" aria-expanded={sheet.open}
                aria-label={sheet.open ? 'Lower the sign-in form' : 'Raise the sign-in form'} onClick={sheet.toggle} />
            ) : <span className="authpop__grip" aria-hidden="true" />)}
            <button type="button" className="authpop__close" aria-label="Close" onClick={onClose}>✕</button>
            {tour ? <h2 className="authpop__title">Sign in or create a free account</h2> : <AuthBrand />}
            {tour && sheet.active && !sheet.open && <p className="authpop__hint">Swipe up to get started</p>}
          </div>
          {/* Under the sheet's own heading the generic line would only repeat it. */}
          {(reason || !tour) && (
            <p className="authpop__why">🔒 {reason ?? 'Sign in or create a free account to do that.'} You stay on this page.</p>
          )}
          <AuthCard initialMode={mode} />
          {!tour && (
            <button type="button" className="linkbtn authpop__tour" onClick={() => setTour(true)}>
              New here? See what Figmark does for buyers and sellers
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const PHONE = '(max-width: 639px)';

/**
 * The sign-in form as a phone's bottom sheet over the slides: it rests low,
 * showing its heading, and a swipe up (or a tap on the grip, or on any field)
 * raises it to fill the screen. A swipe down on its heading lowers it again.
 * Only on a phone with the slides showing; anywhere else it is a plain panel.
 */
function useBottomSheet(tour: boolean, panel: RefObject<HTMLDivElement>, sheet: RefObject<HTMLDivElement>) {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches);
  const [open, setOpen] = useState(false);
  /** How far below its raised place the sheet rests, in pixels. */
  const [rest, setRest] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; id: number; at: number; base: number; moved: boolean } | null>(null);
  /** A drag ends in a click; this swallows it so a field under the finger is not pressed. */
  const justDragged = useRef(false);
  /** Set once the person has touched or typed: before that, focus moving in is the dialog's own doing. */
  const touched = useRef(false);
  const active = tour && phone;

  useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const update = () => setPhone(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    if (!active) return;
    const measure = () => {
      const box = panel.current;
      const stage = box?.querySelector<HTMLElement>('.authtour__stage');
      const own = sheet.current;
      if (!box || !stage || !own) return;
      const top = box.getBoundingClientRect().top;
      // Over the foot of the slides, but always with enough showing to say what it is.
      const resting = Math.min(stage.getBoundingClientRect().bottom - top - 18, box.clientHeight - 168);
      setRest(Math.max(0, Math.round(resting - own.offsetTop)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (panel.current) observer.observe(panel.current);
    const stage = panel.current?.querySelector('.authtour__stage');
    if (stage) observer.observe(stage);
    return () => observer.disconnect();
  }, [active, panel, sheet]);

  function settle(next: boolean) {
    setOpen(next);
    setDrag(null);
    if (!next) sheet.current?.scrollTo({ top: 0 });
  }

  const handlers = active ? {
    onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      // Raised, the form scrolls; only its heading drags it back down.
      if (open && !(event.target as HTMLElement).closest('.authpop__sheethead')) return;
      start.current = { y: event.clientY, id: event.pointerId, at: performance.now(), base: open ? 0 : rest, moved: false };
    },
    onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
      const from = start.current;
      if (!from || from.id !== event.pointerId) return;
      const dy = event.clientY - from.y;
      if (!from.moved) {
        if (Math.abs(dy) < 6) return;
        from.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      setDrag(Math.min(rest, Math.max(0, from.base + dy)));
    },
    onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
      const from = start.current;
      start.current = null;
      if (!from || from.id !== event.pointerId || !from.moved) return;
      justDragged.current = true;
      window.setTimeout(() => { justDragged.current = false; }, 0);
      const dy = event.clientY - from.y;
      const speed = dy / Math.max(1, performance.now() - from.at);
      // A flick decides it; otherwise it goes where it was dragged more than a third of the way to.
      if (speed < -0.35) settle(true);
      else if (speed > 0.35) settle(false);
      else settle(from.base + dy < rest * 0.66);
    },
    onPointerCancel() {
      start.current = null;
      setDrag(null);
    },
    onClickCapture(event: React.MouseEvent) {
      if (justDragged.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onFocusCapture() {
      if (touched.current && !open) setOpen(true);
    },
  } : {};

  const offset = drag ?? (open ? 0 : rest);
  return {
    active,
    open: active && open,
    dragging: drag !== null,
    style: active ? { transform: `translate3d(0, ${offset}px, 0)` } : undefined,
    handlers,
    toggle: () => settle(!open),
    noteInput: () => { touched.current = true; },
  };
}

function AuthCard({ initialMode = 'signin' }: { initialMode?: Mode }) {
  const { signIn, signUp } = useSession();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState<DemoAccount[]>([]);
  const [durable, setDurable] = useState(true);
  /** Set when the server already knows no sign-in can succeed. */
  const [blocked, setBlocked] = useState<string | null>(null);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  /** Empty means "use the suggestion", which is what the placeholder shows. */
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  /** Whether the username field is unfolded; most people keep the one made from their name. */
  const [pickHandle, setPickHandle] = useState(false);
  /** Showing the password reset form in place of sign-in. */
  const [resetting, setResetting] = useState(false);
  /** Set once the server asks this account for its authenticator code. */
  const [askOtp, setAskOtp] = useState(false);
  const [otp, setOtp] = useState('');
  const [agreed, setAgreed] = useState(false);
  /** Turnstile's site key when the server asks sign-up for a CAPTCHA, and the token it gave. */
  const [captchaKey, setCaptchaKey] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  // The seeded sign-in hint, shown only while the mock provider is active.
  useEffect(() => {
    let cancelled = false;
    void api
      .health()
      .then((health) => {
        if (cancelled) return;
        if (health.auth.mode === 'mock') setDemo(health.auth.demoAccounts);
        setDurable(health.auth.accountsDurable);
        setCaptchaKey(health.auth.captchaSiteKey ?? null);
        // Say why sign-in cannot work before the form is filled in, rather
        // than letting an empty or unreachable database answer a correct
        // password with "that password is wrong".
        if (health.auth.sessionSecretSource === 'missing') {
          setBlocked('Sign-in is temporarily unavailable. Please try again later.');
        } else if (!health.data.connected) {
          setBlocked('Sign-in is temporarily unavailable. Please try again later.');
        } else if (health.data.signInAccounts === 0) {
          setBlocked('Sign-in is temporarily unavailable. Please try again later.');
        } else {
          setBlocked(null);
        }
      })
      .catch(() => {
        // Swallowing this is how a deployment ends up showing neither the demo
        // hint nor a reason, so say something - but nothing about why.
        if (cancelled) return;
        setBlocked('Something went wrong. Please try again in a moment.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // What the server would pick if the field is left alone, and what is wrong
  // with it when it is not.
  // Kept per name, not per render: the fallback has a random tail, and a
  // placeholder that changes on every keystroke elsewhere reads as a glitch.
  const plainSuggestion = useMemo(() => (displayName.trim() ? suggestUsername(displayName) : ''), [displayName]);
  // The first variant of it nobody holds yet, so what is shown is what they get.
  const free = useFreeHandle(mode === 'signup' && !pickHandle ? plainSuggestion : '');
  const suggested = free.base === plainSuggestion && free.handle ? free.handle : plainSuggestion;
  const wanted = username.trim();
  const problem = wanted ? checkUsername(wanted) : null;
  const availability = useUsernameAvailability(mode === 'signup' && !problem ? wanted : '');
  const usernameState: 'idle' | 'checking' | 'free' | 'taken' = !wanted
    ? 'idle'
    : problem
      ? 'taken'
      : availability.name !== wanted || availability.state === 'checking'
        ? 'checking'
        : availability.state === 'unknown' ? 'idle' : availability.state;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signin') await signIn(identifier, password, askOtp ? otp : undefined);
      else if (username.trim()) await signUp({ displayName, username: username.trim(), email, phone, password, acceptTerms: agreed, captchaToken: captchaToken ?? undefined });
      else await signUp({ displayName, username: suggested || undefined, usernameSuggested: true, email, phone, password, acceptTerms: agreed, captchaToken: captchaToken ?? undefined });
      haptic('success');
      const first = displayName.trim().split(/\s+/)[0];
      toast(mode === 'signin' ? 'Welcome back 👋' : `Welcome to Figmark${first ? `, ${first}` : ''}! 🎉`);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'mfa_required') {
        // Not a failure: the password was right and the second step is next.
        setAskOtp(true);
        setError(null);
      } else {
        setError(err instanceof ApiRequestError ? err.message : 'Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  function useDemoAccount(account: DemoAccount) {
    setMode('signin');
    setIdentifier(account.identifier);
    // The label carries the demo password after the separator.
    setPassword(account.label.split('·').pop()?.trim() ?? '');
    setError(null);
  }

  if (resetting) {
    return (
      <div className="card auth__card">
        <ResetPassword initialIdentifier={identifier} onDone={() => setResetting(false)} />
      </div>
    );
  }

  return (
        <div className="card auth__card">
                  <div className="auth__switch" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'signin'}
              className={mode === 'signin' ? 'is-on' : ''} onClick={() => { setMode('signin'); setError(null); }}>
              Sign in
            </button>
            <button type="button" role="tab" aria-selected={mode === 'signup'}
              className={mode === 'signup' ? 'is-on' : ''} onClick={() => { setMode('signup'); setError(null); }}>
              Create account
            </button>
          </div>

          <form className="form" onSubmit={submit}>
            {mode === 'signup' && (
              <>
                <label className="field">
                  <span>Your name</span>
                  <input value={displayName} onChange={(e) => setDisplayName(e.target.value)}
                    autoComplete="name" placeholder="Arjun Mehta" required />
                </label>
                <label className="field">
                  <span>Mobile (WhatsApp)</span>
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel" inputMode="tel" placeholder="+91 98765 43210" required />
                  <span className="field__hint">Use the number you have on WhatsApp.</span>
                </label>
                <label className="field">
                  <span>Email</span>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email" placeholder="you@example.com" required />
                  <span className="field__hint">We email you a code to confirm it.</span>
                </label>
              </>
            )}

            {mode === 'signin' && (
              <label className="field">
                <span>Email, phone or username</span>
                <input value={identifier} onChange={(e) => setIdentifier(e.target.value)}
                  autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="you@example.com or arjunmehta" required />
              </label>
            )}

            <label className="field">
              <span>Password</span>
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                placeholder={mode === 'signup' ? 'At least 8 characters' : ''} required />
              {mode === 'signup' && (
                <span className="field__hint">At least 8 characters, without your name, username or email in it.</span>
              )}
              {mode === 'signin' && (
                <button type="button" className="linkbtn auth__forgot" onClick={() => { setResetting(true); setError(null); }}>
                  Forgot your password?
                </button>
              )}
            </label>

            {mode === 'signin' && askOtp && (
              <label className="field">
                <span>Code from your authenticator app</span>
                <input value={otp} onChange={(e) => setOtp(e.target.value.slice(0, 16))} autoFocus={HAS_KEYBOARD}
                  inputMode="text" autoComplete="one-time-code" placeholder="123456" required />
                <span className="field__hint">Lost your phone? Enter one of your recovery codes instead.</span>
              </label>
            )}

            {mode === 'signup' && (
              <>
                {/* Your address here. Left alone it is taken from your name,
                    because nobody should be stopped at the door by it - so it
                    stays folded away until somebody wants to pick their own. */}
                <button type="button" className="disclose" aria-expanded={pickHandle}
                  onClick={() => setPickHandle(!pickHandle)}>
                  <Icon name={pickHandle ? 'down' : 'right'} size={14} />
                  {pickHandle ? 'Username' : <>Suggested username: <code>@{wanted || suggested || 'yourname'}</code></>}
                  <span className="faint">optional, change it any time</span>
                </button>
                {pickHandle && (
                  <label className="field">
                    <span className={`handlefield handlefield--${usernameState}`}>
                      <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())}
                        autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                        placeholder={suggested || 'arjunmehta'} aria-label="Username"
                        aria-invalid={usernameState === 'taken'} aria-describedby="signup-username-hint" />
                      <span className="handlefield__status" aria-hidden="true">
                        {usernameState === 'checking' && <span className="handlefield__spin" />}
                        {usernameState === 'free' && <HandleMark ok />}
                        {usernameState === 'taken' && <HandleMark ok={false} />}
                      </span>
                    </span>
                    <span id="signup-username-hint" className={`field__hint handlefield__hint--${usernameState}`} aria-live="polite">
                      {problem
                        ? USERNAME_PROBLEMS[problem]
                        : usernameState === 'checking'
                          ? <>Checking whether <code>@{wanted}</code> is free…</>
                          : usernameState === 'taken'
                            ? availability.reason ?? `@${wanted} is already taken.`
                            : usernameState === 'free'
                              ? <><code>@{wanted}</code> is available. People find you at <code>/{wanted}</code>.</>
                              : <>Left empty, you are <code>@{suggested || 'yourname'}</code>.</>}
                    </span>
                  </label>
                )}
              </>
            )}

            {mode === 'signup' && (
              <label className="auth__consent">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required />
                <span>
                  I am 18 or older and agree to the <a href="/legal/terms" target="_blank" rel="noopener">Terms of Use</a> and
                  the <a href="/legal/privacy" target="_blank" rel="noopener">Privacy Policy</a>.
                </span>
              </label>
            )}

            {mode === 'signup' && captchaKey && <Captcha siteKey={captchaKey} onToken={setCaptchaToken} />}

            {blocked && !error && <p className="notice notice--warn">{blocked}</p>}

            {error && <ErrorNotice message={error} />}

            {mode === 'signup' && !durable && (
              <p className="notice notice--info">
                This server keeps accounts in memory. An account you create here works now but is lost when the
                server restarts, and a server with several workers may not find it on every visit — sign in with
                the demo account below for something that always works.
              </p>
            )}

            <button type="submit" className="btn btn--lg btn--block"
              disabled={busy || (mode === 'signup' && (!agreed || (captchaKey !== null && !captchaToken) || usernameState === 'taken' || usernameState === 'checking'))}>
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <p className="faint auth__legal">
            <a href="/legal/terms" target="_blank" rel="noopener">Terms</a> · <a href="/legal/privacy" target="_blank" rel="noopener">Privacy</a> ·{' '}
            <a href="/legal/grievance" target="_blank" rel="noopener">Grievance Officer</a>
          </p>

          {/* Every seeded sign-in, not just the first: the shop owner and the
              supplier who packs for them see different halves of the same lot,
              and both are worth trying. */}
          {demo.length > 0 && mode === 'signin' && (
            <div className="auth__demo">
              <strong>{demo.length === 1 ? 'Demo account' : 'Demo accounts'}</strong>
              {demo.map((account) => (
                <div key={account.identifier} style={{ marginTop: 10 }}>
                  <div>
                    <code>{account.identifier}</code> · <code>{account.label.split('·').pop()?.trim()}</code>
                  </div>
                  <button type="button" className="btn btn--ghost" style={{ marginTop: 6 }}
                    onClick={() => useDemoAccount(account)}>
                    Fill {account.label.includes('packing') ? 'the packer' : 'the shop owner'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
  );
}

/**
 * A forgotten password: a code to the account's confirmed email, then a new
 * password, which signs in and ends every other session. The first step
 * answers the same whether or not the account exists.
 */
function ResetPassword({ initialIdentifier, onDone }: { initialIdentifier: string; onDone: () => void }) {
  const { resetPassword } = useSession();
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [askOtp, setAskOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.startPasswordReset(identifier);
      setSent(result.message);
      if (result.devCode) setCode(result.devCode);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await resetPassword(identifier, code, password, askOtp ? otp : undefined);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'mfa_required') setAskOtp(true);
      setError(err instanceof ApiRequestError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h2 style={{ margin: 0 }}>Reset your password</h2>
      {sent === null ? (
        <form className="form" onSubmit={send}>
          <p className="faint" style={{ margin: 0 }}>
            We email a code to the address on your account, if it is confirmed.
          </p>
          <label className="field">
            <span>Email, phone or username</span>
            <input value={identifier} onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
          </label>
          {error && <ErrorNotice message={error} />}
          <button type="submit" className="btn btn--lg btn--block" disabled={busy}>
            {busy ? 'Please wait…' : 'Email me a code'}
          </button>
        </form>
      ) : (
        <form className="form" onSubmit={confirm}>
          <p className="notice notice--info" role="status">{sent}</p>
          <label className="field">
            <span>Code from the email</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required />
          </label>
          <label className="field">
            <span>New password</span>
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password" placeholder="At least 8 characters" required />
            <span className="field__hint">Every other device signed in to this account is signed out.</span>
          </label>
          {askOtp && (
            <label className="field">
              <span>Code from your authenticator app</span>
              <input value={otp} onChange={(e) => setOtp(e.target.value.slice(0, 16))} autoComplete="one-time-code" required />
              <span className="field__hint">Or one of your recovery codes.</span>
            </label>
          )}
          {error && <ErrorNotice message={error} />}
          <button type="submit" className="btn btn--lg btn--block" disabled={busy || code.length !== 6}>
            {busy ? 'Please wait…' : 'Set password and sign in'}
          </button>
          <button type="button" className="linkbtn" onClick={() => { setSent(null); setError(null); }}>
            Send a new code
          </button>
        </form>
      )}
      <button type="button" className="linkbtn" onClick={onDone}>Back to sign in</button>
    </div>
  );
}

/**
 * Whether `name` is still free, asked a moment after the typing stops.
 *
 * Each new name cancels the question about the last one, so a slow answer for
 * "arju" can never land on top of the answer for "arjun". A failed check is
 * not a refusal: the server checks again when the account is made.
 */
function useUsernameAvailability(name: string) {
  const [result, setResult] = useState<{ name: string; state: 'checking' | 'free' | 'taken' | 'unknown'; reason: string | null }>(
    { name: '', state: 'free', reason: null },
  );
  useEffect(() => {
    if (!name) return;
    setResult({ name, state: 'checking', reason: null });
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.usernameAvailable(name, controller.signal)
        .then((answer) => setResult({ name, state: answer.available ? 'free' : 'taken', reason: answer.reason }))
        .catch(() => {
          if (!controller.signal.aborted) setResult({ name, state: 'unknown', reason: null });
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [name]);
  return result;
}

/**
 * The suggestion made from a name, or the first variant of it that is free.
 *
 * Tried in order - the plain one, then with a short tail - a moment after the
 * name stops changing. The tails are drawn once per name, so the line under
 * the form does not flicker between guesses. A failed check offers the plain
 * one: the server settles a clash on a suggestion itself.
 */
function useFreeHandle(base: string) {
  const [result, setResult] = useState<{ base: string; handle: string | null }>({ base: '', handle: null });
  useEffect(() => {
    if (!base) return;
    const stem = base.slice(0, 25);
    const tries = [base, ...Array.from({ length: 4 }, () => `${stem}_${Math.random().toString(36).slice(2, 6)}`)];
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      for (const handle of tries) {
        if (checkUsername(handle)) continue;
        const answer = await api.usernameAvailable(handle, controller.signal).catch(() => null);
        if (controller.signal.aborted) return;
        if (!answer || answer.available) {
          setResult({ base, handle });
          return;
        }
      }
      setResult({ base, handle: tries[tries.length - 1]! });
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [base]);
  return result;
}

function HandleMark({ ok }: { ok: boolean }) {
  return (
    <svg className={`handlefield__mark handlefield__mark--${ok ? 'ok' : 'no'}`} viewBox="0 0 20 20" width="20" height="20">
      <circle cx="10" cy="10" r="9" />
      {ok ? <path d="M6 10.4l2.6 2.6L14 7.6" /> : <path d="M7 7l6 6M13 7l-6 6" />}
    </svg>
  );
}
