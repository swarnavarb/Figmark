import { useEffect, useRef, useState } from 'react';
import type { ConditionTag } from '@shared/enums';
import { haptic } from '../haptics';
import type { Word } from '../learnShelf';
import { BoxedToy, type ToyMood } from './LearnToys';

const ROUNDS = 5;

function shuffled<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

interface Round { answer: Word; choices: string[] }

function deal(words: Word[]): Round[] {
  return shuffled(words).slice(0, ROUNDS).map((answer) => ({
    answer,
    choices: shuffled([answer.word, ...shuffled(words.filter((entry) => entry.word !== answer.word)).slice(0, 2).map((entry) => entry.word)]),
  }));
}

/**
 * A quick game over a list of words the guide explains: read what one means,
 * pick the word. Made from the guide's own text, so it follows whatever the
 * operators write. A wrong pick only says so; there is nothing to lose.
 */
export function WordGame({ words, toy, icon }: { words: Word[]; toy: string; icon: string }) {
  const [rounds, setRounds] = useState<Round[]>([]);
  const [at, setAt] = useState(0);
  const [wrong, setWrong] = useState<string[]>([]);
  const [right, setRight] = useState(false);
  const timer = useRef<number>();
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The choices are new buttons each time, so a keyboard is handed the new question.
  useEffect(() => { if (rounds.length) question.current?.focus({ preventScroll: true }); }, [rounds, at]);

  const start = () => { setRounds(deal(words)); setAt(0); setWrong([]); setRight(false); };
  const round = rounds[at];
  const over = rounds.length > 0 && !round;

  const pick = (word: string) => {
    if (!round || right) return;
    if (word !== round.answer.word) {
      haptic('error');
      setWrong((list) => [...list, word]);
      return;
    }
    haptic('tap');
    setRight(true);
    timer.current = window.setTimeout(() => { setAt((n) => n + 1); setWrong([]); setRight(false); }, 800);
  };

  const mood: ToyMood = right || over ? 'free' : wrong.length ? 'stuck' : 'hope';
  return (
    <div className="lgame">
      <span><BoxedToy id={toy} icon={icon} where="loose" mood={mood} /></span>
      <div className="lgame__play">
        {!rounds.length && (
          <>
            <p className="lgame__ask">Can you match the words?</p>
            <button type="button" className="btn btn--ghost" onClick={start}>Play</button>
          </>
        )}
        {round && (
          <>
            <p className="lgame__ask" ref={question} tabIndex={-1}><span className="lgame__count">{at + 1} of {rounds.length}</span>{round.answer.means}</p>
            <div className="lgame__picks" key={at}>
              {round.choices.map((word) => {
                const state = right && word === round.answer.word ? ' is-right' : wrong.includes(word) ? ' is-wrong' : '';
                return <button key={word} type="button" className={`lgame__pick${state}`} disabled={wrong.includes(word)} onClick={() => pick(word)}>{word}</button>;
              })}
            </div>
          </>
        )}
        {over && (
          <>
            <p className="lgame__ask" ref={question} tabIndex={-1}>You matched them all!</p>
            <button type="button" className="btn btn--ghost" onClick={start}>Play again</button>
          </>
        )}
        <p className="sr-only" role="status">{right ? 'Right!' : wrong.length ? `Not ${wrong[wrong.length - 1]}. Try again.` : ''}</p>
      </div>
    </div>
  );
}

const GRADES: [ConditionTag, string][] = [
  ['MISB', 'New. The factory seal is not broken.'],
  ['MIB', 'Like new, in its box.'],
  ['BIB', 'Opened, then put back in its box.'],
  ['LOOSE', 'No box. Just the toy.'],
];

/** The four condition labels, shown on a toy: pick one and see what arrives. */
export function ConditionGame({ toy }: { toy: string }) {
  const [grade, setGrade] = useState<ConditionTag>('MISB');
  return (
    <div className="lgame">
      <span>
        <BoxedToy id={toy} where={grade === 'LOOSE' ? 'loose' : 'box'} mood="hope" sealed={grade === 'MISB'} opened={grade === 'BIB'} total={4} done={grade === 'MISB' ? 0 : 4} />
      </span>
      <div className="lgame__play">
        <p className="lgame__ask">Tap a label to see it on a toy.</p>
        <div className="lgame__picks">
          {GRADES.map(([entry]) => (
            <button key={entry} type="button" className="lgame__pick" aria-pressed={entry === grade} onClick={() => { haptic('tap'); setGrade(entry); }}>{entry}</button>
          ))}
        </div>
        <p className="lgame__means" aria-live="polite">{GRADES.find(([entry]) => entry === grade)![1]}</p>
      </div>
    </div>
  );
}
