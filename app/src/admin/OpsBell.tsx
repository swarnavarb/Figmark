import { useCallback, useEffect, useRef, useState } from 'react';
import { admin, type OpsAlert } from './api';
import { goOps, warningsOf } from './nav';
import { timeAgo } from '../format';
import { Icon } from '../components/Icon';
import { SkelRows } from '../components/PageSkeletons';

/**
 * The console's own notifications: alerts about the marketplace that need an
 * operator. They land here and nowhere else - an operator's personal bell in
 * the app is for their own buying and selling.
 */

const POLL_MS = 60_000;
const QUEUES_CHANGED = 'figmark:ops-queues';

const KIND_ICON: Record<OpsAlert['kind'], string> = { behaviour: '⚠️', dispute: '⚖️', dna: '🧬', other: '🔔' };

export function OpsBell() {
  const [items, setItems] = useState<OpsAlert[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    admin.inbox().then((next) => {
      setItems(next.items);
      setUnread(next.unread);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(QUEUES_CHANGED, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(QUEUES_CHANGED, load);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  function openOne(item: OpsAlert) {
    setOpen(false);
    if (!item.read) {
      setItems((list) => list?.map((entry) => (entry.id === item.id ? { ...entry, read: true } : entry)) ?? list);
      setUnread((n) => Math.max(0, n - 1));
      void admin.inboxRead([item.id]).catch(() => undefined);
    }
    goOps(item.kind === 'behaviour' ? warningsOf(item.link) : item.link);
  }

  function readAll() {
    setItems((list) => list?.map((entry) => ({ ...entry, read: true })) ?? list);
    setUnread(0);
    void admin.inboxRead().catch(() => undefined);
  }

  return (
    <div className="opsbell" ref={box}>
      <button type="button" className={`opsbell__btn${unread ? ' opsbell__btn--on' : ''}`} aria-expanded={open}
        aria-label={unread ? `Admin alerts: ${unread} new` : 'Admin alerts'} onClick={() => setOpen((v) => !v)}>
        <Icon name="bell" size={20} />
        {unread > 0 && <span className="opsbell__count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="opsbell__panel" role="dialog" aria-label="Admin alerts">
          <div className="opsbell__head">
            <strong>Admin alerts</strong>
            {unread > 0 && <button type="button" className="opsdash__link" onClick={readAll}>Mark all read</button>}
          </div>
          {!items ? <SkelRows n={3} />
            : items.length === 0 ? <p className="muted opsbell__empty">Nothing yet. Alerts about Figmark that need you show up here.</p> : (
              <ul className="opsbell__list">
                {items.map((item) => (
                  <li key={item.id}>
                    <button type="button" className={`opsbell__item${item.read ? '' : ' opsbell__item--new'}${item.kind === 'behaviour' ? ' opsbell__item--warn' : ''}`}
                      onClick={() => openOne(item)}>
                      <span className="opsbell__icon" aria-hidden="true">{KIND_ICON[item.kind]}</span>
                      <span className="opsbell__text">
                        <strong>{item.title}</strong>
                        <span>{item.body}</span>
                        <span className="faint">{item.done ? '✓ Done · ' : ''}{timeAgo(item.at)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  );
}
