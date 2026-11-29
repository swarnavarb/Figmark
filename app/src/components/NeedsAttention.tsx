import { useCallback, useEffect, useState } from 'react';
import type { Listing } from '@shared/models';
import type { StoreAccess } from '@shared/stores';
import { FIX_KIND_LABELS } from '@shared/listing-fix';
import { api } from '../api';
import { timeAgo } from '../format';
import { EditListingDialog } from './Buy';
import { Icon } from './Icon';

/**
 * Needs attention: what a shop must act on now, at the top of the shop
 * coach and for every shop, Pro or not - listings Figmark sent back to fix,
 * paused ones first. "Fix now" opens the listing's editor, where the items in
 * its photo can be marked; saving the fix puts a paused listing back on sale.
 * Styled in styles/ShopCoach.css, which the coach that holds it loads.
 */
export function NeedsAttention({ store }: { store: StoreAccess }) {
  const [fixes, setFixes] = useState<Listing[]>([]);
  const [editing, setEditing] = useState<Listing | null>(null);
  const load = useCallback(() => {
    void api.attention(store.isOwner ? undefined : store.ownerId).then((result) => setFixes(result.fixes)).catch(() => undefined);
  }, [store.isOwner, store.ownerId]);
  useEffect(load, [load]);
  // Opened from the notification: bring it into view.
  useEffect(() => {
    if (fixes.length && new URLSearchParams(window.location.search).has('attention')) {
      document.getElementById('needs-attention')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [fixes.length]);
  if (fixes.length === 0) return null;
  return (
    <section id="needs-attention" className="needfix" aria-label="Needs attention">
      <h2 className="needfix__title"><Icon name="bell" size={16} /> Needs attention <span className="needfix__count">{fixes.length}</span></h2>
      <ul className="needfix__list">
        {fixes.map((listing) => {
          const fix = listing.fixRequest!;
          const lead = (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.url;
          return (
            <li key={listing.id} className="needfix__item">
              {lead && <img className="needfix__photo" src={lead} alt="" loading="lazy" />}
              <div className="needfix__body">
                <b>{listing.title}</b>
                <span className="needfix__what">
                  {FIX_KIND_LABELS[fix.kind]}
                  {fix.pausedFrom ? <span className="badge badge--danger">Paused - off sale until fixed</span> : null}
                </span>
                <p className="needfix__note">“{fix.note}” <span className="faint">- Figmark, {timeAgo(fix.requestedAt)}</span></p>
              </div>
              <button type="button" className="btn btn--sm" onClick={() => setEditing(listing)}>Fix now</button>
            </li>
          );
        })}
      </ul>
      {editing && (
        <EditListingDialog listing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
    </section>
  );
}
