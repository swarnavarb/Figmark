import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiRequestError, api, type ChannelRow, type ForumRow } from '../api';
import { Select } from './Select';

/*
 * Sharing inside the app: the same thing, posted to your feed, a forum you
 * joined and a shop's channel - any of them, or all three at once. It is
 * always said as you, the person: a shop you run speaks for itself from its
 * own studio, not from a share sheet.
 */

const postHref = (post: { channelId: string; id: string }) =>
  `/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`;

export type Destination = 'feed' | 'forum' | 'channel';

interface Posted { where: Destination; href: string; label: string }

export function PostInFigmark({ text, photo, feed = true, onPosted }: {
  /** What the post says to start with; the sharer can change it. */
  text: string;
  /** Uploads the picture that goes with it, if there is one, and says where it went. */
  photo?: () => Promise<string | null>;
  /** Offer the sharer's own feed. Off where the feed has its own way in, like a repost. */
  feed?: boolean;
  onPosted?: (where: Destination) => void;
}) {
  const [chosen, setChosen] = useState<Set<Destination>>(() => new Set<Destination>([feed ? 'feed' : 'forum']));
  const [forums, setForums] = useState<ForumRow[] | null>(null);
  const [channels, setChannels] = useState<ChannelRow[] | null>(null);
  const [forum, setForum] = useState('');
  const [channel, setChannel] = useState('');
  const [body, setBody] = useState(text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState<Posted[]>([]);

  useEffect(() => setBody(text), [text]);

  // The rooms are only asked for once somebody picks that kind of place.
  useEffect(() => {
    if (chosen.has('forum') && forums === null) {
      void api.forums()
        .then((result) => setForums(result.forums.filter((row) => row.member)))
        .catch(() => setForums([]));
    }
    if (chosen.has('channel') && channels === null) {
      void api.channels()
        .then((result) => setChannels(result.channels))
        .catch(() => setChannels([]));
    }
  }, [chosen, forums, channels]);

  const forumOptions = (forums ?? []).map((row) => ({ id: row.id, label: row.name }));
  const channelOptions = (channels ?? []).map((row) => ({ id: row.sellerId, label: row.mine ? `${row.name} (yours)` : row.name }));
  const forumPicked = forumOptions.some((option) => option.id === forum) ? forum : forumOptions[0]?.id ?? '';
  const channelPicked = channelOptions.some((option) => option.id === channel) ? channel : channelOptions[0]?.id ?? '';

  const done = new Set(posted.map((row) => row.where));
  // Where it will go when the button is pressed: chosen, ready, and not already there.
  const targets = ([...chosen] as Destination[]).filter((where) => !done.has(where)
    && (where === 'feed' || (where === 'forum' ? Boolean(forumPicked) : Boolean(channelPicked))));

  function toggle(where: Destination) {
    setChosen((now) => {
      const next = new Set(now);
      if (next.has(where)) next.delete(where); else next.add(where);
      return next;
    });
  }

  async function submit() {
    if (targets.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    try {
      const url = photo ? await photo() : null;
      for (const where of targets) {
        try {
          const { post } = await api.createPost({
            body: body.trim(),
            photoUrls: url ? [url] : [],
            // The picture is a share card Figmark drew: it carries no Product DNA.
            ...(url ? { card: true } : {}),
            ...(where === 'forum' ? { forumId: forumPicked } : where === 'channel' ? { channelId: channelPicked, asMe: true } : {}),
          });
          const label = where === 'feed' ? 'your feed'
            : (where === 'forum' ? forumOptions.find((option) => option.id === forumPicked)?.label
              : channelOptions.find((option) => option.id === channelPicked)?.label.replace(/ \(yours\)$/, '')) ?? 'there';
          setPosted((now) => [...now, { where, href: postHref(post), label }]);
          onPosted?.(where);
        } catch (err) {
          failed.push(`${where === 'feed' ? 'Your feed' : where === 'forum' ? 'The forum' : 'The channel'}: ${err instanceof ApiRequestError ? err.message : 'could not post that.'}`);
        }
      }
    } catch (err) {
      failed.push(err instanceof ApiRequestError ? err.message : 'Could not upload the picture.');
    } finally {
      setBusy(false);
      setError(failed.length > 0 ? failed.join(' ') : null);
    }
  }

  const places: { id: Destination; label: string }[] = [
    ...(feed ? [{ id: 'feed' as const, label: 'My feed' }] : []),
    { id: 'forum', label: 'A forum' },
    { id: 'channel', label: 'A channel' },
  ];
  const everywhere = places.every((place) => done.has(place.id) || !chosen.has(place.id)) && posted.length > 0 && targets.length === 0;

  return (
    <div className="pif">
      {posted.length > 0 && (
        <div className="pif--done" role="status">
          <span>Posted to {posted.map((row) => row.label).join(', ')} 🎉</span>
          <span className="pif__seen">
            {posted.map((row) => <Link key={row.where} to={row.href} className="btn btn--sm">{row.where === 'feed' ? 'Feed post' : row.where === 'forum' ? 'Forum post' : 'Channel post'}</Link>)}
          </span>
        </div>
      )}
      {!everywhere && (
        <>
          <p className="pif__hint">Pick one or more. It is posted as you.</p>
          <div className="pif__places" role="group" aria-label="Where to post it">
            {places.map((place) => (
              <button key={place.id} type="button" aria-pressed={chosen.has(place.id)} disabled={done.has(place.id)}
                className={`pif__place${chosen.has(place.id) || done.has(place.id) ? ' is-on' : ''}`} onClick={() => toggle(place.id)}>
                {done.has(place.id) ? '✓ ' : ''}{place.label}
              </button>
            ))}
          </div>
          {chosen.has('forum') && !done.has('forum') && (
            forums === null ? <p className="pif__hint">Finding your forums…</p>
              : forumOptions.length === 0 ? <p className="pif__hint">You have not joined a forum yet. <Link to="/social?view=forums">Find one</Link></p>
                : (
                  <Select className="pif__room" value={forumPicked} aria-label="Forum" onChange={(event) => setForum(event.target.value)}>
                    {forumOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </Select>
                )
          )}
          {chosen.has('channel') && !done.has('channel') && (
            channels === null ? <p className="pif__hint">Finding your channels…</p>
              : channelOptions.length === 0 ? <p className="pif__hint">Follow a shop to post in its channel. <Link to="/social?view=channels">See channels</Link></p>
                : (
                  <Select className="pif__room" value={channelPicked} aria-label="Channel" onChange={(event) => setChannel(event.target.value)}>
                    {channelOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </Select>
                )
          )}
          <textarea className="pif__text" rows={3} maxLength={2000} value={body}
            aria-label="What the post says" onChange={(event) => setBody(event.target.value)} />
          <button type="button" className="btn btn--block" disabled={busy || targets.length === 0 || (!body.trim() && !photo)} onClick={() => void submit()}>
            {busy ? 'Posting…' : targets.length === 0 ? 'Pick where to post'
              : targets.length === 1 ? (targets[0] === 'feed' ? 'Post to my feed' : targets[0] === 'forum' ? 'Post in the forum' : 'Post in the channel')
                : `Post to ${targets.length} places`}
          </button>
        </>
      )}
      {error && <p className="notice notice--error">{error}</p>}
    </div>
  );
}
