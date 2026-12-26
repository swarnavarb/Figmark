import { fullNameOf } from '../../../shared/names';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { SignupAbout } from '@shared/models';
import { suggestUsername } from '@shared/handles';
import { Icon, type IconName } from '../components/ui';
import { PageLoading, useToast } from '../components/Feedback';
import { useSession } from '../session';
import { haptic } from '../haptics';
import { ApiRequestError, api, type VerificationStatus } from '../api';
import { hasOnboarded, markOnboarded, readWelcomeStep, saveWelcomeStep } from '../onboarding';
import { AadhaarCard, AadhaarStep, DetailsFields, EmailStep, WhatsAppStep, type Details } from '../welcome/steps';
import { Field, StepShell, TickMark, TickMeter } from '../welcome/parts';
import { SignInCard } from './AuthPage';
import { TOUR_GROUND, TopStrip } from '../components/TopStrip';
import { WelcomeStory } from './WelcomeStory';

/**
 * The first visit: the story of what Figmark is, then signing up.
 *
 * Google first (or email and password), which makes the account. From there
 * they are signed in, and each step after - WhatsApp, Aadhaar, a little about
 * them - is a check on that account, so leaving halfway loses nothing: /verify
 * picks up the same steps later.
 *
 * Seen once, the story is skipped: coming back opens straight on sign-in. Every
 * screen before the account has a way out to the shop, which anybody can browse.
 */

type Step = 'account' | 'email' | 'whatsapp' | 'aadhaar' | 'profile';
const LABELS: Record<Step, string> = { account: 'Sign in', email: 'Email', whatsapp: 'WhatsApp', aadhaar: 'Aadhaar', profile: 'Profile' };
const listed = (steps: Step[]) => steps.map((id) => ({ id, label: LABELS[id] }));

