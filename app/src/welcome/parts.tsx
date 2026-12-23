import { useEffect, useRef, type ReactNode } from 'react';
import type { VerifiedChecks } from '@shared/verification';
import '../styles/Welcome.css';

/**
 * The pieces the sign-in, the welcome steps and Verification are drawn with,
 * and the one place their stylesheet is loaded.
 */

/** The frame round one step: how far along, then the step itself. */
export function StepShell({ steps, step, lead, children }: { steps: { id: string; label: string }[]; step: string; lead?: ReactNode; children: ReactNode }) {
  const at = steps.findIndex((entry) => entry.id === step);
  return (
    <section className="welstep">
      <header className="welstep__bar">
        {lead ?? <span className="welstep__brand"><span className="brand__mark welstep__mark" aria-hidden="true" />Figmark</span>}
        <span className="welstep__count">Step {at + 1} of {steps.length}</span>
      </header>
      <Progress steps={steps} done={steps.slice(0, at).map((entry) => entry.id)} step={step} />
      <div className="welstep__body" key={step}>{children}</div>
    </section>
  );
}

export function Progress({ steps, done, step }: { steps: { id: string; label: string }[]; done: string[]; step: string | null }) {
  return (
    <ol className="welstep__progress" aria-label="Progress" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
      {steps.map(({ id, label }) => (
        <li key={id} className={done.includes(id) ? 'is-done' : id === step ? 'is-on' : ''} aria-current={id === step ? 'step' : undefined}>
          <span className="welstep__track" />
          <span className="welstep__label">{label}</span>
        </li>
      ))}
    </ol>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="welfield">
      <span className="welfield__label">{label}{hint && <span className="welfaint"> · {hint}</span>}</span>
      {children}
    </label>
  );
}

export function OtpInput({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div className="welotp" onClick={() => input.current?.focus()}>
      <input ref={input} className="welotp__input" inputMode="numeric" autoComplete="one-time-code" aria-label={label}
        value={value} maxLength={6} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      {Array.from({ length: 6 }, (_, at) => (
        <span key={at} className={`welotp__box${at === value.length ? ' is-cursor' : ''}${value[at] ? ' is-filled' : ''}`} aria-hidden="true">
          {value[at] ?? ''}
        </span>
      ))}
    </div>
  );
}

/** The checks that make the blue tick, and how far along they are. */
export function TickMeter({ checks }: { checks: VerifiedChecks }) {
  return (
    <div className="weltick">
      <TickMark size={22} />
      <div className="weltick__copy">
        <strong>Blue tick verified badge</strong>
        <span>Finish all three and it shows beside your name, so people know you are real.</span>
      </div>
      <ul className="weltick__steps">
        <li className={checks.email ? 'is-done' : ''}>Email</li>
        <li className={checks.phone ? 'is-done' : ''}>WhatsApp</li>
        <li className={checks.aadhaar ? 'is-done' : ''}>Aadhaar</li>
      </ul>
    </div>
  );
}

export function TickMark({ size = 16 }: { size?: number }) {
  return (
    <svg className="welbluetick" width={size} height={size} viewBox="0 0 24 24" aria-label="Verified" role="img">
      <path fill="#1D9BF0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" />
      <path fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="m8 12.3 2.7 2.7L16.2 9.4" />
    </svg>
  );
}

export function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function WhatsAppGlyph() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.1 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

export function QrGlyph() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2" />
    </svg>
  );
}
