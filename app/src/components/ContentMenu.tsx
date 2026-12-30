import { Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { type ReportTarget } from '@shared/moderation';
import { onDemand } from '../onDemand';

/* The two forms behind the menu: fetched when one is opened. */
const ReportModal = onDemand(() => import('./DisputeFlows').then((module) => module.ReportModal), 'box');
const RaiseDisputeModal = onDemand(() => import('./DisputeFlows').then((module) => module.RaiseDisputeModal), 'box');

/**
 * The ⋯ on a review, comment or post: "Report now" and "Raise a dispute".
 * On your own words, the one thing you can ask for is validation.
 */
export function ContentMenu({ targetType, targetId, parentId, authorId, label, mine, reported, onReported, onDelete }: {
  targetType: Exclude<ReportTarget, 'listing'>;
  targetId: string;
  parentId: string;
  authorId?: string;
  /** What the dispute popup says it is about. */
  label: string;
  mine: boolean;
  /** This viewer already has an open report on it. */
  reported?: boolean;
  onReported?: () => void;
  /** Offered first when the viewer may delete it, so a row needs one menu rather than a menu and a button. */
  onDelete?: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<'report' | 'validate' | 'dispute' | null>(null);
  const [place, setPlace] = useState<CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLSpanElement>(null);

  // Fixed to the viewport, not the comment: the ⋮ often sits at a thread's
  // left edge, and a neighbouring comment would otherwise paint over it.
  function toggle() {
    if (!menu && button.current) {
      const rect = button.current.getBoundingClientRect();
      const width = 200;
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
      const below = window.innerHeight - rect.bottom > 120;
      setPlace(below ? { left, top: rect.bottom + 4 } : { left, bottom: window.innerHeight - rect.top + 4 });
    }
    setMenu(!menu);
  }

  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (event.type === 'scroll' || !(event.target instanceof Node)
        || !(list.current?.contains(event.target) || button.current?.contains(event.target))) setMenu(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  return (
    <span className="cmenu">
      <button ref={button} type="button" className="iconbtn cmenu__btn" aria-label="More" aria-haspopup="menu" aria-expanded={menu}
        onClick={toggle}>
        ⋮
      </button>
      {menu && createPortal(
        <span ref={list} className="cmenu__list" role="menu" style={place}>
          {onDelete && (
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onDelete(); }}>🗑️ Delete</button>
          )}
          {mine ? (
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setOpen('validate'); }}>✅ Ask to validate</button>
          ) : (
            <>
              <button type="button" role="menuitem" disabled={reported}
                onClick={() => { setMenu(false); setOpen('report'); }}>
                ⚠️ {reported ? 'Reported · under review' : 'Report now'}
              </button>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); setOpen('dispute'); }}>⚖️ Raise a dispute</button>
            </>
          )}
        </span>,
        document.body,
      )}
      <Suspense fallback={null}>
      {(open === 'report' || open === 'validate') && (
        <ReportModal targetType={targetType} targetId={targetId} parentId={parentId} kind={open}
          onClose={() => setOpen(null)} onSent={onReported} />
      )}
      {open === 'dispute' && (
        <RaiseDisputeModal onClose={() => setOpen(null)}
          target={{ type: targetType, id: targetId, parentId, againstId: authorId, label }} />
      )}
      </Suspense>
    </span>
  );
}
