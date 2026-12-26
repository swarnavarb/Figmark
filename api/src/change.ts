import type { Order, User } from '../../shared/models.js';
import { StaleWriteError } from './data/concurrency.js';
import type { getRepository } from './data/index.js';

/**
 * One change to an account or an order that must not be lost to somebody
 * else's write at the same moment: read, changed and saved, and on losing the
 * race read again and changed again from what won.
 *
 * For the second half of money moving between two documents. Once the first is
 * saved, giving up on the second would leave money taken from one place and
 * never put in the other. `change` runs again on every try, so it must work
 * from the document it is given and from nothing it counted before.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;
const TRIES = 8;

async function change<T>(read: () => Promise<T | null>, save: (doc: T) => Promise<T>, edit: (doc: T) => T | null): Promise<T | null> {
  for (let attempt = 1; ; attempt += 1) {
    const found = await read();
    if (!found) return null;
    const next = edit(found);
    if (!next) return null;
    try {
      return await save(next);
    } catch (err) {
      if (!(err instanceof StaleWriteError) || attempt >= TRIES) throw err;
    }
  }
}

/** The account as saved, or null when it is gone or `edit` found nothing to do. */
export const changeUser = (repository: Repo, id: string, edit: (user: User) => User | null): Promise<User | null> =>
  change(() => repository.getUserById(id), (user) => repository.updateUser(user), edit);

/** The order as saved, or null when it is gone or `edit` found nothing to do. */
export const changeOrder = (repository: Repo, id: string, edit: (order: Order) => Order | null): Promise<Order | null> =>
  change(() => repository.getOrder(id), (order) => repository.updateOrder(order), edit);
