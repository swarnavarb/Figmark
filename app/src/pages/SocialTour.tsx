import { Link } from 'react-router-dom';
import { BUY_FILMS } from '../components/BuyFilms';
import { FILMS } from '../components/SellFilms';
import { SOCIAL_FILMS } from '../components/SocialFilms';
import { Tour, type Role, type Spotlight } from '../components/Tour';
import { useSession } from '../session';

/** Discover and Social, shown: opened from Learn. */

const ROLES: Role[] = [
  { icon: 'spark', film: SOCIAL_FILMS.stream, sky: '#5B1A8C', name: 'See what is new', text: 'Posts, debates and good finds from all over Figmark.' },
  { icon: 'poll', film: SOCIAL_FILMS.vote, sky: '#1D45D1', name: 'Have your say', text: 'Vote, guess, pick a side and win prizes from shops.' },
  { icon: 'camera', film: SOCIAL_FILMS.tagged, sky: '#B23A12', name: 'Show your shelf', text: 'Share your collection and tag every piece in the photo.' },
  { icon: 'users', film: SOCIAL_FILMS.follows, sky: '#0B6E63', name: 'Follow people and shops', text: 'Their news comes to you, so you don’t miss an item.' },
  { icon: 'message', film: SOCIAL_FILMS.question, sky: '#8A1C4E', name: 'Ask other collectors', text: 'Is it real? What is it called? Somebody here knows.' },
];

const SPOTLIGHTS: Spotlight[] = [
  {
    id: 'discover', short: 'Discover', sky: '#5B1A8C', title: 'Discover: for when you don’t know what you want',
    text: 'Scroll through what collectors are sharing, voting on and selling right now. You can look around without an account.',
    points: [
      { film: SOCIAL_FILMS.stream, name: 'A mix made for you', text: 'Good shelves, busy debates and new posts in one stream. Each one says why it is there.' },
      { film: SOCIAL_FILMS.live, name: 'What is open now', text: 'The Live tab lists polls, guesses and competitions you can still join. What closes soon comes first.' },
      { film: SOCIAL_FILMS.finds, name: 'Good finds', text: 'Items that are almost gone, just got cheaper or are in demand, picked out automatically from every shop.' },
      { film: SOCIAL_FILMS.product, name: 'Product DNA', text: 'The Products tab has one page for each product. See who sells it, what it costs, what owners say and how many people want it.' },
      { film: SOCIAL_FILMS.spotted, name: 'From a photo to the item', text: 'Like something in someone’s photo? Tap Product DNA under it to see each item in the photo, who sells it and who could get it.' },
    ],
  },
  {
    id: 'play', short: 'Play and win', sky: '#1D45D1', title: 'Join in, and win things',
    text: 'Shops and collectors run small games all the time. Prizes from shops are usually store credit that you spend with them.',
    points: [
      { film: SOCIAL_FILMS.debate, name: 'Debates', text: 'Two sides, one vote. Pick yours and explain why. Some shops give a prize for the best argument.' },
      { film: SOCIAL_FILMS.guess, name: 'Guess the price', text: 'All guesses stay hidden until the shop reveals the price. The closest one wins.' },
      { film: FILMS.contest, name: 'Photo competitions', text: 'Enter a photo you took. Everyone votes or the shop picks, and the winners get a prize.' },
      { film: FILMS.spread, name: 'Spread the word', text: 'Share a shop’s link. When new people join through it, the shop gives you store credit.' },
    ],
  },
  {
    id: 'post', short: 'Post', sky: '#B23A12', title: 'Show what you have',
    text: 'Tap the + button at the bottom of the screen and choose what to make. It takes a minute.',
    points: [
      { film: SOCIAL_FILMS.tagged, name: 'Tag every piece', text: 'Post a photo of your shelf and name what is in it. People can ask about a piece or find one for themselves.' },
      { film: SOCIAL_FILMS.compare, name: 'Before and after', text: 'Show a repaint or a repair with two photos. People drag a line across to see the change.' },
      { film: SOCIAL_FILMS.vote, name: 'Run a poll', text: 'Can’t decide? Ask everyone, with words or photos, and watch the votes come in.' },
      { film: SOCIAL_FILMS.question, name: 'Ask a question', text: 'Post a photo and ask if it is real, what it is called or what it needs.' },
    ],
  },
  {
    id: 'follow', short: 'Follow', sky: '#0B6E63', title: 'Social: the people and shops you chose',
    text: 'Discover shows everyone. Social is your side, with the people you follow, your forums and your chats.',
    points: [
      { film: SOCIAL_FILMS.follows, name: 'Your Following page', text: 'Follow a person or a shop, and what they post shows up here. Filter it to photos, polls or drops.' },
      { film: SOCIAL_FILMS.early, name: 'Shop channels', text: 'Shops share new items in their channel first. When a live drop opens, followers are notified automatically and can buy at the drop price.' },
      { film: SOCIAL_FILMS.react, name: 'React and comment', text: 'Tell people you like their work, ask how they did it, or share the post with a friend.' },
    ],
  },
  {
    id: 'talk', short: 'Talk', sky: '#8A1C4E', title: 'Talk, and find things together',
    text: 'There is a place for each kind of conversation, from a big group to a private chat.',
    points: [
      { film: SOCIAL_FILMS.forum, name: 'Forums', text: 'Groups about one topic, like model kits. Everyone can join in.' },
      { film: BUY_FILMS.hunt, name: 'Wanted', text: 'Say what you are looking for and the most you would pay. Others can add “+Me”, and sellers can send you an offer.' },
      { film: SOCIAL_FILMS.chat, name: 'Private messages', text: 'Chat with a person or a shop, and send photos.' },
      { film: BUY_FILMS.block, name: 'Stay comfortable', text: 'Block anyone you don’t want to hear from. Report a post or comment for free, and our team looks at it.' },
    ],
  },
];

export function SocialTour() {
  const { user, promptAuth } = useSession();
  const discover = <Link to="/discover" className="btn btn--lg">Open Discover</Link>;
  return (
    <Tour
      prefix="social"
      label="Discover and Social features"
      title="Why use Discover and Social?"
      lead={<>
        Collecting is more fun with other people. <b>Discover</b> shows you what everyone on Figmark is sharing right now. <b>Social</b> is your side of it, with the
        people and shops you follow, your forums and your chats.
      </>}
      acts={<>{discover}{user
        ? <Link to="/social" className="btn btn--lg btn--ghost">Open Social</Link>
        : <button type="button" className="btn btn--lg btn--ghost" onClick={() => promptAuth('Create a free account to join in.', 'signup')}>Create an account</button>}</>}
      roles={ROLES}
      spots={SPOTLIGHTS}
      end={<>
        <h2>Come and say hello.</h2>
        <p>Vote in a poll, show one photo or follow one shop. That is a good first day.</p>
        <div className="sellb__acts">{discover}<Link to="/learn?tab=social" className="btn btn--lg btn--ghost">Read the Social guide</Link></div>
      </>}
    />
  );
}
