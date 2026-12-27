import type { AuthUser } from '../../shared/contracts.js';
import { hasAnyCapability } from '../../shared/capabilities.js';
import { verifiedChecks } from '../../shared/verification.js';
import { AuthError } from './auth/errors.js';
import type { error } from './functions/http.js';
import { limited, tooFast } from './rate-limit.js';

/**
 * Who may rate a page, a store or a product, and how often.
 *
 * Anybody can, without having bought anything - but it has to be somebody. An
 * account costs a minute to open, so ratings from ones whose email was never
 * confirmed would let one person with a list of made-up addresses decide what
 * a shop's stars say. Whoever can already buy or sell has proved at least that.
 */
export async function ratingRefusal(user: AuthUser): Promise<ReturnType<typeof error> | null> {
  const checks = verifiedChecks(user);
  if (!checks.email && !hasAnyCapability(user.capabilities, ['buy', 'sell'])) {
    // The email is all it takes, so it is all that is asked for.
    throw AuthError.verificationRequired(['buy'], { ...checks, phone: true }, 'leave a rating');
  }
  return tooFast(user.id, 'rating');
}

/**
 * Whether the page's owner is told about this rating. A new one always; a
 * changed one once a day, however often its writer changes their mind. The
 * rating itself is saved either way.
 */
export async function ratingIsNews(reviewId: string, changed: boolean): Promise<boolean> {
  return !changed || !(await limited(reviewId, 'rating_news', { force: true }));
}
