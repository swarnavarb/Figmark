import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BUSINESS_LABELS, type BusinessKind, type BusinessRef } from '@shared/service-coach';
import { ApiRequestError, api } from '../api';
import { useToast } from './Feedback';

/**
 * Which business a coach is for, and who else may open it.
 *
 * One account can run a shop, a forwarding company and a studio. Each has its
 * own coach, and every coach says at the top which business its tips are for
 * and links to the others' - so a tip about confirming a parcel payment is
 * never read as one about the shop. The owner decides here whether the team
 * may open this coach too; it is the owner's alone until they do.
 */
export function CoachScope({ kind, ownerId, name, isOwner, coachCrew, others: given, onCrew }: {
  kind: BusinessKind;
  ownerId: string;
  name: string;
  isOwner: boolean;
  coachCrew: boolean;
  /** The other businesses, when the caller already has them. */
  others?: BusinessRef[];
  onCrew?: (on: boolean) => void;
}) {
  const toast = useToast();
  const [others, setOthers] = useState<BusinessRef[] | null>(given ?? null);
  const [shared, setShared] = useState(coachCrew);
  const [busy, setBusy] = useState(false);
  useEffect(() => setShared(coachCrew), [coachCrew]);
  useEffect(() => {
    if (given) { setOthers(given); return; }
    let gone = false;
    void api.businesses()
      .then(({ businesses }) => { if (!gone) setOthers(businesses.filter((entry) => !(entry.kind === kind && entry.ownerId === ownerId))); })
      .catch(() => { if (!gone) setOthers([]); });
    return () => { gone = true; };
  }, [given, kind, ownerId]);

  async function toggle(next: boolean) {
    setBusy(true);
    setShared(next);
    try {
      await api.setCrewCoach(kind, next);
      onCrew?.(next);
      toast(next ? 'Your team can open this coach now.' : 'Only you can open this coach now.', 'ok');
    } catch (err) {
      setShared(!next);
      toast(err instanceof ApiRequestError ? err.message : 'That did not save.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const rest = (others ?? []).filter((entry) => entry.coach);
  return (
    <div className="cscope">
      <p className="cscope__for">
        <span className={`cscope__tag cscope__tag--${kind}`}>{BUSINESS_LABELS[kind]}</span>
        Every tip here is for <b>{name}</b>{rest.length > 0 ? ', not your other businesses.' : '.'}
      </p>
      {rest.length > 0 && (
        <p className="cscope__others">
          <span className="faint">Tips for your other businesses are in their own coach:</span>{' '}
          {rest.map((entry, index) => (
            <span key={`${entry.kind}:${entry.ownerId}`}>
              {index > 0 && ' · '}
              <Link to={entry.link}>{entry.name} <small className="faint">({BUSINESS_LABELS[entry.kind]})</small></Link>
            </span>
          ))}
        </p>
      )}
      {isOwner ? (
        <label className="cscope__crew">
          <input type="checkbox" checked={shared} disabled={busy} onChange={(event) => void toggle(event.target.checked)} />
          <span>Let my team open this coach <small className="faint">· off, only you see it</small></span>
        </label>
      ) : (
        <p className="faint cscope__note">The owner shared this coach with the team.</p>
      )}
    </div>
  );
}
