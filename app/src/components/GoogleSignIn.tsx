import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError } from '../api';
import { drawGoogleButton } from '../google';
import { haptic } from '../haptics';
import { useSession } from '../session';
import { Field, GoogleG } from '../welcome/parts';
import { useToast } from './Feedback';
import { Icon } from './ui';

/**
 * Continue with Google: one button for new and returning people.
 *
 * Somebody who has an account is signed in there and then. Somebody new is
 * shown the name and email Google gave, agrees to the Terms, and only then
 * does an account exist.
 */
export function GoogleSignIn({ clientId, onUsePassword }: { clientId: string; onUsePassword: () => void }) {
  const { withGoogle } = useSession();
  const toast = useToast();
  const slot = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<{ kind: 'new' | 'code'; credential: string; email: string } | null>(null);
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(credential: string, more: { otp?: string; create?: boolean } = {}) {
    setBusy(true);
    setError(null);
    try {
      const answer = await withGoogle({ credential, ...more, ...(more.create ? { displayName: name.trim(), acceptTerms: agreed } : {}) });
      if (answer.status === 'new') {
        setName(answer.name);
        setAsked({ kind: 'new', credential, email: answer.email });
        return;
      }
      haptic('success');
      const first = answer.user.displayName.split(/\s+/)[0];
      toast(answer.status === 'created' ? `Welcome to Figmark, ${first}! 🎉` : 'Welcome back 👋');
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'mfa_required') {
        setAsked({ kind: 'code', credential, email: '' });
        return;
      }
      setError(err instanceof ApiRequestError ? err.message : 'That did not go through. Check your connection and try again.');
      // An old sign-in cannot be retried: back to the button for a fresh one.
      if (err instanceof ApiRequestError && (err.code === 'google_expired' || err.code === 'google_invalid')) setAsked(null);
    } finally {
      setBusy(false);
    }
  }
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    if (asked || !slot.current) return;
    let gone = false;
    drawGoogleButton(slot.current, clientId, (credential) => { if (!gone) void sendRef.current(credential); })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [asked, clientId]);

  if (asked?.kind === 'code') {
    return (
      <form className="welform" onSubmit={(event) => { event.preventDefault(); void send(asked.credential, { otp }); }}>
        <Field label="Code from your authenticator app">
          <input className="welinput" value={otp} onChange={(e) => setOtp(e.target.value.slice(0, 16))} autoComplete="one-time-code" placeholder="123456" />
        </Field>
        <p className="welfine">Lost your phone? Enter one of your recovery codes instead.</p>
        {error && <p className="welerror" role="alert">{error}</p>}
        <button type="submit" className="welbtn welbtn--primary welbtn--wide" disabled={busy || !otp.trim()}>{busy ? 'Checking…' : 'Sign in'}</button>
      </form>
    );
  }

  if (asked) {
    const create = (event: FormEvent) => {
      event.preventDefault();
      if (name.trim().length < 2) return setError('Enter your name.');
      if (!agreed) return setError('Tick the box to agree to the Terms and create your account.');
      void send(asked.credential, { create: true });
    };
    return (
      <form className="welform" onSubmit={create} noValidate>
        <div className="welgoogle__who">
          <GoogleG />
          <span>{asked.email}</span>
          <button type="button" className="welbtn welbtn--link" onClick={() => { setAsked(null); setError(null); }}>Switch</button>
        </div>
        <Field label="Your name">
          <input className="welinput" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <label className="welcheck">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I am 18 or older and agree to the <a href="/legal/terms" target="_blank" rel="noopener">Terms of Use</a> and
            the <a href="/legal/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span>
        </label>
        {error && <p className="welerror" role="alert">{error}</p>}
        <button type="submit" className="welbtn welbtn--primary welbtn--wide" disabled={busy}>
          {busy ? 'Creating…' : <>Create my account <Icon name="right" size={16} /></>}
        </button>
      </form>
    );
  }

  return (
    <div className="welgoogle">
      {failed
        ? <p className="welerror" role="alert">Google's button did not load here. Some apps' built-in browsers block it: open Figmark in Chrome or Safari, or use your email.</p>
        : <div ref={slot} className="welgoogle__gsi" aria-busy={busy} />}
      {error && <p className="welerror" role="alert">{error}</p>}
      <p className="welfine">New or returning, it is the same button. We only get your name and email.</p>
      <button type="button" className="welbtn welbtn--quiet" onClick={onUsePassword}>Use email and password instead</button>
    </div>
  );
}
