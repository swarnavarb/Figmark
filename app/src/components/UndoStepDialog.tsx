import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { Modal } from './ui';

/**
 * Asked before the latest step is taken back.
 *
 * Two different things happen, and the seller is told which before they
 * press: a step still inside its three minutes was never shown to anyone, so
 * it comes off as if it never happened; an older one is history the buyer has
 * read, so taking it back is itself recorded - held for three minutes like any
 * step, then written on the timeline, and the buyer is told.
 */
export function UndoStepDialog({ name, pending, who, extra, busy, together, unpacks = false, onConfirm, onClose }: {
  /**
   * Pressed for several of the customer's orders at once: every one of them,
   * this one first. One press, one take-back - all of them go back together.
   */
  together?: readonly string[];
  /** The box that press made comes apart too. */
  unpacks?: boolean;
  /** The step, as the timeline names it. */
  name: string;
  /** Still inside its three minutes: nobody has seen it yet. */
  pending: boolean;
  /** Who is told once the undo is recorded: "Meera", "each of the 3 customers in this lot". */
  who: string;
  /** Anything else it takes with it, such as the step's photos. */
  extra?: ReactNode;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Undo this step?" onClose={onClose}>
      <div className="stack">
        <p style={{ margin: 0 }}>
          <strong>{name}</strong> is taken back, and {together ? 'they go' : 'it goes'} back to the step before.
        </p>
        {together && (
          <div className="notice notice--warn" role="alert" style={{ margin: 0 }}>
            <b>⚠️ This was pressed for {together.length} orders together, so it is undone on all {together.length}:</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {together.map((item, at) => <li key={`${item}-${at}`}>{item}</li>)}
            </ul>
            {unpacks && <span style={{ display: 'block', marginTop: 6 }}>The box this press made is unpacked too.</span>}
          </div>
        )}
        {pending ? (
          <p className="notice notice--ok" style={{ margin: 0 }}>
            ↩️ It is still inside its 3 minutes, so it is not on the timeline yet. It comes off as if it never
            happened, and nobody is told.
          </p>
        ) : (
          <p className="notice notice--info" style={{ margin: 0 }}>
            🕒 You then have 3 minutes to change your mind. After that, the undo is recorded on the timeline
            and {who} gets a notification.
          </p>
        )}
        {extra}
        <button type="button" className="btn btn--block" disabled={busy} onClick={onConfirm}>
          {busy ? 'Undoing…' : together ? `↩ Undo on all ${together.length} orders` : '↩ Undo this step'}
        </button>
        <button type="button" className="btn btn--quiet btn--block" onClick={onClose}>Keep it</button>
      </div>
    </Modal>
  );
}

/** The latest event of an action still inside its three minutes, or null. */
export function pendingOf<T extends { undoId?: string | null; undoUntil?: string | null }>(event: T | undefined, now = Date.now()) {
  return event?.undoId && event.undoUntil && Date.parse(event.undoUntil) > now ? { id: event.undoId, until: event.undoUntil } : null;
}

/** The undo icon beside the latest step: asks first, through UndoStepDialog. */
export function UndoStepButton({ name, busy, onClick }: { name: string; busy?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="stepact__undo" disabled={busy} onClick={onClick}
      aria-label={`Undo ${name}`} title="Undo this step">
      <Icon name="undo" size={15} />
    </button>
  );
}
