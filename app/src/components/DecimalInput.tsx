import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';

const read = (text: string) => Number(text) || 0;
const show = (value: number | null) => (value ? String(value) : '');

/**
 * A number box that keeps what is typed - "0." on the way to "0.05" - and
 * reports the number. A box that shows the number back drops the point, and
 * 2.5 comes out as 25. A comma is read as the point; empty is 0.
 */
export function DecimalInput({ value, onChange, ...rest }: {
  value: number | null;
  onChange: (next: number) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode' | 'onBlur'>) {
  const [text, setText] = useState(show(value));
  const box = useRef<HTMLInputElement>(null);
  // Changed from outside (cleared, another calculator picked), never while it is being typed in.
  useEffect(() => {
    if (document.activeElement !== box.current) setText((now) => (read(now) === (value ?? 0) ? now : show(value)));
  }, [value]);
  return (
    <input {...rest} ref={box} type="text" inputMode="decimal" value={text}
      onChange={(event) => {
        const next = event.target.value.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
        setText(next);
        onChange(read(next));
      }}
      onBlur={() => setText(show(value))} />
  );
}
