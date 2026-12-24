import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Gender } from '@shared/models';
import { ApiRequestError, api, type VerificationStatus } from '../api';
import { Icon } from '../components/ui';
import { haptic } from '../haptics';
import { readQrFrame, readQrPicture } from '../qr-reader';
import { Field, OtpInput, QrGlyph, TickMark, TickMeter, WhatsAppGlyph } from './parts';

/**
 * The three checks, one screen each: the email code, the WhatsApp message and
 * the Aadhaar QR. Used by the welcome steps after signing up and by
 * /verify afterwards, so somebody who left halfway meets the same screens.
 *
 * Each asks the server and shows what it says; nothing is decided here.
 */
export interface StepProps {
  status: VerificationStatus;
  onChange: (status: VerificationStatus) => void;
  /** Shown as "Do this later"; left out where there is nowhere to go on to. */
  onLater?: () => void;
}

const words = (err: unknown, fallback: string) => (err instanceof ApiRequestError ? err.message : fallback);
const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
/** +91 98765 43210, from however it is stored. */
const spaced = (phone: string | null) => {
  const ten = (phone ?? '').replace(/\D/g, '').slice(-10);
  return ten.length === 10 ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : phone ?? '';
};

/** A step this server cannot run: said plainly, with the way on. */
function NotReady({ what, onLater }: { what: string; onLater?: () => void }) {
  return (
    <div className="welform">
      <div className="welnote"><Icon name="bell" size={16} /><span>{what} is not switched on here yet.
        {onLater ? ' Carry on, and finish it later from Verification.' : ' You can ask for a manual review below.'}</span></div>
      {onLater && <button type="button" className="welbtn welbtn--primary welbtn--wide" onClick={onLater}>Carry on</button>}
    </div>
  );
}

/* ── Email ─────────────────────────────────────────────────────────────── */

