import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { maskMobile } from '@shared/verification';
import { ApiRequestError, api, type VerificationStatus } from '../api';
import { ErrorNotice, LoadFailed } from './ui';
import { useSession } from '../session';
import { useToast } from './Feedback';
import { SkelInline } from './PageSkeletons';

/**
 * Where the account's email and phone checks stand, read once for the
 * Settings tab: both sections below say the same thing the Verify page does.
 */
export function useVerifyStatus() {
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setStatus(await api.verifyStatus());
    } catch {
      setStatus(null);
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { status, setStatus, failed, reload: load };
}

/**
 * The email check, finished where it is noticed. An account whose sign-up code
 * was never typed shows "Unverified" everywhere; this is the one place in
 * Settings that says why, and lets the code be sent again and entered here.
 */
export function EmailConfirm({ status, onChanged }: { status: VerificationStatus | null; onChanged: (next: VerificationStatus) => void }) {
  const { refresh } = useSession();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!status) return null;
  if (status.checks.email) {
    return <p className="notice notice--ok" style={{ margin: 0 }}>Confirmed ✓</p>;
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.sendEmailCode();
      setSentTo(result.sentTo);
      if (result.devCode) setCode(result.devCode);
      onChanged(result.status);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send the code.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.confirmEmailCode(code);
      onChanged(result.status);
      await refresh();
      setCode('');
      toast('Email confirmed ✓');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That code did not work.');
    } finally {
      setBusy(false);
    }
  }

  const waiting = sentTo !== null || status.emailCodePending;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="notice notice--warn" style={{ margin: 0 }}>
        <b>Not confirmed yet.</b>{' '}
        {waiting
          ? `Enter the 6-digit code we emailed to ${sentTo ?? status.email}. Until then your account shows as unverified.`
          : 'Confirm it with a code by email. Until then your account shows as unverified.'}
      </p>
      {waiting && (
        <form className="form" onSubmit={confirm}>
          <label className="field">
            <span>Code from the email</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" required />
          </label>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="submit" className="btn" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Confirm my email'}</button>
            <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => void send()}>Send a new code</button>
          </div>
        </form>
      )}
      {!waiting && (
        <button type="button" className="btn" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending…' : 'Send me a code'}
        </button>
      )}
      {error && <ErrorNotice message={error} />}
    </div>
  );
}

/** The phone number on the account, and whether WhatsApp has confirmed it. */
export function PhoneNumberSettings({ verify: { status, failed, reload } }: { verify: ReturnType<typeof useVerifyStatus> }) {
  return (
    <section id="phone" className="card card--pad stack" style={{ marginTop: 18, maxWidth: 560, scrollMarginTop: 80 }}>
      <span className="card__title">Phone number</span>
      {failed ? <LoadFailed what="your phone and email checks" onRetry={() => void reload()} /> : !status ? (
        <span className="stack" style={{ gap: 8 }} role="status" aria-label="Loading"><SkelInline w="70%" h={11} /><SkelInline w={150} h={34} /></span>
      ) : status.checks.phone && status.phone ? (
        <>
          <p className="faint" style={{ margin: 0 }}>
            <b>{maskMobile(status.phone)}</b> · confirmed on WhatsApp ✓. Order updates and sign-in help can reach you here.
          </p>
          <Link to="/verify" className="btn btn--quiet" style={{ justifySelf: 'start' }}>Use a different number</Link>
        </>
      ) : (
        <>
          <p className="faint" style={{ margin: 0 }}>
            {status.phone
              ? <>Your number <b>{maskMobile(status.phone)}</b> is not confirmed yet.</>
              : 'No phone number on your account yet.'}{' '}
            You confirm it by sending one WhatsApp message - buying opens once it and your email are confirmed.
          </p>
          <Link to="/verify" className="btn" style={{ justifySelf: 'start' }}>
            {status.phone ? 'Confirm it on WhatsApp' : 'Add your number'}
          </Link>
        </>
      )}
    </section>
  );
}

/** For an action that asks for the password again, on an account that has none yet: made with Google. */
export function NeedsPassword({ to }: { to: string }) {
  return (
    <p className="notice notice--info" style={{ margin: 0 }}>
      You sign in with Google, so you have no Figmark password yet. <a href="#password">Set one first</a> to {to}.
    </p>
  );
}

/** A first password, for an account made with Google: a code to its email, then the password. */
function SetPassword({ email }: { email: string }) {
  const { resetPassword } = useSession();
  const toast = useToast();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }
  const send = () => run(async () => {
    const { devCode } = await api.startPasswordReset(email);
    if (devCode) setCode(devCode);
    setSent(true);
  }, 'Could not send the code.');
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await resetPassword(email, code, password);
      toast('Password set. Google still works too.');
    }, 'Could not set the password.');
  };

  return (
    <section id="password" className="card card--pad stack" style={{ marginTop: 18, maxWidth: 560, scrollMarginTop: 80 }}>
      <span className="card__title">Password</span>
      <p className="faint" style={{ margin: 0 }}>
        You sign in with Google. A password is a second way in, and is asked for when you change your email, turn on
        two-factor sign-in or delete your account.
      </p>
      {!sent ? (
        <>
          {error && <ErrorNotice message={error} />}
          <button type="button" className="btn" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Email me a code to set one'}
          </button>
        </>
      ) : (
        <form className="form" onSubmit={save}>
          <label className="field">
            <span>Code sent to {email}</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required />
          </label>
          <label className="field">
            <span>New password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
            <span className="field__hint">At least 8 characters. Other devices are signed out.</span>
          </label>
          {error && <ErrorNotice message={error} />}
          <button type="submit" className="btn" style={{ justifySelf: 'start' }} disabled={busy || code.length !== 6 || !password}>
            {busy ? 'Saving…' : 'Set password'}
          </button>
        </form>
      )}
    </section>
  );
}

/** Changing the password: the current one, then the new one twice. Nothing where Google is the only way in. */
export function PasswordSettings() {
  const { user, googleClientId } = useSession();
  if (googleClientId !== null) return null;
  return user && !user.hasPassword ? <SetPassword email={user.email} /> : <ChangePassword />;
}

function ChangePassword() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = again.length > 0 && next !== again;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (next !== again) return;
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      toast('Password changed. Other devices have been signed out.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="password" className="card card--pad stack" style={{ marginTop: 18, maxWidth: 560, scrollMarginTop: 80 }}>
      <span className="card__title">Password</span>
      <p className="faint" style={{ margin: 0 }}>Changing it signs you out on every other device.</p>
      <form className="form" onSubmit={save}>
        <label className="field">
          <span>Current password</span>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </label>
        <label className="field">
          <span>New password</span>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
        </label>
        <label className="field">
          <span>New password again</span>
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required
            aria-invalid={mismatch || undefined} />
        </label>
        {mismatch && <p className="faint" role="alert" style={{ margin: 0 }}>The two new passwords do not match.</p>}
        {error && <ErrorNotice message={error} />}
        <button type="submit" className="btn" style={{ justifySelf: 'start' }} disabled={busy || !current || !next || next !== again}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </section>
  );
}