export function WelcomePage() {
  const { user, loading, newAccount, googleClientId } = useSession();
  const navigate = useNavigate();
  // Somebody can ask for the tour again, from the sign-in popup.
  const asked = (useLocation().state as { tour?: boolean } | null)?.tour === true;
  const [tour, setTour] = useState(() => asked || !hasOnboarded());
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  useEffect(() => { window.scrollTo(0, 0); }, [tour, user]);

  // The steps are for the account just made, here or before a reload; anybody else signed in is done.
  if (user && !newAccount && readWelcomeStep(user.id) === null) return <Navigate to="/" replace />;

  const browse = () => { markOnboarded(); navigate('/', { replace: true }); };
  const back = (
    <button type="button" className="welbtn welbtn--ghost welbtn--sm" onClick={() => setTour(true)}>
      <Icon name="left" size={16} /> See the tour
    </button>
  );
  const icon = <span className="welhead__icon wel--violet"><span className="brand__mark welhead__mark" aria-hidden="true" /></span>;
  const justBrowse = <button type="button" className="welbtn welbtn--quiet" onClick={browse}>Just browse</button>;

  return (
    <div className="wel" data-welcome>
      {/* The tour's own violet, or the steps' dark ground, for the bar under the clock. */}
      <TopStrip colour={tour && !user ? TOUR_GROUND : '#080B12'} />
      <div className="wel__aura" aria-hidden="true" />
      <div className="wel__frame">
        {user ? <JoinSteps /> : loading ? <PageLoading /> : tour ? (
          <WelcomeStory onBrowse={browse} onSignIn={(next) => { markOnboarded(); setMode(next); setTour(false); }} />
        ) : mode === 'signup' ? (
          <StepShell steps={listed(['account', 'whatsapp', 'aadhaar', 'profile'])} step="account" lead={back}>
            <div className="welhead">
              {icon}
              <h1>Join Figmark</h1>
              <p>{googleClientId ? 'It is free. Start with Google.' : 'It is free. Create your account to start.'}</p>
            </div>
            <SignInCard initialMode="signup" />
            {justBrowse}
          </StepShell>
        ) : (
          // Coming back to an account: no steps, since theirs are done.
          <section className="welstep">
            <header className="welstep__bar">{back}</header>
            <div className="welstep__body">
              <div className="welhead">
                {icon}
                <h1>Welcome back</h1>
                <p>Log in to pick up where you left off.</p>
              </div>
              <SignInCard initialMode="signin" />
              {justBrowse}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/** The steps after the account exists. Which one is next is read from the account, not remembered. */
function JoinSteps() {
  const { user, refresh, signupEmail } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved] = useState(() => (user ? readWelcomeStep<Step>(user.id) : null));
  const [later, setLater] = useState<Step[]>(saved?.later ?? []);
  const [finished, setFinished] = useState<{ username: string; hereTo: SignupAbout['hereTo'] } | null>(null);
  // Decided once: a check passing must not redraw the row of steps under them.
  const [askEmail, setAskEmail] = useState<boolean | null>(null);
  const userId = user?.id ?? '';

  const load = useCallback(() => {
    setError(null);
    api.verifyStatus().then((next) => {
      setStatus(next);
      setAskEmail((was) => was ?? !next.checks.email);
    }).catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load your account. Check your connection.'));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { if (!finished) saveWelcomeStep({ userId, later }); }, [userId, later, finished]);

  const changed = useCallback((next: VerificationStatus) => {
    setStatus((was) => {
      if (was && ((next.checks.email && !was.checks.email) || (next.checks.phone && !was.checks.phone) || (next.checks.aadhaar && !was.checks.aadhaar))) {
        haptic('success');
        toast(next.checks.aadhaar ? 'Blue tick earned ✓' : next.checks.phone ? 'WhatsApp verified ✓' : 'Email confirmed ✓');
        void refresh();
      }
      return next;
    });
  }, [refresh, toast]);

  if (!user) return null;
  if (error) {
    return (
      <section className="welstep"><div className="welstep__body">
        <p className="welerror" role="alert">{error}</p>
        <button type="button" className="welbtn welbtn--primary welbtn--wide" onClick={load}>Try again</button>
      </div></section>
    );
  }
  if (!status || askEmail === null) return <PageLoading />;

  const leave = (to: string) => {
    saveWelcomeStep(null);
    navigate(to, { replace: true });
  };
  if (finished) return <DoneStep status={status} name={user.displayName} finished={finished} onLeave={leave} />;

  const steps: Step[] = ['account', ...(askEmail ? ['email' as const] : []), 'whatsapp', 'aadhaar', 'profile'];
  const skip = (step: Step) => () => setLater((was) => [...was, step]);
  const step: Step = !status.checks.email && !later.includes('email') ? 'email'
    : !status.checks.phone && !later.includes('whatsapp') ? 'whatsapp'
      // Aadhaar is matched against the WhatsApp number, so it waits for that one.
      : status.checks.phone && !status.checks.aadhaar && !later.includes('aadhaar') ? 'aadhaar'
        : 'profile';

  return (
    <StepShell steps={listed(steps)} step={step}>
      {step === 'email' && <EmailStep status={status} onChange={changed} onLater={skip('email')} devCode={signupEmail?.devCode} problem={signupEmail?.error} />}
      {step === 'whatsapp' && <WhatsAppStep status={status} onChange={changed} onLater={skip('whatsapp')} />}
      {step === 'aadhaar' && <AadhaarStep status={status} onChange={changed} onLater={skip('aadhaar')} />}
      {step === 'profile' && <ProfileStep status={status} onDone={(done) => { void refresh(); setFinished(done); }} />}
    </StepShell>
  );
}

const HERE_TO: [SignupAbout['hereTo'][number], IconName, string][] = [
  ['buy', 'heart', 'Buy'],
  ['sell', 'box', 'Sell'],
  ['ship', 'plane', 'Ship for others'],
  ['create', 'image', 'Make art'],
];
const INTERESTS = ['Collectibles', 'Anime & figures', 'Fashion', 'Sneakers', 'Beauty', 'Electronics', 'Toys', 'Art & prints', 'Home', 'Books & manga'];
const toggled = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]);

function ProfileStep({ status, onDone }: { status: VerificationStatus; onDone: (done: { username: string; hereTo: SignupAbout['hereTo'] }) => void }) {
  const { user } = useSession();
  const mine = user?.username ?? '';
  const [username, setUsername] = useState(mine);
  const placeholder = useMemo(() => mine || suggestUsername(user?.displayName ?? ''), [mine, user?.displayName]);
  const [hereTo, setHereTo] = useState<SignupAbout['hereTo']>(['buy']);
  const [interests, setInterests] = useState<string[]>([]);
  const [pincode, setPincode] = useState('');
  const [details, setDetails] = useState<Details>({ name: user ? fullNameOf(user) : '', dob: status.details.dob ?? '', gender: status.details.gender });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pincode && !/^[1-9]\d{5}$/.test(pincode)) return setError('A PIN code is 6 digits.');
    if (!status.aadhaar && details.name.trim().length < 2) return setError('Enter your name.');
    setBusy(true);
    setError(null);
    try {
      const wanted = username.trim() || mine;
      const name = wanted !== mine ? (await api.setUsername(wanted)).username : mine;
      await api.saveAbout({ hereTo, interests, pincode, ...(status.aadhaar ? {} : details) });
      haptic('success');
      onDone({ username: name, hereTo });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <>
      <div className="welhead welhead--left">
        <h1>{status.aadhaar ? "You're verified. Last bit!" : 'Almost there'}</h1>
        <p>A few taps so Figmark shows you the right things.</p>
      </div>
      <TickMeter checks={status.checks} />
      {status.aadhaar && <AadhaarCard aadhaar={status.aadhaar} />}
      <form className="welform" onSubmit={(event) => void submit(event)} noValidate>
        <Field label="Username" hint="How people find you">
          <div className="welhandle">
            <span>@</span>
            <input className="welinput" value={username} placeholder={placeholder} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 30))} />
          </div>
        </Field>
        {!status.aadhaar && <DetailsFields value={details} onChange={setDetails} />}
        <fieldset className="welgroup">
          <legend>I'm here to</legend>
          <div className="welchips">
            {HERE_TO.map(([id, icon, label]) => (
              <button key={id} type="button" className={`welpick${hereTo.includes(id) ? ' is-on' : ''}`} aria-pressed={hereTo.includes(id)}
                onClick={() => setHereTo((was) => toggled(was, id))}><Icon name={icon} size={15} /> {label}</button>
            ))}
          </div>
        </fieldset>
        <fieldset className="welgroup">
          <legend>What do you love? <span className="welfaint">Pick a few</span></legend>
          <div className="welchips">
            {INTERESTS.map((item) => (
              <button key={item} type="button" className={`welpick welpick--sm${interests.includes(item) ? ' is-on' : ''}`} aria-pressed={interests.includes(item)}
                onClick={() => setInterests((was) => toggled(was, item))}>{item}</button>
            ))}
          </div>
        </fieldset>
        <Field label="PIN code" hint="Optional, fills in your first address">
          <input className="welinput" inputMode="numeric" autoComplete="postal-code" value={pincode} placeholder="400001"
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </Field>
        {error && <p className="welerror" role="alert">{error}</p>}
        <button type="submit" className="welbtn welbtn--primary welbtn--wide" disabled={busy}>{busy ? 'Saving…' : 'Finish'}</button>
      </form>
    </>
  );
}

