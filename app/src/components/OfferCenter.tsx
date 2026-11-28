import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { rewardWords, type LoyaltyCard } from '@shared/loyalty';
import {
  GOAL_INFO, KEEP_WARN_SHARE, PLAN_GOALS, planOffers,
  type PlanAction, type PlanCase, type PlanDrive, type PlanGoal, type PlanInput, type PlanLoyalty, type PlanOverlap,
} from '@shared/offer-plan';
import { givesFreeShipping } from '@shared/offers';
import { api, type ShopDrive } from '../api';
import { formatMoney } from '../format';
import { useSession } from '../session';
import { LBox, Switch, ToggleRow } from './ListingForm';
import { OfferEditor } from './Offers';
import { SpreadStudio } from './SpreadKit';
import { Modal } from './ui';
import type { TermsDraft } from './Buy';
import '../styles/OfferCenter.css';

/**
 * Offers & rewards: one place for everything an item gives away.
 *
 * On the form it is a short summary - what is on, what the shop keeps in the
 * worst case, and how many things need a look. The popup holds the rest:
 * the sums, the overlaps with a choice for each, suggestions that suit the
 * item, and every setting - item offers, affiliate commission and its link
 * discount, the shop's Spread the word and its loyalty cards. The numbers come
 * from shared/offer-plan.ts, which prices with the checkout's own maths.
 */

const money = (minor: number) => formatMoney(minor, 'INR');
const rupeesOf = (text: string) => Math.max(0, Math.round((Number(text) || 0) * 100));

/** The shop's running drives and loyalty cards, for the item being edited. */
function useShopRewards(listingId: string | undefined) {
  const { user } = useSession();
  const shopId = user?.id;
  const [drives, setDrives] = useState<ShopDrive[] | null>(null);
  const [cards, setCards] = useState<LoyaltyCard[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!shopId) return;
    let live = true;
    api.shopSpread(shopId).then((result) => live && setDrives(result.drives ?? (result.drive ? [result.drive] : []))).catch(() => live && setDrives([]));
    api.myLoyaltyCards().then((result) => live && setCards(result.cards)).catch(() => live && setCards([]));
    return () => {
      live = false;
    };
  }, [shopId, tick]);
  const covering = (drives ?? []).find((drive) => drive.referral.target.kind === 'shop'
    || (drive.referral.target.kind === 'listing' && listingId && drive.referral.target.listingId === listingId)) ?? null;
  const myCards = (cards ?? []).filter((card) => card.active && (!card.listingIds || (listingId && card.listingIds.includes(listingId))));
  return {
    shopId,
    shopName: user?.sellerProfile?.storefrontName || 'your shop',
    drives: drives ?? [],
    covering,
    cards: myCards,
    known: drives !== null && cards !== null,
    reload: () => setTick((count) => count + 1),
  };
}

function driveOf(drive: ShopDrive | null): PlanDrive | null {
  if (!drive) return null;
  const target = drive.referral.target;
  return {
    rewardMinor: drive.referral.rewardMinor,
    welcomeMinor: drive.referral.welcomeMinor ?? 0,
    label: target.kind === 'shop' ? 'your shop' : target.kind === 'listing' ? 'this item' : target.name,
  };
}

/** The biggest money reward a card covering this item gives on one unit. */
function loyaltyOf(cards: readonly LoyaltyCard[], priceMinor: number): PlanLoyalty | null {
  let best: PlanLoyalty | null = null;
  for (const card of cards) {
    for (const reward of card.rewards) {
      if (!reward) continue;
      let worth = 0;
      if (reward.kind === 'cashback_flat') worth = reward.amountMinor ?? 0;
      if (reward.kind === 'cashback_percent' || reward.kind === 'percent_off') {
        worth = Math.round(priceMinor * (reward.bp ?? 0) / 10_000);
        if (reward.capMinor) worth = Math.min(worth, reward.capMinor);
      }
      if (worth > 0 && (!best || worth > best.moneyMinor)) best = { name: card.name, moneyMinor: worth, words: rewardWords(reward, money) };
    }
  }
  return best;
}

export interface OfferCenterProps {
  value: TermsDraft;
  onChange: (next: TermsDraft) => void;
  priceMinor?: number;
  shippingMinor: number | null;
  preOrder?: boolean;
  onShowPreOrder?: () => void;
  /** A commission can't be offered here: a private deal, a power sale item. */
  noAffiliate?: boolean;
  forTemplate?: boolean;
  /** The item being edited, once it exists: a drive or card may cover just it. */
  listingId?: string;
}

