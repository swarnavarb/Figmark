import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { BusinessIdKind, ReviewStep } from '@shared/models';
import { BUSINESS_IDS } from '@shared/verification';
import { ApiRequestError, api, type VerificationStatus } from '../api';
import { Select } from '../components/Select';
import { formatDate } from '../format';
import { ErrorNotice, PageError } from '../components/ui';
import { useSession } from '../session';
import { PageLoading, useToast } from '../components/Feedback';
import { SuccessMoment } from '../components/SuccessMoment';
import { haptic } from '../haptics';
import { useNavigate } from 'react-router-dom';
import { Progress, TickMeter } from '../welcome/parts';
import { AadhaarCard, AadhaarStep, DetailsForm, EmailStep, WhatsAppStep } from '../welcome/steps';

/**
 * Verification: email, then WhatsApp, then Aadhaar, one at a time - the same
 * screens as the welcome steps, for whoever put them off.
 *
 * All three open buying and selling - listings, private deals and power sales
 * included - and browsing stays open without them. The one rule people trip
 * on is said before every step it matters to: the WhatsApp number and the
 * Aadhaar-linked mobile must be the same number, because the Aadhaar is
 * matched against the WhatsApp-verified one.
 */
export function VerifyPage() {
  const { user, refresh, signupEmail } = useSession();
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await api.verifyStatus());
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your verification.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toast = useToast();
  const navigate = useNavigate();
  // Which level was just reached, for the moment that marks it.
  const [reached, setReached] = useState<'buy' | 'sell' | null>(null);

  const statusRef = useRef<VerificationStatus | null>(null);
  statusRef.current = status;

  const changed = useCallback((next: VerificationStatus) => {
    const before = statusRef.current;
    if (before) {
      const was = before.checks;
      const now = next.checks;
      const canSellNow = now.email && now.phone && now.aadhaar;
      const canBuyNow = now.email && now.phone;
      if (canSellNow && !(was.email && was.phone && was.aadhaar)) setReached('sell');
      else if (canBuyNow && !(was.email && was.phone)) setReached('buy');
      else if ((now.email && !was.email) || (now.phone && !was.phone)) {
        haptic('success');
        toast(now.email && !was.email ? 'Email verified ✓' : 'WhatsApp number verified ✓');
      }
    }
    setStatus(next);
    // The session carries the capabilities every screen reads; bring it up to date.
    void refresh();
  }, [refresh, toast]);

  if (!user) return null;
  if (error && !status) return <PageError message={error} />;
  if (!status) return <PageLoading />;

  const { checks } = status;
  const done = checks.email && checks.phone && checks.aadhaar;

  const step = !checks.email ? 'email' : !checks.phone ? 'whatsapp' : !checks.aadhaar ? 'aadhaar' : null;

  return (
    <main className="page vfy">
      {reached && (
        <SuccessMoment title={reached === 'sell' ? "You're verified" : 'Ready to buy'}
          body={reached === 'sell'
            ? 'You can buy and sell now, and the blue tick shows beside your name.'
            : 'You can buy on Figmark now. Verify your Aadhaar too whenever you want to sell.'}
          primary={reached === 'sell' ? { label: 'List my first item', onClick: () => navigate('/sell') } : { label: 'Start browsing', onClick: () => navigate('/') }}
          secondary={{ label: 'Stay here', onClick: () => {} }}
          onClose={() => setReached(null)} />
      )}
      <h1>Verification</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {step === null ? 'All done. You can buy and sell, and the blue tick shows beside your name.'
          : step === 'aadhaar' ? 'You can buy now. Verify your Aadhaar to sell too.'
            : 'Email and WhatsApp let you buy. Aadhaar lets you sell. About two minutes in all.'}
      </p>
      <section className="card card--pad vfy__steps">
        <Progress steps={STEPS} step={step} done={STEPS.filter(({ id }) => checks[id === 'whatsapp' ? 'phone' : id]).map(({ id }) => id)} />
        <div className="welstep__body" key={step ?? 'done'}>
          {step === 'email' && <EmailStep status={status} onChange={changed} devCode={signupEmail?.devCode} problem={signupEmail?.error} />}
          {step === 'whatsapp' && <WhatsAppStep status={status} onChange={changed} />}
          {step === 'aadhaar' && <AadhaarStep status={status} onChange={changed} />}
          {step === null && <TickMeter checks={checks} />}
          {status.aadhaar && checks.aadhaar && <AadhaarCard aadhaar={status.aadhaar} />}
          {status.aadhaar && checks.aadhaar && <DetailsForm status={status} onChange={changed} />}
        </div>
      </section>

      {done && <BusinessCard status={status} onChange={changed} />}
      {!done && <ReviewCard status={status} onChange={changed} />}
    </main>
  );
}

