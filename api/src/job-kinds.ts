import { finishCharged } from './community.js';
import { finishEscalation, finishOrderDispute, finishSubjectDispute } from './functions/dispute-routes.js';
import { notify } from './functions/notify.js';
import { finishEnding } from './functions/order-finish.js';
import { finishPlacing } from './functions/placement.js';
import { finishPieceHeld, finishStudioCredit, finishStudioMove } from './functions/service-work-routes.js';
import { finishChosenCredit, finishGift } from './gifts.js';
import type { JobWork } from './jobs.js';
import { sendEmail, type EmailMessage } from './verification/email-providers.js';

/** A shop's announcement, told to everybody who follows it. */
export interface AnnouncementJob {
  shop: string;
  channelId: string;
  body: string;
  link: string;
  /** Who still has to be told. */
  audience: string[];
}

/** People told between one note of progress and the next. */
const PART = 100;

const announcement: JobWork<AnnouncementJob> = async (repository, job) => {
  const { shop } = job;
  await notify(repository, job.audience.slice(0, PART), {
    kind: 'channel_announcement',
    title: `${shop} posted an announcement`,
    body: job.body,
    link: job.link,
    group: {
      key: `ann:${job.channelId}`,
      actor: shop,
      title: ({ count }) => (count === 1 ? `${shop} posted an announcement` : `${shop} posted ${count} announcements`),
    },
  });
  const audience = job.audience.slice(PART);
  return audience.length > 0 ? { ...job, audience } : null;
};

/** An email nobody is sitting waiting for. A code they are waiting for is sent in the request, so they hear if it failed. */
const email: JobWork<EmailMessage> = async (repository, message) => {
  await sendEmail(repository, message);
  return null;
};

/** The rest of a change that was cut short (see `writeAhead`): done in one go. */
const finish = <T>(work: (repository: Parameters<JobWork<T>>[0], data: T) => Promise<unknown>): JobWork<T> =>
  async (repository, data) => { await work(repository, data); return null; };

export const JOBS = {
  announcement,
  email,
  charged: finish(finishCharged),
  'chosen-credit': finish(finishChosenCredit),
  escalated: finish(finishEscalation),
  gift: finish(finishGift),
  'order-dispute': finish(finishOrderDispute),
  'order-ended': finish(finishEnding),
  'order-placed': finish(finishPlacing),
  'piece-held': finish(finishPieceHeld),
  'studio-credit': finish(finishStudioCredit),
  'studio-move': finish(finishStudioMove),
  'subject-dispute': finish(finishSubjectDispute),
} as unknown as Record<string, JobWork<never>>;
