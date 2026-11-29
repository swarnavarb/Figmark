import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LoyaltyCard } from '@shared/loyalty';
import type { Listing } from '@shared/models';
import { KEEP_WARN_SHARE, planOffers, type ItemImpact } from '@shared/offer-plan';
import type { StoreAccess } from '@shared/stores';
import { ApiRequestError, api, type ShopDrive } from '../api';
import { formatMoney } from '../format';
import { termsBody, termsDraft, type TermsDraft } from './Buy';
import { useToast } from './Feedback';
import { OfferPopup, applied, planInputOf, useShopRewards } from './OfferCenter';
import type { StudioPresets } from './PostStudio';
import { ErrorNotice } from './ui';
import { driveCheck, drivable } from '../spreadCheck';
import '../styles/SpreadPlanner.css';

/**
 * Engage → Spread the word, checked against the shop's listed items.
 *
 * A drive pays on top of whatever each item already gives - its offers, its
 * affiliate commission and link discount, the loyalty cards over it - so the
 * same sums as an item's Offers & rewards popup are run on every item at
 * once: with the drive that is running, or with the one the planner suggests.
 * Each item that needs a choice opens that popup, and saves from it.
 */

const money = (minor: number) => formatMoney(minor, 'INR');
const pct = (share: number) => `${Math.max(0, Math.round(share * 100))}%`;
const SHOWN = 6;

function aboutWords(drive: ShopDrive): string {
  const target = drive.referral.target;
  return target.kind === 'shop' ? 'your whole shop' : target.kind === 'listing' ? `"${target.title}"` : target.name;
}

