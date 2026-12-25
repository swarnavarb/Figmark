import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FollowSuggestion } from '@shared/feed';
import { ApiRequestError, api } from '../api';
import { Avatar } from './ui';
import { Icon } from './Icon';
import { useToast } from './Feedback';
import { StoryTag, useStory } from './Story';
import '../styles/FollowSuggestions.css';

/**
 * People and shops worth following, each with the reason it is suggested.
 *
 * On Discover, between posts, and on an empty Social feed - the two places a
 * person is short of somebody to read. Following one says so on its card - the
 * card stays, marked Following, so the tap visibly did something - and "Not
 * now" mutes it, so it is not suggested again.
 */
export function FollowSuggestions({ title = 'People to follow', people = false, onFollowed }: {
  title?: string;
  /** People only - collectors, never shops - each on a cast headshot card. Discover's row. */
  people?: boolean;
  /** Somebody was followed: a feed showing this may want to read itself again. */
  onFollowed?: () => void;
}) {
  const [rows, setRows] = useState<FollowSuggestion[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Followed from this row: the card stays, saying so, rather than vanishing. */
  const [followed, setFollowed] = useState<ReadonlySet<string>>(new Set());
  const toast = useToast();
  const story = useStory('stage');
  const curtain = useCurtain();

  useEffect(() => {
    let live = true;
    api.followSuggestions(people ? 'people' : undefined)
      .then((found) => live && setRows(found.suggestions))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [people]);

  if (!rows || rows.length === 0) return null;

  async function follow(row: FollowSuggestion) {
    setBusy(row.followKey);
    setError(null);
    try {
      const { following } = await api.follow(row.followKey);
      if (following) {
        setFollowed((all) => new Set(all).add(row.followKey));
        toast(`Following ${row.name}. Their posts will show in your feed.`, 'ok');
        onFollowed?.();
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not follow.');
    } finally {
      setBusy(null);
    }
  }

  async function dismiss(row: FollowSuggestion) {
    setRows((all) => all?.filter((entry) => entry.followKey !== row.followKey) ?? null);
    try {
      await api.muteFeed(row.id, true);
    } catch {
      // Only a suggestion: if it comes back next time, nothing is lost.
    }
  }

  return (
    <section ref={story.ref} className={`fsug ${story.className}`} aria-label={title}>
      {story.scene}
      <StoryTag>Chapter · The cast</StoryTag>
      <h2 className="fsug__title"><Icon name="users" size={15} /> {title}</h2>
      {people ? (
        <div ref={curtain.ref} className={`fcast__stage ${curtain.className}`}>
          {/* The front curtain: down until the cast is properly in view, then
              it rolls up from its hem to under the heading, where it stays. */}
          <span className="fcast__curtain" aria-hidden="true">
            <span className="fcast__sheet">
              <span className="fcast__cloth"><i /></span>
              <span className="fcast__roll"><i /></span>
            </span>
          </span>
          <div className="fsug__row story__row">
            {rows.map((row) => (
              <CastCard key={row.followKey} row={row} busy={busy === row.followKey} following={followed.has(row.followKey)}
                onFollow={() => void follow(row)} />
            ))}
          </div>
        </div>
      ) : (
      <div className="fsug__row story__row">
        {rows.map((row) => (
          <div key={row.followKey} className="fsug__card">
            <button type="button" className="fsug__x" aria-label={`Not now: ${row.name}`} onClick={() => void dismiss(row)}>
              <Icon name="close" size={12} />
            </button>
            <Who row={row} />
            {followed.has(row.followKey) ? (
              <span className="btn btn--sm btn--quiet fsug__follow" role="status">
                <Icon name="check" size={12} /> Following
              </span>
            ) : (
              <button type="button" className="btn btn--sm fsug__follow" disabled={busy === row.followKey}
                onClick={() => void follow(row)}>
                <Icon name="plus" size={12} /> {busy === row.followKey ? 'Following…' : 'Follow'}
              </button>
            )}
          </div>
        ))}
      </div>
      )}
      {error && <p className="spost__error" role="alert">{error}</p>}
    </section>
  );
}

/**
 * The front curtain's cue. It waits for a good part of the cast to be on
 * screen, not just the band's top edge, so the roll-up is there to be seen.
 * Without an observer it is never lowered.
 */
function useCurtain(): { ref: (node: HTMLElement | null) => void; className: string } {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [state, setState] = useState<'up' | 'down' | 'rolling'>('up');
  useEffect(() => {
    if (!node || typeof IntersectionObserver === 'undefined') return;
    setState('down');
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setState('rolling');
      watch.disconnect();
    }, { threshold: 0.4 });
    watch.observe(node);
    return () => watch.disconnect();
  }, [node]);
  return { ref: setNode, className: state === 'down' ? 'is-down' : state === 'rolling' ? 'is-rolling' : '' };
}

/** The face, name and reason - opening their page when they have an address. */
function Who({ row }: { row: FollowSuggestion }) {
  const inside = (
    <>
      {row.photoUrl
        ? <img className="fsug__photo" src={row.photoUrl} alt="" loading="lazy" />
        : <Avatar name={row.name} size={52} />}
      <strong className="fsug__name">{row.name}</strong>
      <span className="fsug__kind">{row.shop ? 'Shop' : 'Collector'}{row.followerCount > 0 && ` · ${row.followerCount} ${row.followerCount === 1 ? 'follower' : 'followers'}`}</span>
      <span className="fsug__why">{row.reason}</span>
    </>
  );
  return row.handle
    ? <Link to={`/${encodeURIComponent(row.handle)}`} className="fsug__who">{inside}</Link>
    : <span className="fsug__who">{inside}</span>;
}

/**
 * A person, as one of the cast: a lamp hangs over each card from the rig and
 * its beam falls through the card onto them - their face lit in a pool of
 * light on a velvet ground. Below, their name on the playbill, star billing,
 * their numbers, and why they are suggested. Shops never get one.
 */
function CastCard({ row, busy, following, onFollow }: { row: FollowSuggestion; busy: boolean; following: boolean; onFollow: () => void }) {
  const face = (
    <>
      <span className="fcast__spot">
        {row.photoUrl
          ? <img className="fcast__photo" src={row.photoUrl} alt="" loading="lazy" />
          : <Avatar name={row.name} size={64} />}
      </span>
      <strong className="fcast__name">{row.name}</strong>
      {row.handle && <span className="fcast__handle">@{row.handle}</span>}
    </>
  );
  const stats = [
    row.followerCount > 0 ? { n: row.followerCount, label: row.followerCount === 1 ? 'follower' : 'followers' } : null,
    row.postCount ? { n: row.postCount, label: row.postCount === 1 ? 'post' : 'posts' } : null,
  ].filter((stat): stat is { n: number; label: string } => stat !== null);
  return (
    <div className="fcast">
      <span className="fcast__lamp" aria-hidden="true"><i /></span>
      <span className="fcast__beam" aria-hidden="true" />
      {row.handle
        ? <Link to={`/${encodeURIComponent(row.handle)}`} className="fcast__who">{face}</Link>
        : <span className="fcast__who">{face}</span>}
      <span className="fcast__bill">Collector</span>
      {stats.length > 0 && (
        <span className="fcast__stats">
          {stats.map((stat) => <span key={stat.label}><b>{stat.n}</b> {stat.label}</span>)}
        </span>
      )}
      <q className="fcast__why">{row.reason}</q>
      {following ? (
        <span className="fcast__follow" role="status"><Icon name="check" size={12} /> Following</span>
      ) : (
        <button type="button" className="fcast__follow" disabled={busy} onClick={onFollow}>
          <Icon name="plus" size={12} /> {busy ? 'Following…' : 'Follow'}
        </button>
      )}
    </div>
  );
}
