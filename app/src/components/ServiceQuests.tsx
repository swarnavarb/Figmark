import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SERVICE_AREA_LABELS, serviceLadder, type ServiceQuest, type ServiceQuestKind } from '@shared/service-growth';
import { TASK_XP } from '@shared/quest';
import { STORE_KIND_LABELS, type StoreKind } from '@shared/service-stores';
import { ApiRequestError, api, type ServiceQuestBoard } from '../api';
import { formatCount } from '../format';
import { ErrorNotice } from './ui';
import { BoardHead, InviteStrip, QuestHero, QuestRow, QuestTabs } from './QuestKit';
import { SkeletonText, useToast } from './Feedback';

/**
 * A forwarder's or studio's quest board, laid out like a shop's so the games
 * read as one - with quests about its own trade: parcels delivered, lots
 * landed and quotes answered for a forwarder; commissions, pieces sold and
 * work shown for a studio. Everybody on the team plays it together.
 */
export function ServiceQuests({ kind, ownerId }: { kind: StoreKind; ownerId: string }) {
  const toast = useToast();
  const [data, setData] = useState<ServiceQuestBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setTab] = useState<ServiceQuestKind | null>(null);

  const load = useCallback(() => {
    void api.serviceQuests(kind, ownerId).then(setData)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load the quests.'));
  }, [kind, ownerId]);
  useEffect(load, [load]);

  if (error) return <ErrorNotice message={error} />;
  if (!data) return <SkeletonText lines={6} />;
  const { view, level } = data;
  const console = `/services/store/${kind}/${ownerId}`;

  async function claim(id: string | 'all') {
    setBusy(id);
    try {
      const result = await api.claimServiceQuest(kind, ownerId, id);
      setData(result);
      toast(`${result.gained.quests > 1 ? `${result.gained.quests} quests · ` : ''}+${result.gained.xp} XP`, 'ok');
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'Could not collect that.', 'error');
    } finally {
      setBusy(null);
    }
  }

  const go = (quest: ServiceQuest) => {
    const to: Record<Exclude<ServiceQuest['action'], null>, [string, string]> = {
      requests: [`${console}?tab=requests`, kind === 'forwarder' ? 'Parcels' : 'Requests'],
      quotes: [`${console}?tab=quotes`, 'Quotes'],
      lots: [`${console}?tab=requests`, 'Lots'],
      channel: [`${console}?tab=channel`, 'Post'],
      share: [`/services/${kind}/${data.slug}`, 'Page'],
      settings: [`${console}?tab=store`, 'Set up'],
      routes: [`${console}?tab=store`, 'Routes'],
      services: [`${console}?tab=store`, 'Menu'],
      portfolio: [`${console}?tab=store`, 'Portfolio'],
      coach: [`${console}?tab=coach`, 'Coach'],
    };
    if (!quest.action) return null;
    const [href, label] = to[quest.action];
    return <Link to={href} className="btn btn--sm btn--quiet">{label}</Link>;
  };

  const ready = (k: ServiceQuestKind) => view.quests.filter((quest) => quest.kind === k && quest.claimable).length;
  const readyAll = view.quests.filter((quest) => quest.claimable).length;
  const starterLeft = view.quests.some((quest) => quest.kind === 'starter' && !quest.claimed);
  const tab: ServiceQuestKind = picked ?? (starterLeft ? 'starter' : 'daily');
  const quests = view.quests.filter((quest) => quest.kind === tab);
  const whom = kind === 'forwarder' ? 'forwarder' : 'studio';

  return (
    <div className="qside">
      <QuestHero
        side="shop" who={{ name: data.name, href: `/services/${kind}/${data.slug}` }}
        eyebrow={`${STORE_KIND_LABELS[kind].store} · Level ${level.level}`} title={level.title} level={level.level} progress={level.progress}
        xp={level.points} toNext={level.next === null ? null : level.next - level.points} nextLevel={level.level + 1} bumps={0}
        info={(
          <>
            <b>How a {whom} levels</b>
            <p>Finished jobs and collected quests earn XP, on the same scale as shops and collectors. Reviews, popularity, work and marketing quests pay full XP; upkeep pays a quarter.</p>
            <p>Low ratings take XP away: −20 for two stars, −40 for one. A lost dispute takes −80, and a few hold your rank back.</p>
            <p>Ranks: {serviceLadder(kind).map((rank) => rank.title).join(', ')}.</p>
            <p>Everybody on the team plays this board together.</p>
          </>
        )}
      />
      {level.heldBack && <p className="notice notice--warn" role="status">{level.heldBack}</p>}

      <ul className="qareas" aria-label="XP by area">
        {view.areas.map((area) => (
          <li key={area.area} className={`qareas__tile qareas__tile--${area.area}`}>
            <b>{formatCount(area.xp)} XP</b>
            <small>{area.label}</small>
          </li>
        ))}
      </ul>

      <InviteStrip
        title="This week"
        stats={[
          { value: view.week.booked, label: view.week.booked === 1 ? 'booking' : 'bookings' },
          { value: view.week.delivered, label: view.week.delivered === 1 ? 'delivered' : 'delivered' },
          { value: view.week.goodReviews, label: view.week.goodReviews === 1 ? 'good rating' : 'good ratings' },
        ]}
        actions={<Link to={`${console}?tab=coach`} className="btn btn--sm btn--quiet">Open the coach</Link>}
        info={(
          <>
            <b>This week</b>
            <p>New bookings, jobs that reached delivered, and four- and five-star ratings from paying customers, since Monday.</p>
          </>
        )}
      />

      <section className="qpanel">
        <BoardHead info={(
          <>
            <b>{kind === 'forwarder' ? 'Forwarder' : 'Studio'} quests</b>
            <p>Start is Getting started: one-time steps that set the store up - {TASK_XP.starter} XP each.</p>
            <p>Daily quests reset at midnight, India time; weekly ones on Monday; monthly ones on the 1st.</p>
            <p>Milestones pay once a step, then a bigger step appears.</p>
          </>
        )}>
          {readyAll > 0 && (
            <button type="button" className="btn btn--sm qbtn-gold" disabled={busy === 'all'} onClick={() => void claim('all')}>
              Collect all · {readyAll}
            </button>
          )}
        </BoardHead>
        <QuestTabs tab={tab} onTab={setTab} ready={ready} starter={starterLeft || tab === 'starter'} />
        <ul className="qtasks">
          {quests.map((quest) => (
            <QuestRow key={quest.id}
              title={quest.title} blurb={quest.blurb} step={quest.step}
              tag={{ area: quest.area, label: SERVICE_AREA_LABELS[quest.area] }}
              progress={quest.progress} goal={quest.goal}
              xp={quest.xp} bumps={0} claimed={quest.claimed} claimable={quest.claimable}
              busy={busy === quest.id} onClaim={() => void claim(quest.id)} action={go(quest)} />
          ))}
          {quests.length === 0 && <li className="faint">Nothing on this tab yet.</li>}
        </ul>
      </section>

      <section className="qpanel">
        <div className="qpanel__head"><h3>Where the XP came from</h3></div>
        {level.breakdown.length === 0 ? (
          <p className="faint" style={{ margin: 0 }}>Nothing yet. Finish a job or collect a quest to start.</p>
        ) : (
          <dl className="qbreak">
            {[...level.breakdown].sort((a, b) => Number(a.xp < 0) - Number(b.xp < 0)).map((line) => (
              <div key={line.label} className={`qbreak__row${line.xp < 0 ? ' is-loss' : ''}`}>
                <dt>{line.label}{line.detail && <small>{line.detail}</small>}</dt>
                <dd>{line.xp > 0 ? '+' : ''}{formatCount(line.xp)} XP</dd>
              </div>
            ))}
            <div className="qbreak__row qbreak__total"><dt>Total</dt><dd>{formatCount(level.points)} XP</dd></div>
          </dl>
        )}
      </section>
    </div>
  );
}
