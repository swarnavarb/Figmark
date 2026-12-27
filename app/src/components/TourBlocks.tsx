import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ExampleFace as Face } from './ExampleFace';
import { Thing, Tick } from './FilmKit';
import { Icon } from './Icon';

/** The blocks on Learn that open the tours. `tab` is the guide each one belongs to. */
const TOURS: { tab: string; to: string; sky: string; title: string; text: string; art: ReactNode }[] = [
  {
    tab: 'buy', to: '/learn/buying', sky: '#1D45D1', title: 'Why buy on Figmark?', text: 'Find items, check sellers and follow your order.',
    art: (
      <>
        <path d="M22 84h116" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" opacity="0.7" />
        <g transform="translate(20 22) rotate(-6 24 24)"><Thing kind="robot" size={50} /></g><g transform="translate(88 18) rotate(7 24 24)"><Thing kind="shoe" size={50} /></g>
        <circle cx="80" cy="84" r="20" fill="#FFFFFF" /><Face x={80} y={84} r={17} n={1} /><Tick x={97} y={98} r={9} />
      </>
    ),
  },
  {
    tab: 'sell', to: '/learn/selling', sky: '#3F1D8F', title: 'Why sell on Figmark?', text: 'Get paid directly, ship in lots and bring in buyers.',
    art: (
      <>
        <g transform="translate(52 34)"><Thing kind="box" size={56} /></g>
        <circle cx="36" cy="40" r="19" fill="#FFD166" /><text x="36" y="47" textAnchor="middle" fontSize="20" fontWeight="700" fill="#1C1438">₹</text>
        <circle cx="122" cy="82" r="20" fill="#FFFFFF" /><Face x={122} y={82} r={17} n={3} /><Tick x={104} y={36} r={11} />
      </>
    ),
  },
  {
    tab: 'social', to: '/learn/discover-social', sky: '#B23A12', title: 'Why use Discover and Social?', text: 'Vote, show your shelf and meet other collectors.',
    art: (
      <>
        <path d="M42 44 80 82l40-40" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" opacity="0.7" />
        {([[40, 42, 4], [120, 40, 5], [80, 82, 2]] as const).map(([x, y, n]) => <g key={n}><circle cx={x} cy={y} r="23" fill="#FFFFFF" /><Face x={x} y={y} r={20} n={n} /></g>)}
        <g transform="translate(112 74)"><Thing kind="card" size={34} /></g>
      </>
    ),
  },
];

/** Every tour on the guide's first tab; on the others, the one about that tab. */
export function TourBlocks({ tab, first }: { tab: string; first: boolean }) {
  const shown = first ? TOURS : TOURS.filter((tour) => tour.tab === tab);
  if (!shown.length) return null;
  return (
    <ul className="tourblocks" aria-label="See what Figmark can do">
      {shown.map(({ to, sky, title, text, art }) => (
        <li key={to}>
          <Link to={to} className="tourblock" style={{ backgroundColor: sky } as CSSProperties}>
            <svg viewBox="0 0 160 118" className="tourblock__art" aria-hidden="true">{art}</svg>
            <span className="tourblock__words"><b>{title}</b><span>{text}</span></span>
            <span className="tourblock__go" aria-hidden="true"><Icon name="right" size={20} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
