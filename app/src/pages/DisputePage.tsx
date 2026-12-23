import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '../components/ScrollManager';
import { ManagerMark } from '../components/ManagerBadge';
import { DISPUTE_REASON_LABELS } from '@shared/enums';
import {
  DISPUTE_SUBJECT_LABELS, DISPUTE_TOPIC_LABELS, MAX_ROUNDS, REQUESTABLE_SANCTIONS, disputeStatusLabel, sanctionLabel,
  
} from '@shared/disputes';
import type { DisputeRound, DisputeSanction, DisputeSanctionKind } from '@shared/models';
import { orderMoney } from '@shared/payments';
import { ApiRequestError, api, type DisputeView, type EvidenceDraft } from '../api';
import { ScreenshotPicker } from '../components/DisputeFlows';
import { Avatar, ErrorNotice, useConfirm, PageError } from '../components/ui';
import { formatDateOrdinal, formatMoney, timeAgo } from '../format';
import { PageLoading } from '../components/Feedback';
import '../styles/DisputePage.css';
import { HAS_KEYBOARD } from '../keyboard';

/**
 * One dispute: a three-way thread between the person who raised it, the
 * person it is against, and the community manager deciding the current round.
 *
 * Everything any of them writes, the others read - a decision made on
 * evidence one side never saw is imposed, not decided. Above the thread is
 * what is at stake and where it stands round by round; below it, what this
 * viewer can do now.
 */
