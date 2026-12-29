/**
 * Makes the local in-memory store answer the way Cosmos does, for checks that
 * send two requests at the same moment.
 *
 * On its own it hands every caller the same object and writes at once, so two
 * requests can never overtake each other and a lost update never shows. Here a
 * read is a copy that takes a moment to arrive, and a write is refused when the
 * document changed since it was read, or folded into it when the two touched
 * different fields - the API's own code for that (`data/concurrency.ts`). An
 * id Cosmos takes no document by is refused as it would be there.
 */
export async function behaveLikeCosmos(repository, dist) {
  const { ReadSnapshots, StaleWriteError, adopt, mergeChanges } = await import(new URL('api/src/data/concurrency.js', dist));
  const kinds = { orders: 'updateOrder', users: 'updateUser', listings: 'updateListing' };
  const proto = Object.getPrototypeOf(repository);
  const snapshots = new ReadSnapshots(5000);
  const versions = new Map();
  const version = (key) => String(versions.get(key) ?? 0);
  // 1 to 6 ms, in an order that is the same on every run.
  let step = 0;
  const travel = () => { step += 1; return new Promise((resolve) => { setTimeout(resolve, 1 + ((step * 7) % 6)); }); };

  /** An id the database would refuse to make a document of. */
  const legal = (id) => { if (typeof id === 'string' && /[/\\#?]/.test(id)) throw new Error(`Id contains illegal chars: ${id}`); };

  // What the store calls on itself stays immediate.
  const inner = new Proxy(repository, {
    get: (target, key) => (typeof proto[key] === 'function' ? proto[key].bind(inner) : target[key]),
  });
  const copied = (value) => {
    if (Array.isArray(value)) return value.map(copied);
    if (!value || typeof value !== 'object') return value;
    for (const kind of Object.keys(kinds)) {
      const kept = value.id ? repository[kind].get(value.id) : undefined;
      if (!kept || kept.createdAt !== value.createdAt) continue;
      const copy = { ...structuredClone(value), _etag: version(kind + value.id) };
      snapshots.remember(kind, copy);
      return copy;
    }
    return structuredClone(value);
  };

  for (const name of Object.getOwnPropertyNames(proto)) {
    if (!/^(get|list|find)/.test(name)) continue;
    repository[name] = async (...args) => { await travel(); return copied(await proto[name].apply(inner, args)); };
  }
  for (const [kind, name] of Object.entries(kinds)) {
    repository[name] = async (doc) => {
      await travel();
      const key = kind + doc.id;
      const current = repository[kind].get(doc.id);
      let next = structuredClone(doc);
      if (current && doc._etag !== undefined && doc._etag !== version(key)) {
        const base = snapshots.recall(kind, doc.id, doc._etag);
        const merged = base && mergeChanges(base, doc, structuredClone(current));
        if (!merged) throw new StaleWriteError();
        next = structuredClone(merged);
      }
      delete next._etag;
      await proto[name].call(inner, next);
      versions.set(key, Number(version(key)) + 1);
      const saved = { ...structuredClone(next), _etag: version(key) };
      snapshots.remember(kind, saved);
      adopt(doc, saved);
      return doc;
    };
  }
  for (const name of ['createDispute', 'updateDispute', 'saveDisputeIfVersion', 'createReview', 'saveStoreReview', 'createPost', 'createOrder', 'takeStock', 'saveSiteContent']) {
    repository[name] = async (...args) => { await travel(); legal(args[0]?.id); return structuredClone(await proto[name].apply(inner, structuredClone(args))); };
  }
  repository.mutateSiteContent = async (id, ...rest) => { legal(id); return proto.mutateSiteContent.call(inner, id, ...rest); };
}

const ORDER_LISTS = [
  'listOrdersForLot', 'listOrdersForBuyer', 'listOrdersForListing', 'listOrdersCommissionedFrom',
  'listCheckoutDrafts', 'listOrdersAwaitingLot', 'listSellerOrdersIn', 'listOrdersForSeller',
];

/**
 * Lists of orders as separate copies too, each with its own version. The lot
 * view keeps hold of these methods from the moment the repository is made, so
 * this is called before that; it starts once the function it returns is given
 * the way to read one order.
 */
export async function separateOrderLists(dist) {
  const { MemoryRepository } = await import(new URL('api/src/data/memory-repository.js', dist));
  let readOne = null;
  for (const name of ORDER_LISTS) {
    const own = MemoryRepository.prototype[name];
    MemoryRepository.prototype[name] = async function list(...args) {
      const rows = await own.apply(this, args);
      return readOne ? (await Promise.all(rows.map((row) => readOne(row.id)))).filter(Boolean) : rows;
    };
  }
  return (read) => { readOne = read; };
}
