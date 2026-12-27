import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ExampleFace as Face } from './ExampleFace';
import { Thing, Tick } from './FilmKit';
import { Icon } from './Icon';
import { toursFor } from '../tours';

/** The picture on each block, by the guide it belongs to. */
const ART: Record<string, ReactNode> = {
  buy: (
    <>
      <path d="M22 84h116" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" opacity="0.7" />
      <g transform="translate(20 22) rotate(-6 24 24)"><Thing kind="robot" size={50} /></g><g transform="translate(88 18) rotate(7 24 24)"><Thing kind="shoe" size={50} /></g>
      <circle cx="80" cy="84" r="20" fill="#FFFFFF" /><Face x={80} y={84} r={17} n={1} /><Tick x={97} y={98} r={9} />
    </>
  ),
  sell: (
    <>
      <g transform="translate(52 34)"><Thing kind="box" size={56} /></g>
      <circle cx="36" cy="40" r="19" fill="#FFD166" /><text x="36" y="47" textAnchor="middle" fontSize="20" fontWeight="700" fill="#1C1438">₹</text>
      <circle cx="122" cy="82" r="20" fill="#FFFFFF" /><Face x={122} y={82} r={17} n={3} /><Tick x={104} y={36} r={11} />
    </>
  ),
  social: (
    <>
      <path d="M42 44 80 82l40-40" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" opacity="0.7" />
      {([[40, 42, 4], [120, 40, 5], [80, 82, 2]] as const).map(([x, y, n]) => <g key={n}><circle cx={x} cy={y} r="23" fill="#FFFFFF" /><Face x={x} y={y} r={20} n={n} /></g>)}
      <g transform="translate(112 74)"><Thing kind="card" size={34} /></g>
    </>
  ),
};

/** The tours to open from this guide (see toursFor). */
export function TourBlocks({ tab, first }: { tab: string; first: boolean }) {
  const shown = toursFor(tab, first);
  if (!shown.length) return null;
  return (
    <ul className={`tourblocks${first ? ' tourblocks--all' : ''}`} aria-label="See what Figmark can do">
      {shown.map(({ tab: about, to, sky, title, text }) => (
        <li key={to}>
          <Link to={to} className="tourblock" style={{ backgroundColor: sky } as CSSProperties}>
            <svg viewBox="0 0 160 118" className="tourblock__art" aria-hidden="true">{ART[about]}</svg>
            <span className="tourblock__words"><b>{title}</b><span>{text}</span></span>
            <span className="tourblock__go" aria-hidden="true"><Icon name="right" size={20} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