export function DisputePage() {
  const { id = '' } = useParams();
  const [data, setData] = useState<DisputeView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(namedAsShops(await api.dispute(id)));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not open this dispute.');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) return <PageError message={error} />;
  if (!data) return <PageLoading />;

  const { dispute, order, parties, role } = data;
  const rounds = dispute.rounds ?? [];
  const current = rounds[rounds.length - 1] ?? null;
  const about = dispute.subjectRef
    ? DISPUTE_SUBJECT_LABELS[dispute.subjectRef.type]
    /* What went wrong, once it was picked; otherwise what it is about. */
    : data.holdsMoney || dispute.reasonCode !== 'other'
      ? DISPUTE_REASON_LABELS[dispute.reasonCode] : DISPUTE_TOPIC_LABELS[dispute.topic ?? 'general'];
  const back = order
    ? { to: `/order/${order.id}`, label: order.itemName }
    : { to: '/disputes', label: 'My disputes' };
  const nameOf = (userId: string) =>
    userId === parties.raiser.id ? parties.raiser.name
      : userId === parties.respondent.id ? parties.respondent.name
      : rounds.find((round) => round.managerId === userId)?.managerName
        ?? rounds.flatMap((round) => round.reassigned ?? []).find((entry) => entry.fromId === userId)?.fromName
        ?? 'Figmark';
  const me = role === 'raiser' ? parties.raiser.id : role === 'respondent' ? parties.respondent.id : null;

  return (
    <main className="page">
      <BackLink to={back.to}>{back.label}</BackLink>

      <div className="page__head dhead">
        <div style={{ minWidth: 0 }}>
          <span className="dhead__kicker">⚖️ Dispute · {about}</span>
          <h1 className="dhead__title">
            <PartyName party={parties.raiser} /><ManagerMark id={parties.raiser.id} /> <span className="faint">vs</span> <PartyName party={parties.respondent} /><ManagerMark id={parties.respondent.id} />
          </h1>
        </div>
        <span className={`badge badge--${dispute.status === 'resolved' ? 'ok' : dispute.status === 'withdrawn' ? '' : 'warn'}`}>
          {dispute.result?.how === 'settled' ? 'Settled' : disputeStatusLabel(dispute.status, role)}
        </span>
      </div>

      <Progress view={data} />
      <Outcome view={data} />

      <div className="card card--pad stack" style={{ marginBottom: 16 }}>
        {dispute.subjectRef && (
          <blockquote className="dthread__quote">
            “{dispute.subjectRef.excerpt}”
            {dispute.subjectRef.link && dispute.subjectState !== 'taken_down' && <> · <Link to={dispute.subjectRef.link}>View it ↗</Link></>}
          </blockquote>
        )}
        {dispute.subjectState && (
          <p className="faint" style={{ margin: 0 }}>
            {dispute.subjectState === 'hidden' && `Hidden from the public while this dispute is open. Once it is sorted it is either taken down or put back up with a new date.`}
            {dispute.subjectState === 'taken_down' && 'Taken down by the community manager\'s decision.'}
            {dispute.subjectState === 'republished' && 'Put back up with a new date once the dispute was sorted.'}
          </p>
        )}
        {order?.managerClosure && (
          <p className="notice notice--info" style={{ margin: 0 }}>
            🔒 {order.managerClosure.byName} closed the order after the round {order.managerClosure.round} decision.
            {dispute.resolvedAt ? '' : ' Escalating the dispute reopens it.'}
          </p>
        )}
        {data.holdsMoney && data.heldMinor !== null && (
          <div className="kv">
            <dt>Held by Figmark</dt>
            <dd>{formatMoney(data.heldMinor, data.currency)}</dd>
          </div>
        )}
        {order && !data.holdsMoney && (
          <p className="faint" style={{ margin: 0 }}>
            {orderMoney(order).paidMinor === 0
              ? 'Nothing was paid on this order, so there is nothing to pay out. A decision here can flag and warn the seller.'
              : 'This purchase was paid without buyer protection, or its protection has ended, so Figmark is not holding '
                + 'the money. A decision here can flag and warn, but cannot move it.'}
          </p>
        )}
        {current && !dispute.resolvedAt && (
          <div className="kv">
            <dt>Round {current.n} of {MAX_ROUNDS}</dt>
            <dd>{current.managerName}<ManagerMark id={current.managerId} /> decides by {formatDateOrdinal(current.decideBy)}</dd>
          </div>
        )}
        {data.overdue && !dispute.resolvedAt && (
          <p className="notice notice--warn" style={{ margin: 0 }}>
            The community manager is past their deadline. Figmark has been asked to reassign it, and if nobody does
            within two days it moves to another manager automatically.
          </p>
        )}
        <Rounds rounds={rounds} currency={data.currency} nameOf={nameOf} parties={parties} closed={Boolean(dispute.resolvedAt)} />
      </div>

      <Thread view={data} me={me} nameOf={nameOf} />

      {dispute.offer && !dispute.resolvedAt && (() => {
        const offer = dispute.offer;
        const fromManager = offer.fromUserId !== parties.raiser.id && offer.fromUserId !== parties.respondent.id;
        const taken = offer.acceptedBy ?? [];
        const mineOffer = offer.fromUserId === me || (role === 'manager' && offer.fromUserId === current?.managerId);
        return (
          <div className="card card--pad stack dchat__offer">
            <span className="card__title">
              🤝 {mineOffer ? (fromManager ? 'Your proposal to both parties' : 'Your settlement offer')
                : fromManager ? `${nameOf(offer.fromUserId)} (community manager) proposed a settlement`
                : `${nameOf(offer.fromUserId)} offered to settle`}
            </span>
            {data.holdsMoney && (
              <div className="kv">
                <dt>Back to the buyer</dt>
                <dd>{formatMoney(offer.refundMinor, data.currency)}</dd>
              </div>
            )}
            {(offer.terms || offer.note) && <p className="muted" style={{ margin: 0 }}>{offer.terms || offer.note}</p>}
            {fromManager && (
              <p className="faint" style={{ margin: 0 }}>
                {[parties.raiser, parties.respondent].map((party) => `${party.name}: ${taken.includes(party.id) ? 'accepted ✓' : 'not yet'}`).join(' · ')}
              </p>
            )}
            <p className="faint" style={{ margin: 0 }}>
              {fromManager
                ? 'It settles the moment both of you accept: nobody wins or loses, and no decision is needed.'
                : 'A settlement ends it with nobody winning or losing, and no community manager needs to confirm it.'}
            </p>
            {data.actions.includes('accept_settlement') && (
              <AcceptButton id={dispute.id} offerId={offer.id} onDone={load} needsBoth={fromManager && taken.length === 0}
                summary={data.holdsMoney ? `${formatMoney(offer.refundMinor, data.currency)} back to the buyer, the rest to the seller` : (offer.terms || offer.note || 'the terms above')} />
            )}
          </div>
        );
      })()}

      {role === 'manager' && !data.actions.includes('decide') && !dispute.resolvedAt && current && !current.decision && (
        <p className="notice notice--info" style={{ marginTop: 16 }}>
          You can decide once {parties.respondent.name} has answered, or when their response window runs out
          {dispute.respondByAt ? ` on ${formatDateOrdinal(dispute.respondByAt)}` : ''}.
        </p>
      )}
      {data.actions.length > 0 && <DisputeActions view={data} onDone={load} />}
    </main>
  );
}

/**
 * A shop in a dispute is named as one - "Axis Twelve (shop)" - everywhere on
 * the page, so nobody mistakes whose record the result lands on. The plain
 * name is kept for the places that already say "shop page".
 */
