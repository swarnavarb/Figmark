import { useCallback, useEffect, useState } from 'react';
import { SkelGrid, SkelPosts } from '../components/PageSkeletons';
import { Link, useParams } from 'react-router-dom';
import { ApiRequestError, api, type PostCard, type ShopCard } from '../api';
import { SocialPostCard } from '../components/SocialPost';
import { VoiceProvider } from '../components/SocialVoice';
import { ShopTile } from '../components/ShopCards';
import { BackLink } from '../components/ScrollManager';
import { EmptyState, ErrorNotice, LoadFailed } from '../components/ui';

import '../styles/TagPage.css';

/**
 * One tag's page: every shop that carries it, the ones most about it first.
 *
 * Reached by tapping a tag on a shop, or a #topic in a post. Read from each
 * shop's identity - its own tags and the tags on what it lists - so a shop
 * that sells resin kits turns up here whether or not it thought to say so;
 * and under the shops, the posts filed under the same topic.
 */
export function TagPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [data, setData] = useState<{ tag: { key: string; label: string }; shops: ShopCard[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Null until the posts answer, so "Nothing here yet" waits for both lists.
  const [posts, setPosts] = useState<PostCard[] | null>(null);
  const [postsFailed, setPostsFailed] = useState(false);

  const loadPosts = useCallback(() => {
    setPosts(null);
    setPostsFailed(false);
    void api.topicPosts(slug).then((found) => setPosts(found.posts)).catch(() => setPostsFailed(true));
  }, [slug]);

  useEffect(() => {
    setData(null);
    setError(null);
    void api.shopsByTag(slug).then(setData).catch((err: unknown) =>
      setError(err instanceof ApiRequestError ? err.message : 'Could not load this tag.'));
    // The posts are extra: a tag with no posts is still a page of shops.
    loadPosts();
  }, [slug, loadPosts]);

  return (
    <main className="page">
      <BackLink to="/" title={data ? <span className="tagpage__title"><span aria-hidden="true">#</span>{data.tag.label}</span> : 'Tag'} />
      {error && <ErrorNotice message={error} />}
      {!data && !error && <SkelGrid n={4} />}
      {data && (
        <>
          <div className="page__head">
            <div>
              <p className="muted">
                {data.shops.length === 0
                  ? 'No shop carries this tag yet.'
                  : `${data.shops.length} shop${data.shops.length === 1 ? '' : 's'} known for ${data.tag.label}.`}
              </p>
            </div>
            <Link to={`/?q=${encodeURIComponent(data.tag.label)}`} className="btn btn--quiet">See items</Link>
          </div>
          {data.shops.length === 0 && posts?.length === 0 ? (
            <EmptyState title="Nothing here yet">Try another tag, or search for what you are after.</EmptyState>
          ) : data.shops.length > 0 && (
            <div className="tagpage__grid">
              {data.shops.map((shop) => <ShopTile key={shop.id} shop={shop} />)}
            </div>
          )}
          {postsFailed ? <LoadFailed what="the posts" onRetry={loadPosts} /> : posts === null && <SkelPosts n={data.shops.length === 0 ? 2 : 1} />}
          {posts && posts.length > 0 && (
            <section className="tagpage__posts">
              <h2 className="tagpage__sub">Posts about {data.tag.label}</h2>
              <VoiceProvider>
                {posts.map((card) => <SocialPostCard key={card.post.id} card={card} />)}
              </VoiceProvider>
            </section>
          )}
        </>
      )}
    </main>
  );
}
