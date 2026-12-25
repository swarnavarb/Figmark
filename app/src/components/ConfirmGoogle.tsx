import { useEffect, useRef, useState } from 'react';
import { drawGoogleButton } from '../google';

/**
 * Confirming with Google before something a session left open must not do
 * alone. A plain button first, naming what it does; Google's own only once
 * that is pressed, so opening Settings does not load Google.
 */
export function ConfirmGoogle({ clientId, label, danger, disabled, onCredential }: {
  clientId: string; label: string; danger?: boolean; disabled?: boolean; onCredential: (credential: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  const done = useRef(onCredential);
  done.current = onCredential;

  useEffect(() => {
    if (!asking || !slot.current) return;
    let gone = false;
    drawGoogleButton(slot.current, clientId, (credential) => {
      if (gone) return;
      setAsking(false);
      done.current(credential);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [asking, clientId]);

  if (!asking || disabled) {
    return (
      <button type="button" className={danger ? 'btn btn--danger' : 'btn'} style={{ justifySelf: 'start' }} disabled={disabled}
        onClick={() => { setFailed(false); setAsking(true); }}>{label}</button>
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="faint" style={{ margin: 0 }}>Confirm it is you, with the Google account you sign in with.</p>
      {failed
        ? <p className="notice notice--warn" style={{ margin: 0 }}>Google's button did not load. Open Figmark in Chrome or Safari and try again.</p>
        : <div ref={slot} style={{ minHeight: 44 }} />}
      <button type="button" className="btn btn--quiet" style={{ justifySelf: 'start' }} onClick={() => setAsking(false)}>Cancel</button>
    </div>
  );
}
