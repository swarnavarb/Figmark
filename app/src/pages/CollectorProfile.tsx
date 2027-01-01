import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgeDialog, useBadgeParam, type BadgeOwner } from '../components/BadgeDialog';
import { BADGE_META, badgeDetail, type Badge, type BadgeKind } from '@shared/play';
import { boardInfo, medalLink, seasonLabel } from '@shared/boards';
import type { CollectionItem } from '@shared/models';
import {
  ApiRequestError, api,
  type CollectionCandidate, type CollectionShelf, type CollectorPage, type PostCard, type PublicProfile,
} from '../api';
import { SkeletonText, useToast } from '../components/Feedback';
import { SkelBlock, SkelInline } from '../components/PageSkeletons';
import { Glyph, LevelRing } from '../components/Quest';
import { SocialPostCard } from '../components/SocialPost';
import { shrink } from '../components/PhotoManager';
import { ManagerTag } from '../components/ManagerBadge';
import { VerifiedChips, VerifiedTick } from '../components/VerifiedChips';
import { Avatar, EmptyState, LevelChip, LoadFailed, Modal, Thumb } from '../components/ui';
import { brandHueFor, formatDate, timeAgo, formatCount } from '../format';
import {
  Bio, FollowCounts, HonoursCard, LEVELS_EXPLAINED, PageActions, RatingSheet, RatingSlab, ReviewsTab,
} from '../components/ProfileParts';
import { PhotoSales } from '../components/PhotoSales';
import { LoadsMore } from '../components/LoadsMore';
import { Select } from '../components/Select';
import { reducedMotion } from '../motion';
import { useDraftUploads } from '../draft-uploads';

/**
 * A person's page, as a collector's.
 *
 * Everything on it is read from the record: the ratings are from people who
 * completed a trade with them, the disputes are counted from how each one
 * ended, the level and stickers are the same game they play on their Quests
 * page, and the collection is things that were actually delivered to them.
 * Their tasks, packs, saves and spending stay private.
 */

export interface Person {
  userId: string;
  displayName: string;
  handle: string | null;
  photoUrl?: string | null;
  coverUrl?: string | null;
  bio?: string;
  tags?: string[];
  memberSince?: string;
  lastSeenAt?: string | null;
}

export type ProfilePart = Pick<PublicProfile,
  'sellerId' | 'isStore' | 'handle' | 'displayName' | 'ownerHandle' | 'trustScore' | 'memberSince' | 'rating' | 'followerCount' | 'verified' | 'gameBadges'>;

/* ── The header every person page shares ──────────────────────────────── */

/**
 * Banner, level ring, name, the buttons, bio, rating, stats and showcase.
 *
 * Used on anybody's page and on your own hub at /me, so the two always look
 * the same - the only difference is the buttons under the name.
 */
