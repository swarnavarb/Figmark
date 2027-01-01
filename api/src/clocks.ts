/**
 * The clocks: work that falls due at a time rather than on a request.
 *
 * Static Web Apps' managed functions run HTTP triggers only, so on that host
 * these never fire; the same registration runs on the clock Function App (see
 * clock-host.ts and docs/AZURE.md). Each clock is also run on a read where it
 * can be (sendHeldPushesSoon, closeDuePreOrdersSoon, the power-sale console,
 * settlePlay on the social feeds), so a host without timers is slower, not
 * stuck.
 *
 * One timer every five minutes rather than one per clock every minute. Four
 * staggered minute timers woke the Function App every fifteen seconds, so a
 * Flex Consumption instance never sat idle long enough to scale to zero and
 * was billed as if always on. Five quiet minutes between runs lets it.
 */
import { app, type InvocationContext, type Timer } from '@azure/functions';
import { config } from './config.js';
import { getRepository } from './data/index.js';
import { disputeClock } from './functions/dispute-routes.js';
import { tickPowerSales } from './functions/power-sale.js';
import { closeDuePreOrders } from './functions/preorder.js';
import { runDueJobs } from './jobs.js';
import { settleDueGames } from './play.js';
import { sendHeldPushes } from './push.js';
import { sweepExpiredQuotes, sweepLapsedPieces, sweepShippedParcels } from './functions/service-work-routes.js';
import { refreshAllSellerStats } from './seller-stats.js';
import { sweepFees, sweepReleaseFees } from './billing.js';
import { settleSuspensions } from './suspension.js';
import { sweepRefundsToNobody } from './given-up.js';
import { refreshBoards } from './functions/board-routes.js';
import { getPhotoStore } from './storage/index.js';
import { deleteUnused } from './storage/unused.js';
import { sweepEndedWants } from './functions/want-routes.js';
import { sweepFollows } from './dna-follow.js';
import { sweepOldDrafts } from './functions/seller-desk-routes.js';
import { sendCoachBriefs } from './functions/coach-routes.js';
import { sweepLapsedHolds } from './functions/stock-alert-routes.js';
import { sweepFreeAppeals, sweepOverdueRefunds } from './behaviour-watch.js';
import { sendClosingReminders } from './delivery.js';
import { sweepDueOrders, sweepRefundReminders, sweepStudioRefunds, sweepStudioWork } from './deadlines.js';

/**
 * How old an unsaved photo must be before the nightly sweep deletes it. Forms
 * delete their own unsaved photos when they close; this collects what a closed
 * tab or a dropped connection left. Three days, because a listing started
 * before its seller was verified waits in the browser while they verify.
 */
const UNSAVED_PHOTO_GRACE_HOURS = 72;

/** Run one clock; a failure is logged and the rest still run. */
async function run(
  context: InvocationContext, name: string, work: () => Promise<number>, done: (count: number) => string,
): Promise<void> {
  try {
    const count = await work();
    if (count > 0) context.log(`${name}: ${done(count)}`);
  } catch (err) {
    context.error(`${name} failed`, err);
  }
}

