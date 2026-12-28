import { reviewRevealed, scoreFrom } from '../../shared/orders.js';
import { changeOrder } from './change.js';
import { StaleWriteError } from './data/concurrency.js';
import type { getRepository } from './data/index.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

const RESCORE_TRIES = 10;

/**
 * Recomputes one person's trust score from the reviews now visible about them.
 *
 * Only revealed ratings count, so a score cannot move before the review behind
 * it can be read. An account with none keeps whatever it had rather than
 * dropping to zero: unrated is not the same as badly rated. `emptied` is for a
 * review just taken away: when it was the last one, the score it left behind
 * goes too, and the account reads as unrated again.
 */
export async function rescore(subjectId: string, repository: Repo, emptied: 'buyer_to_seller' | 'seller_to_buyer' | null = null): Promise<void> {
  // Several buyers can review one shop at the same moment. The review is
  // already written, so a lost race is worked out again from every review
  // there is by then, and never shown to the person who wrote theirs.
  for (let attempt = 1; attempt <= RESCORE_TRIES; attempt += 1) {
    const person = await repository.getUserById(subjectId);
    if (!person) return;
    const reviews = await repository.listReviewsAbout(subjectId);
    const now = new Date().toISOString();
    for (const direction of ['buyer_to_seller', 'seller_to_buyer'] as const) {
      const ratings = reviews.filter((r) => reviewRevealed(r) && r.direction === direction).map((r) => r.rating);
      const score = scoreFrom(ratings);
      // A review of a seller scores their seller side; of a buyer, their buyer side.
      const signals = direction === 'buyer_to_seller' ? person.sellerTrust : person.buyerTrust;
      if (score === null) {
        if (emptied !== direction) continue;
        signals.score = 0;
        signals.computedAt = null;
        continue;
      }
      signals.score = score;
      signals.computedAt = now;
    }
    person.updatedAt = now;
    try {
      await repository.updateUser(person);
      return;
    } catch (err) {
      // Out of tries, the score catches up with the next review.
      if (!(err instanceof StaleWriteError)) throw err;
    }
  }
}

/**
 * Figmark takes a trade review down, for good.
 *
 * It stops counting towards the score at once, and its author cannot write
 * another for the same order: the order remembers, because the review that
 * would have said so is gone.
 */
export async function takeDownReview(repository: Repo, subjectId: string, id: string): Promise<void> {
  const review = (await repository.listReviewsAbout(subjectId)).find((entry) => entry.id === id);
  if (!review) return;
  await changeOrder(repository, review.orderId, (order) => (order.reviewsRemoved?.includes(review.authorId) ? null
    : { ...order, reviewsRemoved: [...(order.reviewsRemoved ?? []), review.authorId] }));
  await repository.deleteReview(subjectId, id);
  await rescore(subjectId, repository, review.direction as 'buyer_to_seller' | 'seller_to_buyer');
}
