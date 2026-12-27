import { useState } from 'react';
import { Icon } from './Icon';

/**
 * Insights (Pro) on the guest's Sell page: pick a question, see the kind of
 * answer it gives and what to do about it. One question per view in Insights
 * (see CATEGORIES in pages/InsightsPanel.tsx); the figures are examples.
 */
interface Answer {
  ask: string;
  big: string;
  /** What the big figure is. */
  of: string;
  /** Each line's bar is its share of the longest, 0 to 1. */
  rows: [label: string, value: string, part: number][];
  then: string;
}

const GROUPS: { name: string; answers: Answer[] }[] = [
  {
    name: 'Money',
    answers: [
      { ask: 'What did I really make?', big: '₹18,400', of: 'profit, after every cost', rows: [['Tokyo lot', '₹9,200', 1], ['Osaka lot', '₹5,700', 0.62], ['Items in hand', '₹3,500', 0.38]], then: 'Open a lot to see the profit on each order in it.' },
      { ask: 'Did my new price work?', big: '4 a week', of: 'robots sold at the new price', rows: [['At ₹2,900', '4 a week', 1], ['At ₹3,400', '1 a week', 0.25]], then: 'Keep the price that earns you more.' },
      { ask: 'What do people buy together?', big: '6 buyers', of: 'bought the robot and the card pack', rows: [['Robot and card pack', '6', 1], ['Sneakers and kit', '3', 0.5]], then: 'Offer them as a set.' },
      { ask: 'How many should I bring next time?', big: '12 robots', of: 'suggested for the next lot', rows: [['Robot figure', '12', 1], ['Model kit', '8', 0.67], ['Card pack', '5', 0.42]], then: 'Use it as your buying list.' },
      { ask: 'Which items cause problems?', big: '4%', of: 'of orders cancelled or disputed', rows: [['Sneakers', '9%', 1], ['Card pack', '3%', 0.33], ['Robot figure', '1%', 0.11]], then: 'Check the photos and description of the one at the top.' },
    ],
  },
  {
    name: 'Demand',
    answers: [
      { ask: 'Where do I lose buyers?', big: '55%', of: 'of people who pressed Buy went ahead', rows: [['Views', '400', 1], ['Saves', '96', 0.24], ['Pressed Buy', '40', 0.1], ['Orders', '22', 0.055], ['Paid in full', '20', 0.05]], then: 'See it for the whole shop, then item by item.' },
      { ask: 'Who stopped before paying?', big: '3 people', of: 'pressed Buy and didn’t order', rows: [['Robot figure', '2 people', 1], ['Model kit', '1 person', 0.5]], then: 'Send them a message while they still want it.' },
      { ask: 'What is heating up?', big: 'Robot figure', of: 'your hottest item this week', rows: [['Robot figure', '14 saves', 1], ['Sneakers', '9 saves', 0.64], ['Card pack', '4 saves', 0.29]], then: 'Restock it before it sells out.' },
      { ask: 'Who saved my items?', big: '27 saves', of: 'across your shop', rows: [['Robot figure', '14', 1], ['Sneakers', '9', 0.64], ['Card pack', '4', 0.29]], then: 'See who saved each one, and when.' },
      { ask: 'Is my price right?', big: '₹3,450', of: 'your price for the robot', rows: [['Lower end elsewhere', '₹3,000', 0.83], ['Your price', '₹3,450', 0.96], ['Upper end elsewhere', '₹3,600', 1]], then: 'See what sells in your categories across Figmark too.' },
      { ask: 'When should I post?', big: '8 to 9 pm', of: 'your busiest hour', rows: [['Sunday', '48', 1], ['Saturday', '39', 0.81], ['Wednesday', '17', 0.35]], then: 'Post new items just before it.' },
      { ask: 'Which tags bring people in?', big: '#mecha', of: 'your best tag', rows: [['#mecha', '31', 1], ['#sneakers', '18', 0.58], ['#cards', '9', 0.29]], then: 'Try the tags it suggests for items like yours.' },
    ],
  },
  {
    name: 'Buyers',
    answers: [
      { ask: 'Who are my best customers?', big: '40%', of: 'of customers come back', rows: [['Meera', '₹24,000', 1], ['Dev', '₹15,500', 0.65], ['Tara', '₹9,800', 0.41]], then: 'Say hello to the regulars who have gone quiet.' },
      { ask: 'What is a customer worth?', big: '₹6,300', of: 'spent by a customer on average', rows: [['Came back after 1 month', '38%', 1], ['After 2 months', '29%', 0.76], ['After 3 months', '21%', 0.55]], then: 'Look after your best buyers before they drift away.' },
      { ask: 'Who should I message?', big: '5 people', of: 'interested, but never ordered', rows: [['Isha', '4 saved', 1], ['Neel', '2 saved', 0.5], ['Zoya', '1 saved', 0.25]], then: 'Message them from the same list.' },
      { ask: 'Who is waiting for a restock?', big: '3 people', of: 'saved the sneakers, now back in stock', rows: [['Sneakers, back in stock', '3', 1], ['Card pack, now cheaper', '2', 0.67]], then: 'Send a reminder to just those people.' },
      { ask: 'Where do my orders come from?', big: 'Karnataka', of: 'orders the most from you', rows: [['Karnataka', '18', 1], ['Maharashtra', '12', 0.67], ['Kerala', '7', 0.39]], then: 'Go down to the city and PIN code.' },
    ],
  },
  {
    name: 'Shipments',
    answers: [
      { ask: 'What is slowing my lots down?', big: 'Customs', of: 'is your slowest stage', rows: [['Tokyo warehouse', '3 days', 0.5], ['In transit', '4 days', 0.67], ['Customs', '6 days', 1]], then: 'Now you know which stage to push.' },
      { ask: 'What do I need to pack?', big: '14 boxes', of: 'across two lots', rows: [['Small', '8', 1], ['Medium', '4', 0.5], ['Large', '2', 0.25]], then: 'Put one person’s items in one parcel.' },
    ],
  },
];
const ALL = GROUPS.flatMap((group, at) => group.answers.map((answer) => ({ ...answer, group: at })));

