import { renderToString } from 'react-dom/server';
import { Route, Routes, StaticRouter } from 'react-router-dom';
import { AppShell } from './AppShell';
import { ToastHost } from './components/Feedback';
import { QuestProvider } from './components/QuestContext';
import { VoiceProvider } from './components/SocialVoice';
import { UndoHost } from './components/Undo';
import { FeedPage } from './pages/FeedPage';
import { SessionProvider } from './session';

/**
 * Home as a guest first sees it, as markup, for the build to write into
 * index.html (see vite.first-screen.ts). Drawn by the components the app
 * itself uses, so the two cannot drift apart. Never part of the app's bundle.
 */
export function homeMarkup(): string {
  return renderToString(
    <StaticRouter location="/">
      <SessionProvider><ToastHost><UndoHost><VoiceProvider><QuestProvider>
        <Routes>
          <Route element={<AppShell />}><Route path="/" element={<FeedPage />} /></Route>
        </Routes>
      </QuestProvider></VoiceProvider></UndoHost></ToastHost></SessionProvider>
    </StaticRouter>,
  );
}