type Party = DisputeView['parties']['raiser'] & { plain?: string };
function namedAsShops(view: DisputeView): DisputeView {
  const tag = (party: Party): Party => ({ ...party, plain: party.name, name: party.shop ? `${party.name} (shop)` : party.name });
  return { ...view, parties: { ...view.parties, raiser: tag(view.parties.raiser), respondent: tag(view.parties.respondent) } };
}

/** A party's name, opening their profile or shop page - styled exactly as the text around it. */
function PartyName({ party }: { party: Party }) {
  if (!party.handle) return <>{party.name}</>;
  return <Link to={`/${party.handle}`} className="dhead__party">{party.name}</Link>;
}

/** How it ended, or how it stands, in one line at the top. */
function Outcome({ view }: { view: DisputeView }) {
  const { dispute, parties } = view;
  const result = dispute.result;
  if (!result) return null;
  const name = (userId: string | null) =>
    userId === parties.raiser.id ? parties.raiser.name : userId === parties.respondent.id ? parties.respondent.name : 'Nobody';
  const duty = dispute.releaseDuty;
  const pendingRelease = duty
    ? `All three have agreed. Figmark holds the payment until ${duty.managerName} releases it as agreed, by ${formatDateOrdinal(duty.dueBy)}.`
    : 'All three have agreed. A community manager is being assigned to release the held payment.';
  return (
    <div className={`notice ${result.how === 'decided' ? 'notice--info' : ''}`} style={{ marginBottom: 16 }}>
      {result.how === 'decided' && (
        <>
          <b>Final: {name(result.winnerId)} won.</b> Round {result.finalRound}'s decision stands
          {dispute.release ? '.' : view.holdsMoney ? `. ${pendingRelease}` : '.'}
        </>
      )}
      {result.how === 'settled' && (
        <>
          <b>Settled between the two of them.</b> Nobody won or lost.{result.terms ? ` Terms: ${result.terms}` : ''}
          {!dispute.release && view.holdsMoney && ` ${pendingRelease}`}
        </>
      )}
      {dispute.release && (
        <> The held payment was released: {formatMoney(dispute.release.toBuyerMinor, view.currency)} to the buyer, {formatMoney(dispute.release.toSellerMinor, view.currency)} to the seller.</>
      )}
      {result.how === 'withdrawn' && (
        <><b>Withdrawn</b> by {parties.raiser.name}. It counts for nobody{view.holdsMoney ? ', and the payment is held again as before' : ''}.</>
      )}
    </div>
  );
}

/**
 * The conversation, as a group chat between the three of them: your own
 * messages on the right, the others on the left with who they are, and
 * Figmark's own notes (a reassignment) as events in the middle.
 */
