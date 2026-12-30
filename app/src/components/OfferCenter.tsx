import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { rewardWords, type LoyaltyCard } from '@shared/loyalty';
import {
  GOAL_INFO, KEEP_WARN_SHARE, PLAN_GOALS, loyaltyFor, planOffers,
  type PlanAction, type PlanCase, type PlanDrive, type PlanGoal, type PlanInput, type PlanOverlap,
} from '@shared/offer-plan';
import { FREE_SHIPPING_TAKEN, givesFreeShipping, shippingOfferClash } from '@shared/offers';
import { ApiRequestError, api, type ShopDrive } from '../api';
import { formatMoney } from '../format';
import { useSession } from '../session';
import { LBox, Switch, ToggleRow } from './ListingForm';
import { OfferEditor } from './Offers';
import { SpreadStudio } from './SpreadKit';
import { Modal } from './ui';
import { Spinner } from './Spinner';
import { ProGate } from './Billing';

// Opened from the popup now and then; loaded only then.
const LoyaltyManager = onDemand(() => import('./LoyaltyManager').then((module) => module.LoyaltyManager), 'part');
import type { TermsDraft } from './Buy';
import '../styles/OfferCenter.css';
import { onDemand } from '../onDemand';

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
export function useShopRewards(listingId: string | undefined, storeId?: string, storeName?: string) {
  const { user } = useSession();
  const shopId = storeId ?? user?.id;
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
    /** Every live card the shop has, whether or not it covers this item. */
    allCards: (cards ?? []).filter((card) => card.active),
    shopName: storeName || user?.sellerProfile?.storefrontName || 'your shop',
    drives: drives ?? [],
    covering,
    cards: myCards,
    known: drives !== null && cards !== null,
    reload: () => setTick((count) => count + 1),
  };
}

/** A drive set up for this item before it is published, counted as if it were running. */
function pendingDrive(value: TermsDraft): PlanDrive | null {
  const referral = value.spreadLater?.referral;
  return referral ? { rewardMinor: referral.rewardMinor ?? 0, welcomeMinor: referral.welcomeMinor ?? 0, label: 'this item' } : null;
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
  /** A new item: cards picked for it are joined once it is published (value.loyaltyCardIds). */
  cardsAfterPublish?: boolean;
  /** The item's title, for Spread the word. */
  itemTitle?: string;
}

/** The cards that will cover this item: those that do now, and those picked for it before it is published. */
function cardsFor(shop: Shop, value: TermsDraft, listingId: string | undefined, afterPublish: boolean): LoyaltyCard[] {
  if (listingId || !afterPublish) return shop.cards;
  const picked = new Set(value.loyaltyCardIds ?? []);
  return [...shop.cards, ...shop.allCards.filter((card) => card.listingIds && picked.has(card.id)).map((card) => ({ ...card, listingIds: null }))];
}

