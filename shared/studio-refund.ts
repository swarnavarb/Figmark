/**
 * Money an artist owes back on an order they cancelled after it was paid for.
 *
 * The same steps as a shop's refund: the customer says where to send it, the
 * artist sends it and attaches the proof, and the customer says whether it
 * arrived. Kept on the order itself, for a studio order (`ServiceRequest`) and
 * a commission on something bought from a shop (`ArtistJob`) alike.
 */
export interface StudioRefund {
  /** What the artist transfers back. Zero when all of it was store credit. */
  amountMinor: number;
  /** Store credit that went into the order, given back the moment it was cancelled. */
  creditMinor: number;
  reason: string;
  startedAt: string;
  /** When the customer was last asked where to send it. */
  askedAt?: string | null;
  sentAt: string | null;
  sentBy: string | null;
  reference: string | null;
  screenshotUrl: string | null;
  answer: 'received' | 'not_received' | null;
  answeredAt: string | null;
  /** The last reminder day the artist was told about. */
  remindedDay?: number | null;
  /** The customer closed their account and gave it up: there is nobody left to send it to. */
  givenUpAt?: string | null;
}

type Maybe = StudioRefund | null | undefined;

export function newStudioRefund(amountMinor: number, creditMinor: number, reason: string, at: string): StudioRefund {
  return { amountMinor, creditMinor, reason, startedAt: at, askedAt: null, sentAt: null, sentBy: null, reference: null, screenshotUrl: null, answer: null, answeredAt: null };
}

/** Owed, and not sent yet: what the reminders and the warnings count. */
export const refundUnsent = (refund: Maybe): boolean => Boolean(refund && refund.amountMinor > 0 && !refund.givenUpAt && !refund.sentAt);

/** The artist's to send: not sent yet, or sent and the customer says it never came. */
export const refundToSend = (refund: Maybe): boolean =>
  Boolean(refund && refund.amountMinor > 0 && !refund.givenUpAt && (!refund.sentAt || refund.answer === 'not_received'));

/** The customer's to answer: sent, and not yet said to have arrived. */
export const refundToAnswer = (refund: Maybe): boolean =>
  Boolean(refund && refund.amountMinor > 0 && !refund.givenUpAt && refund.sentAt && refund.answer !== 'received');

/** Not over until the customer has the money, or has given it up. */
export const refundPending = (refund: Maybe): boolean =>
  Boolean(refund && refund.amountMinor > 0 && !refund.givenUpAt && refund.answer !== 'received');
