import { useId, useState } from 'react';
import { REVIEW_MAX_CHARS, REVIEW_MIN_CHARS, reviewTextProblem } from '@shared/review-text';

/**
 * The comment box every review form uses.
 *
 * A review is stars and words, never stars alone, and the words have to read
 * as something a person wrote about the trade - the same check the server
 * runs (shared/review-text.ts). So the box says what is missing as you go,
 * quietly until you have typed or tried to post, and the form keeps its post
 * button off until `reviewTextProblem` is happy.
 */
export function ReviewWords({ value, onChange, label = 'Your review', placeholder, hint, rows = 3, max = REVIEW_MAX_CHARS, forceHint = false }: {
  value: string;
  onChange: (next: string) => void;
  label?: string;
  placeholder?: string;
  /** What the box says while the words are fine. */
  hint?: string;
  rows?: number;
  max?: number;
  /** Show what is wrong even before the box was touched: the form was submitted. */
  forceHint?: boolean;
}) {
  const id = useId();
  const hintId = id.concat('rwnote');
  const [touched, setTouched] = useState(false);
  const wrong = reviewTextProblem(value);
  const length = value.trim().length;
  const show = (touched || forceHint) && wrong;
  return (
    <label className="field" htmlFor={id}>
      <span>{label} <small className="faint">· required</small></span>
      <textarea id={id} value={value} rows={rows} maxLength={max} placeholder={placeholder}
        aria-invalid={Boolean(show)} aria-describedby={hintId}
        onChange={(event) => onChange(event.target.value)} onBlur={() => setTouched(true)} />
      <span id={hintId} className={`field__hint${show ? ' field__hint--bad' : ''}`}>
        {show ? wrong : hint ?? 'What you got, how it was packed and how you were dealt with - the next person reads this.'}
        {length > 0 && length < REVIEW_MIN_CHARS && <> · {REVIEW_MIN_CHARS - length} more</>}
      </span>
    </label>
  );
}

/** Whether the words are good enough to post. */
export const reviewWordsOk = (value: string) => reviewTextProblem(value) === null;