app.timer('clock', {
  schedule: '0 */5 * * * *',
  handler: async (timer: Timer, context: InvocationContext) => {
    const repository = await getRepository();
    // Names the store, so the count alone never hides a missing
    // COSMOS_ENDPOINT behind a working-looking log line.
    const store = config.cosmos ? 'Cosmos' : 'the in-memory store';

    /* Every live sale moves to where it should be, watched or not. */
    await run(context, 'power-sale-clock', () => tickPowerSales(repository), (n) => `advanced ${n} live sale(s) on ${store}`);
    /* Notices held while their step could still be undone go out once the hold ends. */
    await run(context, 'push-clock', () => sendHeldPushes(repository), (n) => `sent ${n} held notice(s)`);
    /* Work put off until after somebody's answer (jobs.ts) that was cut short or failed. */
    await run(context, 'job-clock', () => runDueJobs(repository), (n) => `finished ${n} job(s)`);
    /* Items set aside for a buyer who did not pay in time: whoever asked is told it is on sale again. */
    await run(context, 'hold-clock', () => sweepLapsedHolds(repository), (n) => `settled ${n} lapsed hold(s)`);
    /* First appeals, free and reviewed by Figmark, whose review time has come. */
    await run(context, 'appeal-clock', () => sweepFreeAppeals(repository), (n) => `answered ${n} free appeal(s)`);
    /* Campaigns past their cutoff or the seller's decision deadline are settled. */
    await run(context, 'preorder-clock', () => closeDuePreOrders(repository), (n) => `settled ${n} pre-order(s)`);
    /* Debates, polls, guesses and competitions: results, payouts and "ending soon" reminders. */
    await run(context, 'games-clock', () => settleDueGames(repository), (n) => `settled ${n} game(s)`);

    /* Forwarders' custom quotes past the date they set are deleted. */
    await run(context, 'quote-clock', () => sweepExpiredQuotes(repository), (n) => `deleted ${n} expired quote(s)`);

    /* A parcel out for delivery for a week with nobody objecting counts as delivered, and both sides are asked to rate. */
    await run(context, 'parcel-clock', () => sweepShippedParcels(repository), (n) => `closed ${n} delivered parcel(s)`);

    /* An artwork reserved by a buyer who never paid goes back on sale. */
    await run(context, 'piece-clock', () => sweepLapsedPieces(repository), (n) => `released ${n} unpaid artwork(s)`);

    /* Hunts past the end their poster chose are deleted with their answers and photos. */
    await run(context, 'want-clock', () => sweepEndedWants(repository), (n) => `deleted ${n} ended hunt(s)`);

    /* Items and accounts saved before search ignored accents get the key it reads; nothing once all have it. */
    await run(context, 'search-clock', () => repository.foldOldSearchKeys(200), (n) => `wrote ${n} search key(s)`);

    /* The shop coach's daily brief, at each shop's best hour: once an hour, on its first run. */
    if (new Date().getUTCMinutes() < 5) {
      await run(context, 'coach-brief-clock', () => sendCoachBriefs(repository), (n) => `sent ${n} daily brief(s)`);
    }
    /* Sellers whose refunds have waited too long: warned once, and the warning lifted once sent. Daily. */
    if (new Date().getUTCHours() === 3 && new Date().getUTCMinutes() < 5) {
      await run(context, 'given-up-clock', () => sweepRefundsToNobody(repository), (n) => `closed ${n} refund(s) owed to closed accounts`);
      await run(context, 'refund-reminder-clock', () => sweepRefundReminders(repository), (n) => `reminded about ${n} refund(s)`);
      await run(context, 'studio-refund-clock', () => sweepStudioRefunds(repository), (n) => `reminded about ${n} studio refund(s)`);
      await run(context, 'refund-watch-clock', () => sweepOverdueRefunds(repository), (n) => `warned ${n} seller(s) about overdue refunds`);
    }
    /* Platform fees taken as a payment was released whose ledger entry could not be written then: once an hour. */
    if (new Date().getUTCMinutes() < 5) {
      await run(context, 'release-fee-clock', () => sweepReleaseFees(repository), (n) => `wrote ${n} released fee(s)`);
    }
    /* Dispute deadlines and the release of money they hold: once an hour, on the first run of it. */
    if (new Date().getUTCMinutes() < 5) await disputeClock(timer, context);
    /* Product DNA follows: prices moved by edits and sales nobody was looking at, once an hour. */
    if (new Date().getUTCMinutes() >= 15 && new Date().getUTCMinutes() < 20) {
      await run(context, 'dna-follow-clock', async () => sweepFollows(repository, await repository.listListings({ includeHidden: true })),
        (n) => `told ${n} follower(s)`);
    }
    /* Hobby leaderboards: members' scores recounted and finished seasons' podiums written, once an hour. */
    if (new Date().getUTCMinutes() >= 30 && new Date().getUTCMinutes() < 35) {
      await run(context, 'boards-clock', () => refreshBoards(repository), (n) => `recounted ${n} board member(s)`);
    }
    /* Each shop's on-time and repeat-buyer numbers, once a day: a parcel goes overdue with nobody pressing anything. */
    const at = new Date();
    if (at.getUTCHours() === 20 && at.getUTCMinutes() < 5) {
      await run(context, 'seller-stats-clock', () => refreshAllSellerStats(repository), (n) => `counted ${n} shop(s)`);
      /* Suspended accounts whose shops are still up, or lifted ones still hidden. */
      await run(context, 'suspension-clock', () => settleSuspensions(repository), (n) => `settled ${n} suspension(s)`);
    }
    /* Platform fees, once a day just after midnight India time: lock what is overdue, open what was paid, remind what is due soon. */
    if (at.getUTCHours() === 18 && at.getUTCMinutes() >= 35 && at.getUTCMinutes() < 40) {
      await run(context, 'fee-clock', () => sweepFees(repository), (n) => `locked or opened ${n} account(s)`);
    }
    /* Delivered orders still waiting on the buyer's word: "closes in N days - did it arrive?", once a day at 10am India time. */
    if (at.getUTCHours() === 4 && at.getUTCMinutes() >= 30 && at.getUTCMinutes() < 35) {
      await run(context, 'closing-reminder-clock', () => sendClosingReminders(repository), (n) => `reminded ${n} buyer(s)`);
    }
    /* Orders and studio work near or past the date they were promised by, once a day a little later. */
    if (at.getUTCHours() === 4 && at.getUTCMinutes() >= 40 && at.getUTCMinutes() < 45) {
      await run(context, 'due-order-clock', () => sweepDueOrders(repository), (n) => `told about ${n} due order(s)`);
      await run(context, 'studio-work-clock', () => sweepStudioWork(repository), (n) => `told about ${n} commission(s)`);
    }
    /* Listing drafts past three months: deleted for good with their photos, once a day before the photo sweep. */
    if (at.getUTCHours() === 21 && at.getUTCMinutes() < 5) {
      await run(context, 'draft-sweep', () => sweepOldDrafts(repository), (n) => `deleted ${n} old draft(s)`);
    }
    /* Photos uploaded and never saved - no record anywhere names them - once a day, at a quiet hour in India. */
    if (at.getUTCHours() === 21 && at.getUTCMinutes() >= 10 && at.getUTCMinutes() < 15) {
      await run(context, 'photo-sweep', async () => (await deleteUnused(await getPhotoStore(), repository, UNSAVED_PHOTO_GRACE_HOURS)).deleted,
        (n) => `deleted ${n} unsaved photo(s)`);
    }
  },
});
