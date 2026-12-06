import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiRequestError, type WaitlistEntry } from '../api';
import { formatDateTime } from '../format';
import { payLeftText } from './PayClock';
import { Icon } from './ui';
import '../styles/WaitlistMessage.css';

/** Where a message to somebody on a waitlist comes from, and what it is about. */
export interface WaitlistMessageAbout {
  /** The pre-order's title, said in the ready-made messages. */
  item: string;
  listingId: string;
  /** The shop's handle, to write as the shop. Null: the seller's own name. */
  as?: string | null;
}

interface Template { id: string; label: string; text: string }

const spots = (n: number) => `${n} spot${n === 1 ? '' : 's'}`;

/** Ready-made messages for where this person stands: accepted, or still waiting. */
export function waitlistTemplates(entry: WaitlistEntry, item: string, now = Date.now()): Template[] {
  const first = entry.ref.name.trim().split(/\s+/)[0] || 'there';
  const asked = Math.max(entry.units, entry.requestedUnits ?? entry.units);
  const due = entry.acceptedAt && entry.dueAt ? entry.dueAt : null;
  if (due) {
    const left = Date.parse(due) - now;
    const by = formatDateTime(due);
    const leftText = left > 0 ? ` (${payLeftText(left)} left)` : '';
    const list: Template[] = [
      { id: 'remind', label: 'Reminder to pay',
        text: `Hi ${first}, a quick reminder: your ${spots(entry.units)} for "${item}" ${entry.units === 1 ? 'is' : 'are'} held for you. Please pay by ${by}${leftText}, or ${entry.units === 1 ? 'it goes' : 'they go'} to the next person in line.` },
      { id: 'accepted', label: 'You are accepted',
        text: `Good news, ${first}! I've accepted you off the waitlist for ${spots(entry.units)} of "${item}". Open the item and pay by ${by} to confirm your booking.` },
      { id: 'last', label: 'Last call',
        text: `Hi ${first}, time is nearly up on your ${spots(entry.units)} for "${item}" - please complete the payment before ${by} so I can keep ${entry.units === 1 ? 'it' : 'them'} for you.` },
      { id: 'more-time', label: 'Need more time?',
        text: `Hi ${first}, if you need more time to pay for "${item}", just reply here and I can extend your deadline.` },
    ];
    if (entry.unitsWas != null && entry.unitsWas !== entry.units) {
      list.splice(1, 0, { id: 'changed', label: 'Spots changed',
        text: `Hi ${first}, I've changed your booking for "${item}" from ${entry.unitsWas} to ${spots(entry.units)}. Please pay for ${entry.units === 1 ? 'it' : 'them'} by ${by}.` });
    }
    return list;
  }
  const list: Template[] = [
    { id: 'thanks', label: 'Thanks for waiting',
      text: `Hi ${first}, thanks for joining the waitlist for "${item}". You're in line for ${spots(entry.units)} - I'll let you know as soon as a spot opens up.` },
    { id: 'still', label: 'Still interested?',
      text: `Hi ${first}, a spot may open up soon for "${item}". Are you still interested in ${spots(entry.units)}?` },
    { id: 'soon', label: 'Accepting soon',
      text: `Hi ${first}, I'm about to accept you for "${item}". Once I do, you'll have a limited time to pay, so keep an eye on your notifications.` },
  ];
  if (asked > 1) {
    list.push({ id: 'fewer', label: 'Fewer spots?',
      text: `Hi ${first}, I can't offer all ${asked} spots you asked for on "${item}" right now. Would fewer work for you?` });
  }
  return list;
}

/**
 * The seller writing to one person on a pre-order's waitlist: pick a
 * ready-made message, edit it or write their own, and send it to their chat.
 */
export function WaitlistMessage({ entry, about, onClose }: {
  entry: WaitlistEntry;
  about: WaitlistMessageAbout;
  onClose: () => void;
}) {
  const handle = entry.ref.handle;
  const templates = waitlistTemplates(entry, about.item);
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (!handle) return null;

  const choose = (template: Template) => {
    setPicked(template.id);
    setText(template.text);
    setSent(false);
    setProblem(null);
  };
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.sendMessage(handle, body, about.as ?? undefined, undefined, undefined, about.as ? about.listingId : undefined);
      setSent(true);
      setText('');
      setPicked(null);
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not send that. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wlmsg" role="group" aria-label={`Message ${entry.ref.name}`}>
      <div className="wlmsg__head">
        <b>Message {entry.ref.name}</b>
        <small className="faint">Pick a ready-made message, edit it, or write your own.</small>
      </div>
      <div className="wlmsg__chips" role="group" aria-label="Ready-made messages">
        {templates.map((template) => (
          <button key={template.id} type="button" disabled={busy}
            className={`wlmsg__chip${picked === template.id ? ' is-on' : ''}`} aria-pressed={picked === template.id}
            onClick={() => choose(template)}>
            {template.label}
          </button>
        ))}
        <button type="button" disabled={busy}
          className={`wlmsg__chip${picked === 'custom' ? ' is-on' : ''}`} aria-pressed={picked === 'custom'}
          onClick={() => { setPicked('custom'); setText(''); setSent(false); }}>
          Write my own
        </button>
      </div>
      <label className="wlmsg__field">
        <span className="sr-only">Message</span>
        <textarea rows={4} maxLength={4000} value={text} disabled={busy}
          placeholder={`Write to ${entry.ref.name}…`}
          onChange={(event) => { setText(event.target.value); setSent(false); if (!picked) setPicked('custom'); }} />
      </label>
      {problem && <p className="notice notice--error">{problem}</p>}
      {sent && (
        <p className="wlmsg__sent" role="status">
          <Icon name="check" size={13} /> Sent. <Link to={`/messages/${encodeURIComponent(handle)}${about.as ? `?as=${encodeURIComponent(about.as)}` : ''}`}>Open the chat</Link>
        </p>
      )}
      <div className="wlmsg__acts">
        {sent ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSent(false)}>Write another</button>
        ) : (
          <button type="button" className="btn btn--sm" disabled={busy || !text.trim()} onClick={() => void send()}>
            <Icon name="message" size={13} /> {busy ? 'Sending…' : 'Send'}
          </button>
        )}
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={onClose}>{sent ? 'Done' : 'Back'}</button>
      </div>
    </div>
  );
}
