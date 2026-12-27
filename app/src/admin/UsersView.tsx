import { useCallback, useEffect, useState } from 'react';
import type { TradeRight } from '@shared/models';
import { SELLER_TIER_LABELS, type SellerTier } from '@shared/enums';
import { BUSINESS_IDS } from '@shared/verification';
import { BEHAVIOUR_DECISIONS, BEHAVIOUR_LABELS, DECISION_LABELS, type BehaviourDecision } from '@shared/behaviour';
import { backOps, goOps, useOpsFocus, useOpsPath } from './nav';
import { ApiRequestError, admin, type AdminUserDetail, type AdminUserRow, type EmailProviderUsage } from './api';
import { Confirm } from './Confirm';
import { ChatsPanel, HistoryPanel } from './PersonActivity';
import { formatDate, formatMoney } from '../format';
import { SkelCards, SkelRows } from '../components/PageSkeletons';
import { Spinner } from '../components/Spinner';
import { Select } from '../components/Select';

/**
 * Everyone, and what they have made.
 *
 * A list and a detail rather than a table of everything: the operator opening
 * an account is usually deciding something about that one person, and the
 * decision needs the whole of what they hold in front of it.
 */
export function UsersView() {
  const [rows, setRows] = useState<AdminUserRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState('');
  // The account open, in the address ("#users/<id>"), so a notice can link straight to it.
  const { path } = useOpsPath();
  const [first, second, part] = path.split('/');
  const openId = first === 'users' ? second || null : null;
  const setOpenId = (id: string) => goOps(`users/${id}`);
  const [error, setError] = useState<string | null>(null);
  // People stuck on a check who asked for a look: kept apart from the list so
  // they are not lost on page three of it.
  const [waiting, setWaiting] = useState<AdminUserRow[]>([]);
  // Shops that sent a business registration for the green tick.
  const [businesses, setBusinesses] = useState<AdminUserRow[]>([]);
  // Over a warning-sign limit with no decision yet: the operators' to-do.
  const [warned, setWarned] = useState<(AdminUserRow & { waitingSince: string | null })[]>([]);

  const load = useCallback(async () => {
    setError(null);
    // The queue is a convenience on top of the list; it failing must not hide the list.
    admin.reviews().then((result) => setWaiting(result.users), () => setWaiting([]));
    admin.businessRequests().then((result) => setBusinesses(result.users), () => setBusinesses([]));
    admin.behaviourReviews().then((result) => setWarned(result.users), () => setWarned([]));
    try {
      const result = await admin.users(query);
      setRows(result.users);
      setTotal(result.total);
      setNext(result.next);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the accounts.');
    }
  }, [query]);

  // Accounts come a page at a time: reading every one to draw the list is what
  // made it slow, and the operator rarely needs past the first page.
  async function loadMore() {
    if (!next) return;
    setMore(true);
    try {
      const result = await admin.users(query, next);
      setRows((current) => [...(current ?? []), ...result.users]);
      setNext(result.next);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the accounts.');
    } finally {
      setMore(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);

  // A failure the operator can act on. Retry rather than "reload the page":
  // the usual cause is a worker that was still starting, and the second attempt
  // is the one that works.
  if (error) {
    return (
      <div className="stack">
        <p className="notice notice--error">{error}</p>
        <button className="btn" style={{ justifySelf: 'start' }} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!rows) return <SkelRows n={6} />;

  if (openId) {
    return (
      <UserDetail
        key={openId}
        id={openId}
        part={part ?? null}
        onClose={() => {
          backOps('users');
          void load();
        }}
      />
    );
  }

  return (
    <div className="stack">
      <label className="field">
        <span>Search</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, email, phone, username or store" />
        <span className="field__hint">
          {rows.length} of {total} accounts · {rows.filter((row) => row.canBuy).length} can buy ·{' '}
          {rows.filter((row) => row.canSell).length} can sell
        </span>
      </label>

      <EmailUsageLine />

      {warned.length > 0 && (
        <div className="card card--pad stack">
          <span className="card__title">Warning signs waiting for your decision ({warned.length})</span>
          <p className="faint" style={{ margin: 0 }}>
            Each has been warned every time and has now crossed a limit. Open one and decide under “Warning signs”:
            no action, a final warning, or a pause.
          </p>
          {warned.map((row) => (
            <button key={row.id} type="button" className="userrow" onClick={() => setOpenId(row.id)}>
              <div className="userrow__main">
                <span className="userrow__name">{row.displayName}</span>
                <span className="userrow__meta">
                  {row.warnings.map((warning) => `${BEHAVIOUR_LABELS[warning.kind].label}: ${warning.count} (limit ${warning.limit})`).join(' · ')}
                  {row.waitingSince && ` · waiting since ${formatDate(row.waitingSince)}`}
                </span>
              </div>
              <div className="userrow__tags"><span className="badge badge--danger">needs a decision</span></div>
            </button>
          ))}
        </div>
      )}

      {waiting.length > 0 && (
        <div className="card card--pad stack">
          <span className="card__title">Waiting for a manual review ({waiting.length})</span>
          <p className="faint" style={{ margin: 0 }}>
            They cannot finish a check and asked you to look. Open one and decide under “Buying and selling”:
            saving answers the request.
          </p>
          {waiting.map((row) => row.reviewRequest && (
            <button key={row.id} type="button" className="userrow" onClick={() => setOpenId(row.id)}>
              <div className="userrow__main">
                <span className="userrow__name">{row.displayName}</span>
                <span className="userrow__meta">
                  Stuck on {STEP_LABELS[row.reviewRequest.stuckOn]} · asked {formatDate(row.reviewRequest.at)} · “{row.reviewRequest.note}”
                </span>
              </div>
              <div className="userrow__tags"><VerifiedTags row={row} /></div>
            </button>
          ))}
        </div>
      )}

      {businesses.length > 0 && (
        <div className="card card--pad stack">
          <span className="card__title">Business registrations to check ({businesses.length})</span>
          {businesses.map((row) => row.business && (
            <button key={row.id} type="button" className="userrow" onClick={() => goOps(`users/${row.id}/business`)}>
              <div className="userrow__main">
                <span className="userrow__name">{row.business.legalName}</span>
                <span className="userrow__meta">
                  {row.displayName} · {BUSINESS_IDS[row.business.idKind].label} {row.business.idNumber} · asked {formatDate(row.business.askedAt)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="card">
        {rows.map((row) => (
          <button key={row.id} type="button" className="userrow" onClick={() => setOpenId(row.id)}>
            <div className="userrow__main">
              <span className="userrow__name">
                {row.displayName}
                {row.username && <span className="faint"> @{row.username}</span>}
              </span>
              <span className="userrow__meta">
                {row.store ? `${row.store.name} · ` : ''}{row.email}
              </span>
            </div>
            <div className="userrow__tags">
              <VerifiedTags row={row} />
              <span className={`badge ${row.canBuy ? 'badge--ok' : 'badge--warn'}`}>{row.canBuy ? 'can buy' : 'cannot buy'}</span>
              <span className={`badge ${row.canSell ? 'badge--ok' : 'badge--warn'}`}>{row.canSell ? 'can sell' : 'cannot sell'}</span>
              {row.tradeOverride && <span className="badge badge--accent">operator override</span>}
              {row.reviewRequest && <span className="badge badge--warn">asked for review</span>}
              {row.suspended && <span className="badge badge--warn">suspended</span>}
              {row.needsReview && <span className="badge badge--danger">needs a decision</span>}
              {row.warnings.map((warning) => (
                <span key={warning.kind} className="badge badge--danger" title={BEHAVIOUR_LABELS[warning.kind].hint}>
                  ⚠ {BEHAVIOUR_LABELS[warning.kind].label} · {warning.count}
                </span>
              ))}
              {!row.signInAccount && <span className="badge">no login</span>}
              {row.store && <span className="badge">store</span>}
              {row.managerRights && (
                <span className={`badge ${row.managerRights.available === false ? 'badge--danger' : 'badge--ok'}`}>
                  Community manager · {row.managerRights.available === false ? 'not taking disputes' : 'taking disputes'}
                </span>
              )}
            </div>
          </button>
        ))}
        {rows.length === 0 && <p className="muted" style={{ padding: 16 }}>Nobody matches that.</p>}
      </div>
      {next && (
        <button className="btn btn--ghost" style={{ justifySelf: 'start' }} disabled={more} onClick={() => void loadMore()}>
          {more ? <><Spinner size={14} label="Loading" /> Show more</> : 'Show more'}
        </button>
      )}
    </div>
  );
}

type Pending =
  | { kind: 'user'; row: AdminUserDetail }
  | { kind: 'listing' | 'lot' | 'post' | 'review'; id: string; ownerId: string; label: string };

/** One account: what they run, what they have made, and what can be done about it. */
function UserDetail({ id, part, onClose }: { id: string; /** The panel to open at: "warnings" or "rights". */ part: string | null; onClose: () => void }) {
  const [data, setData] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [alertText, setAlertText] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await admin.user(id));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load that account.');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useOpsFocus(part, Boolean(data));

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setPending(null);
      await load();
    } catch (err) {
      const message = err instanceof ApiRequestError ? err.message : 'That did not work.';
      // A refusal to delete a bought item needs to be seen, not tucked under the page.
      if (err instanceof ApiRequestError && err.code === 'listing_purchased') setAlertText(message);
      else setError(message);
      setPending(null);
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <p className="notice notice--error">{error}</p>;
  if (!data) return <SkelCards n={2} h={140} />;

  const { user } = data;
  const deletable = data.blockers.length === 0;

  return (
    <div className="stack">
      <button className="btn btn--quiet" style={{ justifySelf: 'start' }} onClick={onClose}>
        ← All accounts
      </button>

      <div className="card card--pad stack">
        <div className="row row--between">
          <div>
            <h2 style={{ margin: 0 }}>{user.displayName}</h2>
            <span className="faint">
              {user.username ? `@${user.username} · ` : ''}{user.email}
              {user.phone && ` · ${user.phone}`}
            </span>
          </div>
          {user.suspended && <span className="badge badge--warn">suspended</span>}
        </div>

        <dl style={{ margin: 0 }}>
          <div className="kv"><dt>Joined</dt><dd>{formatDate(user.createdAt)}</dd></div>
          <div className="kv">
            <dt>Store</dt>
            <dd>{user.store ? `${user.store.name} (${SELLER_TIER_LABELS[user.store.tier as SellerTier]}, ${user.store.followerCount} follower${user.store.followerCount === 1 ? '' : 's'})` : 'None'}</dd>
          </div>
          <div className="kv">
            <dt>Orders</dt>
            <dd>{data.orders.purchases} bought · {data.orders.sales} sold</dd>
          </div>
          <div className="kv">
            <dt>Disputes lost</dt>
            <dd>{user.buyerTrust.disputesLost} as buyer · {user.sellerTrust.disputesLost} as seller</dd>
          </div>
        </dl>
      </div>

      <div id="ops-warnings"><BehaviourPanel rows={data.behaviour} user={user} onChanged={load} /></div>

      <HistoryPanel id={user.id} />

      <ChatsPanel id={user.id} />

      <div id="ops-rights"><RightsPanel key={JSON.stringify(user.tradeOverride)} user={user} onChanged={load} /></div>

      {user.business && <div id="ops-business"><BusinessPanel key={user.business.askedAt} user={user} business={user.business} onChanged={load} /></div>}

      <ManagerPanel user={user} onChanged={load} />

      <ResourceList title="Listings" empty="Nothing listed."
        items={data.listings.map((listing) => ({
          id: listing.id,
          label: `${listing.title} — ${formatMoney(listing.priceMinor, listing.currency)}`,
          meta: `${listing.status}${listing.lotId ? ' · in a lot' : ''}`,
        }))}
        onDelete={(item) => setPending({ kind: 'listing', id: item.id, ownerId: user.id, label: item.label })} />

      <ResourceList title="Lots" empty="No lots."
        items={data.lots.map((lot) => ({ id: lot.id, label: lot.name, meta: `${lot.status} · ${lot.stage}` }))}
        onDelete={(item) => setPending({ kind: 'lot', id: item.id, ownerId: user.id, label: item.label })} />

      <ResourceList title="Posts" empty="No posts."
        items={data.posts.map((post) => ({
          id: post.id,
          label: post.body || '(no text)',
          meta: `${post.kind} · ${formatDate(post.createdAt)}`,
          ownerId: post.channelId,
        }))}
        onDelete={(item) =>
          setPending({ kind: 'post', id: item.id, ownerId: item.ownerId ?? user.id, label: item.label })} />

      <ResourceList title="Reviews about them" empty="None yet."
        items={data.reviews.map((review) => ({
          id: review.id,
          label: `${review.rating}★ ${review.body || '(no text)'}`,
          meta: review.revealed ? formatDate(review.createdAt) : 'hidden — held in a dispute',
          ownerId: review.subjectId,
        }))}
        onDelete={(item) =>
          setPending({ kind: 'review', id: item.id, ownerId: item.ownerId ?? user.id, label: item.label })} />

      {error && <p className="notice notice--error">{error}</p>}

      <div className="card card--pad stack">
        <span className="card__title">Account</span>
        <p className="faint">
          Suspending stops them signing in, hides their shop, items and posts, and can be undone. Deleting cannot, and takes everything
          above with it.
        </p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn--ghost" disabled={busy}
            onClick={() => void act(() => admin.suspend(user.id, !user.suspended))}>
            {user.suspended ? 'Lift suspension' : 'Suspend'}
          </button>
          <button className="btn btn--danger" disabled={busy || !deletable}
            onClick={() => setPending({ kind: 'user', row: data })}>
            Delete account
          </button>
        </div>
        {!deletable && (
          <p className="notice notice--warn">
            {data.blockers.join(' ')}
          </p>
        )}
      </div>

      {pending?.kind === 'user' && (
        <Confirm
          title={`Delete ${user.displayName}?`}
          confirmWord="DELETE"
          confirmLabel="Delete permanently"
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={() => void act(() => admin.deleteUser(user.id).then(onClose))}
        >
          <p>This removes the account and everything it has made:</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>{data.listings.length} listing{data.listings.length === 1 ? '' : 's'}</li>
            <li>{data.lots.length} lot{data.lots.length === 1 ? '' : 'es'}</li>
            <li>{data.posts.length} post{data.posts.length === 1 ? '' : 's'}</li>
            <li>Their email, phone and username go back into circulation</li>
          </ul>
          <p>
            Orders are kept: they are the other party's record too, and removing one side of a
            completed transaction takes the other side's history with it.
          </p>
          <p className="notice notice--warn" style={{ margin: 0 }}>This cannot be undone.</p>
        </Confirm>
      )}

      {alertText && (
        <div className="modal" role="alertdialog" aria-modal="true" aria-label="Item has been bought"
          onClick={(event) => event.target === event.currentTarget && setAlertText(null)}>
          <div className="modal__box">
            <h2 className="modal__title">This item has been bought</h2>
            <div className="modal__body"><p className="notice notice--warn">{alertText}</p></div>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="btn btn--danger" onClick={() => setAlertText(null)}>OK</button>
            </div>
          </div>
        </div>
      )}

      {pending && pending.kind !== 'user' && (
        <Confirm
          title={`Delete this ${pending.kind}?`}
          confirmLabel="Delete"
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={() => void act(() => admin.deleteResource(pending.kind, pending.id, pending.ownerId))}
        >
          <p style={{ overflowWrap: 'anywhere' }}>{pending.label}</p>
          <p className="notice notice--warn" style={{ margin: 0 }}>
            This cannot be undone.{pending.kind !== 'lot' && pending.kind !== 'review'
              ? ' Its photos are removed from storage too.' : ''}
          </p>
        </Confirm>
      )}
    </div>
  );
}

const PROVIDER_NAMES = { brevo: 'Brevo', mailjet: 'Mailjet', resend: 'Resend' } as const;

/**
 * Where today's verification emails are going: each free tier in the order it
 * is used, and how much of it is spent. The next one takes over when one fills.
 */
function EmailUsageLine() {
  const [providers, setProviders] = useState<EmailProviderUsage[] | null>(null);
  useEffect(() => {
    void admin.emailUsage().then((result) => setProviders(result.providers)).catch(() => setProviders(null));
  }, []);
  if (!providers) return null;
  if (providers.length === 0) {
    return <p className="notice notice--warn">No email provider is configured, so verification codes cannot be emailed.</p>;
  }
  return (
    <p className="faint" style={{ margin: 0 }}>
      Email codes today (UTC):{' '}
      {providers.map((provider, index) => (
        <span key={provider.name}>
          {index > 0 && ' → '}
          {PROVIDER_NAMES[provider.name]} {provider.today}/{provider.dailyLimit}
          {provider.monthlyLimit !== null && ` (month ${provider.thisMonth}/${provider.monthlyLimit})`}
          {provider.exhaustedToday && ' · full'}
        </span>
      ))}
    </p>
  );
}

/** Email, WhatsApp and Aadhaar, ticked or not, as one line of chips. */
function VerifiedTags({ row }: { row: AdminUserRow }) {
  const items = [['Email', row.verified.email], ['WhatsApp', row.verified.phone], ['Aadhaar', row.verified.aadhaar]] as const;
  return (
    <>
      {items.map(([label, ok]) => (
        <span key={label} className={`badge ${ok ? 'badge--ok' : ''}`} title={ok ? `${label} verified` : `${label} not verified`}>
          {ok ? '✓' : '✗'} {label}
        </span>
      ))}
    </>
  );
}

const RIGHT_LABELS: Record<TradeRight, string> = {
  auto: 'By verification',
  grant: 'Granted',
  block: 'Blocked',
};

const STEP_LABELS = { email: 'email', whatsapp: 'WhatsApp', aadhaar: 'Aadhaar' } as const;

/**
 * Who may buy and who may sell.
 *
 * Verification decides by default: email, a WhatsApp-verified number and an
 * Aadhaar whose linked mobile is that same number. An operator can grant either
 * side to someone who cannot finish (no WhatsApp, no mobile on their Aadhaar)
 * or block a verified account. Each decision keeps its reason, who and when.
 */
function RightsPanel({ user, onChanged }: { user: AdminUserRow; onChanged: () => Promise<void> }) {
  const [buy, setBuy] = useState<TradeRight>(user.tradeOverride?.buy ?? 'auto');
  const [sell, setSell] = useState<TradeRight>(user.tradeOverride?.sell ?? 'auto');
  const [reason, setReason] = useState(user.tradeOverride?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A waiting review request can be answered without changing anything: that is turning it down.
  const unchanged = !user.reviewRequest
    && buy === (user.tradeOverride?.buy ?? 'auto') && sell === (user.tradeOverride?.sell ?? 'auto')
    && reason === (user.tradeOverride?.reason ?? '');
  // The server keeps a reason with every override; asked for here, before
  // the press, rather than refused after it.
  const needsReason = !(buy === 'auto' && sell === 'auto') && !reason.trim();

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await admin.setRights(user.id, { buy, sell, reason });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad stack">
      <span className="card__title">Buying and selling</span>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <VerifiedTags row={user} />
      </div>
      {user.aadhaar && (
        <p className="faint" style={{ margin: 0 }}>
          Aadhaar: {user.aadhaar.name}, ending {user.aadhaar.last4}, verified {formatDate(user.aadhaar.at)}.
        </p>
      )}
      {user.reviewRequest && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          Asked for a manual review {formatDate(user.reviewRequest.at)}, stuck on {STEP_LABELS[user.reviewRequest.stuckOn]}:
          “{user.reviewRequest.note}”. Check who they are another way (a call, a video call, an ID in person) before
          granting. Saving below answers the request and notifies them. To turn it down, leave both on “By verification” and give a reason: they are shown it.
        </p>
      )}
      <p className="faint" style={{ margin: 0 }}>
        Now: <strong>{user.canBuy ? 'can buy' : 'cannot buy'}</strong> · <strong>{user.canSell ? 'can sell' : 'cannot sell'}</strong>
        {user.tradeOverride && <> · set by an operator {formatDate(user.tradeOverride.at)}: “{user.tradeOverride.reason}”</>}
      </p>

      <div className="field-row">
        <label className="field">
          <span>Buy</span>
          <Select value={buy} onChange={(event) => setBuy(event.target.value as TradeRight)}>
            {(Object.keys(RIGHT_LABELS) as TradeRight[]).map((right) => <option key={right} value={right}>{RIGHT_LABELS[right]}</option>)}
          </Select>
        </label>
        <label className="field">
          <span>Sell (listings, private deals, live drops)</span>
          <Select value={sell} onChange={(event) => setSell(event.target.value as TradeRight)}>
            {(Object.keys(RIGHT_LABELS) as TradeRight[]).map((right) => <option key={right} value={right}>{RIGHT_LABELS[right]}</option>)}
          </Select>
        </label>
      </div>
      <label className="field">
        <span>Reason {buy === 'auto' && sell === 'auto' ? '(optional)' : '(required)'}</span>
        <input value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)}
          placeholder="e.g. No WhatsApp; identity checked on a phone call" />
      </label>

      {error && <p className="notice notice--error">{error}</p>}

      <div className="row">
        <button className="btn" disabled={busy || unchanged || needsReason} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {!unchanged && needsReason && <span className="faint">Say why first: it is kept with the decision.</span>}
      </div>
    </div>
  );
}

/** Where each number can be looked up by anybody. */
const REGISTERS = {
  gstin: 'the GST portal (Search Taxpayer)',
  udyam: 'the Udyam portal (Verify Udyam Registration)',
  cin: 'the MCA portal (Company Master Data)',
} as const;

/** The registration a shop sent for the green tick: check it, then say yes or no. */
function BusinessPanel({ user, business, onChanged }: {
  user: AdminUserRow;
  business: NonNullable<AdminUserRow['business']>;
  onChanged: () => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    try {
      await admin.decideBusiness(user.id, { approve, note, askedAt: business.askedAt });
      setNote('');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad stack">
      <span className="card__title">Business registration</span>
      <dl style={{ margin: 0 }}>
        <div className="kv"><dt>Registered name</dt><dd>{business.legalName}</dd></div>
        <div className="kv"><dt>{BUSINESS_IDS[business.idKind].label}</dt><dd>{business.idNumber}</dd></div>
        <div className="kv"><dt>Address</dt><dd>{business.address}</dd></div>
        <div className="kv"><dt>Name on Aadhaar</dt><dd>{user.aadhaar?.name ?? 'Not verified'}</dd></div>
        <div className="kv"><dt>Sent</dt><dd>{formatDate(business.askedAt)}</dd></div>
      </dl>
      {business.status === 'pending' && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          Look the number up on {REGISTERS[business.idKind]}. It should be active, with the same name and address. The
          numbers are public, so also make sure this person runs the business: their Aadhaar name should be its owner,
          partner or director. If it is not, turn it down and ask for proof.
        </p>
      )}
      {business.status === 'verified' && (
        <p className="notice notice--ok" style={{ margin: 0 }}>
          Approved{business.decidedAt && ` ${formatDate(business.decidedAt)}`}. The shop shows a green tick while the owner's own checks hold.
        </p>
      )}
      {business.status === 'rejected' && <p className="faint" style={{ margin: 0 }}>Turned down: “{business.note}”</p>}
      {(business.status === 'pending' || business.status === 'verified') && (
        <>
          <label className="field">
            <span>Reason (needed to turn it down; they are sent it)</span>
            <input value={note} maxLength={300} onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. The GSTIN is cancelled" />
          </label>
          {error && <p className="notice notice--error">{error}</p>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {business.status === 'pending' && (
              <button className="btn" disabled={busy} onClick={() => void decide(true)}>Approve: green tick</button>
            )}
            <button className="btn btn--ghost" disabled={busy || !note.trim()} onClick={() => void decide(false)}>
              {business.status === 'verified' ? 'Take the tick back' : 'Turn down'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Appointing a community manager.
 *
 * A community manager hears disputes - on purchases, reviews, comments,
 * posts and members - and is assigned to purchases bought with buyer
 * protection, releasing the held payment once a result is agreed. They never
 * hold money: Figmark does. Only the people appointed here see Services → My
 * Job → Community Service. Fees are not theirs: every fee is set centrally
 * under Settings, and they are paid a share of it after Figmark's commission.
 */
function ManagerPanel({ user, onChanged }: { user: AdminUserRow; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function save(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      await admin.setManager(user.id, { enabled });
      await onChanged();
      setConfirming(false);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad stack">
      <span className="card__title">Community manager</span>
      {user.managerRights ? (
        <>
          <span className={`dutybtn dutybtn--${user.managerRights.available === false ? 'off' : 'on'} dutybtn--static`}>
            <span className="dutybtn__dot" aria-hidden="true" />
            {user.managerRights.available === false ? 'Not taking new disputes' : 'Taking new disputes'}
          </span>
          <p className="faint">
            🛡️ Appointed {formatDate(user.managerRights.grantedAt)}. Members see them as{' '}
            <strong>{user.displayName}</strong>, their profile name, with the community manager badge.
          </p>
        </>
      ) : (
        <p className="faint">
          Not a community manager. They cannot hear disputes or be assigned to protected purchases.
        </p>
      )}

      {error && <p className="notice notice--error">{error}</p>}

      <div className="row" style={{ flexWrap: 'wrap' }}>
        {user.managerRights ? (
          <button className="btn btn--quiet" disabled={busy} onClick={() => setConfirming(true)}>
            Remove community manager
          </button>
        ) : (
          <button className="btn" disabled={busy} onClick={() => void save(true)}>
            Make community manager
          </button>
        )}
      </div>

      {confirming && (
        <Confirm
          title="Remove them as a community manager?"
          confirmLabel="Remove community manager"
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void save(false)}
        >
          <p>{user.displayName} will no longer be assigned new disputes or protected purchases, and loses the Community Service desk.</p>
          <p>
            Rounds and releases they hold move to another manager on their own; you can also reassign them from the Disputes tab.
          </p>
        </Confirm>
      )}
    </div>
  );
}

interface ResourceItem {
  id: string;
  label: string;
  meta: string;
  ownerId?: string;
}

/** A section of things somebody made, each with a way to remove it. */
function ResourceList({ title, items, empty, onDelete }: {
  title: string;
  items: ResourceItem[];
  empty: string;
  onDelete: (item: ResourceItem) => void;
}) {
  return (
    <div className="card card--pad stack">
      <span className="card__title">{title} <span className="faint">{items.length}</span></span>
      {items.length === 0 ? (
        <p className="faint">{empty}</p>
      ) : (
        items.map((item) => (
          <div key={item.id} className="row row--between" style={{ gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-sm)', overflowWrap: 'anywhere' }}>{item.label}</div>
              <span className="faint">{item.meta}</span>
            </div>
            <button className="btn btn--quiet btn--sm" onClick={() => onDelete(item)}>Delete</button>
          </div>
        ))
      )}
    </div>
  );
}

/**
 * Warning signs on one account, counted now against the limits set under
 * Pricing. The person is warned every time one happens; over a limit the
 * operators are told and decide here what follows.
 */
function BehaviourPanel({ rows, user, onChanged }: {
  rows: AdminUserDetail['behaviour']; user: AdminUserRow; onChanged: () => Promise<void>;
}) {
  const over = rows.filter((row) => row.count >= row.limit).length;
  const [decision, setDecision] = useState<BehaviourDecision>('none');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const review = user.behaviourReview;
  const needsNote = decision !== 'none' && !note.trim();

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await admin.decideBehaviour(user.id, { decision, note });
      // Off the warning-signs queue: the menu's count follows now, not in half a minute.
      window.dispatchEvent(new Event('figmark:ops-queues'));
      setNote('');
      setDecision('none');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad stack">
      <div className="row row--between">
        <h3 style={{ margin: 0 }}>Warning signs</h3>
        <span className={`badge ${over > 0 ? 'badge--danger' : 'badge--ok'}`}>{over > 0 ? `${over} over the limit` : 'None over the limit'}</span>
      </div>
      <dl style={{ margin: 0 }}>
        {rows.map((row) => (
          <div key={row.kind} className="kv">
            <dt title={row.hint}>{row.label}
              {row.count >= row.limit && <span className="field__hint" style={{ display: 'block' }}>{row.hint}</span>}
            </dt>
            <dd>
              <b style={row.count >= row.limit ? { color: 'var(--danger, #e5484d)' } : undefined}>{row.count}</b>
              <span className="faint"> / limit {row.limit}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="field__hint" style={{ margin: 0 }}>
        Limits are set under Warnings. Shop orders share one window, and they were warned each time. Rows that name their own days
        cover social, freight and studios. Possible fraud is told to you only.
      </p>
      {review && (
        <p className="faint" style={{ margin: 0 }}>
          Last decision: <strong>{DECISION_LABELS[review.decision].label}</strong>, {formatDate(review.at)}
          {review.byEmail ? ` by ${review.byEmail}` : ''}{review.note ? `: “${review.note}”` : ''}
        </p>
      )}
      {user.behaviourAppeal && (
        <div className="notice notice--warn" style={{ margin: 0 }}>
          <b>They raised an appeal, {formatDate(user.behaviourAppeal.at)}:</b> “{user.behaviourAppeal.text}”
          {(user.behaviourAppeal.attachments?.length ?? 0) > 0 && (
            <span className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {user.behaviourAppeal.attachments!.map((file, index) => (
                <a key={file.url} href={file.url} target="_blank" rel="noreferrer noopener" className="badge">
                  {file.caption || `Attachment ${index + 1}`}
                </a>
              ))}
            </span>
          )}
          <span className="field__hint" style={{ display: 'block' }}>
            {user.behaviourAppeal.reviewAt
              ? `Their first appeal, free. It is handed back on its own at ${formatDate(user.behaviourAppeal.reviewAt)} unless you decide first; they are only told Figmark is reviewing it.`
              : user.behaviourAppeal.managerId
                ? `Paid${user.behaviourAppeal.feeMinor ? ` (₹${(user.behaviourAppeal.feeMinor / 100).toFixed(0)})` : ''} and assigned to ${user.behaviourAppeal.managerName ?? 'a community manager'}, who decides it by ${user.behaviourAppeal.decideBy ? formatDate(user.behaviourAppeal.decideBy) : 'their deadline'}. You can still decide it here.`
                : ''}
            {' '}Look at both sides - their orders, the other party's record, any proof - then decide. Your decision answers the appeal.
          </span>
        </div>
      )}
      {user.needsReview && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          {user.behaviourAppeal && user.warnings.length === 0 ? 'Waiting for your decision on their appeal.' : 'Over a limit and waiting for your decision.'}
        </p>
      )}
      {(over > 0 || user.needsReview || user.warnings.length > 0 || Boolean(user.tradeOverride)) && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="card__title">What happens next</span>
          <div role="radiogroup" aria-label="What happens next" className="stack" style={{ gap: 6 }}>
            {BEHAVIOUR_DECISIONS.map((option) => (
              <label key={option} className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <input type="radio" name="behaviour-decision" checked={decision === option} onChange={() => setDecision(option)} />
                <span>
                  <strong>{DECISION_LABELS[option].label}</strong>
                  <span className="field__hint" style={{ display: 'block' }}>{DECISION_LABELS[option].hint}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="field">
            <span>{decision === 'none' ? 'Note for the team (optional)' : 'Note to them (required, they are sent it)'}</span>
            <textarea rows={3} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)}
              placeholder={decision === 'none' ? 'Why no action' : 'What happened and what they must do'} />
          </label>
          {error && <p className="notice notice--error" style={{ margin: 0 }}>{error}</p>}
          <button className="btn" style={{ justifySelf: 'start' }} disabled={busy || needsNote} onClick={() => void save()}>
            {busy ? <><Spinner size={14} label="Saving" /> Save decision</> : 'Save decision'}
          </button>
        </div>
      )}
    </div>
  );
}
