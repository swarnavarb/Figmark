import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SERVICE_COACH_AREAS, type ServiceCoachArea, type ServiceCoachTip } from '@shared/service-coach';
import type { StoreKind } from '@shared/service-stores';
import { ApiRequestError, api, type ServiceCoachView } from '../api';
import { ErrorNotice } from './ui';
import { SkeletonText } from './Feedback';
import { CoachScope } from './CoachScope';

/**
 * The coach for a forwarder or a studio: what is waiting on the store, what
 * would lift its rating and trust, and what to set up next - every tip with a
 * button into the console tab that does it, and a tag saying which business
 * it is for. The owner's, unless they share it with the team.
 */
export function ServiceCoach({ kind, ownerId, onGo }: {
  kind: StoreKind;
  ownerId: string;
  /** Open a console tab. */
  onGo: (tab: string) => void;
}) {
  const [data, setData] = useState<ServiceCoachView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [area, setArea] = useState<ServiceCoachArea | 'all'>('all');

  const load = useCallback(() => {
    void api.serviceCoach(kind, ownerId).then(setData)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the coach.'));
  }, [kind, ownerId]);
  useEffect(load, [load]);

  if (error) return <ErrorNotice message={error} />;
  if (!data) return <SkeletonText lines={6} />;

  const quests = `/quests?svc=${kind}:${encodeURIComponent(ownerId)}`;
  const press = (tip: ServiceCoachTip) => {
    void api.serviceCoachTip(kind, ownerId, tip.id).catch(() => undefined);
    const tab: Record<Exclude<ServiceCoachTip['action'], null>, string> = {
      requests: 'requests', quotes: 'quotes', lots: 'requests', channel: 'channel', share: 'overview',
      settings: 'store', routes: 'store', services: 'store', portfolio: 'store', coach: 'coach',
    };
    if (tip.action) onGo(tab[tip.action]);
  };
  const areas = (Object.keys(SERVICE_COACH_AREAS) as ServiceCoachArea[]).filter((key) => data.tips.some((tip) => tip.area === key));
  const shown = data.tips.filter((tip) => area === 'all' || tip.area === area);

  return (
    <section className="svcoach stack">
      <CoachScope kind={kind} ownerId={ownerId} name={data.business.name} isOwner={data.isOwner} coachCrew={data.coachCrew} others={data.others}
        onCrew={(on) => setData((now) => (now ? { ...now, coachCrew: on } : now))} />

      <div className="svcoach__head">
        <span className="svcoach__health" style={{ ['--p' as string]: `${data.health}%` }} title="How the store is doing, 0-100">
          <b>{data.health}</b><small>health</small>
        </span>
        <span className="svcoach__sum">
          <b>Level {data.level.level} · {data.level.title}</b>
          <small className="faint">
            {data.record.rating === null ? 'No ratings yet' : `${data.record.rating.toFixed(1)}★ from ${data.record.ratingCount}`}
            {data.record.trust !== null ? ` · trust ${data.record.trust}/100` : ''}
            {` · disputes ${data.record.disputesWon} won, ${data.record.disputesLost} lost`}
          </small>
        </span>
        <Link to={quests} className="btn btn--sm btn--quiet">Quests</Link>
      </div>

      {areas.length > 1 && (
        <div className="seg svcoach__areas" role="tablist" aria-label="Kind of tip">
          <button type="button" role="tab" aria-selected={area === 'all'} className={area === 'all' ? 'is-on' : ''} onClick={() => setArea('all')}>All · {data.tips.length}</button>
          {areas.map((key) => (
            <button key={key} type="button" role="tab" aria-selected={area === key} className={area === key ? 'is-on' : ''} onClick={() => setArea(key)}>
              {SERVICE_COACH_AREAS[key]} · {data.tips.filter((tip) => tip.area === key).length}
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <p className="faint">Nothing waiting on you. Post an update in your channel or check your quests.</p>
      ) : (
        <ul className="svcoach__tips">
          {shown.map((tip) => (
            <li key={tip.id} className={`svcoach__tip svcoach__tip--${tip.area}`}>
              <span className="svcoach__body">
                <span className="svcoach__meta">
                  <span className="svcoach__area">{SERVICE_COACH_AREAS[tip.area]}</span>
                  <span className="svcoach__for" title="The business this tip is for">for {tip.business.name}</span>
                </span>
                <b>{tip.title}</b>
                <small>{tip.why}</small>
              </span>
              {tip.action === null
                ? <Link to={quests} className="btn btn--sm">{tip.label}</Link>
                : <button type="button" className="btn btn--sm" onClick={() => press(tip)}>{tip.label}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
