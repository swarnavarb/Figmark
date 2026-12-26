import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { FollowSuggestion, WantRow } from '@shared/feed';
import { api } from '../api';
import { formatMoney } from '../format';
import { useSession } from '../session';
import { Avatar } from './ui';
import '../styles/DeskColumns.css';

/** Keep in step with DISCOVER_IS_OPEN in vite.first-screen.ts. */
const WIDE = '(min-width: 1100px)';

/** Whether the screen has room for a second column. */
function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE).matches);
  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const change = () => setWide(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return wide;
}

/**
 * A feed with a second column beside it on a wide screen: who to follow, what
 * is running and what people are hunting. A phone draws the feed alone and
 * reads nothing extra; its own rows already carry these.
 */
export function DeskColumns({ children, topics = [], hunts }: {
  children: ReactNode;
  topics?: { key: string; label: string; to: string; posts: number }[];
  /** The hunts, from a page that reads them anyway (null until they are in). Read here when not given. */
  hunts?: WantRow[] | null;
}) {
  const wide = useWide();
  return (
    <div className="deskcols">
      <div className="deskcols__main">{children}</div>
      {wide && <DeskSide topics={topics} given={hunts} />}
    </div>
  );
}

/** One read for the visit. */
let huntsRead: Promise<WantRow[]> | null = null;
const readHunts = () => (huntsRead ??= api.discoverHunts().then((page) => page.wants).catch(() => {
  huntsRead = null;
  return [];
}));

function DeskSide({ topics, given }: { topics: { key: string; label: string; to: string; posts: number }[]; given?: WantRow[] | null }) {
  const { user } = useSession();
  const [read, setRead] = useState<WantRow[]>([]);
  const hunts = (given === undefined ? read : given ?? []).slice(0, 5);
  const ask = given === undefined;
  const [people, setPeople] = useState<FollowSuggestion[]>([]);

  useEffect(() => {
    let live = true;
    if (ask) void readHunts().then((rows) => { if (live) setRead(rows); });
    return () => { live = false; };
  }, [ask]);

  useEffect(() => {
    let live = true;
    if (user) {
      api.followSuggestions()
        .then((found) => { if (live) setPeople(found.suggestions.slice(0, 5)); })
        .catch(() => undefined);
    }
    return () => { live = false; };
  }, [user]);

  return (
    <aside className="deskside" aria-label="More on Figmark">
      {topics.length > 0 && (
        <section className="deskside__card">
          <h2>Topics</h2>
          <div className="deskside__topics">
            {topics.map((topic) => <Link key={topic.key} to={topic.to}>#{topic.label}<span className="faint">{topic.posts}</span></Link>)}
          </div>
        </section>
      )}
      {people.length > 0 && (
        <section className="deskside__card">
          <h2>Worth following</h2>
          {people.map((row) => (
            <Link key={row.followKey} className="deskside__row" to={row.handle ? `/@${row.handle}` : '/social'}>
              {row.photoUrl ? <img className="deskside__face" src={row.photoUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={row.name} size={36} />}
              <span><b>{row.name}</b><small>{row.reason}</small></span>
            </Link>
          ))}
        </section>
      )}
      {hunts.length > 0 && (
        <section className="deskside__card">
          <h2>People are hunting</h2>
          {hunts.map((want) => (
            <Link key={want.id} className="deskside__row"
              to={`/social?view=wanted&want=${encodeURIComponent(want.id)}&buyer=${encodeURIComponent(want.buyerId)}`}>
              <span>
                <b>{want.title}</b>
                <small>{want.budgetMinor !== null ? `Up to ${formatMoney(want.budgetMinor, want.currency)}` : 'Open budget'} · {want.buyerName}</small>
              </span>
            </Link>
          ))}
          <Link className="deskside__all" to="/social?view=wanted">See all</Link>
        </section>
      )}
    </aside>
  );
}