export function EmailStep({ status, onChange, onLater, devCode: firstDevCode, problem }: StepProps & {
  /** Only on a local run with no email service: the code, shown on screen. */
  devCode?: string;
  /** Why the first code did not go out, if it did not. */
  problem?: string;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(problem ?? null);
  const [note, setNote] = useState<string | null>(null);
  const [devCode, setDevCode] = useState(firstDevCode);

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onChange((await api.confirmEmailCode(code)).status);
    } catch (err) {
      setError(words(err, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError(null);
    try {
      const sent = await api.sendEmailCode();
      setDevCode(sent.devCode);
      setNote(`A new code is on its way to ${sent.sentTo}.`);
      onChange(sent.status);
    } catch (err) {
      setError(words(err, 'Could not send the code.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="welhead">
        <span className="welhead__icon wel--violet"><Icon name="mail" size={28} /></span>
        <h1>Confirm your email</h1>
        <p>{status.emailCodePending
          ? <>Enter the 6-digit code we sent to <strong>{status.email}</strong>. Check spam if it is not there.</>
          : <>We'll email a 6-digit code to <strong>{status.email}</strong>.</>}</p>
      </div>
      {!status.ready.email ? <NotReady what="Email codes" onLater={onLater} /> : (
        <form className="welform" onSubmit={(event) => void confirm(event)}>
          {status.emailCodePending && <OtpInput value={code} onChange={setCode} label="Email code" />}
          {devCode && <p className="welfine">Local server with no email service: your code is <strong>{devCode}</strong>.</p>}
          {note && <p className="welfine">{note}</p>}
          {error && <p className="welerror" role="alert">{error}</p>}
          {status.emailCodePending && (
            <button type="submit" className="welbtn welbtn--primary welbtn--wide" disabled={busy || code.length !== 6}>Confirm</button>
          )}
          <button type="button" className={`welbtn welbtn--wide ${status.emailCodePending ? 'welbtn--quiet' : 'welbtn--primary'}`} disabled={busy} onClick={() => void resend()}>
            {status.emailCodePending ? 'Send a new code' : 'Send the code'}
          </button>
        </form>
      )}
    </>
  );
}

/* ── WhatsApp ──────────────────────────────────────────────────────────── */

interface Started { link: string; message: string; businessNumber: string; expiresAt: string }

const STARTED_KEY = 'figmark.whatsappVerify';

/**
 * The message already waiting on this account, if this tab made it. Phones
 * often reload the page on the way back from WhatsApp; a new code then would
 * refuse the message just sent.
 */
function savedStart(status: VerificationStatus): Started | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STARTED_KEY) ?? 'null') as Started | null;
    return saved && saved.expiresAt === status.phoneChallenge?.expiresAt && !expired(saved) ? saved : null;
  } catch {
    return null;
  }
}

const expired = (started: Started) => Date.parse(started.expiresAt) < Date.now();

/**
 * The person messages us, rather than us messaging them: one tap opens
 * WhatsApp with the message written, they press send, and the number it came
 * from is the one verified. The page watches for it and moves on by itself.
 */
export function WhatsAppStep({ status, onChange, onLater }: StepProps) {
  const [started, setStarted] = useState<Started | null>(() => savedStart(status));
  const [opened, setOpened] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = status.ready.whatsapp;
  const [putOff, setPutOff] = useState(false);
  // Later still needs a number to go on with; one already saved is enough.
  const later = onLater && (() => (status.phone ? onLater() : setPutOff(true)));

  const start = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const { status: next, ...result } = await api.startWhatsApp();
      try {
        sessionStorage.setItem(STARTED_KEY, JSON.stringify(result));
      } catch {
        /* private browsing: a reload just makes a new message */
      }
      setStarted(result);
      setOpened(false);
      onChange(next);
    } catch (err) {
      setError(words(err, 'Could not start. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }, [onChange]);

  // The message is made as the step opens, so the first tap can open WhatsApp.
  const asked = useRef(false);
  useEffect(() => {
    if (!ready || started || asked.current) return;
    asked.current = true;
    void start();
  }, [ready, started, start]);

  // On a computer, the phone is the other device: a QR opens the same chat there.
  const link = started?.link;
  useEffect(() => {
    setQr(null);
    if (!link || !window.matchMedia?.('(hover: hover) and (min-width: 720px)').matches) return;
    let gone = false;
    void import('qrcode-generator').then(({ default: qrcode }) => {
      if (gone) return;
      const picture = qrcode(0, 'M');
      picture.addData(link);
      picture.make();
      setQr(picture.createDataURL(5, 2));
    }).catch(() => { /* the button still opens WhatsApp */ });
    return () => { gone = true; };
  }, [link]);

  const look = useCallback(async () => {
    try {
      onChange(await api.verifyStatus());
    } catch {
      /* the next look will do */
    }
  }, [onChange]);

  // While a message is out, look for it: every 2.5 seconds for the first 90
  // seconds, easing off to every 15, not at all while the page is hidden, and
  // at once - and quickly again - on return.
  const waiting = started !== null && !status.checks.phone;
  useEffect(() => {
    if (!waiting) return;
    let since = Date.now();
    let delay = 2500;
    let timer: number | undefined;
    const next = () => {
      if (Date.now() - since > 90_000) delay = Math.min(15_000, Math.round(delay * 1.25));
      timer = window.setTimeout(tick, delay);
    };
    const tick = () => {
      if (document.visibilityState === 'visible') void look();
      next();
    };
    next();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      window.clearTimeout(timer);
      since = Date.now();
      delay = 2500;
      tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [waiting, look]);

  const stale = started !== null && expired(started);
  const problem = status.phoneChallenge?.error;
  if (putOff && onLater) return <NumberForLater onChange={onChange} onSaved={onLater} onBack={ready ? () => setPutOff(false) : undefined} />;
  return (
    <>
      <div className="welhead">
        <span className="welhead__icon wel--whatsapp"><WhatsAppGlyph /></span>
        <h1>Verify your WhatsApp</h1>
        <p>{qr
          ? 'You need this to buy. Scan the code, then press send in WhatsApp. No code to type.'
          : 'You need this to buy. Tap the button, then press send in WhatsApp. No code to type.'}</p>
      </div>
      {!ready ? <NotReady what="WhatsApp verification" onLater={later} /> : (
        <div className="welform">
          <div className="welnote"><Icon name="phone" size={16} />
            <span>Planning to sell? Send it from the <strong>mobile linked to your Aadhaar</strong>. The two must match.</span></div>
          {qr && !stale && (
            <div className="welscan">
              <img src={qr} alt="QR code that opens the WhatsApp message on your phone" width={170} height={170} />
              <span>Scan with your phone's camera to open the message there.</span>
            </div>
          )}
          {/* A real link, not window.open: phones block a popup that was not opened by the tap itself. */}
          {started && !stale ? (
            <a className="welbtn welbtn--whatsapp welbtn--wide" href={started.link} target="_blank" rel="noopener noreferrer"
              onClick={() => setOpened(true)}>
              <WhatsAppGlyph /> {qr ? 'Or open WhatsApp here' : 'Verify on WhatsApp'}
            </a>
          ) : (
            <button type="button" className="welbtn welbtn--whatsapp welbtn--wide" disabled={busy} onClick={() => void start()}>
              <WhatsAppGlyph /> {busy ? 'One moment…' : stale ? 'Get a new message' : 'Try again'}
            </button>
          )}
          {problem
            ? <p className="welerror" role="alert">Not verified: {problem}</p>
            : started && !stale && (opened || qr) && (
              <div className="welchecking" role="status"><span className="welchecking__spin" aria-hidden="true" /> Waiting for your message…</div>
            )}
          {error && <p className="welerror" role="alert">{error}</p>}
          {started && !stale && (
            <details className="welpaste">
              <summary>WhatsApp did not open?</summary>
              <p className="welpaste__say">Send this to <strong>{started.businessNumber}</strong> on WhatsApp:</p>
              <code className="welpaste__code">{started.message}</code>
            </details>
          )}
          {later && <button type="button" className="welbtn welbtn--quiet" onClick={later}>Do this later</button>}
        </div>
      )}
    </>
  );
}

/** Putting WhatsApp off: the number is typed instead, and stays unverified until the message is sent. */
function NumberForLater({ onChange, onSaved, onBack }: { onChange: StepProps['onChange']; onSaved: () => void; onBack?: () => void }) {
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!/^[6-9]\d{9}$/.test(phone)) return setError('Enter your 10-digit mobile number.');
    setBusy(true);
    setError(null);
    try {
      onChange((await api.changePhone(phone)).status);
      onSaved();
    } catch (err) {
      setError(words(err, 'Could not save your number. Check your connection and try again.'));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="welhead">
        <span className="welhead__icon wel--whatsapp"><Icon name="phone" size={28} /></span>
        <h1>Add your number for now</h1>
        <p>You can verify it on WhatsApp later. You will need to before you buy.</p>
      </div>
      <form className="welform" onSubmit={(event) => void save(event)} noValidate>
        <Field label="Mobile number" hint="10 digits">
          <div className="welphone">
            <span className="welphone__cc">🇮🇳 +91</span>
            <input className="welinput welphone__input" type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} placeholder="98765 43210"
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10})/, '').slice(0, 10))} />
          </div>
        </Field>
        {error && <p className="welerror" role="alert">{error}</p>}
        <button type="submit" className="welbtn welbtn--primary welbtn--wide" disabled={busy || phone.length !== 10}>{busy ? 'Saving…' : 'Save and continue'}</button>
        {onBack && <button type="button" className="welbtn welbtn--quiet" onClick={onBack}>Verify on WhatsApp now</button>}
      </form>
    </>
  );
}