export function CollectorHeader({ person, actions, page, onRetryPage, onReviews, onWins, onLoaded, isMe = false }: {
  person: Person;
  actions: ReactNode;
  /** Your own page: honours read as yours. */
  isMe?: boolean;
  /** The public page: its one rating and follower count. Absent until loaded. */
  page: ProfilePart | null;
  /** The public page did not load: asks for it again. */
  onRetryPage?: () => void;
  onReviews: () => void;
  /** The leaderboard count was tapped: open the Wins tab, where the medals are. */
  onWins: () => void;
  /** Their record arrived - the page shows its leaderboard medals with the wins. */
  onLoaded?: (collector: CollectorPage) => void;
}) {
  const [collector, setCollector] = useState<CollectorPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  const [ratingOpen, setRatingOpen] = useState(false);
  // Someone with no username yet has no page to wait for.
  const waiting = !page && !onRetryPage && Boolean(person.handle);

  useEffect(() => {
    setCollector(null);
    setFailed(false);
    void api.collector(person.userId)
      .then((next) => {
        setCollector(next);
        onLoaded?.(next);
      })
      .catch(() => setFailed(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the person changes; the callback is whoever is listening now
  }, [person.userId, asked]);

  const stats = collector?.stats;

  return (
    <>
      <div className={`storefront__cover storefront__cover--${brandHueFor(person.handle ?? person.displayName)}`}>
        {person.coverUrl && <img loading="lazy" decoding="async" src={person.coverUrl} alt="" />}
      </div>

      <div className="storefront__body">
        {/* The name sits on the cover, just above its edge; everything about them lines up under it. */}
        <header className="phead">
          <div className="phead__face qprofile__avatar">
            {collector && <LevelRing level={collector.level} progress={collector.progress} size={96} />}
            <span className="qprofile__face">
              {person.photoUrl ? <img loading="lazy" decoding="async" src={person.photoUrl} alt="" /> : <Avatar name={person.displayName} size={72} />}
            </span>
            {collector && <span className="qprofile__lv">Lv {collector.level}</span>}
          </div>
          <div className="phead__name">
            <h1>{person.displayName}<VerifiedTick checks={page?.verified} /></h1>
            <span className="phead__line">
              {person.handle && <span className="phead__handle">@{person.handle}</span>}
              {collector && <LevelChip tag={{ level: collector.level, title: collector.title }} inline />}
              {collector && collector.streak.current > 1 && (
                <span className="qchip__streak"><Glyph name="flame" size={12} />{collector.streak.current}</span>
              )}
            </span>
          </div>
          <div className="phead__details">
            {/* Held until the page is read: the line and the ticks it will show. */}
            {waiting && !person.memberSince && <SkelInline w={130} />}
            {waiting && <span className="row" style={{ gap: 6 }}><SkelInline w={60} h={22} /><SkelInline w={82} h={22} /><SkelInline w={72} h={22} /></span>}
            {(person.memberSince || person.lastSeenAt) && (
              <p className="phead__since">
                {person.memberSince && `Here since ${formatDate(person.memberSince)}`}
                {person.memberSince && person.lastSeenAt && ' · '}
                {person.lastSeenAt && `seen ${timeAgo(person.lastSeenAt)}`}
              </p>
            )}
            <VerifiedChips checks={page?.verified} passedOnly />
            <ManagerTag id={person.userId} />
          </div>
        </header>

        {actions}

        {onRetryPage && <LoadFailed what="this profile" onRetry={onRetryPage} />}
        {waiting && (
          <div className="pstats" aria-hidden="true">
            {['followers', 'following', 'orders', 'leaderboard'].map((label) => (
              <span key={label} className={`pstat${label === 'leaderboard' ? ' pstat--long' : ''}`}><b><SkelInline w={24} h={20} /></b><small>{label}</small></span>
            ))}
          </div>
        )}
        {page && (
          <div className="pstats">
            <FollowCounts userId={page.sellerId} followerCount={page.followerCount} isStore={false} />
            {/* Honours have their own card below; this cell says something new. */}
            <span className="pstat" title={stats ? `${stats.completed} of ${stats.orders} orders completed` : undefined}>
              <b>{stats ? <CountUp to={stats.completed} /> : '—'}</b><small>orders</small>
            </span>
            <button type="button" className="pstat pstat--tap pstat--long" onClick={onWins}
              title="Top-3 leaderboard finishes">
              <b>{collector ? <CountUp to={collector.podiums.length} /> : '—'}</b><small>leaderboard</small>
            </button>
          </div>
        )}

        {(person.bio || (person.tags && person.tags.length > 0)) && (
          <section className="ppanel" aria-label="About">
            <h2 className="ppanel__title">About</h2>
            {person.bio && <Bio text={person.bio} />}
            {person.tags && person.tags.length > 0 && (
              <div className="chips chips--tight">
                {person.tags.map((tag) => <span key={tag} className="chip chip--static">{tag}</span>)}
              </div>
            )}
          </section>
        )}

        {page ? <RatingSlab rating={page.rating} side="person" onOpen={() => setRatingOpen(true)} /> : waiting && <SkelBlock h={76} />}

        {/* The same card a shop shows: level, XP, every honour; the count opens them all. Wins have their own tab. */}
        {failed ? <LoadFailed what="this record" onRetry={() => setAsked((n) => n + 1)} /> : !collector ? (
          <SkelBlock h={300} />
        ) : (
          <HonoursCard level={collector.level} title={collector.title} progress={collector.progress}
            stickers={collector.stickers} whose={isMe ? 'mine' : 'theirs'}
            page={page ? { handle: page.handle, name: page.displayName } : null}
            line={`${formatCount(collector.xp)} XP · ${formatCount(collector.nextLevelXp - collector.xp)} to level ${collector.level + 1}`}
            how={LEVELS_EXPLAINED}
            note={(
              <>
                {collector.penalty > 0 && (
                  <p className="slevel__note"><span className="qprofile__penalty">−{collector.penalty} XP from low ratings and lost disputes</span></p>
                )}
              </>
            )} />
        )}
      </div>

      {ratingOpen && page && (
        <RatingSheet profile={page} rating={page.rating} onClose={() => setRatingOpen(false)} onReviews={onReviews}
          record={stats ? (
            <div className="qstats rsheet__qstats">
                <Stat label="Orders completed" value={String(stats.completed)} sub={`of ${stats.orders} placed`} />
                <Stat label="Disputes won" tone="ok" value={String(stats.disputesWon)}
                  sub={stats.disputesOpen ? `${stats.disputesOpen} open` : stats.disputesSettled ? `${stats.disputesSettled} settled` : 'none open'} />
                <Stat label="Disputes lost" tone={stats.disputesLost ? 'hot' : undefined} value={String(stats.disputesLost)} sub="as decided" />
                <Stat label="Reviews written" value={String(stats.reviewsWritten)} sub="after orders" />
                <Stat label="Pre-orders" value={String(stats.preOrders)} sub="joined" />
                <Stat label="Following" value={String(stats.following)} sub="shops" />
            </div>
          ) : <SkeletonText lines={2} />} />
      )}
    </>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'gold' | 'ok' | 'hot' }) {
  return (
    <div className="qstat">
      <b className={tone ? `qstat__value qtone--${tone}` : 'qstat__value'}>{value}</b>
      <span className="qstat__label">{label}</span>
      <small className="faint">{sub}</small>
    </div>
  );
}

const stillMotion = () => reducedMotion();

/** A count that runs up from nothing when it first shows, easing out. */
function CountUp({ to }: { to: number }) {
  const [shown, setShown] = useState(() => (stillMotion() ? to : 0));
  useEffect(() => {
    if (to <= 0 || stillMotion()) { setShown(to); return; }
    let frame = 0;
    const start = performance.now();
    const length = Math.min(900, 300 + to * 40);
    const tick = (now: number) => {
      const at = Math.min(1, (now - start) / length);
      setShown(Math.round(to * (1 - (1 - at) ** 3)));
      if (at < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <>{formatCount(shown)}</>;
}

/**
 * Whether a sticky element is pinned right now, so it can dress for it:
 * checked once a frame while the page scrolls, against the top it sticks at.
 */
export function useStuck<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [el, setEl] = useState<T | null>(null);
  const [stuck, setStuck] = useState(false);
  // A callback ref, so it is watched whenever it mounts - not only on the first render.
  const attach = useCallback((node: T | null) => { ref.current = node; setEl(node); }, []);
  useEffect(() => {
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = parseFloat(getComputedStyle(el).top) || 0;
      // Pinned once it sits at its top and the page has scrolled under it.
      setStuck(window.scrollY > 0 && el.getBoundingClientRect().top <= top + 0.5);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [el]);
  return [ref, stuck, attach] as const;
}

/** A piece's number in the collection, counting from the first thing they collected
 * (the list comes newest first). The shelf above the tabs and the cards share it. */
function collectorNo(items: CollectionItem[], item: CollectionItem): number {
  return items.length - items.indexOf(item);
}

/* ── The shelf, above the tabs: the latest pieces, at speed ───────────── */

/**
 * The three latest pieces of somebody's collection, so the most visual thing
 * on the page is seen without opening a tab: the newest large, the next two
 * beside it, cut on a slant over a field of speed lines. Any tap opens the
 * whole collection. Shows nothing until there is something to show.
 */
export function CollectionPreview({ userId, onOpen }: { userId: string; onOpen: () => void }) {
  const [shelf, setShelf] = useState<CollectionShelf | null>(null);
  useEffect(() => {
    setShelf(null);
    void api.collection(userId).then(setShelf).catch(() => setShelf({ groups: [], items: [] }));
  }, [userId]);
  if (!shelf || shelf.items.length === 0) return null;
  const latest = [...shelf.items].sort((a, b) => b.deliveredAt.localeCompare(a.deliveredAt)).slice(0, 3);
  return (
    <section className={`qpreview qpreview--n${latest.length}`} aria-label="Collection">
      <button type="button" className="qpreview__head" onClick={onOpen}>
        <span className="qpreview__title"><Glyph name="bolt" size={14} /> On the shelf</span>
        <span className="qpreview__all">See all {shelf.items.length} <span aria-hidden="true">›</span></span>
      </button>
      <div className="qpreview__grid">
        {latest.map((item, i) => (
          <button key={item.orderId} type="button" className="qpreview__tile" style={{ ['--i' as string]: i }}
            onClick={onOpen} aria-label={`${item.name}: open the collection`}>
            <Thumb seed={item.listingId} label={item.name} photo={item.photos[0] ? { url: item.photos[0] } : null}
              className="thumb qpreview__img" />
            <span className="qpreview__num" aria-hidden="true">{String(collectorNo(shelf.items, item)).padStart(2, '0')}</span>
            {i === 0 && <span className="qpreview__new">Latest</span>}
            <span className="qpreview__name">{item.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ── Wins: what this person won, as cards ──────────────────────────────── */

/** Each kind of win in its own colour: competitions gold, debates violet, guesses cyan. */
const WIN_TONE: Record<BadgeKind, 'gold' | 'violet' | 'cyan' | 'green' | 'coral'> = {
  contest_winner: 'gold',
  challenge_winner: 'gold',
  debate_winner: 'violet',
  guess_winner: 'cyan',
  helpful_answer: 'green',
  helpful_10: 'green',
  helpful_50: 'green',
  first_sale: 'coral',
  sales_10: 'coral',
  sales_50: 'coral',
  hundred_sales: 'coral',
  sales_500: 'coral',
};

type Podium = CollectorPage['podiums'][number];

const PLACE = { 1: { tone: 'gold', name: '1st' }, 2: { tone: 'silver', name: '2nd' }, 3: { tone: 'bronze', name: '3rd' } } as const;

/** One top-3 finish on a monthly leaderboard, as a medal on its ribbon. */
function MedalCard({ finish, index, isMe }: { finish: Podium; index: number; isMe: boolean }) {
  const board = boardInfo(finish.board);
  const place = PLACE[finish.place];
  return (
    <Link to={isMe ? medalLink(finish.board, finish.season) : '/quests'} className={`medalcard medalcard--${place.tone}`} style={{ ['--i' as string]: index }}
      aria-label={`${place.name} on the ${board?.label ?? 'hobby'} leaderboard, ${seasonLabel(finish.season)}`}>
      <span className="medalcard__ribbon" aria-hidden="true" />
      <span className="medalcard__medal" aria-hidden="true"><b>{finish.place}</b></span>
      <span className="medalcard__place">{place.name} place</span>
      <strong className="medalcard__board">
        {board?.glyph ?? '#'} {board?.label ?? finish.board.replace(/^\w+:/, '')}
      </strong>
      <small className="medalcard__season">{seasonLabel(finish.season)}</small>
    </Link>
  );
}

/**
 * Everything they won: their leaderboard medals first - a month in a hobby's
 * top three - then competitions, debates, guess games and best answers, one
 * card each, newest first. A card opens what it was won on.
 */
export function WinsTab({ wins, podiums, isMe, name, owner = null }: {
  wins: Badge[];
  /** Absent while their record loads. */
  podiums: Podium[] | null;
  isMe: boolean;
  name: string;
  /** Whose page: with it, a card opens the badge up close, to share. */
  owner?: BadgeOwner | null;
}) {
  const { asked, open, close } = useBadgeParam(wins);
  if (podiums === null) return <SkeletonText lines={3} />;
  const dialog = asked && owner ? <BadgeDialog badge={asked} owner={owner} isMe={isMe} onClose={close} /> : null;
  if (wins.length === 0 && podiums.length === 0) {
    return (
      <EmptyState title="No wins yet">
        {isMe
          ? 'Finish a month in the top three of a hobby leaderboard, win a competition, a debate or a guess-the-price game, or have an answer picked as the best, and it lands here.'
          : `When ${name} wins a competition or makes a leaderboard's top three, it lands here.`}
      </EmptyState>
    );
  }
  // Newest season first; within one, the better place first.
  const medals = [...podiums].sort((a, b) => b.season.localeCompare(a.season) || a.place - b.place);
  return (
    <div className="stack">
      {medals.length > 0 && (
        <section className="winsec" aria-label="Leaderboard">
          <h3 className="winsec__title"><Glyph name="crown" size={14} /> Leaderboard <small>{medals.length}</small></h3>
          <div className="medalcards">
            {medals.map((finish, i) => <MedalCard key={`${finish.board}-${finish.season}`} finish={finish} index={i} isMe={isMe} />)}
          </div>
        </section>
      )}
      {wins.length > 0 && (
        <section className="winsec" aria-label="Wins">
          {medals.length > 0 && <h3 className="winsec__title"><Glyph name="bolt" size={14} /> Wins <small>{wins.length}</small></h3>}
          <div className="wincards">
            {wins.map((badge, i) => {
              const inner = (
                <>
                  <span className="wincard__medal" aria-hidden="true"><span>{BADGE_META[badge.kind].emoji}</span></span>
                  <span className="wincard__body">
                    <span className="wincard__kind">{BADGE_META[badge.kind].label}</span>
                    <strong className="wincard__what">{badgeDetail(badge)}</strong>
                    <small className="wincard__when">Won {formatDate(badge.at)}</small>
                  </span>
                  <span className="wincard__go" aria-hidden="true">›</span>
                </>
              );
              const className = `wincard wincard--${WIN_TONE[badge.kind]}`;
              const style = { ['--i' as string]: i };
              return owner ? (
                <button key={badge.id} type="button" className={className} style={style} onClick={() => open(badge.id)}>{inner}</button>
              ) : (
                <Link key={badge.id} to={badge.link} className={className} style={style}>{inner}</Link>
              );
            })}
          </div>
        </section>
      )}
      {dialog}
    </div>
  );
}

/* ── The collection of delivered purchases ────────────────────────────── */

/**
 * Things this person bought and received, as cards on shelves.
 *
 * The owner adds a delivered item with one tap, names the card, sorts cards
 * onto shelves and can take one off again. Everyone else sees the shelves.
 * Tapping a card opens every photo of the item full screen.
 */
export function PurchasedCollection({ userId, isMe, owner = null }: {
  userId: string;
  isMe: boolean;
  /** Whose shelf it is, so a visitor can ask them about a piece. */
  owner?: { name: string; handle: string | null } | null;
}) {
  const toast = useToast();
  const [shelf, setShelf] = useState<CollectionShelf | null>(null);
  const [failed, setFailed] = useState(false);
  const [candidates, setCandidates] = useState<CollectionCandidate[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [viewing, setViewing] = useState<string | null>(null);
  const [newShelf, setNewShelf] = useState('');
  const [managing, setManaging] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      if (isMe) {
        const result = await api.myCollection();
        setShelf({ groups: result.groups, items: result.items });
        setCandidates(result.candidates);
      } else {
        setShelf(await api.collection(userId));
      }
    } catch {
      setFailed(true);
    }
  }, [isMe, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(write: () => Promise<CollectionShelf>, done?: string) {
    try {
      const result = await write();
      setShelf({ groups: result.groups, items: result.items });
      if (done) toast(done, 'ok');
      return true;
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'That did not save.', 'error');
      return false;
    }
  }

  async function add(candidate: CollectionCandidate) {
    const ok = await run(() => api.collectionAdd(candidate.orderId, filter !== 'all' && filter !== 'none' ? filter : null), 'Added to your collection · +20 XP');
    if (ok) setCandidates((list) => list.filter((entry) => entry.orderId !== candidate.orderId));
  }

  async function remove(item: CollectionItem) {
    setViewing(null);
    const ok = await run(() => api.collectionRemove(item.orderId), 'Taken off your page');
    if (ok) void load();
  }

  if (!shelf) return failed ? <LoadFailed what="this collection" onRetry={() => void load()} /> : <SkeletonText lines={3} />;

  const unsorted = shelf.items.filter((item) => item.groupId === null);
  // "All" reads shelf by shelf, each under its own name, with the unsorted last.
  const sections = filter === 'all'
    ? [
      ...shelf.groups.map((group) => ({ id: group.id, name: group.name, items: shelf.items.filter((item) => item.groupId === group.id) })),
      { id: 'none', name: shelf.groups.length ? 'Unsorted' : '', items: unsorted },
    ].filter((section) => section.items.length > 0)
    : [{ id: filter, name: '', items: filter === 'none' ? unsorted : shelf.items.filter((item) => item.groupId === filter) }];
  const open = shelf.items.find((item) => item.orderId === viewing) ?? null;

  return (
    <div className="stack qcollection">
      <p className="faint" style={{ margin: 0 }}>
        {isMe
          ? 'Things delivered to you, as cards. Add one when it arrives, then open it to put it on a shelf or pick its photo.'
          : 'Things delivered to them through Figmark, as cards.'}
      </p>

      {isMe && candidates.length > 0 && (
        <section className="qready" id="ready">
          <div className="qpanel__head">
            <h3><Glyph name="gift" size={15} /> Ready to add · {candidates.length}</h3>
          </div>
          <div className="qready__row">
            {candidates.map((candidate) => (
              <div key={candidate.orderId} className="qready__item">
                <Thumb seed={candidate.listingId} label={candidate.itemName} photo={candidate.photo ? { url: candidate.photo } : null}
                  className="thumb qready__thumb" />
                <span className="qready__name">{candidate.itemName}</span>
                <small className="faint">Delivered {formatDate(candidate.deliveredAt)}</small>
                <button type="button" className="btn btn--sm qbtn-gold" onClick={() => void add(candidate)}>Add</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {(shelf.groups.length > 0 || isMe) && (
        <div className="chips qshelves">
          <button type="button" className={`chip${filter === 'all' ? ' is-on' : ''}`} onClick={() => setFilter('all')}>
            All {shelf.items.length}
          </button>
          {shelf.groups.map((group) => (
            <button key={group.id} type="button" className={`chip${filter === group.id ? ' is-on' : ''}`} onClick={() => setFilter(group.id)}>
              {group.name} {shelf.items.filter((item) => item.groupId === group.id).length}
            </button>
          ))}
          {shelf.groups.length > 0 && unsorted.length > 0 && (
            <button type="button" className={`chip${filter === 'none' ? ' is-on' : ''}`} onClick={() => setFilter('none')}>
              Unsorted {unsorted.length}
            </button>
          )}
          {isMe && (
            <button type="button" className="chip qshelves__manage" onClick={() => setManaging(true)}>+ Shelves</button>
          )}
        </div>
      )}

      {sections.length === 0 || sections.every((section) => section.items.length === 0) ? (
        <EmptyState title={shelf.items.length === 0 ? 'No collection yet' : 'Nothing on this shelf'}>
          {shelf.items.length === 0
            ? (isMe ? 'When an order is delivered it shows up above, ready to add.' : 'Nothing added yet.')
            : 'Open a card to move it here.'}
        </EmptyState>
      ) : sections.map((section) => (
        <section key={section.id} className="qshelf">
          {section.name && <h3 className="shelfhead"><span>{section.name}</span></h3>}
          <div className="qitems">
            {section.items.map((item, i) => (
              <button key={item.orderId} type="button" className="qitem" style={{ ['--i' as string]: i }}
                onClick={() => setViewing(item.orderId)} aria-label={`Open ${item.name}`}>
                <RoyalCard item={item} no={collectorNo(shelf.items, item)} />
              </button>
            ))}
          </div>
        </section>
      ))}

      {open && (
        <CardViewer item={open} no={collectorNo(shelf.items, open)} isMe={isMe} groups={shelf.groups} owner={owner} userId={userId} onClose={() => setViewing(null)}
          onEdit={(changes, done) => run(() => api.collectionEdit(open.orderId, changes), done)}
          onRemove={() => void remove(open)} />
      )}

      {managing && (
        <Modal title="Shelves" onClose={() => setManaging(false)}>
          <div className="stack">
            <p className="faint" style={{ margin: 0 }}>Group your cards however you like - by series, by shop, by year. Deleting a shelf keeps its cards.</p>
            {shelf.groups.map((group) => (
              <ShelfRow key={group.id} name={group.name}
                onRename={(name) => run(() => api.collectionGroups('rename', { id: group.id, name }))}
                onDelete={() => {
                  if (filter === group.id) setFilter('all');
                  void run(() => api.collectionGroups('delete', { id: group.id }), 'Shelf deleted');
                }} />
            ))}
            <form className="row qshelf__new" onSubmit={(event) => {
              event.preventDefault();
              if (!newShelf.trim()) return;
              void run(() => api.collectionGroups('create', { name: newShelf.trim() }), 'Shelf added').then((ok) => ok && setNewShelf(''));
            }}>
              <input value={newShelf} onChange={(event) => setNewShelf(event.target.value)} maxLength={30}
                placeholder="New shelf, e.g. Gunpla" aria-label="New shelf name" />
              <button type="submit" className="btn btn--sm" disabled={!newShelf.trim()}>Add</button>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}

/**
 * One collector card: the photo edge to edge in a holographic foil frame, its
 * collector number slashed into the corner and its name across the bottom.
 * Behind it, the number again, large, over speed lines.
 */
function RoyalCard({ item, no, photo = item.photos[0], flipped = false, big = false }: {
  item: CollectionItem;
  /** Its place in the collection, counting from the first thing they collected. */
  no?: number;
  photo?: string;
  flipped?: boolean;
  big?: boolean;
}) {
  const serial = no ? String(no).padStart(2, '0') : null;
  return (
    <span className={`royal${flipped ? ' is-flipped' : ''}${big ? ' royal--big' : ''}`}>
      <span className="royal__card">
        <span className="royal__face royal__front">
          <span className="royal__frame">
            <Thumb seed={item.listingId} label={item.name} photo={photo ? { url: photo } : null} className="thumb royal__thumb" />
          </span>
          {serial && <span className="royal__no" aria-hidden="true">{serial}</span>}
        </span>
        <span className="royal__face royal__back">
          {serial && <span className="royal__serial" aria-hidden="true"><small>No.</small><b>{serial}</b></span>}
          <span className="royal__name">{item.name}</span>
          <span className="royal__date">Delivered {formatDate(item.deliveredAt)}</span>
        </span>
      </span>
    </span>
  );
}

/**
 * A card opened: the same card, larger, on a turntable. Arrows walk its photos.
 * The owner can shelve it, choose the photo it leads with, and hide the rest.
 */
function CardViewer({ item, no, isMe, groups, owner, userId, onClose, onEdit, onRemove }: {
  owner: { name: string; handle: string | null } | null;
  userId: string;
  item: CollectionItem;
  no: number;
  isMe: boolean;
  groups: CollectionShelf['groups'];
  onClose: () => void;
  onEdit: (changes: { groupId?: string | null; cover?: string; hidden?: string[]; own?: string }, done?: string) => Promise<boolean>;
  onRemove: () => void;
}) {
  const uploads = useDraftUploads();
  const toast = useToast();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const photos = item.photos;
  const photo = photos[Math.min(index, photos.length - 1)];
  const hidden = item.hiddenPhotos ?? [];
  const isHidden = photo !== undefined && hidden.includes(photo);
  const step = (by: number) => { setFlipped(false); setIndex((at) => (at + by + photos.length) % photos.length); };

  async function upload(file: File) {
    setUploading(true);
    try {
      const stored = await uploads.upload(await shrink(file));
      if (await onEdit({ own: stored.url }, 'Your photo is the cover now')) setIndex(0);
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'That photo did not upload.', 'error');
    } finally {
      setUploading(false);
    }
  }

  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="qviewer">
        <div className="qviewer__stage">
          {photos.length > 1 && (
            <button type="button" className="qviewer__arrow" aria-label="Previous photo" onClick={() => step(-1)}>‹</button>
          )}
          {/* A tap turns it over, front to back and back again. */}
          <button type="button" className="qviewer__card" onClick={() => setFlipped(!flipped)}
            aria-label={flipped ? 'Show the front' : 'Turn it over'} aria-pressed={flipped}>
            <RoyalCard item={item} no={no} photo={photo} flipped={flipped} big />
          </button>
          {photos.length > 1 && (
            <button type="button" className="qviewer__arrow" aria-label="Next photo" onClick={() => step(1)}>›</button>
          )}
        </div>
        {photos.length > 1 && (
          <div className="qviewer__dots" aria-hidden="true">
            {photos.map((url, i) => <i key={url} className={`${i === index ? 'is-on' : ''}${hidden.includes(url) ? ' is-hidden' : ''}`} />)}
          </div>
        )}
        <PhotoSales url={photo} about={item.name} by={userId} tone="light" onLeave={onClose}
          poster={owner && !isMe ? { name: owner.name, handle: owner.handle, link: owner.handle ? `/${owner.handle}` : undefined } : null} />
        <p className="faint" style={{ margin: 0 }}>
          Tap to flip
          {isHidden && ' · this photo is hidden from others'}
        </p>

        {isMe && (
          <div className="qviewer__tools">
            <input ref={fileInput} type="file" accept="image/*" hidden
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} />
            <button type="button" className="btn btn--sm qbtn-gold" disabled={uploading} onClick={() => fileInput.current?.click()}>
              {uploading ? 'Uploading…' : item.ownPhoto ? 'Change your cover photo' : 'Add your own cover photo'}
            </button>
            <label className="field">
              <span>Shelf</span>
              <Select value={item.groupId ?? ''} onChange={(event) => void onEdit({ groupId: event.target.value || null }, 'Moved')}>
                <option value="">Unsorted</option>
                {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </Select>
            </label>
            {photo && index > 0 && (
              <div className="row">
                <button type="button" className="btn btn--sm btn--quiet"
                  onClick={() => void onEdit({ cover: photo, hidden: hidden.filter((url) => url !== photo) }, 'Now the cover photo').then((ok) => ok && setIndex(0))}>
                  Make this the cover
                </button>
                <button type="button" className="btn btn--sm btn--quiet"
                  onClick={() => void onEdit({ hidden: isHidden ? hidden.filter((url) => url !== photo) : [...hidden, photo] }, isHidden ? 'Shown to others' : 'Hidden from others')}>
                  {isHidden ? 'Show to others' : 'Hide from others'}
                </button>
              </div>
            )}
            <button type="button" className="btn btn--sm btn--quiet qitem__remove" onClick={onRemove}>Take off my page</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ShelfRow({ name, onRename, onDelete }: { name: string; onRename: (name: string) => Promise<boolean>; onDelete: () => void }) {
  const [value, setValue] = useState(name);
  return (
    <div className="row qshelf__row">
      <input value={value} maxLength={30} aria-label="Shelf name" onChange={(event) => setValue(event.target.value)}
        onBlur={() => { if (value.trim() && value.trim() !== name) void onRename(value.trim()); else setValue(name); }} />
      <button type="button" className="btn btn--sm btn--quiet" onClick={onDelete}>Delete</button>
    </div>
  );
}

/* ── The page ──────────────────────────────────────────────────────────── */

type Tab = 'feed' | 'reviews' | 'wins' | 'collection';

export function CollectorProfile({ profile, isMe, onFollow, reload }: {
  profile: PublicProfile;
  isMe: boolean;
  onFollow: (following: boolean, followers?: number) => void;
  reload: () => void;
}) {
  const [posts, setPosts] = useState<PostCard[] | null>(null);
  const [postsFailed, setPostsFailed] = useState(false);
  // How many there are, and where the next page of them starts.
  const [postCount, setPostCount] = useState(0);
  const [olderPosts, setOlderPosts] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  // Feed first: the shelf above the tabs already shows the collection -
  // unless the news of a badge brought them here, which opens it under Wins.
  const [params] = useSearchParams();
  const badgeAsked = params.has('badge');
  const [tab, setTab] = useState<Tab>(badgeAsked ? 'wins' : 'feed');
  const [tabsRef, stuck, tabsAttach] = useStuck<HTMLDivElement>();
  const [podiums, setPodiums] = useState<CollectorPage['podiums'] | null>(null);
  const openTab = (next: Tab) => {
    setTab(next);
    tabsRef.current?.scrollIntoView({ behavior: stillMotion() ? 'auto' : 'smooth', block: 'start' });
  };
  const openCollection = () => openTab('collection');

  // Posts are read when the tab is first opened: most visits are not for them.
  useEffect(() => {
    setPosts(null);
    setPostsFailed(false);
    setTab(badgeAsked ? 'wins' : 'feed');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new person resets the tab.
  }, [profile.sellerId]);
  useEffect(() => {
    if (tab !== 'feed' || posts !== null || postsFailed) return;
    let live = true;
    api.personPosts(profile.sellerId).then((result) => {
      if (!live) return;
      setPosts(result.posts);
      setPostCount(result.total);
      setOlderPosts(result.older);
      setOlderFailed(false);
    }).catch(() => live && setPostsFailed(true));
    return () => {
      live = false;
    };
  }, [tab, posts, postsFailed, profile.sellerId]);
  const showing = useRef(profile.sellerId);
  showing.current = profile.sellerId;
  async function morePosts() {
    if (!olderPosts || loadingOlder) return;
    const whose = profile.sellerId;
    setLoadingOlder(true);
    setOlderFailed(false);
    try {
      const page = await api.personPosts(whose, olderPosts);
      if (showing.current !== whose) return;
      setPosts((list) => [...(list ?? []), ...page.posts.filter((card) => !list?.some((held) => held.post.id === card.post.id))]);
      setOlderPosts(page.older);
    } catch {
      if (showing.current === whose) setOlderFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  }

  const person: Person = {
    userId: profile.sellerId,
    displayName: profile.displayName,
    handle: profile.handle,
    photoUrl: profile.photoUrl,
    coverUrl: profile.coverUrl,
    bio: profile.bio,
    tags: profile.tags,
    memberSince: profile.memberSince,
    lastSeenAt: profile.lastSeenAt,
  };

  return (
    <main className="storefront qprofile">
      <CollectorHeader person={person} page={profile} isMe={isMe} onReviews={() => setTab('reviews')}
        onWins={() => openTab('wins')} onLoaded={(collector) => setPodiums(collector.podiums)}
        actions={<PageActions profile={profile} isMe={isMe} onFollow={onFollow}
          edit={<Link to="/me?tab=settings#settings" className="pbtn pbtn--follow">Edit profile</Link>} />} />

      <div className="storefront__body">
        <CollectionPreview userId={profile.sellerId} onOpen={openCollection} />
        <div ref={tabsAttach} className={`tabs tabs--sticky${stuck ? ' is-stuck' : ''}`}>
          <button type="button" className={`tab${tab === 'feed' ? ' is-on' : ''}`} onClick={() => setTab('feed')}>
            Feed {posts ? postCount : ''}
          </button>
          <button type="button" className={`tab${tab === 'collection' ? ' is-on' : ''}`} onClick={() => setTab('collection')}>
            Collection
          </button>
          <button type="button" className={`tab${tab === 'reviews' ? ' is-on' : ''}`} onClick={() => setTab('reviews')}>
            Reviews {profile.rating.count}
          </button>
          <button type="button" className={`tab${tab === 'wins' ? ' is-on' : ''}`} onClick={() => setTab('wins')}>
            Wins {(profile.gameBadges?.length ?? 0) + (podiums?.length ?? 0)}
          </button>
        </div>

        {/* Tall enough that a tab opened from above can scroll up under the header. */}
        <div className="tabpanel">
        {tab === 'collection' ? (
          <PurchasedCollection userId={profile.sellerId} isMe={isMe} owner={{ name: profile.displayName, handle: profile.handle }} />
        ) : tab === 'feed' ? (
          postsFailed ? (
            <LoadFailed what="these posts" onRetry={() => setPostsFailed(false)} />
          ) : posts === null ? (
            <SkeletonText lines={3} />
          ) : posts.length === 0 ? (
            <EmptyState title="Nothing posted yet">
              {isMe
                ? <>Your posts, polls and debates show up here. <Link to="/social">Start one</Link>.</>
                : `When ${profile.displayName} posts, it shows up here.`}
            </EmptyState>
          ) : (
            <div className="stack">
              {posts.map((card) => (
                <SocialPostCard key={card.post.id} card={card}
                  onRemoved={(id) => {
                    setPosts((list) => list?.filter((entry) => entry.post.id !== id) ?? list);
                    setPostCount((count) => Math.max(0, count - 1));
                  }} />
              ))}
              {olderPosts && <LoadsMore onReach={() => void morePosts()} busy={loadingOlder} failed={olderFailed} />}
            </div>
          )
        ) : tab === 'wins' ? (
          <WinsTab wins={profile.gameBadges ?? []} podiums={podiums} isMe={isMe} name={profile.displayName}
            owner={{ handle: profile.handle, name: profile.displayName, isStore: false }} />
        ) : (
          <ReviewsTab profile={profile} canWrite={!isMe} onWritten={reload} />
        )}
        </div>
      </div>
    </main>
  );
}