/** The settings with a choice from the planner made. */
function applied(value: TermsDraft, action: PlanAction): TermsDraft {
  switch (action.type) {
    case 'remove_offer': return { ...value, offers: value.offers.filter((offer) => offer.id !== action.offerId) };
    case 'add_offer': {
      const offers = givesFreeShipping(action.offer) ? [action.offer, ...value.offers] : [...value.offers, action.offer];
      return { ...value, offers };
    }
    case 'set_link_off':
      return action.minor > 0
        ? { ...value, affiliateOff: true, affiliateOffAmount: String(action.minor / 100) }
        : { ...value, affiliateOff: false };
    case 'set_commission':
      return action.minor > 0
        ? { ...value, affiliate: true, affiliateAmount: String(action.minor / 100) }
        : { ...value, affiliate: false, affiliateOff: false };
    default: return value;
  }
}

/** The summary on the form, and the popup it opens. */
export function OfferCenter(props: OfferCenterProps) {
  const { value, onChange, priceMinor = 0, shippingMinor, preOrder, noAffiliate = false, forTemplate = false, listingId } = props;
  const shop = useShopRewards(listingId);
  const [open, setOpen] = useState(false);
  /** Overlaps the seller chose to keep as they are, so they stop asking. */
  const [kept, setKept] = useState<string[]>([]);

  const input: PlanInput = useMemo(() => ({
    priceMinor,
    shippingMinor,
    offers: value.offers,
    commissionMinor: !noAffiliate && value.affiliate ? Math.max(100, rupeesOf(value.affiliateAmount)) : 0,
    linkOffMinor: !noAffiliate && value.affiliate && value.affiliateOff ? Math.max(100, rupeesOf(value.affiliateOffAmount)) : 0,
    drive: driveOf(shop.covering),
    anyDrive: shop.drives.length > 0,
    loyalty: loyaltyOf(shop.cards, priceMinor),
    preOrder,
    advance: value.advance,
    multiple: value.quantityMode === 'multiple' || Number(value.quantity) > 1,
    affiliateAllowed: !noAffiliate,
    shopKnown: shop.known && !forTemplate,
  }), [priceMinor, shippingMinor, value, noAffiliate, shop.covering, shop.drives.length, shop.cards, shop.known, preOrder, forTemplate]);
  const plan = useMemo(() => planOffers(input), [input]);
  const open_ = plan.overlaps.filter((overlap) => overlap.tone !== 'info' && !kept.includes(overlap.id));

  return (
    <>
      <LBox icon="🎁" title="Offers & rewards"
        hint={plan.on.length ? 'Everything this item gives away, in one place.' : 'Nothing on yet. See what suits this item.'}
        right={<button type="button" className="btn btn--sm ofc-open" onClick={() => setOpen(true)}>{plan.on.length ? 'Manage' : 'Set up'}</button>}>
        {plan.on.length > 0 && (
          <ul className="ofc-chips" aria-label="Switched on">
            {plan.on.map((text) => <li key={text}>{text}</li>)}
          </ul>
        )}
        {priceMinor > 0 && plan.on.length > 0 && <KeptLine worst={plan.worst} priceMinor={priceMinor} />}
        {open_.length > 0 && (
          <button type="button" className={`ofc-flag ofc-flag--${open_.some((overlap) => overlap.tone === 'danger') ? 'danger' : 'warn'}`} onClick={() => setOpen(true)}>
            ⚠️ {open_.length === 1 ? open_[0]!.title : `${open_.length} things to check`} - choose what to keep
          </button>
        )}
        {open_.length === 0 && plan.suggestions.length > 0 && (
          <button type="button" className="ofc-tip" onClick={() => setOpen(true)}>
            💡 Suggested: {plan.suggestions[0]!.title}
          </button>
        )}
      </LBox>
      {open && (
        <OfferPopup {...props} plan={plan} shop={shop} kept={kept}
          onKeep={(id) => setKept((all) => [...all, id])}
          onAction={(action) => onChange(applied(value, action))}
          onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function KeptLine({ worst, priceMinor }: { worst: PlanCase; priceMinor: number }) {
  const share = Math.max(0, Math.min(1, worst.keptShare));
  const tone = worst.keptMinor <= 0 ? 'danger' : worst.keptShare < KEEP_WARN_SHARE ? 'warn' : 'ok';
  return (
    <div className={`ofc-kept ofc-kept--${tone}`}>
      <div className="ofc-kept__row">
        <span>Worst case you keep</span>
        <b>{money(Math.max(0, worst.keptMinor))} <small>of {money(priceMinor)}</small></b>
      </div>
      <div className="ofc-kept__bar" role="img" aria-label={`${Math.round(share * 100)}% of the price kept`}>
        <span style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

type Shop = ReturnType<typeof useShopRewards>;

function OfferPopup({ value, onChange, priceMinor = 0, shippingMinor, preOrder, onShowPreOrder, noAffiliate = false, forTemplate = false, listingId, plan, shop, kept, onKeep, onAction, onClose }: OfferCenterProps & {
  plan: ReturnType<typeof planOffers>;
  shop: Shop;
  kept: string[];
  onKeep: (id: string) => void;
  onAction: (action: PlanAction) => void;
  onClose: () => void;
}) {
  const [goal, setGoal] = useState<PlanGoal | null>(null);
  const [spreading, setSpreading] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const set = (patch: Partial<TermsDraft>) => onChange({ ...value, ...patch });
  const overlaps = plan.overlaps.filter((overlap) => !kept.includes(overlap.id));
  const suggestions = goal ? plan.suggestions.filter((entry) => entry.goals.includes(goal)) : plan.suggestions.slice(0, 3);

  function choose(overlap: PlanOverlap, action: PlanAction, label: string) {
    if (action.type === 'keep') onKeep(overlap.id);
    else onAction(action);
    setDone(`${overlap.title}: ${label}.`);
  }

  function take(action: PlanAction, title: string) {
    if (action.type === 'start_spread') { setSpreading(true); return; }
    onAction(action);
    setDone(`Added: ${title}.`);
  }

  return (
    <Modal title="Offers & rewards" layout="panel" onClose={onClose}>
      <div className="ofc">
        {priceMinor > 0 ? (
          <section className="ofc-sums" aria-label="What you keep">
            <CaseCard c={plan.regular} priceMinor={priceMinor} />
            <CaseCard c={plan.worst} priceMinor={priceMinor} worst />
          </section>
        ) : (
          <p className="ofc-note">Enter the price to see what each sale leaves you.</p>
        )}

        {done && <p className="ofc-done" role="status">✓ {done}</p>}

        {overlaps.length > 0 && (
          <section className="ofc-sec" aria-label="Choose what to keep">
            <h3 className="ofc-h">Choose what to keep</h3>
            {overlaps.map((overlap) => (
              <article key={overlap.id} className={`ofc-clash ofc-clash--${overlap.tone}`}>
                <b>{overlap.title}</b>
                <p>{overlap.body}</p>
                <div className="ofc-clash__choices">
                  {overlap.choices.map((choice) => (
                    <button key={choice.id} type="button" className="ofc-choice" onClick={() => choose(overlap, choice.action, choice.label)}>
                      <b>{choice.label}</b>
                      {choice.hint && <span>{choice.hint}</span>}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </section>
        )}

        <section className="ofc-sec" aria-label="Suggestions">
          <h3 className="ofc-h">What do you want from this item?</h3>
          <div className="ofc-goals" role="radiogroup" aria-label="Your goal">
            {PLAN_GOALS.map((id) => (
              <button key={id} type="button" role="radio" aria-checked={goal === id} className={`ofc-goal${goal === id ? ' is-on' : ''}`}
                onClick={() => setGoal(goal === id ? null : id)}>
                <span aria-hidden="true">{GOAL_INFO[id].icon}</span> {GOAL_INFO[id].label}
              </button>
            ))}
          </div>
          {goal && <p className="ofc-advice">{GOAL_INFO[goal].advice}</p>}
          {suggestions.length > 0 ? (
            <ul className="ofc-sugs">
              {suggestions.map((entry) => (
                <li key={entry.id} className="ofc-sug">
                  <span className="ofc-sug__icon" aria-hidden="true">{entry.icon}</span>
                  <span className="ofc-sug__text"><b>{entry.title}</b><span>{entry.why}</span></span>
                  <button type="button" className="btn btn--sm" onClick={() => take(entry.action, entry.title)}>
                    {entry.action.type === 'start_spread' ? 'Start' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ofc-note">{goal ? 'You already have what suits this goal, or adding more would cost too much of the price.' : 'Nothing more to suggest - this item is well set up.'}</p>
          )}
        </section>

        <section className="ofc-sec" aria-label="Item offers">
          <h3 className="ofc-h">🏷️ Offers on this item</h3>
          <p className="ofc-note">Buyers get the single best money-off offer, plus free shipping if one gives it - offers never add up.</p>
          <OfferEditor offers={value.offers} onChange={(offers) => set({ offers })} priceMinor={priceMinor}
            shippingMinor={shippingMinor} preOrder={forTemplate ? undefined : preOrder} onShowPreOrder={onShowPreOrder ? () => { onClose(); onShowPreOrder(); } : undefined} />
        </section>

        <section className="ofc-sec" aria-label="Affiliate commission">
          <div className="ofc-sechead">
            <h3 className="ofc-h">🤝 Affiliate commission</h3>
            {!noAffiliate && <Switch checked={value.affiliate} onChange={(affiliate) => set({ affiliate, ...(affiliate ? {} : { affiliateOff: false }) })} label="Affiliate commission" />}
          </div>
          {noAffiliate ? (
            <p className="ofc-note">Not on this kind of listing.</p>
          ) : (
            <AffiliateFields value={value} set={set} priceMinor={priceMinor} />
          )}
        </section>

        {!forTemplate && (
          <section className="ofc-sec" aria-label="Spread the word">
            <h3 className="ofc-h">📣 Spread the word</h3>
            <p className="ofc-note">Runs on your whole shop, an item or a drop for a set time, and pays store credit for each new buyer people bring - whether or not they buy this.</p>
            {!shop.known ? <p className="ofc-note">Checking your shop…</p> : shop.drives.length === 0 ? (
              <div className="ofc-row">
                <span>None running.</span>
                <button type="button" className="btn btn--sm btn--quiet" onClick={() => setSpreading(true)}>Start one</button>
              </div>
            ) : (
              <ul className="ofc-drives">
                {shop.drives.map((drive) => {
                  const r = drive.referral;
                  const about = r.target.kind === 'shop' ? 'Your shop' : r.target.kind === 'listing' ? r.target.title : r.target.name;
                  const covers = shop.covering?.postId === drive.postId;
                  return (
                    <li key={drive.postId}>
                      <span>
                        <b>{about}</b>{covers ? ' · covers this item' : ''}
                        <small>
                          {r.rewardMinor > 0 ? `${money(r.rewardMinor)} per new buyer` : 'Goals only'}
                          {r.welcomeMinor ? ` · ${money(r.welcomeMinor)} welcome credit` : ''}
                          {` · ${r.phase === 'soon' ? 'starts' : 'ends'} ${new Date(r.phase === 'soon' ? r.startsAt : r.endsAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}
                        </small>
                      </span>
                      <Link className="btn btn--sm btn--quiet" target="_blank" rel="noreferrer"
                        to={`/social/p/${encodeURIComponent(drive.channelId)}/${encodeURIComponent(drive.postId)}`}>Board</Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {!forTemplate && (
          <section className="ofc-sec" aria-label="Loyalty cards">
            <h3 className="ofc-h">🎟️ Loyalty cards</h3>
            {!shop.known ? <p className="ofc-note">Checking your shop…</p> : shop.cards.length === 0 ? (
              <div className="ofc-row">
                <span>None cover this item.</span>
                <Link className="btn btn--sm btn--quiet" to="/shop?tab=loyalty" target="_blank" rel="noreferrer">Loyalty cards</Link>
              </div>
            ) : (
              <ul className="ofc-drives">
                {shop.cards.map((card) => (
                  <li key={card.id}>
                    <span>
                      <b>{card.name}</b>
                      <small>{card.rewards.filter(Boolean).map((reward) => rewardWords(reward!, money)).join(' · ') || 'No rewards yet'}</small>
                    </span>
                    <Link className="btn btn--sm btn--quiet" to="/shop?tab=loyalty" target="_blank" rel="noreferrer">Edit</Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div className="ofc-foot">
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
      {spreading && shop.shopId && (
        <SpreadStudio storeId={shop.shopId} storeName={shop.shopName}
          about={listingId ? { kind: 'listing', listingId, title: 'this item' } : undefined}
          onClose={() => setSpreading(false)}
          onPosted={() => { setSpreading(false); shop.reload(); setDone('Spread the word started.'); }} />
      )}
    </Modal>
  );
}

function CaseCard({ c, priceMinor, worst = false }: { c: PlanCase; priceMinor: number; worst?: boolean }) {
  const tone = c.keptMinor <= 0 ? 'danger' : c.keptShare < KEEP_WARN_SHARE ? 'warn' : 'ok';
  const lines = [...c.buyerParts.map((part) => ({ ...part, side: 'b' })), ...c.payoutParts.map((part) => ({ ...part, side: 'p' }))];
  return (
    <div className={`ofc-case ofc-case--${tone}${worst ? ' ofc-case--worst' : ''}`}>
      <span className="ofc-case__who">{worst ? 'Worst case' : 'Usual sale'}</span>
      <b className="ofc-case__title">{c.who}</b>
      <ul className="ofc-case__lines">
        <li><span>Price</span><span>{money(priceMinor)}</span></li>
        {lines.map((line) => (
          <li key={line.label}><span>{line.label}</span><span>−{money(line.minor)}</span></li>
        ))}
        {lines.length === 0 && <li className="ofc-case__none"><span>Nothing taken off</span><span /></li>}
      </ul>
      <div className="ofc-case__kept">
        <span>You keep</span>
        <b>{money(Math.max(0, c.keptMinor))} <small>{Math.max(0, Math.round(c.keptShare * 100))}%</small></b>
      </div>
    </div>
  );
}

/** Commission, and the discount a link gives: what was on the item form, word for word. */
function AffiliateFields({ value, set, priceMinor }: { value: TermsDraft; set: (patch: Partial<TermsDraft>) => void; priceMinor: number }) {
  const commissionRupees = Math.max(0, Math.round(Number(value.affiliateAmount) || 0));
  const offRupees = Math.max(0, Math.round(Number(value.affiliateOffAmount) || 0));
  const maxOffRupees = priceMinor > 0 ? Math.floor(priceMinor / 100) - commissionRupees - 1 : null;
  const keptRupees = priceMinor > 0 ? Math.floor(priceMinor / 100) - commissionRupees - offRupees : null;
  if (!value.affiliate) {
    return <p className="ofc-note">Off. Turn it on and anyone can share their own link to this item; you pay them a fixed amount for each unit that sells and is delivered. Best for selling more of one item.</p>;
  }
  return (
    <>
      <label className="field">
        <span>Commission per unit sold (₹)</span>
        <input type="number" inputMode="decimal" min="1" step="1" value={value.affiliateAmount}
          onChange={(e) => set({ affiliateAmount: e.target.value })} />
        <span className="field__hint">Owed once the item is delivered; you pay it to the affiliate and mark it paid on the order.</span>
      </label>
      <ToggleRow icon="🎁" title="Discount through a link"
        hint={value.affiliateOff
          ? `Buyers who come through somebody's link pay ₹${value.affiliateOffAmount || '—'} less. It is printed on every picture and preview they share.`
          : 'Off: a link earns its sharer, but the buyer pays the usual price.'}
        checked={value.affiliateOff} onChange={(affiliateOff) => set({ affiliateOff })} />
      {value.affiliateOff && (
        <label className="field">
          <span>Buyer&apos;s discount per unit (₹)</span>
          <input type="number" inputMode="decimal" min="1" step="1" value={value.affiliateOffAmount}
            max={maxOffRupees != null && maxOffRupees >= 1 ? maxOffRupees : undefined}
            onChange={(e) => set({ affiliateOffAmount: e.target.value })} />
          <span className="field__hint">
            Comes off what you are paid. With the commission, it must leave you at least ₹1 of the price
            {maxOffRupees != null && maxOffRupees >= 1 ? ` - at most ₹${maxOffRupees.toLocaleString('en-IN')} here` : ''}.
          </span>
          {keptRupees != null && offRupees > 0 && keptRupees < 1 && (
            <span className="notice notice--error">
              ₹{commissionRupees.toLocaleString('en-IN')} commission and ₹{offRupees.toLocaleString('en-IN')} off leave you nothing of the price. Lower one of them.
            </span>
          )}
        </label>
      )}
    </>
  );
}
