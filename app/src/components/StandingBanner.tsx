import { useState } from 'react';
import { APPEAL_ATTACHMENTS_MAX, APPEAL_MAX, APPEAL_MIN } from '@shared/behaviour';
import { api, type EvidenceDraft } from '../api';
import { formatMoney } from '../format';
import { useSession } from '../session';
import { ScreenshotPicker } from './DisputeFlows';
import { Modal } from './ui';

type Quote = { free: boolean; feeMinor: number; currency: string; managers: number };

/**
 * Over every page for someone Figmark's team has paused, or warned past a
 * limit (false payment claims, payments denied to many buyers, ...): what
 * stands, and a way to raise an appeal, with screenshots attached.
 *
 * The first appeal is free and reviewed by Figmark. From the second on it is
 * paid through the gateway, and a community manager is assigned to decide it.
 */
export function StandingBanner() {
  const { user, refresh } = useSession();
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<EvidenceDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const pause = user?.tradePause ?? null;
  const standing = user?.standing ?? null;
  if (!user || (!pause && !standing?.warnings.length)) return null;
  const reviewer = sentTo ?? pause?.appealWith ?? standing?.appealWith ?? null;
  const free = Boolean(pause?.freeAppeal ?? standing?.freeAppeal);
  const what = pause ? (pause.buy && pause.sell ? 'buying and selling' : pause.buy ? 'buying' : 'selling') : null;

  async function start() {
    setOpen(true);
    setProblem(null);
    try {
      setQuote(await api.appealQuote());
    } catch {
      setQuote(null);
    }
  }

  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.appealStanding(text.trim(), files.map(({ url, caption }) => ({ url, caption })));
      setSentTo(result.reviewer);
      setOpen(false);
      setText('');
      setFiles([]);
      void refresh();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not send.');
    } finally {
      setBusy(false);
    }
  }

  const isFree = quote ? quote.free : free;
  const fee = quote && !quote.free && quote.feeMinor > 0 ? formatMoney(quote.feeMinor, quote.currency) : null;
  const noManager = Boolean(quote && !quote.free && quote.managers === 0);

  return (
    <div className="cancelflag" role="alert">
      <div className="cancelflag__text">
        <b>{what ? `Figmark's team has paused your ${what}` : 'Figmark\'s team is reviewing your account'}</b>
        <span>
          {pause?.reason ? `“${pause.reason}” ` : ''}
          {standing?.warnings.length ? `Warning: ${standing.warnings.join(', ').toLowerCase()}. ` : ''}
          {reviewer
            ? `Your appeal is being reviewed by ${reviewer === 'Figmark' ? 'Figmark' : `${reviewer}, a community manager`}. You will be told what they decide.`
            : free
              ? 'If this is wrong, raise an appeal. Your first appeal is free and will be reviewed by Figmark.'
              : 'If this is wrong, raise an appeal. A community manager is assigned to decide it.'}
        </span>
      </div>
      {reviewer
        ? <span className="badge">Appeal under review</span>
        : <button type="button" className="btn btn--sm" onClick={() => void start()}>Raise an appeal</button>}
      {open && (
        <Modal title="Raise an appeal" onClose={() => setOpen(false)}>
          <div className="stack">
            {isFree ? (
              <p className="notice notice--ok" style={{ margin: 0 }}>
                <b>Your first appeal is free</b> and will be reviewed by Figmark. They will tell you what they decide.
              </p>
            ) : (
              <p className="notice notice--warn" style={{ margin: 0 }}>
                You have used your free appeal. This one {fee ? <>costs <b>{fee}</b>, paid</> : 'is paid'} through Figmark's
                payment gateway, and a community manager is assigned to decide it. They look into both sides and tell you what they decide.
              </p>
            )}
            {noManager && (
              <p className="notice notice--error" style={{ margin: 0 }}>
                No community manager is free to hear an appeal right now. Try again in a little while - you will not be charged.
              </p>
            )}
            <p className="muted" style={{ margin: 0 }}>
              Say what happened and attach anything that shows it - a payment screenshot, the UTR or reference, a bank statement, the chat.
            </p>
            <label className="field">
              <span>What happened</span>
              <textarea rows={5} value={text} maxLength={APPEAL_MAX} onChange={(event) => setText(event.target.value)}
                placeholder="I sent ₹180 by UPI on 13 Dec, UTR 4021…" />
              <span className="field__hint">At least {APPEAL_MIN} characters.</span>
            </label>
            <div className="field">
              <span>Attachments (optional, up to {APPEAL_ATTACHMENTS_MAX})</span>
              <ScreenshotPicker value={files} onChange={setFiles} max={APPEAL_ATTACHMENTS_MAX} />
            </div>
            {problem && <p className="notice notice--error" style={{ margin: 0 }}>{problem}</p>}
            <button type="button" className="btn" disabled={busy || noManager || text.trim().length < APPEAL_MIN} onClick={() => void send()}>
              {busy ? 'Sending…' : isFree ? 'Raise appeal' : fee ? `Pay ${fee} and raise appeal` : 'Pay and raise appeal'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
