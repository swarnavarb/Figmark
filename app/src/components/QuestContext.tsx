import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { QuestView } from '@shared/quest';
import { ApiRequestError, api, type QuestResult } from '../api';
import { useSession } from '../session';
import { useToast } from './Feedback';
import { onDemand } from '../onDemand';

const CelebrationModal = onDemand(() => import('./Quest').then((module) => module.CelebrationModal), 'quiet');

/* ── Your own quest state ──────────────────────────────────────────────── */

export interface Celebration {
  run: number;
  levelBefore: number;
  levelAfter: number;
  gained: number;
  title: string;
}

interface QuestContextValue {
  view: QuestView | null;
  refresh: () => Promise<void>;
  /** Runs a game write and celebrates whatever it earned. Null back when it failed. */
  act: (write: () => Promise<QuestResult>, title?: string) => Promise<QuestResult | null>;
}

const QuestContext = createContext<QuestContextValue>({
  view: null,
  refresh: async () => {},
  act: async () => null,
});

export function useQuest() {
  return useContext(QuestContext);
}

const LEVEL_KEY = 'figmark.level';

/**
 * Holds the signed-in person's quest view and throws the parties.
 *
 * A level can go up from somewhere that is not a game screen - an order
 * placed, a review written - so the last level seen is remembered and a jump
 * is celebrated the next time the view is read, wherever that happens.
 */
export function QuestProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const toast = useToast();
  const [view, setView] = useState<QuestView | null>(null);
  const [party, setParty] = useState<Celebration | null>(null);

  const noticeLevel = useCallback((next: QuestView) => {
    let seen = 0;
    try {
      seen = Number(window.localStorage.getItem(LEVEL_KEY) ?? 0);
      window.localStorage.setItem(LEVEL_KEY, String(next.level));
    } catch {
      return;
    }
    if (seen > 0 && next.level > seen) {
      setParty((current) => ({
        run: (current?.run ?? 0) + 1,
        levelBefore: seen,
        levelAfter: next.level,
        gained: 0,
        title: 'Level up',
      }));
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const { view: next, autoCollected } = await api.quest();
      setView(next);
      noticeLevel(next);
      // Quests finished in a day, week or month that ended before they were tapped.
      if (autoCollected?.length) {
        const xp = autoCollected.reduce((sum, task) => sum + task.xp, 0);
        toast(autoCollected.length === 1
          ? `Collected "${autoCollected[0]!.title}" for you: +${xp} XP`
          : `Collected ${autoCollected.length} finished quests for you: +${xp} XP`, 'ok');
      }
    } catch {
      // The game is a layer over the market: if it cannot load, the market still works.
    }
  }, [user, noticeLevel, toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = useCallback<QuestContextValue['act']>(async (write, title) => {
    try {
      const result = await write();
      setView(result.view);
      try {
        window.localStorage.setItem(LEVEL_KEY, String(result.view.level));
      } catch {
        // See above.
      }
      if (result.levelAfter > result.levelBefore) {
        setParty((current) => ({
          run: (current?.run ?? 0) + 1,
          levelBefore: result.levelBefore,
          levelAfter: result.levelAfter,
          gained: result.gained,
          title: 'Level up',
        }));
      } else if (result.gained > 0) {
        toast(`+${result.gained} XP`, 'ok');
      }
      return result;
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'That did not go through.', 'error');
      return null;
    }
  }, [toast]);

  const value = useMemo(() => ({ view, refresh, act }), [view, refresh, act]);
  return (
    <QuestContext.Provider value={value}>
      {children}
      {party && <Suspense fallback={null}><CelebrationModal party={party} onClose={() => setParty(null)} /></Suspense>}
    </QuestContext.Provider>
  );
}
