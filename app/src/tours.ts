/**
 * The blocks on Learn that open the tours, less their pictures. `tab` is the
 * guide each one belongs to. Apart from TourBlocks so that Learn's skeleton
 * can say the same words without bringing the pictures with it.
 */
export interface TourBlock { tab: string; to: string; sky: string; title: string; text: string }

const TOURS: TourBlock[] = [
  { tab: 'buy', to: '/learn/buying', sky: '#1D45D1', title: 'Why buy on Figmark?', text: 'Find items, check sellers and follow your order.' },
  { tab: 'sell', to: '/learn/selling', sky: '#3F1D8F', title: 'Why sell on Figmark?', text: 'Get paid directly, ship in lots and bring in buyers.' },
  { tab: 'social', to: '/learn/discover-social', sky: '#B23A12', title: 'Why use Discover and Social?', text: 'Vote, show your shelf and meet other collectors.' },
];

/** Every tour on the guide's first tab; on the others, the one about that tab. */
export function toursFor(tab: string, first: boolean): TourBlock[] {
  return first ? TOURS : TOURS.filter((tour) => tour.tab === tab);
}
