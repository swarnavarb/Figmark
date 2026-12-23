import { useState } from 'react';
import type { ServiceLevel, ServiceRecordView } from '@shared/service-growth';
import { serviceLadder } from '@shared/service-growth';
import type { StickerView } from '@shared/quest';
import type { StoreKind } from '@shared/service-stores';
import { HonoursCard } from './HonoursCard';

/** A score out of 100 as a word, as a shop's rating says it. */
function gradeFor(average: number | null): string {
  if (average === null) return 'New';
  if (average >= 90) return 'Excellent';
  if (average >= 75) return 'Good';
  if (average >= 55) return 'Mixed';
  return 'Poor';
}
import { Modal } from './ui';
import { StarRow } from './ListingBlocks';
import '../styles/ServiceRecord.css';

/**
 * A forwarder's or studio's record, the way a shop's is shown: one rating,
 * then what it is made of - trust, jobs delivered, disputes won and lost,
 * customers who came back - and its level and honours in its own trade.
 *
 * Everything here is counted by the server from finished work and the
 * dispute record; nothing is written by the store about itself.
 */
export function ServiceRecordCard({ kind, name, record, level, honours }: {
  kind: StoreKind;
  name: string;
  record: ServiceRecordView;
  level: ServiceLevel;
  honours: StickerView[];
}) {
  const [sheet, setSheet] = useState(false);
  const whom = kind === 'forwarder' ? 'forwarder' : 'studio';
  return (
    <section className="svrec stack" aria-label={`${name}'s record`}>
      <button type="button" className="svrec__slab" onClick={() => setSheet(true)}
        aria-label={`${whom} rating ${record.rating?.toFixed(1) ?? 'unrated'}. Show details`}>
        <span className="svrec__score">
          {record.rating === null ? <b>New</b> : <><b>{record.rating.toFixed(1)}</b><StarRow value={record.rating} size={13} /></>}
        </span>
        <span className="svrec__mid">
          <b>{gradeFor(record.rating === null ? null : record.rating * 20)} {whom}</b>
          <small className="faint">{record.ratingCount
            ? `${record.ratingCount} ${record.ratingCount === 1 ? 'rating' : 'ratings'} · ${record.verified.count} from paying customers`
            : 'First ratings on the way'}</small>
        </span>
        <span className="svrec__trust" title="Trust score, 0-100">
          <b>{record.trust === null ? '—' : record.trust}</b><small>trust</small>
        </span>
      </button>
      <RecordGrid kind={kind} record={record} />
      <HonoursCard level={level.level} title={level.title} progress={level.progress} stickers={honours}
        line={level.next === null ? `${level.points} XP · top level` : `${level.points} XP · ${level.next - level.points} to level ${level.level + 1}`}
        empty={`Nothing earned yet. A ${whom}'s honours come from finished jobs, good ratings, a clean dispute record and keeping customers posted.`}
        note={level.heldBack ? <p className="faint svrec__held">{level.heldBack}</p> : null}
        how={(
          <>
            <p className="faint">
              A {whom} levels on the same scale as every shop and collector: finished jobs and collected quests add XP;
              one- and two-star ratings and lost disputes take it away. Ranks above Rising need finished jobs, whatever the XP.
            </p>
            <ul>
              {level.breakdown.map((row) => (
                <li key={row.label} className={row.xp < 0 ? 'is-minus' : ''}>
                  <span>{row.label}<small className="faint"> · {row.detail}</small></span>
                  <b>{row.xp > 0 ? '+' : ''}{row.xp}</b>
                </li>
              ))}
            </ul>
            <p className="faint">{serviceLadder(kind).map((rank) => `${rank.title} from level ${rank.from}`).join(' · ')}</p>
          </>
        )} />
      {sheet && <ServiceRatingSheet kind={kind} name={name} record={record} onClose={() => setSheet(false)} />}
    </section>
  );
}

function RecordGrid({ kind, record }: { kind: StoreKind; record: ServiceRecordView }) {
  const pct = (value: number | null) => (value === null ? '—' : `${value}%`);
  const rows: [string, string | number, boolean?][] = [
    ['Trust', record.trust === null ? 'New' : `${record.trust}/100`],
    [kind === 'forwarder' ? 'Shipments delivered' : 'Jobs delivered', record.completed],
    ['Paid work delivered', pct(record.reliability)],
    ['Rated 4★+', pct(record.goodRate)],
    ['Disputes won', record.disputesWon],
    ['Disputes lost', record.disputesLost, record.disputesLost > 0],
    ['Returning customers', record.repeatCustomers],
    ...record.extra.map((row) => [row.label, row.value] as [string, string | number]),
  ];
  return (
    <div className="svrec__grid">
      {rows.map(([label, value, bad]) => (
        <span key={label} className={`svrec__stat${bad ? ' is-bad' : ''}`}><b>{value}</b><small>{label}</small></span>
      ))}
    </div>
  );
}

function ServiceRatingSheet({ kind, name, record, onClose }: { kind: StoreKind; name: string; record: ServiceRecordView; onClose: () => void }) {
  const average = record.rating === null ? null : record.rating * 20;
  return (
    <Modal title={`${name} · rating`} onClose={onClose}>
      <div className="rsheet">
        <div className="rsheet__hero">
          <span className="rsheet__ring" style={{ ['--p' as string]: `${((record.rating ?? 0) / 5) * 100}%` }}>
            {record.rating === null ? <b className="rsheet__new">New</b> : <><b>{record.rating.toFixed(1)}</b><small>of 5</small></>}
          </span>
          <span className="rsheet__sum">
            <b>{gradeFor(average)}</b>
            {record.rating !== null && <StarRow value={record.rating} size={18} />}
            <small className="faint">{record.ratingCount ? `${record.ratingCount} ${record.ratingCount === 1 ? 'rating' : 'ratings'}` : 'Nobody has rated yet'}</small>
          </span>
        </div>
        <div className="rsheet__bars">
          {record.stars.map((count, i) => (
            <span key={i} className="rsheet__bar" style={{ ['--i' as string]: i }}>
              <small>{5 - i}★</small>
              <span className="rsheet__track"><span className={i >= 3 ? 'is-low' : ''} style={{ width: `${record.ratingCount ? (count / record.ratingCount) * 100 : 0}%` }} /></span>
              <small>{count}</small>
            </span>
          ))}
        </div>
        <p className="faint">
          {record.verified.count} from customers who paid ({record.verified.rating?.toFixed(1) ?? '—'}★) · {record.page.count} left on the page ({record.page.rating?.toFixed(1) ?? '—'}★)
        </p>
        <section className="rsheet__block">
          <h4>Record</h4>
          <RecordGrid kind={kind} record={record} />
          <p className="faint">
            Disputes are counted as they end: a win only when both sides took part. Trust comes from ratings by paying customers, less 15 for every dispute lost.
          </p>
        </section>
      </div>
    </Modal>
  );
}