function Thread({ view, me, nameOf }: { view: DisputeView; me: string | null; nameOf: (id: string) => string }) {
  const { dispute, parties, role } = view;
  const rounds = dispute.rounds ?? [];
  const current = rounds[rounds.length - 1] ?? null;
  const members = [
    { id: parties.raiser.id, name: parties.raiser.name, tag: 'Raised it' },
    { id: parties.respondent.id, name: parties.respondent.name, tag: 'Against' },
    ...(current ? [{ id: current.managerId, name: current.managerName, tag: 'Community manager' }] : []),
  ];
  return (
    <section className="dchat" aria-label="Dispute conversation">
      <div className="dchat__members">
        {members.map((member) => (
          <span key={member.id} className={`dchat__member${member.tag === 'Community manager' ? ' is-manager' : ''}`}>
            <Avatar name={member.name} size={22} />
            <span>{member.name}{(member.id === me || (role === 'manager' && member.id === current?.managerId)) && ' (you)'}</span>
            <small>{member.tag}</small>
          </span>
        ))}
      </div>
      {dispute.messages.map((message, index) => {
        if (message.authorRole === 'company') {
          return <p key={message.id} className="dnote"><span>{message.body}</span> <span className="faint">· {timeAgo(message.createdAt)}</span></p>;
        }
        const mine = message.authorId === me || (role === 'manager' && message.authorId === current?.managerId);
        const label = nameOf(message.authorId);
        const manager = message.authorRole === 'manager';
        const tag = manager ? 'Community manager'
          : message.authorId === parties.raiser.id ? 'Raised it'
          : message.authorId === parties.respondent.id ? 'Against' : null;
        // A run of messages from one person reads as one turn: the name once.
        const previous = dispute.messages[index - 1];
        const continued = previous && previous.authorId === message.authorId && previous.authorRole !== 'company';
        return (
          <article key={message.id}
            className={`dchat__msg${mine ? ' is-mine' : ''}${manager ? ' is-manager' : ''}${continued ? ' is-continued' : ''}`}>
            {!mine && <span className="dchat__avatar">{!continued && <Avatar name={label} size={30} />}</span>}
            <div className="dchat__col">
              {!continued && !mine && (
                <span className="dchat__who">
                  {label}<ManagerMark id={message.authorId} /> {tag && <span className="dchat__tag">{tag}</span>}
                </span>
              )}
              <div className="dchat__bubble">
                {message.body && <p className="dchat__text">{message.body}</p>}
                {message.evidence.length > 0 && (
                  <div className="evidence">
                    {message.evidence.map((item, i) => {
                      // Only screenshots uploaded here are shown as pictures. An
                      // outside link stays a link, so opening the thread does not
                      // tell somebody else's server who is reading it.
                      const uploaded = Boolean(item.url && item.url.startsWith('/api/photos/'));
                      return (
                        <a key={i} href={item.url ?? '#'} target="_blank" rel="noreferrer noopener"
                          className={`evidence__item${uploaded ? '' : ' evidence__item--link'}`}>
                          {uploaded ? <img src={item.url!} alt={item.caption || 'Evidence'} loading="lazy" />
                            : <span className="evidence__host">🔗 {hostOf(item.url)}</span>}
                          <span className="faint">{item.caption || (uploaded ? 'Screenshot' : 'Outside link')}</span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
              <span className="dchat__time">{timeAgo(message.createdAt)}</span>
            </div>
          </article>
        );
      })}
    </section>
  );
}

/** Each round: who heard it, who paid, and what they decided. */
function Rounds({ rounds, currency, nameOf, parties, closed = false }: {
  rounds: DisputeRound[];
  /** Settled or withdrawn before anyone decided: nothing is waiting any more. */
  closed?: boolean;
  currency: string;
  nameOf: (id: string) => string;
  parties: { raiser: { name: string }; respondent: { name: string } };
}) {
  if (rounds.length === 0) return null;
  return (
    <ol className="drounds">
      {rounds.map((round) => (
        <li key={round.n} className={`drounds__item${round.decision ? ' is-decided' : ''}`}>
          <div className="drounds__head">
            <b>Round {round.n}</b>
            <span className="faint">
              {round.managerName}<ManagerMark id={round.managerId} />
              {round.assignedBy === 'raiser' ? ' · chosen' : round.assignedBy === 'protection' ? ' · assigned to the purchase' : ' · assigned by availability'}
            </span>
          </div>
          <span className="faint">
            {round.payment
              ? `${round.n === 1 ? 'Raised' : 'Escalated'} by ${nameOf(round.payment.payerId)} · paid ${formatMoney(round.payment.amountMinor, round.payment.currency || currency)}`
              : 'Covered by buyer protection'}
          </span>
          {(round.reassigned ?? []).map((entry) => (
            <span key={entry.at} className="faint">Reassigned from {entry.fromName} {entry.by === 'system' ? 'automatically' : 'by Figmark'}</span>
          ))}
          {round.decision ? (
            <p className="drounds__decision">
              <b>In favour of {round.decision.favour === 'raiser' ? parties.raiser.name : parties.respondent.name}.</b>{' '}
              {round.decision.reasoning}
              {round.decision.refundMinor !== null && ` · ${formatMoney(round.decision.refundMinor, currency)} back to the buyer`}
            </p>
          ) : <span className="faint">{closed ? 'Closed before a decision was needed.' : 'Waiting for a decision.'}</span>}
        </li>
      ))}
    </ol>
  );
}

function AcceptButton({ id, offerId, summary, onDone, needsBoth = false }: {
  id: string; offerId?: string; summary: string; onDone: () => Promise<void>;
  /** The manager's proposal, not yet taken by the other party: accepting does not end it yet. */
  needsBoth?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  return (
    <>
      {dialog}
      <button className="btn" style={{ justifySelf: 'start' }} disabled={busy}
        onClick={() => void (async () => {
          const sure = await confirm({
            title: 'Accept this settlement?',
            body: needsBoth
              ? `${summary}. It settles as soon as the other party accepts too. Nobody wins or loses, and it cannot be undone.`
              : `It ends the dispute now: ${summary}. Nobody wins or loses, and it cannot be undone.`,
            action: needsBoth ? 'Accept' : 'Accept and settle',
          });
          if (!sure) return;
          setBusy(true);
          setError(null);
          try {
            await api.disputeAccept(id, offerId);
            await onDone();
          } catch (err) {
            setError(err instanceof ApiRequestError ? err.message : 'Could not accept that.');
            await onDone();
          } finally {
            setBusy(false);
          }
        })()}>
        {busy ? 'Settling…' : needsBoth ? 'Accept this proposal' : 'Accept and settle'}
      </button>
      {error && <ErrorNotice message={error} />}
    </>
  );
}

function hostOf(url: string | null | undefined): string {
  try {
    return url ? new URL(url).hostname : 'link';
  } catch {
    return 'link';
  }
}

/**
 * Where it stands, as steps: raised, each round, final. The current step is
 * lit, so anybody opening it knows at a glance what happens next.
 */
function Progress({ view }: { view: DisputeView }) {
  const { dispute } = view;
  const rounds = dispute.rounds ?? [];
  if (rounds.length === 0) return null;
  const closed = Boolean(dispute.resolvedAt);
  const steps = [
    { key: 'raised', label: 'Raised', done: true, on: false },
    ...rounds.map((round, index) => ({
      key: `r${round.n}`,
      label: `Round ${round.n}`,
      done: Boolean(round.decision) || closed,
      on: !closed && index === rounds.length - 1,
    })),
    { key: 'final', label: dispute.result?.how === 'settled' ? 'Settled' : dispute.result?.how === 'withdrawn' ? 'Withdrawn' : 'Final', done: closed, on: false },
  ];
  return (
    <ol className="dsteps" aria-label="Progress">
      {steps.map((step) => (
        <li key={step.key} className={`dsteps__step${step.done ? ' is-done' : ''}${step.on ? ' is-on' : ''}`}>
          <span className="dsteps__dot" aria-hidden="true">{step.done ? '✓' : ''}</span>
          <span>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Write, settle, agree, withdraw, escalate - and, for the manager, decide and,
 * once all three agree, release the held payment.
 */
function DisputeActions({ view, onDone }: { view: DisputeView; onDone: () => Promise<void> }) {
  const { dispute, actions } = view;
  const [body, setBody] = useState('');
  const [shots, setShots] = useState<EvidenceDraft[]>([]);
  const [offering, setOffering] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [refund, setRefund] = useState('');
  const [terms, setTerms] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  async function run(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    setError(null);
    try {
      await fn();
      await onDone();
      setBody('');
      setShots([]);
      setAttaching(false);
      setOffering(false);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
    } finally {
      setBusy(null);
    }
  }

  async function escalate() {
    const fee = view.escalation.feeMinor ?? 0;
    const sure = await confirm({
      title: `Escalate to round ${view.escalation.nextRound}?`,
      body: `Another community manager, picked by availability, decides it again. The escalation fee is ${formatMoney(fee, view.currency)}, paid through the payment gateway and not refunded. If the first two decisions agree, that is the final result.`,
      action: `Pay ${formatMoney(fee, view.currency)} and escalate`,
    });
    if (sure) await run('escalate', () => api.disputeEscalate(dispute.id));
  }

  const panels = actions.some((action) => action !== 'reply' && action !== 'close_order' && action !== 'take_down');
  return (
    <>
      {dialog}
      {(actions.includes('close_order') || actions.includes('take_down')) && (
        <NextStep view={view} busy={busy} onRun={run} confirm={confirm} />
      )}
      {panels && (
        <div className="stack" style={{ marginTop: 16 }}>
          <div className="dchat__actions">
            {actions.includes('agree') && (
              <button className="btn btn--sm" disabled={busy !== null}
                onClick={() => void (async () => {
                  const sure = await confirm({
                    title: 'Agree with this decision?',
                    body: view.holdsMoney
                      ? 'When both of you agree, it is final and the community manager releases the held payment as decided. You will not be able to escalate it.'
                      : 'When both of you agree, it is final. You will not be able to escalate it.',
                    action: 'Agree',
                  });
                  if (sure) await run('agree', () => api.disputeAgree(dispute.id));
                })()}>
                {busy === 'agree' ? 'Agreeing…' : 'Agree with the decision'}
              </button>
            )}
            {actions.includes('release') && (
              <button className="btn btn--sm" disabled={busy !== null}
                onClick={() => void (async () => {
                  const toBuyer = dispute.resolution?.refundMinor ?? 0;
                  const held = view.heldMinor ?? 0;
                  const sure = await confirm({
                    title: 'Release the held payment?',
                    body: `As agreed: ${formatMoney(toBuyer, view.currency)} to the buyer and ${formatMoney(Math.max(0, held - toBuyer), view.currency)} to the seller. Figmark pays it out through the payment gateway.`,
                    action: 'Release it',
                  });
                  if (sure) await run('release', () => api.disputeRelease(dispute.id));
                })()}>
                {busy === 'release' ? 'Releasing…' : 'Release the held payment as agreed'}
              </button>
            )}
            {actions.includes('propose_settlement') && (
              <button className={`btn btn--ghost btn--sm${offering ? ' is-on' : ''}`} aria-pressed={offering}
                onClick={() => { setOffering((on) => !on); setDeciding(false); }}>
                🤝 {view.role === 'manager' ? 'Propose a settlement to both' : 'Propose a settlement'}
              </button>
            )}
            {actions.includes('decide') && (
              <button className={`btn btn--sm${deciding ? ' is-on' : ''}`} aria-pressed={deciding}
                onClick={() => { setDeciding((on) => !on); setOffering(false); }}>
                ⚖️ Record a decision
              </button>
            )}
            {actions.includes('escalate') && (
              <button className="btn btn--ghost btn--sm" disabled={busy !== null} onClick={() => void escalate()}>
                {busy === 'escalate' ? 'Escalating…' : `Escalate · ${formatMoney(view.escalation.feeMinor ?? 0, view.currency)}`}
              </button>
            )}
            {actions.includes('withdraw') && (
              <button className="btn btn--quiet btn--sm" disabled={busy !== null}
                onClick={() => void (async () => {
                  const sure = await confirm({
                    title: 'Withdraw this dispute?',
                    body: `It closes now and counts for nobody. The fee you paid is not refunded${view.holdsMoney ? ', and the payment goes back on hold as it was' : ''}.`,
                    action: 'Withdraw',
                    danger: true,
                  });
                  if (sure) await run('withdraw', () => api.disputeWithdraw(dispute.id));
                })()}>
                {busy === 'withdraw' ? 'Withdrawing…' : 'Withdraw this'}
              </button>
            )}
          </div>
          {actions.includes('escalate') && view.escalation.by && (
            <p className="faint" style={{ margin: 0 }}>
              You can escalate until {formatDateOrdinal(view.escalation.by)}. If you neither agree nor escalate by then, the community manager's decision is final.
            </p>
          )}

          {offering && (
            <form className="form card card--pad" onSubmit={(event) => {
              event.preventDefault();
              const minor = view.holdsMoney ? Math.round(Number(refund) * 100) : 0;
              // Nothing held: an amount is part of the terms, paid between the two
              // of them directly, and written so both read the same number.
              const paid = !view.holdsMoney && view.order ? Math.round(Number(refund) * 100) : 0;
              const written = paid > 0 ? `${formatMoney(paid, view.currency)} to be paid directly. ${terms.trim()}`.trim() : terms.trim();
              void run('offer', () => api.disputeOffer(dispute.id, minor, written));
            }}>
              {view.role === 'manager' && (
                <p className="faint" style={{ margin: 0 }}>
                  Both parties see it in the chat. It settles the dispute only once both of them accept - nobody wins or
                  loses, and you will not need to decide.
                </p>
              )}
              {view.holdsMoney && view.heldMinor !== null && (
                <label className="field">
                  <span>Back to the buyer</span>
                  <input value={refund} onChange={(e) => setRefund(e.target.value)} inputMode="decimal"
                    placeholder={String(view.heldMinor / 100)} autoFocus={HAS_KEYBOARD} />
                  <span className="field__hint">
                    Between nothing and {formatMoney(view.heldMinor, view.currency)}. Paid out through the gateway the moment it is accepted.
                  </span>
                </label>
              )}
              {!view.holdsMoney && view.order && (
                <label className="field">
                  <span>Amount to be paid (optional)</span>
                  <input value={refund} onChange={(e) => setRefund(e.target.value)} inputMode="decimal" placeholder="0" />
                  <span className="field__hint">
                    Figmark holds nothing on this order, so this is paid between you directly. It is written into the terms.
                  </span>
                </label>
              )}
              <label className="field">
                <span>Terms</span>
                <input value={terms} onChange={(e) => setTerms(e.target.value)}
                  placeholder={view.holdsMoney ? 'Half back for the damage, keep the item.' : 'I will take the comment down and apologise.'} />
              </label>
              <div className="row">
                <button type="submit" className="btn"
                  disabled={busy !== null || (view.holdsMoney ? refund.trim() === ''
                    : terms.trim().length < 4 && !(Number(refund) > 0))}>
                  {busy === 'offer' ? 'Sending…' : 'Propose'}
                </button>
                <button type="button" className="btn btn--quiet" onClick={() => setOffering(false)}>Cancel</button>
              </div>
            </form>
          )}

          {actions.includes('decide') && deciding && <div className="card card--pad"><DecideForm view={view} onDone={onDone} /></div>}
        </div>
      )}
      {error && <ErrorNotice message={error} />}
      {!actions.includes('reply') && dispute.status === 'decided' && (
        <p className="dchat__closed" role="status">
          🔒 The chat closed when the decision was recorded. It opens again if the dispute is escalated.
        </p>
      )}
      {actions.includes('reply') && (
        <form className="dchat__bar" onSubmit={(event) => {
          event.preventDefault();
          void run('reply', () => api.disputeReply(dispute.id, body.trim(), shots));
        }}>
          {attaching && <ScreenshotPicker value={shots} onChange={setShots} />}
          <div className="dchat__compose">
            <button type="button" className={`dchat__attach${attaching || shots.length > 0 ? ' is-on' : ''}`}
              aria-label="Attach screenshots" aria-pressed={attaching} onClick={() => setAttaching((on) => !on)}>📎</button>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} aria-label="Message"
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
              }}
              placeholder={view.role === 'manager' ? 'Message both of them…' : 'Message the group…'} />
            <button type="submit" className="dchat__send" aria-label="Send"
              disabled={busy !== null || (body.trim().length === 0 && shots.length === 0)}>
              {busy === 'reply' ? '…' : '➤'}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

/**
 * What the manager does once they have decided: close the order, or take the
 * disputed review, comment or post down. Their decision stands until it is
 * escalated, so this is said as the next step, not tucked among the rest.
 */
function NextStep({ view, busy, onRun, confirm }: {
  view: DisputeView;
  busy: string | null;
  onRun: (name: string, fn: () => Promise<unknown>) => Promise<void>;
  confirm: ReturnType<typeof useConfirm>['confirm'];
}) {
  const { dispute, actions } = view;
  const what = dispute.subjectRef ? DISPUTE_SUBJECT_LABELS[dispute.subjectRef.type].toLowerCase() : '';
  const final = Boolean(dispute.resolvedAt);
  return (
    <section className="dnext" aria-label="Your next step">
      <span className="dnext__kicker">Your next step</span>
      {actions.includes('close_order') && (
        <>
          <b className="dnext__title">Close the order</b>
          <p className="dnext__body">
            {final ? 'The result is final.' : 'Your decision stands until it is escalated.'} Closing completes the order for
            both sides{final ? '' : ' - it reopens on its own if the dispute is escalated'}. It moves no money: held money is
            still released as the result says.
          </p>
          <button className="btn dnext__go" disabled={busy !== null}
            onClick={() => void (async () => {
              const sure = await confirm({
                title: 'Close this order?',
                body: `It is marked complete for both sides, and its lot can complete too. Neither of them can do anything more on it${final ? '' : ' unless the dispute is escalated, which reopens it'}.`,
                action: 'Close the order',
              });
              if (sure) await onRun('close_order', () => api.disputeCloseOrder(dispute.id));
            })()}>
            {busy === 'close_order' ? 'Closing…' : '🔒 Close the order'}
          </button>
        </>
      )}
      {actions.includes('take_down') && (
        <>
          <b className="dnext__title">Take the {what} down</b>
          <p className="dnext__body">
            {final
              ? 'The result went against whoever wrote it. Taking it down removes it for good.'
              : `Your decision went against whoever wrote it. It stays down unless the dispute is escalated. Leave it, and it goes back up with today's date once the result is final.`}
          </p>
          <button className="btn dnext__go" disabled={busy !== null}
            onClick={() => void (async () => {
              const sure = await confirm({
                title: `Take the ${what} down?`,
                body: final ? 'It is removed for good.' : 'It stays hidden from everybody. If the dispute is escalated it goes back under review.',
                action: 'Take it down',
                danger: true,
              });
              if (sure) await onRun('take_down', () => api.disputeTakeDown(dispute.id));
            })()}>
            {busy === 'take_down' ? 'Taking it down…' : `🗑 Take the ${what} down`}
          </button>
        </>
      )}
    </section>
  );
}

/**
 * The community manager's decision: in whose favour, why, and what they ask
 * Figmark to do about the losing side's profile or shop page if it stands.
 *
 * The manager only taps: each action is a request, recorded for an admin, who
 * words it, sets how long and how hard, and approves or turns it down once the
 * result is final. Wins and losses themselves are counted on the profile or
 * shop page automatically, so there is nothing to flag by hand.
 */
function DecideForm({ view, onDone }: { view: DisputeView; onDone: () => Promise<void> }) {
  const { dispute, parties } = view;
  const [favour, setFavour] = useState<'raiser' | 'respondent' | ''>('');
  const [reasoning, setReasoning] = useState('');
  const [refund, setRefund] = useState('');
  const [picked, setPicked] = useState<Partial<Record<DisputeSanctionKind, DisputeSanction>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Actions fall on whoever the decision goes against - never the winner.
  const loserId = favour === 'raiser' ? parties.respondent.id : favour === 'respondent' ? parties.raiser.id : '';
  const loser: Party = favour === 'raiser' ? parties.respondent : parties.raiser;
  const loserName = loser.plain ?? loser.name;

  function choose(next: 'raiser' | 'respondent') {
    setFavour(next);
    // Switching sides moves every chosen action onto the new loser.
    const nextLoser = next === 'raiser' ? parties.respondent.id : parties.raiser.id;
    setPicked((current) => Object.fromEntries(Object.entries(current)
      .filter(([kind]) => kind !== 'remove_content' || dispute.subjectRef?.ownerId === nextLoser)
      .map(([kind, entry]) => [kind, { ...entry!, targetUserId: nextLoser }])));
  }

  function toggle(kind: DisputeSanctionKind) {
    setPicked((current) => {
      const next = { ...current };
      if (next[kind]) delete next[kind];
      else {
        next[kind] = {
          kind,
          targetUserId: loserId,
          message: '',
          ...(kind === 'warning_post' || kind === 'alert_banner' ? { days: 7 } : {}),
          ...(kind === 'xp_deduction' ? { severity: 'light' as const } : {}),
          ...(kind === 'rating_reduction' ? { points: 5 } : {}),
          ...(kind === 'warning_post' ? { forumId: null } : {}),
        };
      }
      return next;
    });
  }

  async function submit() {
    if (!favour) return;
    setBusy(true);
    setError(null);
    try {
      const sanctions = Object.values(picked).map((entry) => ({ ...entry!, targetUserId: loserId }));
      await api.disputeDecide(dispute.id, {
        favour,
        reasoning: reasoning.trim(),
        refundMinor: view.holdsMoney && refund.trim() !== '' ? Math.round(Number(refund) * 100) : null,
        sanctions,
      });
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not record that decision.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack decide">
      <span className="card__title">Your decision</span>
      <div className="decide__sides" role="radiogroup" aria-label="In whose favour">
        <label className={`raise__manager${favour === 'raiser' ? ' is-on' : ''}`}>
          <input type="radio" name="favour" checked={favour === 'raiser'} onChange={() => choose('raiser')} />
          <b>In favour of {parties.raiser.name}</b><span className="faint">who raised it</span>
        </label>
        <label className={`raise__manager${favour === 'respondent' ? ' is-on' : ''}`}>
          <input type="radio" name="favour" checked={favour === 'respondent'} onChange={() => choose('respondent')} />
          <b>In favour of {parties.respondent.name}</b><span className="faint">who it is against</span>
        </label>
      </div>
      <label className="field">
        <span>Reasoning</span>
        <textarea rows={4} value={reasoning} onChange={(e) => setReasoning(e.target.value)}
          placeholder="All three of you read this. Say what the evidence showed." />
      </label>
      {view.holdsMoney && view.heldMinor !== null && (
        <label className="field">
          <span>Back to the buyer, if this decision stands</span>
          <input value={refund} onChange={(e) => setRefund(e.target.value)} inputMode="decimal"
            placeholder="Leave empty for all or nothing" />
          <span className="field__hint">Up to {formatMoney(view.heldMinor, view.currency)}. Released when the result is final.</span>
        </label>
      )}

      {favour && (
        <fieldset className="decide__sanctions">
          <legend>Request actions on {loserName}'s {loser.shop ? 'shop page' : 'profile'}</legend>
          {REQUESTABLE_SANCTIONS.map((kind) => (
            <div key={kind} className="decide__sanction">
              <label className="decide__check">
                <input type="checkbox" checked={Boolean(picked[kind])} onChange={() => toggle(kind)} />
                {sanctionLabel(kind, loser.shop)}
              </label>
            </div>
          ))}
          <p className="faint" style={{ margin: 0 }}>
            Tapping one sends the request to Figmark's admin. Nothing happens until the result is final and the admin
            approves it. Disputes won and lost are counted on profiles and shop pages automatically.
          </p>
        </fieldset>
      )}

      {error && <ErrorNotice message={error} />}
      <button type="button" className="btn" style={{ justifySelf: 'start' }}
        disabled={busy || !favour || reasoning.trim().length === 0} onClick={() => void submit()}>
        {busy ? 'Recording…' : 'Record decision'}
      </button>
    </div>
  );
}