/** The settings with a choice from the planner made. */
export function applied(value: TermsDraft, action: PlanAction): TermsDraft {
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

/** What the planner reads: the form as it stands, with the shop's drive and cards. */
export function planInputOf(props: OfferCenterProps, shop: Shop): PlanInput {
  const { value, priceMinor = 0, shippingMinor, preOrder, noAffiliate = false, forTemplate = false, listingId, cardsAfterPublish = false } = props;
  return {
    priceMinor,
    shippingMinor,
    offers: value.offers,
    commissionMinor: !noAffiliate && value.affiliate ? Math.max(100, rupeesOf(value.affiliateAmount)) : 0,
    linkOffMinor: !noAffiliate && value.affiliate && value.affiliateOff ? Math.max(100, rupeesOf(value.affiliateOffAmount)) : 0,
    drive: driveOf(shop.covering) ?? pendingDrive(value),
    anyDrive: shop.drives.length > 0 || Boolean(value.spreadLater),
    loyalty: loyaltyFor(cardsFor(shop, value, listingId, cardsAfterPublish), listingId, priceMinor, money),
    preOrder,
    advance: value.advance,
    multiple: value.quantityMode === 'multiple' || Number(value.quantity) > 1,
    affiliateAllowed: !noAffiliate,
    shopKnown: shop.known && !forTemplate,
  };
}

/** The summary on the form, and the popup it opens. */
export function OfferCenter(props: OfferCenterProps) {
  const { value, onChange, priceMinor = 0, shippingMinor, preOrder, noAffiliate = false, forTemplate = false, listingId } = props;
  const shop = useShopRewards(listingId);
  const [open, setOpen] = useState(false);
  /** Overlaps the seller chose to keep as they are, so they stop asking. */
  const [kept, setKept] = useState<string[]>([]);

  const input = useMemo(() => planInputOf(props, shop),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the props that feed the sums are listed
    [priceMinor, shippingMinor, value, noAffiliate, shop.covering, shop.drives.length, shop.cards, shop.allCards, shop.known, preOrder, forTemplate, listingId]);
  const plan = useMemo(() => planOffers(input), [input]);
  const open_ = plan.overlaps.filter((overlap) => overlap.tone !== 'info' && !kept.includes(overlap.id));

  return (
    <div id="sell-offers">
      <LBox icon="🎁" title="Offers & rewards"
        hint={plan.on.length ? 'Everything this item gives away, in one place.' : 'Nothing on yet. See what suits this item.'}
        right={<button type="button" className="btn btn--sm ofc-open" onClick={() => setOpen(true)}>{plan.on.length ? 'Manage' : 'Set up'}</button>}>
        {plan.on.length > 0 && (
          <ul className="ofc-chips" aria-label="Switched on">
            {plan.on.map((text) => <li key={text}>{text}</li>)}
          </ul>
        )}
        {priceMinor > 0 && plan.on.length > 0 && <KeptLine worst={plan.worst} priceMinor={priceMinor} />}
        {shippingOfferClash(value.offers, shippingMinor) && (
          <div className="notice notice--error shipclash" role="alert">
            <span>{FREE_SHIPPING_TAKEN} This item can&apos;t be published until one of them goes.</span>
            <span className="shipclash__fixes">
              <button type="button" className="btn btn--sm" onClick={() => onChange({ ...value, offers: value.offers.filter((offer) => !givesFreeShipping(offer)) })}>
                Remove the offer
              </button>
            </span>
          </div>
        )}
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
    </div>
  );
}

function KeptLine({ worst, priceMinor, label = 'Worst case you keep' }: { worst: PlanCase; priceMinor: number; label?: string }) {
  const share = Math.max(0, Math.min(1, worst.keptShare));
  const tone = worst.keptMinor <= 0 ? 'danger' : worst.keptShare < KEEP_WARN_SHARE ? 'warn' : 'ok';
  return (
    <div className={`ofc-kept ofc-kept--${tone}`}>
      <div className="ofc-kept__row">
        <span>{label}</span>
        <b>{money(Math.max(0, worst.keptMinor))} <small>of {money(priceMinor)}</small></b>
      </div>
      <div className="ofc-kept__bar" role="img" aria-label={`${Math.round(share * 100)}% of the price kept`}>
        <span style={{ ['--w' as string]: `${share * 100}%` }} />
      </div>
    </div>
  );
}

export type Shop = ReturnType<typeof useShopRewards>;

type PopTab = 'ideas' | 'offers' | 'rewards';

export function OfferPopup({ value, onChange, priceMinor = 0, shippingMinor, preOrder, onShowPreOrder, noAffiliate = false, forTemplate = false, listingId, cardsAfterPublish = false, itemTitle, plan, shop, kept, onKeep, onAction, onClose, title = 'Offers & rewards', footer }: OfferCenterProps & {
  title?: string;
  /** In place of the Done button: a dialog that saves on its own puts Save here. */
  footer?: ReactNode;
  plan: ReturnType<typeof planOffers>;
  shop: Shop;
  kept: string[];
  onKeep: (id: string) => void;
  onAction: (action: PlanAction) => void;
  onClose: () => void;
}) {
  const [goal, setGoal] = useState<PlanGoal | null>(null);
  const [spreading, setSpreading] = useState(false);
  const [managing, setManaging] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState(false);
  // A first look starts on ideas; an item already set up starts on its offers.
  const [tab, setTab] = useState<PopTab>(plan.on.length ? 'offers' : 'ideas');
  const set = (patch: Partial<TermsDraft>) => onChange({ ...value, ...patch });
  const overlaps = plan.overlaps.filter((overlap) => !kept.includes(overlap.id));
  const suggestions = goal ? plan.suggestions.filter((entry) => entry.goals.includes(goal)) : plan.suggestions.slice(0, 3);
  // What Spread the word is about from here: this item - the one being listed, if it is not live yet.
  const spreadAbout = listingId ? { kind: 'listing' as const, listingId, title: itemTitle || 'this item' }
    : cardsAfterPublish ? { kind: 'listing' as const, listingId: '', title: itemTitle || 'this item' } : undefined;
  const spreadLater = !listingId && cardsAfterPublish;
  const rewardsOn = (value.affiliate ? 1 : 0) + (shop.covering || value.spreadLater ? 1 : 0) + cardsFor(shop, value, listingId, cardsAfterPublish).length;
  const tabs: { id: PopTab; label: string; count?: number }[] = [
    { id: 'ideas', label: '💡 Ideas', count: plan.suggestions.length || undefined },
    { id: 'offers', label: '🏷️ Offers', count: value.offers.length || undefined },
    ...(forTemplate && noAffiliate ? [] : [{ id: 'rewards' as const, label: '🎟️ Rewards', count: rewardsOn || undefined }]),
  ];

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
    <Modal title={title} layout="panel" onClose={onClose}>
      <div className="ofc">
        {priceMinor > 0 ? (
          <section className="ofc-top" aria-label="What you keep">
            <KeptLine worst={plan.worst} priceMinor={priceMinor} label={plan.on.length ? 'Worst case you keep' : 'You keep'} />
            {plan.on.length > 0 && (
              <button type="button" className="ofc-more" aria-expanded={breakdown} onClick={() => setBreakdown(!breakdown)}>
                {breakdown ? 'Hide the sums' : 'See the sums'}
              </button>
            )}
            <div className={`ofc-fold${breakdown ? ' is-open' : ''}`}>
              <div className="ofc-sums">
                <CaseCard c={plan.regular} priceMinor={priceMinor} />
                <CaseCard c={plan.worst} priceMinor={priceMinor} worst />
              </div>
            </div>
          </section>
        ) : (
          <p className="ofc-note">Enter the price to see what each sale leaves you.</p>
        )}

        {done && <p key={done} className="ofc-done" role="status">✓ {done}</p>}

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

        <div className="ofc-tabs" role="tablist" aria-label="Offers and rewards">
          <span className="ofc-tabs__pill" aria-hidden="true"
            style={{ width: `calc(${100 / tabs.length}% - 4px)`, transform: `translateX(calc(${tabs.findIndex((entry) => entry.id === tab)} * (100% + 4px)))` }} />
          {tabs.map((entry) => (
            <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id} className={tab === entry.id ? 'is-on' : ''}
              onClick={() => setTab(entry.id)}>
              {entry.label}{entry.count ? <span className="ofc-tabs__n">{entry.count}</span> : null}
            </button>
          ))}
        </div>

        <div key={tab} className="ofc-pane" role="tabpanel">
        {tab === 'ideas' && (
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
        )}

        {tab === 'offers' && (
          <section className="ofc-sec" aria-label="Item offers">
            <p className="ofc-note">Buyers get the single best money-off offer, plus free shipping if one gives it. Offers don't add up - except a group-buy reward, which comes on top of a wholesale price.</p>
            <OfferEditor offers={value.offers} onChange={(offers) => set({ offers })} priceMinor={priceMinor}
              shippingMinor={shippingMinor} preOrder={forTemplate ? undefined : preOrder} onShowPreOrder={onShowPreOrder ? () => { onClose(); onShowPreOrder(); } : undefined} />
          </section>
        )}

        {tab === 'rewards' && (<>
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
            <LoyaltyPicks shop={shop} value={value} set={set} listingId={listingId} afterPublish={cardsAfterPublish}
              onManage={() => setManaging(true)} onDone={setDone} />
          )}

          {!forTemplate && (
            <section className="ofc-sec" aria-label="Spread the word">
              <h3 className="ofc-h">📣 Spread the word</h3>
              <p className="ofc-note">Store credit for every new buyer people bring, on your shop or one item, for a set time.</p>
              {value.spreadLater?.referral && (
                <div className="ofc-row ofc-pending">
                  <span>
                    <b>Starts when this item is live</b>
                    <small>{money(value.spreadLater.referral.rewardMinor ?? 0)} per new buyer
                      {value.spreadLater.referral.welcomeMinor ? ` · ${money(value.spreadLater.referral.welcomeMinor)} welcome credit` : ''}</small>
                  </span>
                  <button type="button" className="btn btn--sm btn--quiet" onClick={() => { set({ spreadLater: null }); setDone('Spread the word taken off.'); }}>Remove</button>
                </div>
              )}
              {!shop.known ? <p className="ofc-note">Checking your shop…</p> : shop.drives.length === 0 ? (
                !value.spreadLater && (
                  <div className="ofc-row">
                    <span>None running.</span>
                    <button type="button" className="btn btn--sm btn--quiet" onClick={() => setSpreading(true)}>Start one for this item</button>
                  </div>
                )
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
                        <Link className="btn btn--sm btn--quiet" onClick={onClose}
                          to={`/social/p/${encodeURIComponent(drive.channelId)}/${encodeURIComponent(drive.postId)}`}>Board</Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {/* Only drives about the whole shop or other items: one just for this item is a tap away. */}
              {shop.known && shop.drives.length > 0 && !value.spreadLater && !shop.drives.some((drive) => drive.referral.target.kind === 'listing' && drive.referral.target.listingId === listingId) && (
                <button type="button" className="btn btn--sm btn--quiet ofc-spreadhere" onClick={() => setSpreading(true)}>+ Start one for this item</button>
              )}
            </section>
          )}
        </>)}
        </div>

        <div className="ofc-foot">
          {footer ?? <button type="button" className="btn" onClick={onClose}>Done</button>}
        </div>
      </div>
      {spreading && shop.shopId && (
        <SpreadStudio storeId={shop.shopId} storeName={shop.shopName}
          about={spreadAbout}
          later={spreadLater ? (body) => { set({ spreadLater: body }); setSpreading(false); setDone('Spread the word will start the moment this item is live.'); } : undefined}
          onClose={() => setSpreading(false)}
          onPosted={() => { setSpreading(false); shop.reload(); setDone('Spread the word started.'); }} />
      )}
      {/* Here, over the item, rather than in a new tab: the form waits underneath. */}
      {managing && (
        <Modal title="Loyalty cards" layout="panel" onClose={() => { setManaging(false); shop.reload(); }}>
          <ProGate feature="loyalty" ownerId={shop.shopId ?? ''}>
            <Suspense fallback={<Spinner />}><LoyaltyManager ownerId={shop.shopId ?? ''} forListing={listingId} /></Suspense>
          </ProGate>
        </Modal>
      )}
    </Modal>
  );
}