function DoneStep({ status, name, finished, onLeave }: {
  status: VerificationStatus; name: string; finished: { username: string; hereTo: SignupAbout['hereTo'] }; onLeave: (to: string) => void;
}) {
  const { checks } = status;
  const ticked = checks.email && checks.phone && checks.aadhaar;
  // The first thing they said they came for, if they can do it yet.
  const next = finished.hereTo.includes('sell') && status.access.canSell ? { label: 'List your first item', to: '/sell' }
    : finished.hereTo.includes('ship') ? { label: 'Set up as a forwarder', to: '/services/apply/forwarder' }
      : finished.hereTo.includes('create') ? { label: 'Open your art studio', to: '/services/apply/artist' }
        : null;
  const say = ticked ? 'Your blue tick is live. You can buy and sell.'
    : checks.email && checks.phone ? 'You can buy now. Verify your Aadhaar any time to sell and get the blue tick.'
      : 'Look around as long as you like. Finish verifying from your profile when you want to buy.';
  return (
    <section className="weldone">
      <div className="welearned__burst" aria-hidden="true" />
      <div className="weldone__card">
        <span className="weldone__avatar">{(name[0] ?? 'F').toUpperCase()}</span>
        <strong className="weldone__name">{name} {ticked && <TickMark size={20} />}</strong>
        <span className="weldone__handle">@{finished.username}</span>
        <ul className="weldone__ticks">
          <li className={checks.email ? 'is-on' : ''}><Icon name="mail" size={13} /> Email</li>
          <li className={checks.phone ? 'is-on' : ''}><Icon name="message" size={13} /> WhatsApp</li>
          <li className={checks.aadhaar ? 'is-on' : ''}><Icon name="check" size={13} /> Aadhaar</li>
        </ul>
      </div>
      <h1>Welcome, {name.split(/\s+/)[0]}! 🎉</h1>
      <p>{say}</p>
      <button type="button" className="welbtn welbtn--primary welbtn--wide" onClick={() => onLeave('/')}>Start exploring <Icon name="right" size={16} /></button>
      {next && <button type="button" className="welbtn welbtn--outline welbtn--wide" onClick={() => onLeave(next.to)}>{next.label}</button>}
    </section>
  );
}
