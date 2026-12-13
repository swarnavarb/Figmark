import { useState } from 'react';
import { APPEAL_MAX, APPEAL_MIN } from '@shared/behaviour';
import { api } from '../api';
import { useSession } from '../session';
import { Modal } from './ui';

/**
 * Over every page for someone Figmark's team has paused, or warned past a
 * limit (false payment claims, payments denied to many buyers, ...): what
 * stands, and a way to raise an appeal. The first appeal anybody raises is
 * approved straight away; from the second on, the team investigates and decides.
 */
export function StandingBanner() {
  const { user, refresh } = useSession();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [approved, setApproved] = useState(false);
  const pause = user?.tradePause ?? null;
  const standing = user?.standing ?? null;
  if (approved) {
    return (
      <div className="cancelflag cancelflag--ok" role="status">
        <div className="cancelflag__text">
          <b>Your appeal is approved: your buying and selling are back</b>
          <span>This was your first appeal, so it is approved straight away. If it happens again, an appeal goes to Figmark's team to investigate.</span>
        </div>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setApproved(false)}>Dismiss</button>
      </div>
    );
  }
  if (!user || (!pause && !standing?.warnings.length)) return null;
  const automatic = Boolean(pause?.autoAppeal ?? standing?.autoAppeal);
  const appealed = sent || Boolean(standing?.appealedAt || pause?.appealedAt);
  const what = pause ? (pause.buy && pause.sell ? 'buying and selling' : pause.buy ? 'buying' : 'selling') : null;

  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.appealStanding(text.trim());
      setOpen(false);
      setText('');
      if (result.approved) setApproved(true);
      else setSent(true);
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
          {appealed
            ? 'Your appeal is with the team; they will tell you what they decide.'
            : automatic
              ? 'If this is wrong, raise an appeal. Your first appeal is approved straight away.'
              : 'If this is wrong, raise an appeal and the team will investigate.'}
        </span>
      </div>
      {appealed
        ? <span className="badge">Appeal sent</span>
        : <button type="button" className="btn btn--sm" onClick={() => setOpen(true)}>Raise an appeal</button>}
      {open && (
        <Modal title="Raise an appeal" onClose={() => setOpen(false)}>
          <div className="stack">
            {automatic ? (
              <p className="notice" style={{ margin: 0 }}>
                <b>This is your first appeal, so it is approved straight away</b> and your buying and selling come back.
                Any appeal after this goes to Figmark's team, who investigate before deciding.
              </p>
            ) : (
              <p className="notice notice--warn" style={{ margin: 0 }}>
                You have used your first appeal, so this one goes to Figmark's team. They investigate both sides and tell you what they decide.
              </p>
            )}
            <p className="muted" style={{ margin: 0 }}>
              Say what happened and add anything that shows it - the UTR or reference of a payment, the date, the order.
            </p>
            <label className="field">
              <span>What happened</span>
              <textarea rows={5} value={text} maxLength={APPEAL_MAX} onChange={(event) => setText(event.target.value)}
                placeholder="I sent ₹180 by UPI on 13 Dec, UTR 4021…" />
              <span className="field__hint">At least {APPEAL_MIN} characters.</span>
            </label>
            {problem && <p className="notice notice--error">{problem}</p>}
            <button type="button" className="btn" disabled={busy || text.trim().length < APPEAL_MIN} onClick={() => void send()}>
              {busy ? 'Sending…' : automatic ? 'Raise appeal' : 'Send to the team'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
