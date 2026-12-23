import { useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { STORE_KINDS, STORE_KIND_LABELS, applicationChecks, type ApplicationCheck, liveLanes, livePlans, liveOfferings, type StoreKind } from '@shared/service-stores';
import { ApiRequestError, api, type StoreDraft } from '../api';
import { useSession } from '../session';
import { BackLink } from '../components/ScrollManager';
import { EmptyState, ErrorNotice, Icon } from '../components/ui';
import { formatDate } from '../format';
import { LaneTicket, OfferingCard, PlanCard, PortfolioGrid, StatusPill, StoreCover, StoreMark } from '../components/StoreKit';
import { accentStyle } from '../components/storeAccent';
import {
  BasicsSection, BusinessSection, CoverSection, LanesSection, MenuSection, PortfolioSection,
  emptyLane, storeUsernameOf, type SectionProps,
} from '../components/StoreForm';
import type { StoreReviewEvent, StoreStatus } from '@shared/models';
import { PageLoading, useToast } from '../components/Feedback';
import { useDraftUploads } from '../draft-uploads';
import { LOCAL_DRAFT_DAYS, clearLocalDraft, readLocalDraft, sweepLocalDrafts, writeLocalDraft } from '../localDraft';

/**
 * Applying for a service store.
 *
 * A short wizard rather than one long form, because the forwarder's half -
 * lanes, rates, cover - is real work, and a person who has filled in their
 * name should see that they are a third of the way there rather than looking
 * at a scroll bar. Nothing is sent until the last step; the store preview
 * follows them the whole way so they can see what a shop will see.
 */

interface Step { id: string; title: string; hint: string; render: (props: SectionProps) => ReactNode }

const STEPS: Record<StoreKind, Step[]> = {
  forwarder: [
    { id: 'basics', title: 'Your company', hint: 'What shops see first.', render: (p) => <BasicsSection {...p} /> },
    { id: 'business', title: 'Business details', hint: 'For the reviewer, and for shops to reach you.', render: (p) => <BusinessSection {...p} /> },
    { id: 'lanes', title: 'Lanes & rates', hint: 'The routes you run, priced per kilo.', render: (p) => <LanesSection {...p} /> },
    { id: 'cover', title: 'Transit cover', hint: 'Insurance buyers can add to their item. Optional.', render: (p) => <CoverSection {...p} /> },
  ],
  artist: [
    { id: 'basics', title: 'Your studio', hint: 'What buyers see first.', render: (p) => <BasicsSection {...p} /> },
    { id: 'business', title: 'Contact & links', hint: 'For the reviewer, and for buyers to find your work.', render: (p) => <BusinessSection {...p} /> },
    { id: 'menu', title: 'Your menu', hint: 'What you offer, and what it costs from.', render: (p) => <MenuSection {...p} /> },
    { id: 'portfolio', title: 'Portfolio & payment', hint: 'Your best work, and how buyers pay you.', render: (p) => <PortfolioSection {...p} /> },
  ],
};

function freshDraft(kind: StoreKind): StoreDraft {
  return kind === 'forwarder'
    ? { accent: 'aqua', country: 'India', lanes: [emptyLane()], insurance: [], autoAccept: true, links: [] }
    : { accent: 'pink', country: 'India', offerings: [], portfolio: [], specialties: [], acceptingWork: true, links: [] };
}

export function StoreApplyPage() {
  const toast = useToast();
  const { kind: raw } = useParams<{ kind: string }>();
  const kind = (STORE_KINDS as readonly string[]).includes(raw ?? '') ? (raw as StoreKind) : null;
  const { user } = useSession();
  const navigate = useNavigate();
  /** Logo and cover picked here: deleted again if the page is left without sending. */
  const uploads = useDraftUploads();

  const [draft, setDraft] = useState<StoreDraft | null>(null);
  const [status, setStatus] = useState<StoreStatus | null>(null);
  const [history, setHistory] = useState<StoreReviewEvent[]>([]);
  const [at, setAt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** When the copy on this device was last written, once there is one. */
  const [keptAt, setKeptAt] = useState<number | null>(null);
  /** Only what the person typed is kept, not the form as it first loaded. */
  const touched = useRef(false);
  const localKey = kind && user ? `store-apply:${kind}:${user.id}` : null;

  useEffect(() => {
    if (!kind || !user) return;
    let cancelled = false;
    sweepLocalDrafts();
    const key = `store-apply:${kind}:${user.id}`;
    /*
     * The copy on this device, laid over what the server has - but only for an
     * application still being written (never sent, or sent back). Once sent it
     * is the server's, and a stale copy is thrown away.
     */
    const restore = (base: StoreDraft, status: StoreStatus | null) => {
      if (status !== null && status !== 'changes' && status !== 'rejected') { clearLocalDraft(key); return base; }
      const kept = readLocalDraft<{ draft: StoreDraft; at: number }>(key);
      if (!kept) return base;
      setKeptAt(kept.savedAt);
      setAt(kept.value.at ?? 0);
      // Photos are not kept: an upload never sent is deleted when the page is left.
      return { ...base, ...kept.value.draft, logoUrl: base.logoUrl ?? null, coverUrl: base.coverUrl ?? null };
    };
    void api.storeConsole(kind, user.id)
      .then((console) => {
        if (cancelled) return;
        setDraft(restore({ ...console.store }, console.status));
        setStatus(console.status);
        setHistory(console.store.application?.history ?? []);
      })
      .catch(() => !cancelled && setDraft(restore(freshDraft(kind), null)));
    return () => { cancelled = true; };
  }, [kind, user]);

  /* Kept on this device as it is typed, a moment after each change. */
  useEffect(() => {
    if (!localKey || !draft || !touched.current) return;
    const timer = window.setTimeout(() => {
      const { logoUrl: _logo, coverUrl: _cover, application: _application, ...rest } = draft;
      writeLocalDraft(localKey, { draft: rest, at });
      setKeptAt(Date.now());
    }, 600);
    return () => window.clearTimeout(timer);
  }, [localKey, draft, at]);

  const checks = useMemo(() => (kind && draft ? applicationChecks(kind, draft, { applying: true }) : []), [kind, draft]);
  const gaps = checks.filter((check) => check.level === 'needed');

  /*
   * Moving between steps brings the step pills back on screen - just under
   * the top bar - and slides the current pill into view, so a person who
   * pressed Next at the bottom of a long step lands at the top of the next.
   */
  const stepsRef = useRef<HTMLOListElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    const strip = stepsRef.current;
    if (!strip) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 62;
    const top = strip.getBoundingClientRect().top + window.scrollY - nav - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
    const pill = strip.querySelector<HTMLElement>('[aria-current="step"]');
    if (pill) strip.scrollTo({ left: pill.offsetLeft - (strip.clientWidth - pill.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
  }, [at]);

  if (!kind) {
    return <main className="page"><EmptyState icon="◌" title="No such store"><Link to="/services/mine">Back</Link></EmptyState></main>;
  }
  if (!user) {
    return <main className="page"><EmptyState icon="◍" title="Sign in to apply"><Link to="/" className="btn">Sign in</Link></EmptyState></main>;
  }
  if (!draft) return <PageLoading />;

  if (status === 'approved' || status === 'suspended') {
    return (
      <main className="page">
        <EmptyState icon={<Icon name="check" size={26} />} title="Your store is open">
          <Link to="/services/mine" className="btn">Go to All my work</Link>
        </EmptyState>
      </main>
    );
  }

  const steps = STEPS[kind];
  const set = (patch: Partial<StoreDraft>) => { touched.current = true; setDraft((current) => ({ ...current!, ...patch })); };

  /** Throw away the copy on this device and begin again from what the server has. */
  function startOver() {
    if (!kind || !localKey) return;
    if (!window.confirm('Clear everything typed into this application on this device?')) return;
    clearLocalDraft(localKey);
    touched.current = false;
    setKeptAt(null);
    setAt(0);
    navigate(0);
  }
  const reviewing = at >= steps.length;
  const lastDecision = [...history].reverse().find((event) => event.status !== 'pending');

  async function submit() {
    if (!kind || !draft) return;
    setBusy(true);
    setError(null);
    try {
      await api.applyStore(kind, { ...draft, username: storeUsernameOf(draft) });
      setStatus('pending');
      setEditing(false);
      setHistory((current) => [...current, { at: new Date().toISOString(), by: user!.id, status: 'pending', note: status ? 'Sent back for review.' : 'Application sent.' }]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (localKey) clearLocalDraft(localKey);
      touched.current = false;
      setKeptAt(null);
      toast("Application sent. We'll review it shortly.");
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
    } finally {
      setBusy(false);
    }
  }

  /* Sent and waiting: the receipt, not the form. */
  if (status === 'pending' && !editing) {
    return (
      <main className="page sa-page" style={accentStyle(draft.accent)}>
        <BackLink to="/services/mine">Your application</BackLink>
        <section className="sa-sent">
          <span className="sa-sent__seal" aria-hidden="true"><Icon name="send" size={26} /></span>
          <h1>Application sent</h1>
          <p className="muted">
            Figmark reads every {STORE_KIND_LABELS[kind].store.toLowerCase()} application by hand — usually within two
            working days. You will get a notification the moment it is decided.
          </p>
          <StatusPill status="pending" />
        </section>
        <Timeline history={history} />
        <div className="sa-sent__preview">
          <MiniStore kind={kind} draft={draft} />
        </div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
          <button type="button" className="btn btn--ghost" onClick={() => { setEditing(true); setAt(0); }}>Edit application</button>
          <Link to="/services/mine" className="btn btn--quiet">Back to All my work</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page sa-page" style={accentStyle(draft.accent)}>
      <BackLink to="/services/mine">{status ? 'Your application' : `Apply · ${STORE_KIND_LABELS[kind].store}`}</BackLink>
      <header className="sa-head">
        <span className="sa-head__eyebrow">{status ? 'Your application' : 'Apply'} · {STORE_KIND_LABELS[kind].store}</span>
        <h1>{kind === 'forwarder' ? 'Open your forwarding store' : 'Open your artist studio'}</h1>
        <p className="muted">
          {kind === 'forwarder'
            ? 'Shops book you on their lots, your team presses the buttons their route hands you, and their buyers can add your transit cover.'
            : 'Buyers commission you on pieces they bought here. You quote, they pay held or direct, and you ship the finished piece back.'}
        </p>
      </header>

      {lastDecision && (status === 'changes' || status === 'rejected') && (
        <div className={`sa-decision sa-decision--${status}`}>
          <StatusPill status={status} />
          <p>“{lastDecision.note}”</p>
          <span className="faint">Figmark · {formatDate(lastDecision.at)}</span>
        </div>
      )}

      <ol className="sa-steps" aria-label="Steps" ref={stepsRef}>
        {[...steps, { id: 'review', title: 'Review & send', hint: '' }].map((step, index) => {
          // A step left behind with something still needed says so, rather than ticking.
          const owes = index < at && gaps.some((gap) => gap.step === step.id);
          return (
            <li key={step.id}>
              <button type="button" className={`sa-step${index === at ? ' is-on' : ''}${index < at && !owes ? ' is-done' : ''}${owes ? ' is-owing' : ''}`}
                onClick={() => setAt(index)} aria-current={index === at ? 'step' : undefined}
                aria-label={owes ? `${step.title} — something still needed` : undefined}>
                <span className="sa-step__dot">{owes ? '!' : index < at ? <Icon name="check" size={12} /> : index + 1}</span>
                <span className="sa-step__title">{step.title}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {keptAt && (
        <p className="sa-kept faint">
          <Icon name="check" size={12} /> Saved on this device only — kept for {LOCAL_DRAFT_DAYS} days, so you can finish later. Photos need adding again.
          <button type="button" className="btn btn--quiet btn--sm" onClick={startOver}>Start over</button>
        </p>
      )}

      <section className="sa-card">
        {!reviewing ? (
          <>
            <div className="sa-card__head">
              <h2>{steps[at]!.title}</h2>
              <span className="muted">{steps[at]!.hint}</span>
            </div>
            {steps[at]!.render({ kind, draft, set, uploads })}
            <StepChecks checks={checks.filter((check) => check.step === steps[at]!.id)} />
          </>
        ) : (
          <>
            <div className="sa-card__head">
              <h2>Review & send</h2>
              <span className="muted">This is your store as shops and buyers will see it once it is approved.</span>
            </div>
            <MiniStore kind={kind} draft={draft} />
            <ReviewChecks checks={checks} steps={steps} onFix={setAt} />
          </>
        )}
        {error && <ErrorNotice message={error} />}
        <div className="sa-nav">
          <button type="button" className="btn btn--quiet" disabled={at === 0} onClick={() => setAt(at - 1)}>
            <Icon name="left" size={14} /> Back
          </button>
          <span className="sa-progress" aria-hidden="true">
            <span style={{ '--p': `${(Math.min(at, steps.length) / steps.length) * 100}%` } as CSSProperties} />
          </span>
          {reviewing ? (
            // Its own element, not the Next button reused: Next was just pressed, and a
            // pressed button that turns disabled is drawn as working (pressFeedback.ts).
            <button key="send" type="button" className="btn btn--lg" disabled={busy || gaps.length > 0} onClick={() => void submit()}>
              {busy ? 'Sending…' : status ? 'Send for review again' : 'Send application'}
            </button>
          ) : (
            <button key="next" type="button" className="btn" onClick={() => setAt(at + 1)}>
              Next <Icon name="right" size={14} />
            </button>
          )}
        </div>
      </section>
      {status === 'pending' && (
        <p className="faint" style={{ textAlign: 'center', marginTop: 12 }}>
          Editing keeps your place in the queue. <button type="button" className="btn btn--quiet btn--sm" onClick={() => navigate(0)}>Discard changes</button>
        </p>
      )}
    </main>
  );
}

/** The store, compressed: hero, a few lanes or offerings, the cover. */
function MiniStore({ kind, draft }: { kind: StoreKind; draft: StoreDraft }) {
  const name = draft.companyName?.trim() || 'Your store';
  const lanes = liveLanes({ lanes: draft.lanes ?? [] }).filter((lane) => lane.originCountry && lane.destinationCountry);
  const plans = livePlans({ insurance: draft.insurance ?? [] });
  const offerings = liveOfferings({ offerings: draft.offerings ?? [] }).filter((row) => row.name);
  return (
    <div className="sa-mini" style={accentStyle(draft.accent)}>
      <StoreCover kind={kind} coverUrl={draft.coverUrl} accent={draft.accent} />
      <div className="sa-mini__id">
        <StoreMark name={name} logoUrl={draft.logoUrl} accent={draft.accent} size={64} />
        <div>
          <div className="sa-mini__name">{name}</div>
          <div className="muted">{draft.tagline}</div>
          <div className="faint">{[draft.city, draft.country].filter(Boolean).join(', ')}{draft.since ? ` · since ${draft.since}` : ''}</div>
        </div>
      </div>
      {draft.description && <p className="sa-mini__about">{draft.description}</p>}
      {kind === 'forwarder' ? (
        <div className="stack">
          {lanes.slice(0, 3).map((lane) => <LaneTicket key={lane.id} lane={lane} accent={draft.accent} />)}
          {plans.length > 0 && <div className="sa-mini__plans">{plans.map((plan) => <PlanCard key={plan.id} plan={plan} />)}</div>}
        </div>
      ) : (
        <div className="stack">
          <PortfolioGrid pieces={(draft.portfolio ?? []).slice(0, 5)} />
          <div className="sa-mini__menu">{offerings.slice(0, 4).map((row) => <OfferingCard key={row.id} offering={row} />)}</div>
        </div>
      )}
    </div>
  );
}

export function Timeline({ history }: { history: StoreReviewEvent[] }) {
  if (history.length === 0) return null;
  return (
    <ol className="sa-timeline">
      {history.map((event, index) => (
        <li key={`${event.at}-${index}`} className={`sa-timeline__row sa-timeline__row--${event.status}`}>
          <span className="sa-timeline__dot" aria-hidden="true" />
          <span className="sa-timeline__body">
            <StatusPill status={event.status} />
            <span>{event.note}</span>
            <span className="faint">{formatDate(event.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * What this step still lacks, shown under it while it is being filled in:
 * the needed first, then what would make the store easier to choose.
 */
function StepChecks({ checks }: { checks: ApplicationCheck[] }) {
  if (checks.length === 0) return null;
  const needed = checks.filter((check) => check.level === 'needed');
  const suggested = checks.filter((check) => check.level === 'suggested');
  return (
    <div className="sa-hints" aria-live="polite">
      {needed.length > 0 && (
        <div className="sa-hints__group sa-hints__group--needed">
          <b>Still needed</b>
          <ul>{needed.map((check) => <li key={check.text}>{check.text}</li>)}</ul>
        </div>
      )}
      {suggested.length > 0 && (
        <div className="sa-hints__group">
          <b><Icon name="spark" size={13} /> Suggestions</b>
          <ul>{suggested.map((check) => <li key={check.text}>{check.text}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

/** The review's checklist: what blocks sending, then what is worth adding, each with a way back to fix it. */
function ReviewChecks({ checks, steps, onFix }: { checks: ApplicationCheck[]; steps: Step[]; onFix: (index: number) => void }) {
  const needed = checks.filter((check) => check.level === 'needed');
  const suggested = checks.filter((check) => check.level === 'suggested');
  const row = (check: ApplicationCheck) => {
    const index = steps.findIndex((step) => step.id === check.step);
    return (
      <li key={check.text} className="sa-check">
        <span>{check.text}</span>
        {index >= 0 && (
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => onFix(index)}>
            {steps[index]!.title} <Icon name="right" size={12} />
          </button>
        )}
      </li>
    );
  };
  return (
    <div className="stack">
      {needed.length > 0 ? (
        <div className="sa-gaps">
          <b>Needed before you can send it</b>
          <ul className="sa-checks">{needed.map(row)}</ul>
        </div>
      ) : (
        <div className="sa-ready"><Icon name="check" size={16} /> Everything a reviewer needs is here.</div>
      )}
      {suggested.length > 0 && (
        <div className="sa-suggest">
          <b><Icon name="spark" size={14} /> Recommended</b>
          <span className="faint">Not required, but stores with these get chosen more often.</span>
          <ul className="sa-checks">{suggested.map(row)}</ul>
        </div>
      )}
    </div>
  );
}
