import { useState } from 'react';
import { APPEAL_MAX, APPEAL_MIN } from '@shared/behaviour';
import { api } from '../api';
import { useSession } from '../session';
import { Modal } from './ui';

/**
 * Over every page for someone Figmark's team has paused, or warned past a
 * limit (false payment claims, payments denied to many buyers, ...): what
 * stands, and a way to ask the team to investigate and hand it back.
 */
export function StandingBanner() {
  const { user, refresh } = useSession();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const pause = user?.tradePause ?? null;
  const standing = user?.standing ?? null;
  if (!user || (!pause && !standing?.warnings.length)) return null;
  const appealed = sent || Boolean(standing?.appealedAt || pause?.appealedAt);
  const what = pause ? (pause.buy && pause.sell ? 'buying and selling' : pause.buy ? 'buying' : 'selling') : null;

  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      await api.appealStanding(text.trim());
      setSent(true);
      setOpen(false);
      void refresh();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not send.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cancelflag" role="alert">
      <div className="cancelflag__text">
        <b>{what ? `Figmark's team has paused your ${what}` : 'Figmark\'s team is reviewing your account'}</b>
        <span>
          {pause?.reason ? `“${pause.reason}” ` : ''}
          {standing?.warnings.length ? `Warning: ${standing.warnings.join(', ').toLowerCase()}. ` : ''}
          {appealed ? 'Your appeal is with the team; they will tell you what they decide.' : 'If this is wrong, ask the team to look into it.'}
        </span>
      </div>
      {appealed
        ? <span className="badge">Appeal sent</span>
        : <button type="button" className="btn btn--sm" onClick={() => setOpen(true)}>Ask for a review</button>}
      {open && (
        <Modal title="Ask Figmark's team to look again" onClose={() => setOpen(false)}>
          <div className="stack">
            <p className="muted" style={{ margin: 0 }}>
              Say what happened and add anything that shows it - the UTR or reference of a payment, the date, the order.
              The team investigates both sides and can hand your buying and selling back.
            </p>
            <label className="field">
              <span>What happened</span>
              <textarea rows={5} value={text} maxLength={APPEAL_MAX} onChange={(event) => setText(event.target.value)}
                placeholder="I sent ₹180 by UPI on 13 Dec, UTR 4021…" />
              <span className="field__hint">At least {APPEAL_MIN} characters.</span>
            </label>
            {problem && <p className="notice notice--error">{problem}</p>}
            <button type="button" className="btn" disabled={busy || text.trim().length < APPEAL_MIN} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Send to the team'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
