import {
  HABITS, HABIT_KINDS, addHabit, dropHabit, emptyHabits, givenReviews, habitCount, mostlyHarsh, reviewBurst, tipDue,
  type HabitKind, type HabitRecord,
} from '../../shared/habits.js';
import type { HabitLimit, WatchLimits } from '../../shared/watch-limits.js';
import { loadPricing } from './billing.js';
import { notifyOperators } from './community.js';
import type { getRepository } from './data/index.js';
import { notify } from './functions/notify.js';
import { noteWarningSent } from './ops-inbox.js';
import { logError } from './log.js';

/**
 * Noting repeated behaviour outside shop orders, and saying so once it is a
 * habit: rules in shared/habits.ts. Kept in one small document per person, so
 * noting something never races a write to their account.
 *
 * Nothing here throws, and nothing here stops anybody doing anything: what
 * was being done goes on whatever becomes of the note about it.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

const idOf = (userId: string) => `habits:${userId}`;

export async function loadHabits(repository: Repo, userId: string): Promise<HabitRecord> {
  const saved = await repository.getSiteContent(idOf(userId));
  return { ...emptyHabits(), ...((saved?.data as Partial<HabitRecord> | undefined) ?? {}) };
}

async function changeHabits(repository: Repo, userId: string, change: (record: HabitRecord) => HabitRecord): Promise<void> {
  const at = new Date().toISOString();
  await repository.mutateSiteContent(idOf(userId), (current) => ({
    id: idOf(userId),
    data: change({ ...emptyHabits(), ...((current?.data as Partial<HabitRecord> | undefined) ?? {}) }),
    updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at,
  }));
}

/** Gone with the account it is about. */
export async function eraseHabits(repository: Repo, userId: string): Promise<void> {
  await repository.deleteSiteContent(idOf(userId));
}

/** What a warning says: what happened, and what to do. Kinds without one never warn the person. */
const WORDS: Partial<Record<HabitKind, { title: string; body: (count: number, days: number, limits: WatchLimits) => string }>> = {
  spam: {
    title: 'Warning: posting or messaging too fast',
    body: (n, days) => `You were stopped for sending too much at once ${n} times in ${days} days. Slow down, and do not send the same thing to many people. If it goes on, Figmark's team may look at your account.`,
  },
  removed_content: {
    title: 'Warning: your posts or comments keep being removed',
    body: (n, days) => `${n} things you wrote were taken down in ${days} days. Keep to what is true, respectful and about the item or trade. If it goes on, Figmark's team may look at your account.`,
  },
  copied_photos: {
    title: 'Warning: that was not your photo',
    body: (n) => `You have entered ${n} competition photos that somebody else already put on Figmark. Enter only photos you took yourself.`,
  },
  bill_over_estimate: {
    title: 'Warning: your bills keep coming out above the estimate',
    body: (n, days, limits) => `${n} parcels in ${days} days were billed ${limits.billFarPct}% or more above what the customer saw when booking. Check your route prices and minimum weights, and tell customers about any extra charge before you bill it.`,
  },
  store_denied_payments: {
    title: 'Warning: payments denied to several customers',
    body: (n) => `You told ${n} different customers their payment never arrived. Check your bank and UPI app, including other linked accounts, first. If the money has come, confirm it and this no longer counts.`,
  },
  reused_tracking: {
    title: 'Warning: tracking numbers used more than once',
    body: (n) => `${n} of your parcels were booked with a tracking number already on another parcel. Give each box its own number, or the warehouse cannot tell which one is yours.`,
  },
};

/** What the operators are told. The person is not, beyond any warning above. */
function alertBody(kind: HabitKind, count: number, days: number, detail: string): string {
  return `${HABITS[kind].hint} ${count} in ${days} days.${detail ? ` ${detail}` : ''} Nothing has been paused.`;
}

export interface HabitNote {
  kind: HabitKind;
  /** Names what happened, so telling it twice counts it once. */
  ref: string;
  /** The person on the other side. */
  who?: string;
  /** Where a warning takes them. */
  link?: string;
  /** One more sentence for the operators. */
  detail?: string;
}

/** Note one thing that happened, and tell whoever is due to hear. Never throws. */
export async function noteHabit(repository: Repo, userId: string | null | undefined, note: HabitNote, now = Date.now()): Promise<void> {
  if (!userId) return;
  try {
    const { behaviour, limits } = await loadPricing(repository);
    if (!behaviour.enabled) return;
    const limit = limits.habits[note.kind];
    const at = new Date(now).toISOString();
    let result: ReturnType<typeof addHabit> | null = null;
    await changeHabits(repository, userId, (record) => {
      result = addHabit(record, note.kind, { at, ref: note.ref, ...(note.who ? { who: note.who } : {}) }, limit);
      return result.record;
    });
    const { count, warn, alert } = result!;
    if (warn && note.kind === 'rejected_reports') {
      // A reminder of what the button is for, not a telling-off: reporting in good faith is wanted.
      await notify(repository, [userId], {
        kind: 'friendly_tip',
        title: 'A quick note on reporting',
        body: `${count} things you reported lately were checked and kept up. Reports are for something false, abusive, or not about a real trade. If you just disagree, reply to it instead. Real problems are always worth reporting.`,
        link: note.link ?? '/me',
      });
    } else if (warn && WORDS[note.kind]) {
      const words = WORDS[note.kind]!;
      const notice = { title: words.title, body: words.body(count, limit.days, limits) };
      await notify(repository, [userId], { kind: 'behaviour_warning', ...notice, link: note.link ?? '/me' });
      await noteWarningSent(repository, userId, notice, new Date(now));
    }
    if (alert) {
      const person = await repository.getUserById(userId);
      await notifyOperators(repository, {
        kind: 'behaviour', habit: true, habitKind: note.kind,
        title: `${person?.displayName ?? 'Someone'}: ${HABITS[note.kind].label.toLowerCase()} (${count})`,
        body: alertBody(note.kind, count, limit.days, note.detail ?? ''),
        link: `users/${encodeURIComponent(userId)}`,
      });
    }
  } catch (err) {
    logError('Could not note a habit', err, { kind: note.kind });
  }
}