export function SpreadPlanner({ store, onStart }: { store: StoreAccess; onStart: (presets: StudioPresets) => void }) {
  const [items, setItems] = useState<Listing[] | null>(null);
  const [drives, setDrives] = useState<ShopDrive[]>([]);
  const [cards, setCards] = useState<LoyaltyCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [fixing, setFixing] = useState<Listing | null>(null);

  const load = useCallback(async () => {
    try {
      const [listings, spread, loyalty] = await Promise.all([
        api.myListings(store.ownerId),
        api.shopSpread(store.ownerId).catch(() => ({ drive: null, drives: [] as ShopDrive[] })),
        api.myLoyaltyCards().catch(() => ({ cards: [] as LoyaltyCard[] })),
      ]);
      setItems(drivable(listings.listings));
      setDrives(spread.drives ?? (spread.drive ? [spread.drive] : []));
      setCards(loyalty.cards);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not check your items.');
    }
  }, [store.ownerId]);
  useEffect(() => { void load(); }, [load]);

  const { running, suggestion, impact, needs } = useMemo(() => driveCheck(items ?? [], drives, cards), [items, drives, cards]);

  /* Sent here from the shop coach's Needs attention (`focus=spread-check`):
     once the check has drawn, bring it into view - and again as the cards
     above it settle, so it does not slide off as they load. */
  const [params, setParams] = useSearchParams();
  const focused = params.get('focus') === 'spread-check';
  const loaded = items !== null;
  useEffect(() => {
    if (!focused || !loaded) return;
    const bring = () => {
      const el = document.getElementById('spread-check');
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 72;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    };
    const timers = [80, 450, 1100].map((ms) => window.setTimeout(bring, ms));
    const done = window.setTimeout(() => setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.delete('focus');
      return copy;
    }, { replace: true }), 1300);
    return () => { timers.forEach((timer) => window.clearTimeout(timer)); window.clearTimeout(done); };
  }, [focused, loaded, setParams]);

  if (error) return <ErrorNotice message={error} />;
  if (!items) return null;
  if (items.length === 0) {
    return (
      <section className="sengage__block spl">
        <h3>📣 Spread the word: check your items</h3>
        <p className="spl__note">List an item first. A drive is checked against everything you sell, so it never costs more than an item can give.</p>
      </section>
    );
  }

  const rows = all ? impact.rows : impact.rows.slice(0, SHOWN);

  return (
    <section id="spread-check" className="sengage__block spl">
      <h3>📣 Spread the word: check your items</h3>
      <p className="spl__note">
        A drive pays on top of what each item already gives. Here is every listed item&apos;s worst case - a new buyer
        through a shared link - {running ? 'with the drive you are running' : suggestion ? 'with the drive we suggest' : 'as it stands'}.
      </p>

      {running ? (
        <div className="spl__card">
          <span className="spl__kicker">Running</span>
          <b>On {aboutWords(running)}: {running.referral.rewardMinor ? `${money(running.referral.rewardMinor)} per new buyer` : 'goals only'}
            {running.referral.welcomeMinor ? `, ${money(running.referral.welcomeMinor)} welcome credit` : ''}</b>
          <Verdict covered={impact.rows.filter((row) => row.covered)} />
          <Link className="btn btn--sm btn--quiet spl__go" to={`/social/p/${encodeURIComponent(running.channelId)}/${encodeURIComponent(running.postId)}`}>See the board</Link>
        </div>
      ) : suggestion ? (
        <div className="spl__card spl__card--sug">
          <span className="spl__kicker">Suggested</span>
          <b>On {suggestion.target.kind === 'shop' ? 'your whole shop' : `"${suggestion.title}"`}: {suggestion.rewardMinor ? `${money(suggestion.rewardMinor)} per new buyer` : 'no per-buyer credit'}
            {suggestion.welcomeMinor ? `, ${money(suggestion.welcomeMinor)} welcome credit` : ', no welcome credit'}</b>
          <ul className="spl__why">{suggestion.why.map((line) => <li key={line}>{line}</li>)}</ul>
          <button type="button" className="btn btn--sm spl__go" onClick={() => onStart({
            spreadAmounts: { rewardMinor: suggestion.rewardMinor, welcomeMinor: suggestion.welcomeMinor },
            ...(suggestion.target.kind === 'listing' ? { spread: { kind: 'listing', listingId: suggestion.target.listingId, title: suggestion.title ?? 'this item' } } : {}),
          })}>Start with these</button>
        </div>
      ) : (
        <div className="spl__card spl__card--warn">
          <b>No item has room for a drive right now</b>
          <p className="spl__note">Each would keep under {pct(KEEP_WARN_SHARE)} of its price once a drive pays on top. Lower an offer or a commission below, then check again.</p>
        </div>
      )}

      <div className="spl__listhead">
        <b>{needs.length ? `${needs.length} of ${impact.rows.length} items need a look` : `All ${impact.rows.length} items look fine`}</b>
        <span className="faint">Lowest share kept first</span>
      </div>
      <ul className="spl__list">
        {rows.map((row) => <ItemRow key={row.id} row={row} onFix={() => setFixing(items.find((listing) => listing.id === row.id) ?? null)} />)}
      </ul>
      {impact.rows.length > SHOWN && (
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${impact.rows.length}`}
        </button>
      )}

      {fixing && (
        <ItemOffersDialog listing={fixing} store={store} onClose={() => setFixing(null)}
          onSaved={(listing) => {
            setItems((list) => (list ?? []).map((entry) => (entry.id === listing.id ? listing : entry)));
            setFixing(null);
          }} />
      )}
    </section>
  );
}

function Verdict({ covered }: { covered: ItemImpact[] }) {
  if (covered.length === 0) return null;
  const low = covered.filter((row) => row.worst.keptShare < KEEP_WARN_SHARE);
  if (low.length === 0) return <span className="spl__ok">✓ Every item it covers keeps at least {pct(KEEP_WARN_SHARE)}.</span>;
  return <span className="spl__bad">⚠️ {low.length === 1 ? `"${low[0]!.title}" keeps` : `${low.length} items keep`} under {pct(KEEP_WARN_SHARE)} with it.</span>;
}

function ItemRow({ row, onFix }: { row: ItemImpact; onFix: () => void }) {
  const tone = row.worst.keptMinor <= 0 ? 'danger' : row.worst.keptShare < KEEP_WARN_SHARE ? 'warn' : 'ok';
  const share = Math.max(0, Math.min(1, row.worst.keptShare));
  const issues = row.overlaps.map((overlap) => overlap.title);
  return (
    <li className={`spl__row spl__row--${tone}`}>
      <div className="spl__rowmain">
        <Link to={`/listing/${row.id}`} className="spl__name">{row.title}</Link>
        <span className="spl__kept">
          keeps <b>{money(Math.max(0, row.worst.keptMinor))}</b> of {money(row.priceMinor)} · {pct(row.worst.keptShare)}
          {row.covered ? '' : ' · not in the drive'}
        </span>
        <span className="spl__bar" aria-hidden="true"><span style={{ width: `${share * 100}%` }} /></span>
        {issues.length > 0 && (
          <span className="spl__issues">{issues.map((issue) => <span key={issue}>{issue}</span>)}</span>
        )}
      </div>
      <button type="button" className={`btn btn--sm${issues.length ? '' : ' btn--quiet'}`} onClick={onFix}>{issues.length ? 'Fix' : 'Offers'}</button>
    </li>
  );
}

/**
 * One saved item's Offers & rewards popup, saving on its own: offers,
 * commission and link discount, exactly what the item form saves.
 */
function ItemOffersDialog({ listing, store, onClose, onSaved }: {
  listing: Listing; store: StoreAccess; onClose: () => void; onSaved: (listing: Listing) => void;
}) {
  const toast = useToast();
  const [value, setValue] = useState<TermsDraft>(() => termsDraft(listing));
  const [kept, setKept] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shop = useShopRewards(listing.id, store.ownerId, store.name);
  const props = {
    value, onChange: setValue, priceMinor: listing.priceMinor, shippingMinor: listing.shippingMinor ?? null,
    preOrder: Boolean(listing.preOrder), noAffiliate: Boolean(listing.privateFor), listingId: listing.id,
  };
  const plan = planOffers(planInputOf(props, shop));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = termsBody(value);
      const saved = await api.editListing(listing.id, {
        offers: body.offers, affiliateMinor: body.affiliateMinor, affiliateOffMinor: body.affiliateOffMinor,
      } as Parameters<typeof api.editListing>[1]);
      toast('Saved.');
      onSaved(saved.listing);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save.');
      setBusy(false);
    }
  }

  return (
    <OfferPopup {...props} title={`Offers & rewards · ${listing.title}`} plan={plan} shop={shop} kept={kept}
      onKeep={(id) => setKept((list) => [...list, id])}
      onAction={(action) => setValue((current) => applied(current, action))}
      onClose={onClose}
      footer={(
        <div className="spl__save">
          {error && <ErrorNotice message={error} />}
          <button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )} />
  );
}