/* ── Aadhaar ───────────────────────────────────────────────────────────── */

/**
 * Aadhaar by its Secure QR: scan it, upload a picture of it or paste its text,
 * and the server checks UIDAI's signature and that the mobile linked to it is
 * the WhatsApp number just verified. No OTP and no Aadhaar number typed in.
 */
export function AadhaarStep({ status, onChange, onLater }: StepProps) {
  const [consent, setConsent] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const check = useCallback(async (qr: string) => {
    setBusy(true);
    setError(null);
    try {
      onChange((await api.verifyAadhaar(qr)).status);
    } catch (err) {
      haptic('error');
      setError(words(err, 'The check did not go through. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }, [onChange]);

  // The camera, read a few times a second until a QR turns up.
  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } } });
        const video = videoRef.current;
        // Stopped while the permission question was up: let the camera go.
        if (!video || stopped) return stop();
        video.srcObject = stream;
        await video.play();
        for (let attempt = 0; !stopped; attempt += 1) {
          const text = video.videoWidth > 0 ? await readQrFrame(video, attempt) : null;
          if (text && !stopped) {
            setScanning(false);
            void check(text);
            return;
          }
          await pause(350);
        }
      } catch {
        if (stopped) return;
        setError('Could not open the camera. Upload a photo or screenshot of the QR instead.');
        setScanning(false);
      }
    })();
    return () => { stopped = true; stop(); };
  }, [scanning, check]);

  /** The Aadhaar has another mobile on it: move the account to that one, and verify it on WhatsApp again. */
  async function changeNumber() {
    setBusy(true);
    setError(null);
    try {
      onChange((await api.changePhone(other ?? '')).status);
    } catch (err) {
      setError(words(err, 'Could not change the number.'));
    } finally {
      setBusy(false);
    }
  }

  async function fromFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const text = await readQrPicture(file);
      if (text) await check(text);
      else setError('No QR code found in that picture. Crop it to the QR and make sure it is sharp, then try again.');
    } catch {
      setError('That file could not be read as a picture.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="welhead">
        <span className="welhead__icon wel--blue"><TickMark size={28} /></span>
        <h1>Get your blue tick</h1>
        <p>Scan the QR on your Aadhaar. You need it to sell, and it shows buyers you are real.</p>
      </div>
      <TickMeter checks={status.checks} />
      {!status.ready.aadhaar ? <NotReady what="Aadhaar verification" onLater={onLater} /> : (
        <div className="welform">
          <div className="welqrwhere">
            <span className="welqrwhere__code" aria-hidden="true"><QrGlyph /></span>
            <span>
              <strong>Use the large QR code</strong> on your Aadhaar letter, your e-Aadhaar PDF (from myaadhaar.uidai.gov.in)
              or the mAadhaar app. UIDAI signed it, so there is no OTP and no card upload.
            </span>
          </div>
          <div className="welnote"><Icon name="phone" size={16} />
            <span>The mobile linked to your Aadhaar must be your WhatsApp number, <strong>{spaced(status.phone)}</strong>.{' '}
              {other === null && <button type="button" className="welbtn welbtn--link" onClick={() => setOther('')}>Mine is different</button>}</span></div>
          {other !== null && (
            <Field label="Mobile linked to your Aadhaar" hint="You verify it on WhatsApp next">
              <div className="welphone">
                <input className="welinput welphone__input" inputMode="numeric" value={other} placeholder="98765 43210"
                  onChange={(e) => setOther(e.target.value.replace(/\D/g, '').slice(0, 10))} />
                <button type="button" className="welbtn welbtn--outline" disabled={busy || other.length !== 10} onClick={() => void changeNumber()}>Use this</button>
              </div>
            </Field>
          )}
          <label className="welcheck">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I agree to Figmark reading my Aadhaar Secure QR to verify who I am. Figmark keeps only my name, date of birth,
              gender and the last 4 digits of my Aadhaar, and fills in my profile from them - never the full number, my address or my photo.</span>
          </label>

          {scanning ? (
            <div className="welcam">
              <video ref={videoRef} playsInline muted />
              <span className="welcam__frame" aria-hidden="true" />
              <span className="welcam__hint">Hold the QR inside the frame</span>
              <button type="button" className="welbtn welbtn--ghost welbtn--sm welcam__stop" onClick={() => setScanning(false)}>Stop</button>
            </div>
          ) : busy ? (
            <div className="welchecking welchecking--blue" role="status"><span className="welchecking__spin" aria-hidden="true" /> Checking UIDAI's signature…</div>
          ) : (
            <div className="welqrbtns">
              <button type="button" className="welbtn welbtn--primary welbtn--wide" disabled={!consent} onClick={() => { setError(null); setScanning(true); }}>
                <Icon name="camera" size={16} /> Scan with camera
              </button>
              <label className={`welbtn welbtn--outline welbtn--wide${consent ? '' : ' is-off'}`}>
                <Icon name="image" size={16} /> Upload a photo or screenshot
                <input type="file" accept="image/*" hidden disabled={!consent} onChange={(event) => { void fromFile(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
            </div>
          )}
          {!consent && !scanning && <p className="welfine">Tick the box above to scan.</p>}
          {error && <p className="welerror" role="alert">{error}</p>}

          <details className="welpaste">
            <summary>Have the QR's text from another scanner app?</summary>
            <textarea className="welinput welpaste__box" value={pasted} onChange={(e) => setPasted(e.target.value)}
              placeholder="A long number, thousands of digits" rows={3} />
            <button type="button" className="welbtn welbtn--outline welbtn--sm" disabled={!consent || busy || pasted.trim().length < 100}
              onClick={() => void check(pasted.trim())}>Check this</button>
          </details>
          {onLater && <button type="button" className="welbtn welbtn--quiet" onClick={onLater}>Do this later</button>}
        </div>
      )}
    </>
  );
}

const GENDERS: Record<string, string> = { M: 'Male', F: 'Female', T: 'Transgender' };

/** UIDAI writes the date of birth as DD-MM-YYYY, or a year alone on older cards. */
function birthday(raw: string): string {
  const day = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(raw.trim());
  if (!day) return raw;
  return new Date(Number(day[3]), Number(day[2]) - 1, Number(day[1])).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** What the Aadhaar said, once it has passed. Filled in for them, never typed. */
export function AadhaarCard({ aadhaar }: { aadhaar: NonNullable<VerificationStatus['aadhaar']> }) {
  return (
    <div className="welcard">
      <span className="welcard__title">From your Aadhaar <span className="welchip">xxxx xxxx {aadhaar.last4}</span></span>
      <dl className="welcard__rows">
        <div><dt>Name</dt><dd>{aadhaar.name}</dd></div>
        <div><dt>Date of birth</dt><dd>{birthday(aadhaar.dob)}</dd></div>
        <div><dt>Gender</dt><dd>{GENDERS[aadhaar.gender] ?? aadhaar.gender}</dd></div>
      </dl>
      <p className="welfine">Only you see this. We never keep the full number, your address or your photo.</p>
    </div>
  );
}

/* ── Date of birth and gender ──────────────────────────────────────────── */

export interface Details { dob: string; gender: Gender | null }

const FROM_AADHAAR: Record<string, Gender> = { M: 'male', F: 'female', T: 'transgender' };
const GENDER_CHOICES: [Gender, string][] = [['female', 'Female'], ['male', 'Male'], ['transgender', 'Transgender'], ['other', 'Other']];

/** What to start the details with: their own if saved, else what the Aadhaar says. */
export function firstDetails({ details, aadhaar }: VerificationStatus): Details {
  const day = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(aadhaar?.dob.trim() ?? '');
  return {
    dob: details.dob ?? (day ? `${day[3]}-${day[2]}-${day[1]}` : ''),
    gender: details.gender ?? FROM_AADHAAR[aadhaar?.gender.trim().toUpperCase() ?? ''] ?? null,
  };
}

export function DetailsFields({ value, onChange, fromAadhaar }: { value: Details; onChange: (next: Details) => void; fromAadhaar: boolean }) {
  return (
    <>
      <Field label="Date of birth" hint="Optional">
        <input className="welinput" type="date" autoComplete="bday" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} value={value.dob}
          onChange={(e) => onChange({ ...value, dob: e.target.value })} />
      </Field>
      <fieldset className="welgroup">
        <legend>Gender <span className="welfaint">Optional</span></legend>
        <div className="welchips">
          {GENDER_CHOICES.map(([id, label]) => (
            <button key={id} type="button" className={`welpick welpick--sm${value.gender === id ? ' is-on' : ''}`} aria-pressed={value.gender === id}
              onClick={() => onChange({ ...value, gender: value.gender === id ? null : id })}>{label}</button>
          ))}
        </div>
      </fieldset>
      {fromAadhaar && <p className="welfine">Filled in from your Aadhaar. You can change these; the Aadhaar details above stay on record as your verification.</p>}
    </>
  );
}

/** The same two, on their own, for whoever verifies after the welcome steps. */
export function DetailsForm({ status, onChange }: StepProps) {
  const [value, setValue] = useState(() => firstDetails(status));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await api.saveAbout(value);
      onChange(await api.verifyStatus());
      setNote('Saved.');
    } catch (err) {
      setError(words(err, 'Could not save that. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="welform" onSubmit={(event) => void save(event)} noValidate>
      <DetailsFields value={value} onChange={(next) => { setValue(next); setNote(null); }} fromAadhaar={status.aadhaar !== null} />
      {error && <p className="welerror" role="alert">{error}</p>}
      {note && <p className="welfine" role="status">{note}</p>}
      <button type="submit" className="welbtn welbtn--outline welbtn--wide" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
    </form>
  );
}