export function SellInsights() {
  const [at, setAt] = useState(0);
  const now = ALL[at]!;
  return (
    <div className="sellins">
      <div>
        <div className="sellins__groups" role="group" aria-label="Questions about">
          {GROUPS.map(({ name }, n) => (
            <button key={name} type="button" aria-pressed={n === now.group} onClick={() => setAt(ALL.findIndex((each) => each.group === n))}>{name}</button>
          ))}
        </div>
        <ul className="sellins__list">
          {ALL.map((each, n) => each.group === now.group && (
            <li key={each.ask}><button type="button" className="sellins__ask" aria-pressed={n === at} onClick={() => setAt(n)}>{each.ask}</button></li>
          ))}
        </ul>
      </div>
      <div className="sellins__report">
        <div key={at} aria-live="polite">
          <p className="sellins__q">{now.ask}</p>
          <p className="sellins__big">{now.big}<small>{now.of}</small></p>
          <ul className="sellins__rows">
            {now.rows.map(([label, value, part], n) => (
              <li key={label}>
                <span>{label}</span><b>{value}</b>
                <i aria-hidden="true"><i style={{ width: `${part * 100}%`, animationDelay: `${n * 80}ms` }} /></i>
              </li>
            ))}
          </ul>
          <p className="sellins__then"><Icon name="bolt" size={18} />{now.then}</p>
        </div>
        <button type="button" className="sellins__next" onClick={() => setAt((at + 1) % ALL.length)}>
          Next question<span>{at + 1} of {ALL.length}</span><Icon name="right" size={18} />
        </button>
      </div>
    </div>
  );
}
