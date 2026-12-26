import { renderToString } from 'react-dom/server';
import { Route, Routes, StaticRouter } from 'react-router-dom';
import { AppShell } from './AppShell';
import { ToastHost } from './components/Feedback';
import { QuestProvider } from './components/QuestContext';
import { VoiceProvider } from './components/SocialVoice';
import { UndoHost } from './components/Undo';
import { DiscoverPage } from './pages/DiscoverPage';
import { FeedPage } from './pages/FeedPage';
import { SessionProvider } from './session';

/**
 * Home and Discover as a guest first sees them, as markup, for the build to
 * write into their pages (see vite.first-screen.ts). Drawn by the components the app
 * itself uses, so the two cannot drift apart: Discover's is its header and tabs over the same
 * skeletons the app starts from. Never part of the app's bundle.
 */
function draw(location: string, page: JSX.Element): string {
  return renderToString(
    <StaticRouter location={location}>
      <SessionProvider><ToastHost><UndoHost><VoiceProvider><QuestProvider>
        <Routes>
          <Route element={<AppShell />}><Route path={location} element={page} /></Route>
        </Routes>
      </QuestProvider></VoiceProvider></UndoHost></ToastHost></SessionProvider>
    </StaticRouter>,
  );
}

export const homeMarkup = (): string => draw('/', <FeedPage />);
export const discoverMarkup = (): string => draw('/discover', <DiscoverPage />);