/** Take one back: the payment arrived after all, the bill was corrected. Never throws. */
export async function forgetHabit(repository: Repo, userId: string, kind: HabitKind, ref: string): Promise<void> {
  try {
    // Read first: nearly always there is nothing to take back, and nothing to write.
    if (!(await loadHabits(repository, userId)).events[kind]?.some((row) => row.ref === ref)) return;
    await changeHabits(repository, userId, (record) => dropHabit(record, kind, ref));
  } catch (err) {
    logError('Could not clear a habit', err, { kind });
  }
}

/** The kinds that stand on one account, as the console lists them beside the shop-order counts. */
export async function habitRows(repository: Repo, userId: string, now = Date.now()) {
  const [record, { limits }] = await Promise.all([loadHabits(repository, userId), loadPricing(repository)]);
  return HABIT_KINDS.map((kind) => {
    const { label, hint } = HABITS[kind];
    const { alertAt, warnAt, days }: HabitLimit = limits.habits[kind];
    // A pair is as strong as its strongest: three buyers once each is ordinary.
    const count = kind === 'referral_pair'
      ? Math.max(0, ...[...new Set((record.events[kind] ?? []).map((event) => event.who))].map((who) => habitCount(record, kind, now, days, who)))
      : habitCount(record, kind, now, days);
    return { kind, label: `${label} (${days} days)`, hint, count, limit: alertAt || warnAt || 0 };
    // Turned off altogether is nothing to show.
  }).filter((row) => row.count > 0 && row.limit > 0);
}

/* ── Too fast ────────────────────────────────────────────────────────── */

const SPAM_ACTIONS = new Set(['post', 'comment', 'message']);
/** Refusals this close together are one burst, not several. */
const BURST_MS = 10 * 60_000;
/** Bursts this instance has noted, so hammering a refused button is not a write each time. */
const noted = new Set<string>();

/** Somebody hit the speed limit. */
export async function noteTooFast(repository: Repo, userId: string, action: string, now: number): Promise<void> {
  if (!SPAM_ACTIONS.has(action)) return;
  const ref = `${Math.floor(now / BURST_MS)}`;
  const key = `${userId}:${ref}`;
  if (noted.has(key)) return;
  if (noted.size > 10_000) noted.clear();
  noted.add(key);
  await noteHabit(repository, userId, { kind: 'spam', ref }, now);
}

/* ── Reviews ─────────────────────────────────────────────────────────── */

/**
 * After somebody leaves a low rating: if nearly everything they write is one
 * or two stars, a friendly word on balanced feedback, and not again for months.
 * It asks for fair, not for higher, and touches nothing on their account.
 */
export async function tipReviewer(repository: Repo, authorId: string, stars: number, now = Date.now()): Promise<void> {
  if (stars > 2) return;
  try {
    const { limits } = await loadPricing(repository);
    if (!limits.tipMinReviews || !tipDue(await loadHabits(repository, authorId), now, limits.tipEveryDays)) return;
    const [trade, pages, requests] = await Promise.all([
      repository.listReviewsByAuthor(authorId), repository.listStoreReviewsByAuthor(authorId), repository.listServiceRequestsBy(authorId),
    ]);
    if (!mostlyHarsh(givenReviews(trade, pages, requests), now, limits)) return;
    // Asked again inside the write, so two reviews at once send one tip.
    let send = false;
    await changeHabits(repository, authorId, (record) => {
      send = tipDue(record, now, limits.tipEveryDays);
      return send ? { ...record, tipAt: new Date(now).toISOString() } : record;
    });
    if (!send) return;
    await notify(repository, [authorId], {
      kind: 'friendly_tip',
      title: 'Your reviews help other collectors',
      body: 'If something went well too, like packing, speed or replies, mention it: a balanced review helps the next buyer most. And if a problem has since been fixed, you can update your review any time.',
      link: '/purchases',
    });
  } catch (err) {
    logError('Could not check for a feedback tip', err);
  }
}

/** After a page rating: a sudden run of them is told to the operators only. The store may be the victim. */
export async function watchPageRatings(
  repository: Repo, store: { ownerId: string; subjectId: string; name: string }, now = Date.now(),
): Promise<void> {
  try {
    const { limits } = await loadPricing(repository);
    const reviews = await repository.listStoreReviews(store.subjectId);
    const recent = reviews.filter((review) => Date.parse(review.createdAt) >= now - limits.burstHours * 3_600_000);
    if (recent.length === 0) return;
    const authors = await repository.listUsersByIds([...new Set(recent.map((review) => review.authorId))]);
    const fresh = new Set(authors.filter((user) => Date.parse(user.createdAt) >= now - limits.newAccountDays * 86_400_000).map((user) => user.id));
    const burst = reviewBurst(recent, fresh, now, limits);
    if (!burst) return;
    await noteHabit(repository, store.ownerId, {
      kind: 'review_burst', ref: `${store.subjectId}:${new Date(now).toISOString().slice(0, 10)}`,
      detail: `${store.name} got ${burst.count} ${burst.stars}-star page ratings in ${limits.burstHours} hours, ${burst.fresh} from accounts under ${limits.newAccountDays} days old.`,
    }, now);
  } catch (err) {
    logError('Could not check page ratings', err);
  }
}