/**
 * The green tick, for a shop run by a registered business: its registration
 * number, name and address, which an operator checks against the register.
 * Optional - selling needs none of it.
 */
function BusinessCard({ status, onChange }: { status: VerificationStatus; onChange: (status: VerificationStatus) => void }) {
  const { business } = status;
  const [open, setOpen] = useState(false);
  const [legalName, setLegalName] = useState(business?.legalName ?? '');
  const [idKind, setIdKind] = useState<BusinessIdKind>(business?.idKind ?? 'gstin');
  const [idNumber, setIdNumber] = useState(business?.idNumber ?? '');
  const [address, setAddress] = useState(business?.address ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function run(call: () => Promise<{ status: VerificationStatus }>, said: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await call();
      setOpen(false);
      toast(said);
      onChange(result.status);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card--pad stack" style={{ marginTop: 16 }}>
      <span className="card__title">Registered business?</span>
      {open ? (
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          void run(() => api.requestBusiness({ legalName, idKind, idNumber, address }), 'Sent. We will check your registration.');
        }}>
          {business?.status === 'verified' && (
            <p className="notice notice--warn" style={{ margin: 0 }}>
              Your green tick goes back to blue until we have checked the new details.
            </p>
          )}
          <label className="field">
            <span>Registered business name</span>
            <input value={legalName} maxLength={120} required autoComplete="organization" onChange={(event) => setLegalName(event.target.value)} />
          </label>
          <label className="field">
            <span>Which number do you have?</span>
            <Select value={idKind} onChange={(event) => setIdKind(event.target.value as BusinessIdKind)}>
              {(Object.keys(BUSINESS_IDS) as BusinessIdKind[]).map((kind) => <option key={kind} value={kind}>{BUSINESS_IDS[kind].label}</option>)}
            </Select>
          </label>
          <label className="field">
            <span>{BUSINESS_IDS[idKind].label}</span>
            <input value={idNumber} maxLength={30} required autoCapitalize="characters" autoComplete="off" spellCheck={false}
              placeholder={BUSINESS_IDS[idKind].example} onChange={(event) => setIdNumber(event.target.value.toUpperCase())} />
          </label>
          <label className="field">
            <span>Registered address</span>
            <textarea value={address} maxLength={300} rows={3} required onChange={(event) => setAddress(event.target.value)} />
            <span className="field__hint">Only our team sees these details. Buyers see the green tick.</span>
          </label>
          {error && <ErrorNotice message={error} />}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send for checking'}</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {!business && (
            <p className="faint" style={{ margin: 0 }}>
              Send us your registration details and your shop gets a green tick once we have checked them. This is
              optional: you can sell without it.
            </p>
          )}
          {business?.status === 'pending' && (
            <p className="notice notice--info" style={{ margin: 0 }}>
              We are checking {business.legalName} ({business.idNumber}), sent on {formatDate(business.askedAt)}. You will get a notification with the answer.
            </p>
          )}
          {business?.status === 'verified' && (
            <p className="notice notice--ok" style={{ margin: 0 }}>{business.legalName} is verified. Your shop shows a green tick.</p>
          )}
          {business?.status === 'rejected' && (
            <p className="notice notice--warn" style={{ margin: 0 }}>We could not approve {business.legalName}. {business.note}</p>
          )}
          {error && <ErrorNotice message={error} />}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setOpen(true)}>
              {business ? 'Change details' : 'Add business details'}
            </button>
            {business && (
              <button type="button" className="btn btn--ghost" disabled={busy}
                onClick={() => void run(() => api.withdrawBusiness(), 'Business details removed.')}>Remove</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

const STEPS: { id: 'email' | 'whatsapp' | 'aadhaar'; label: string }[] = [
  { id: 'email', label: 'Email' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'aadhaar', label: 'Aadhaar' },
];

const REVIEW_STEP_LABELS: Record<ReviewStep, string> = {
  email: 'Email',
  whatsapp: 'WhatsApp number',
  aadhaar: 'Aadhaar',
};

/**
 * For someone who cannot finish a check: no WhatsApp, no mobile on their
 * Aadhaar, a step this server cannot run. It asks an operator to look and
 * marks nothing verified; an operator who is satisfied opens buying or
 * selling for them, and the answer arrives as a notification.
 */
function ReviewCard({ status, onChange }: { status: VerificationStatus; onChange: (status: VerificationStatus) => void }) {
  const { checks, review, access } = status;
  const firstStuck: ReviewStep = !checks.email ? 'email' : !checks.phone ? 'whatsapp' : 'aadhaar';
  const [open, setOpen] = useState(false);
  const [stuckOn, setStuckOn] = useState<ReviewStep>(review?.stuckOn ?? firstStuck);
  const [note, setNote] = useState(review?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.requestReview(stuckOn, note);
      setOpen(false);
      toast('Sent. An operator will look at your account.');
      onChange(result.status);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send that.');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      onChange((await api.withdrawReview()).status);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not take it back.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card--pad stack" style={{ marginTop: 16 }}>
      <span className="card__title">Can't finish a step?</span>

      {access.byOperator && (access.canBuy || access.canSell) && (
        <p className="notice notice--ok" style={{ margin: 0 }}>
          An operator reviewed your account: you can {access.canBuy && access.canSell ? 'buy and sell' : access.canSell ? 'sell' : 'buy'}.
          Your page shows the verification ticks only for the checks you finish yourself.
        </p>
      )}

      {review && !open ? (
        <>
          <p className="notice notice--info" style={{ margin: 0 }}>
            You asked for a manual review on {formatDate(review.at)}, stuck on {REVIEW_STEP_LABELS[review.stuckOn]}.
            An operator will look and you will get a notification with the answer. Nothing is marked verified until
            then. Your note: “{review.note}”
          </p>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setOpen(true)}>Edit request</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void withdraw()}>Take it back</button>
          </div>
        </>
      ) : !open ? (
        <>
          <p className="faint" style={{ margin: 0 }}>
            If a check cannot work for you - no WhatsApp, no mobile linked to your Aadhaar, or a step that is not
            switched on here - ask an operator to review your account. They may contact you to confirm who you are.
          </p>
          <button type="button" className="btn btn--ghost" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>
            Ask for a manual review
          </button>
        </>
      ) : (
        <form className="stack" onSubmit={(event) => void send(event)}>
          <label className="field">
            <span>Which step are you stuck on?</span>
            <Select value={stuckOn} onChange={(event) => setStuckOn(event.target.value as ReviewStep)}>
              {(Object.keys(REVIEW_STEP_LABELS) as ReviewStep[]).map((step) => (
                <option key={step} value={step}>{REVIEW_STEP_LABELS[step]}</option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>What is stopping you?</span>
            <textarea value={note} maxLength={500} rows={3} onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. My Aadhaar has no mobile linked and the nearest centre is far away." />
            <span className="field__hint">Don't type your Aadhaar number here.</span>
          </label>
          {error && <ErrorNotice message={error} />}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={busy || note.trim().length < 10}>{busy ? 'Sending…' : 'Send request'}</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