/** A card as the save takes it, covering these items. */
export function cardBody(card: LoyaltyCard, listingIds: string[] | null) {
  return {
    id: card.id, name: card.name, theme: card.theme, active: card.active, listingIds,
    minOrderMinor: card.minOrderMinor, rewards: card.rewards, cashbackDays: card.cashbackDays ?? null,
  };
}

/**
 * The shop's loyalty cards, each with a switch for this item: on, and buying
 * this item stamps that card. A card for every item is always on. For an item
 * not yet published, the switch is remembered and applied once it is.
 */
function LoyaltyPicks({ shop, value, set, listingId, afterPublish, onManage, onDone }: {
  shop: Shop;
  value: TermsDraft;
  set: (patch: Partial<TermsDraft>) => void;
  listingId?: string;
  afterPublish: boolean;
  onManage: () => void;
  onDone: (text: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const picked = new Set(value.loyaltyCardIds ?? []);
  const canPick = Boolean(listingId) || afterPublish;

  async function toggle(card: LoyaltyCard, on: boolean) {
    setError(null);
    if (!listingId) {
      set({ loyaltyCardIds: on ? [...picked, card.id] : [...picked].filter((id) => id !== card.id) });
      onDone(on ? `${card.name} will cover this item once it is live.` : `${card.name} taken off this item.`);
      return;
    }
    setBusy(card.id);
    try {
      const ids = card.listingIds ?? [];
      await api.saveLoyaltyCard(cardBody(card, on ? [...new Set([...ids, listingId])] : ids.filter((id) => id !== listingId)));
      shop.reload();
      onDone(on ? `${card.name} now covers this item.` : `${card.name} taken off this item.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That card did not change.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ofc-sec" aria-label="Loyalty cards">
      <div className="ofc-sechead">
        <h3 className="ofc-h">🎟️ Loyalty cards</h3>
        <button type="button" className="btn btn--sm btn--quiet" onClick={onManage}>{shop.allCards.length ? 'Manage' : '+ New card'}</button>
      </div>
      {!shop.known ? <p className="ofc-note">Checking your shop…</p> : shop.allCards.length === 0 ? (
        <p className="ofc-note">No cards yet. A card stamps every order and pays a reward on the stamps you pick - the best way to turn first buyers into regulars.</p>
      ) : (
        <ul className="ofc-cards">
          {shop.allCards.map((card) => {
            const everything = card.listingIds === null;
            const on = everything || Boolean(listingId && card.listingIds?.includes(listingId)) || (!listingId && picked.has(card.id));
            return (
              <li key={card.id} className={`ofc-card${on ? ' is-on' : ''} ofc-card--${card.theme}`}>
                <span className="ofc-card__chip" aria-hidden="true">🎟️</span>
                <span className="ofc-card__text">
                  <b>{card.name}</b>
                  <small>{card.rewards.filter(Boolean).map((reward) => rewardWords(reward!, money)).join(' · ') || 'No rewards yet'}</small>
                </span>
                {everything ? (
                  <span className="ofc-card__all">Every item</span>
                ) : canPick ? (
                  <Switch checked={on} onChange={(next) => void toggle(card, next)} label={`${card.name} covers this item`} />
                ) : null}
                {busy === card.id && <span className="ofc-card__busy" aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="notice notice--error">{error}</p>}
    </section>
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
