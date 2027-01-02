import { takePieces } from '../../../shared/pieces.js';
import { blockedByHold, pruneHolds } from '../../../shared/stock-holds.js';
import { lastMove, withMove } from '../../../shared/stock-moves.js';
import { isPersonFollow, personFollowId } from '../../../shared/storefront.js';
import type { CustomQuote, ServiceRequest, ServiceWorkDoc } from '../../../shared/service-work.js';
import { AWAITING_LOT_ID } from '../../../shared/fulfilment.js';
import { isPlaced } from '../../../shared/orders.js';
import type { TrackingRoute } from '../../../shared/routes.js';
import type { ListingDraft, PostTemplate } from '../../../shared/templates.js';
import { createHash } from 'node:crypto';
import { CosmosClient, type Container, type ContainerRequest, type Database, type FeedOptions, type IndexingPolicy, type QueryIterator, type SqlQuerySpec } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import type { BackendKind, DemoAccount } from '../../../shared/contracts.js';
import { CONTAINER_LIST, CONTAINERS, containerBody } from '../../../shared/containers.js';
import type {
  ClientDevice,
  Dispute, Follow, Forum, WaitlistEntry, Like, Listing, ListingComment, Lot, Message, Order, Post, Notification, PowerSale, Review, SiteContent, StoreReview, User, Want, WantOffer, WantSeeker,
} from '../../../shared/models.js';
import { handleKey } from '../../../shared/handles.js';
import { namesHeld } from '../voices.js';
import type { StoreKind } from '../../../shared/service-stores.js';
import { BUMP_TOP_MS, MAX_SEARCH_WORDS, newestOrder, popularity, searchWords } from '../../../shared/catalog.js';
import { foldText } from '../../../shared/fold.js';
import { settleDeal } from '../../../shared/deals.js';
import type { CosmosConfig } from '../config.js';
import type { BackendStatus, CatalogQuery, OrderFigures, OrderPlaceFacts, PostPageOptions, Repository, SellerCardSource } from './repository.js';
import { BUMP_COOLDOWN_MS, IdentifierTakenError, feedOrder, inPage, sessionDigest } from './repository.js';
import { mapLimit } from './lot-view.js';
import { googleIdentifier, identifiersOf, normaliseIdentifier } from './memory-repository.js';
import { photoNamesIn } from '../storage/unused.js';
import { VIEW_LOG_DAYS, dayKey, type ViewSource } from '../../../shared/seller-data.js';
import { ReadSnapshots, StaleWriteError, adopt, mergeChanges } from './concurrency.js';
import {
  USER_PART_NAMES, fieldsOf, joinUser, mentions, partDoc, partId, rowOf,
  type JoinedUser, type PartVersion, type UserPartDoc, type UserPartName,
} from './user-parts.js';

/** Site-content id recording which container policies were last applied to the database. */
const CONTAINER_POLICY_MARKER = 'migration:container-policies';
/** How long a refused policy update waits before it is tried again. */
const POLICY_RETRY_MS = 24 * 60 * 60 * 1000;

/** The siteContent id a revoked token is recorded under. */
function revocationId(token: string): string {
  return `revoked:${sessionDigest(token)}`;
}

/**
 * Longest one trip to the database is waited on. Left unsaid the SDK waits a
 * minute, past what Static Web Apps allows a whole request; a trip normally
 * takes a tenth of a second, and a thousand rows a second or two.
 */
const CONNECTION = { requestTimeout: 15_000 };

/**
 * Rows a query brings back per trip: the most Cosmos sends at once. Left
 * unsaid, the SDK reads a query sorted across partitions ten rows at a time,
 * each trip waiting for the last - a second and more for one page of the feed,
 * with the database a country away. It is a ceiling, not an amount: a query
 * still reads only the rows it asks for.
 */
const QUERY_PAGE = 1000;

/** More listings than any shop, or the site, holds: "no limit" for a query that has to name one. */
const EVERY_LISTING = 100_000;
/** A shop's own lots, all of them. */
const EVERY_LOT = 10_000;

/**
 * Cosmos DB (Core/SQL) implementation.
 *
 * Partition keys come from the shared container definitions rather than being
 * written out here, so a query can never assume a key the container was not
 * created with.
 */

/** How long one instance reuses the newest-posts window and the forum list. */
/** Channels a feed reads one partition at a time; more than this and one fanned-out query is cheaper. */
const FEED_PARTITIONS_MAX = 40;
/** Extra posts read past a page, so posts sharing a millisecond can be ordered by id before it is cut. */
const FEED_TIE_SLACK = 5;
const RECENT_TTL_MS = 15_000;
/**
 * Past its time, the window is still handed out for this long while a new one
 * is read behind it, so no reader waits on the biggest query the feeds have.
 */
const RECENT_STALE_MS = 30_000;
/** Posts always read at least, so a caller wanting few does not leave a window too short for the next. */
const RECENT_MIN = 800;
const FORUM_TTL_MS = 60_000;
/** Accounts holding a service store of one kind, or of either. */
const STORE_OWNERS: Record<StoreKind, string> = {
  forwarder: 'SELECT * FROM c WHERE IS_DEFINED(c.forwarderProfile) AND NOT IS_NULL(c.forwarderProfile)',
  artist: 'SELECT * FROM c WHERE IS_DEFINED(c.artistProfile) AND NOT IS_NULL(c.artistProfile)',
};
const STORE_OWNERS_ANY = 'SELECT * FROM c WHERE (IS_DEFINED(c.forwarderProfile) AND NOT IS_NULL(c.forwarderProfile))'
  + ' OR (IS_DEFINED(c.artistProfile) AND NOT IS_NULL(c.artistProfile))';

/** Whether a container already has the indexing and expiry the schema asks for. */
function samePolicy(
  current: { indexingPolicy?: IndexingPolicy; defaultTtl?: number },
  wanted: { indexingPolicy: IndexingPolicy; defaultTtl?: number },
): boolean {
  const shape = (policy: IndexingPolicy | undefined) => JSON.stringify({
    excluded: (policy?.excludedPaths ?? []).map((entry) => entry.path).sort(),
    composite: (policy?.compositeIndexes ?? [])
      .map((index) => index.map((entry) => `${entry.path} ${entry.order ?? 'ascending'}`).join(','))
      .sort(),
  });
  return shape(current.indexingPolicy) === shape(wanted.indexingPolicy) && (current.defaultTtl ?? null) === (wanted.defaultTtl ?? null);
}

export class CosmosRepository implements Repository {
  readonly backend: BackendKind = 'cosmos';

  private readonly client: CosmosClient;
  private database!: Database;
  private state: BackendStatus;

  /** Bringing container policies up to date, when it is running. */
  private policies: Promise<void> | null = null;

  constructor(private readonly cosmosConfig: CosmosConfig) {
    // A key is used when supplied; otherwise managed identity, which is the
    // preferred path once the Static Web App has an identity assigned.
    this.client = cosmosConfig.key
      ? new CosmosClient({ endpoint: cosmosConfig.endpoint, key: cosmosConfig.key, connectionPolicy: CONNECTION })
      : new CosmosClient({
          endpoint: cosmosConfig.endpoint,
          aadCredentials: new DefaultAzureCredential(),
          connectionPolicy: CONNECTION,
        });

    this.state = {
      connected: false,
      database: cosmosConfig.database,
      detail: 'Not yet initialised.',
      signInAccounts: null,
      missingContainers: null,
    };
  }

  async init(): Promise<void> {
    this.database = this.client.database(this.cosmosConfig.database);
    const via = this.cosmosConfig.key ? 'an account key' : 'managed identity';
    // Asked together: the database is a country away from the API, and the
    // first request to a new copy waits for every trip made one after another.
    const listed = this.ensureContainers();
    const counted = this.countSignInAccounts().then((count) => ({ count }), (error: unknown) => ({ error }));
    listed.catch(() => undefined);
    try {
      // A database read is the cheapest call that proves endpoint, credential
      // and database name are all correct.
      await this.database.read();
    } catch (error) {
      // A failure here must not take the API down: the status page needs to
      // load in order to report it.
      this.state = {
        connected: false,
        database: this.cosmosConfig.database,
        detail: `Could not reach Cosmos DB: ${describeError(error)}. Run "npm run azure:provision" if the database has not been created yet.`,
        signInAccounts: null,
        missingContainers: null,
      };
      return;
    }

    // A container this code queries but the database does not hold answers
    // every request against it with a 500 and no clue as to why. That was the
    // shape of it: `messages` was added to the schema, the database had been
    // provisioned before it existed, and the inbox was simply broken until
    // somebody re-ran a script by hand. Creating what is missing is cheap,
    // idempotent, and removes the manual step from between a deploy and a
    // working feature.
    const containers = await listed;
    let created = '';
    if (containers.created.length > 0) {
      created = ` Created missing container(s): ${containers.created.join(', ')}.`;
    }
    if (containers.missing.length > 0) {
      // Creating a container is a management-plane operation: an account key
      // can do it, and a data-plane managed identity is refused. Naming the
      // container and the fix beats leaving a feature broken and silent.
      created +=
        ` Missing container(s): ${containers.missing.join(', ')} —` +
        ` every request that reads one will fail. ${containers.failure ?? ''}` +
        ' Run "npm run azure:provision" to create them.';
    }

    // Reaching the database is not the same as being able to serve it. A
    // database with no accounts in it answers a correct password with "that is
    // wrong", so establish which of the two we are in before any request does.
    let signInAccounts: number | null;
    try {
      const answer = await counted;
      if ('count' in answer) signInAccounts = answer.count;
      // Counted before the containers were there to count in.
      else if (containers.created.length > 0) signInAccounts = await this.countSignInAccounts();
      else throw answer.error;
    } catch (error) {
      this.state = {
        connected: false,
        database: this.cosmosConfig.database,
        detail: `Connected to ${this.cosmosConfig.endpoint} using ${via}, but its containers could not be read: ${describeError(
          error,
        )}. Run "npm run azure:provision" to create them.`,
        signInAccounts: null,
        missingContainers: containers.missing,
      };
      return;
    }

    // The indexing and expiry the schema declares, applied to containers
    // created before it said so. Behind the request; once done it costs one
    // marker read.
    this.policies = new Promise((resolve) => setTimeout(resolve, 0)).then(() => this.applyContainerPolicies()).then((applied) => {
      if (applied) this.state = { ...this.state, detail: `${this.state.detail}${applied}` };
    }, (error) => {
      this.state = { ...this.state, detail: `${this.state.detail} Container policies were not applied: ${describeError(error)}.` };
    });

    this.state = {
      connected: true,
      database: this.cosmosConfig.database,
      detail: `Connected to ${this.cosmosConfig.endpoint} using ${via}. ${signInAccounts} sign-in account(s).${created}`,
      signInAccounts,
      missingContainers: containers.missing,
    };
  }

  /**
   * Creates any container the schema declares and the database does not hold.
   *
   * One listing call, then a create for each gap, so the usual case - nothing
   * missing - costs a single round trip.
   *
   * What is still missing afterwards matters more than what was created: a
   * refused create leaves a feature broken, and the whole point is that the
   * status page says which one rather than every request answering 500.
   */
  private async ensureContainers(): Promise<{ created: string[]; missing: string[]; failure: string | null }> {
    let present: Set<string>;
    try {
      const { resources } = await this.database.containers.readAll().fetchAll();
      present = new Set(resources.map((container) => container.id));
    } catch (error) {
      // The listing itself was refused, so nothing can be said about which
      // containers exist. Report them all as unknown rather than guessing.
      return {
        created: [],
        missing: CONTAINER_LIST.map((definition) => definition.name),
        failure: `Containers could not be listed: ${describeError(error)}.`,
      };
    }

    const created: string[] = [];
    const missing: string[] = [];
    let failure: string | null = null;
    for (const definition of CONTAINER_LIST) {
      if (present.has(definition.name)) continue;
      try {
        await this.database.containers.createIfNotExists(containerBody(definition) as ContainerRequest);
        created.push(definition.name);
      } catch (error) {
        // One refusal is every refusal when it is a permission, but a per
        // container failure must not stop the rest being created.
        missing.push(definition.name);
        failure ??= `Creating them was refused: ${describeError(error)}.`;
      }
    }
    return { created, missing, failure };
  }

  /**
   * Brings existing containers' indexing and expiry in line with the schema.
   *
   * `ensureContainers` only creates what is missing, so a container made
   * before an excluded path or a TTL was declared never picks either up. This
   * replaces the policy of each container that differs - the partition key and
   * unique keys cannot change and are kept as they are. Cosmos re-indexes in
   * the background while the container keeps serving.
   *
   * Remembered by a hash of the schema, so a start-up with nothing new costs
   * one point read. Replacing a container is a management-plane call that a
   * data-plane identity is refused; a refusal is reported and tried again a
   * day later, not on every cold start.
   */
  private async applyContainerPolicies(): Promise<string> {
    const wanted = createHash('sha256').update(JSON.stringify(CONTAINER_LIST.map(containerBody))).digest('hex');
    const marker = await this.getSiteContent(CONTAINER_POLICY_MARKER);
    const last = marker?.data as { hash?: string; failedHash?: string; failedAt?: string } | undefined;
    if (last?.hash === wanted) return '';
    if (last?.failedHash === wanted && last.failedAt && Date.now() - Date.parse(last.failedAt) < POLICY_RETRY_MS) return '';

    const now = new Date().toISOString();
    const updated: string[] = [];
    try {
      for (const definition of CONTAINER_LIST) {
        const handle = this.database.container(definition.name);
        const { resource } = await handle.read();
        if (!resource) continue;
        const body = containerBody(definition) as { indexingPolicy: IndexingPolicy; defaultTtl?: number };
        if (samePolicy(resource, body)) continue;
        await handle.replace({
          id: resource.id,
          partitionKey: resource.partitionKey,
          ...(resource.uniqueKeyPolicy ? { uniqueKeyPolicy: resource.uniqueKeyPolicy } : {}),
          indexingPolicy: body.indexingPolicy,
          ...(body.defaultTtl !== undefined ? { defaultTtl: body.defaultTtl } : {}),
        });
        updated.push(definition.name);
      }
    } catch (error) {
      await this.saveSiteContent({
        id: CONTAINER_POLICY_MARKER, data: { ...last, failedHash: wanted, failedAt: now }, updatedBy: null,
        createdAt: marker?.createdAt ?? now, updatedAt: now,
      });
      throw error;
    }
    await this.saveSiteContent({
      id: CONTAINER_POLICY_MARKER, data: { hash: wanted, updated }, updatedBy: null, createdAt: marker?.createdAt ?? now, updatedAt: now,
    });
    return updated.length > 0 ? ` Applied indexing and expiry policy to: ${updated.join(', ')}.` : '';
  }

  /**
   * Waits for the background pass started by init, if it is running.
   *
   * Only the tests call this: a request that waited for them would be back to
   * paying for them, which is the whole thing they moved off that path.
   */
  async settled(): Promise<void> {
    await this.policies;
  }

  private async readReservation(identifier: string): Promise<IdentifierReservation | null> {
    try {
      const { resource } = await this.container('identifiers')
        .item(identifier, identifier)
        .read<IdentifierReservation>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  /** Accounts with a password or a Google account, i.e. accounts sign-in can resolve. */
  private async countSignInAccounts(): Promise<number> {
    const { resources } = await this.container('users')
      .items.query<number>({
        query: 'SELECT VALUE COUNT(1) FROM c WHERE (IS_DEFINED(c.passwordHash) AND c.passwordHash != null) OR IS_STRING(c.googleSub)',
      })
      .fetchAll();
    return resources[0] ?? 0;
  }

  status(): BackendStatus {
    return this.state;
  }

  /**
   * Every query goes through here, so every query is read QUERY_PAGE rows at a
   * time unless it names a size of its own.
   */
  private container(name: keyof typeof CONTAINERS): Container {
    const container = this.database.container(CONTAINERS[name].name);
    const { items } = container;
    const query = items.query.bind(items) as (spec: string | SqlQuerySpec, options?: FeedOptions) => QueryIterator<unknown>;
    items.query = ((spec: string | SqlQuerySpec, options?: FeedOptions) => query(spec, { maxItemCount: QUERY_PAGE, ...options })) as typeof items.query;
    return container;
  }

  /** How orders, listings and users looked when read - see concurrency.ts. */
  private readonly snapshots = new ReadSnapshots(1000, (kind, doc) => {
    const path = CONTAINERS[kind as keyof typeof CONTAINERS]?.partitionKeyPath.slice(1);
    const value = path ? (doc as unknown as Record<string, unknown>)[path] : undefined;
    return typeof value === 'string' ? value : undefined;
  });

  /**
   * One document by id, from the partition it was last seen in: a point read
   * where that is known, and otherwise (or where it has moved since) the
   * query across partitions it always was.
   */
  private async readById<T extends { id: string }>(name: 'orders' | 'listings', id: string): Promise<T | null> {
    const partition = this.snapshots.whereIs(name, id);
    if (partition !== undefined) {
      try {
        const { resource } = await this.container(name).item(id, partition).read<T>();
        if (resource) return this.snapshots.remember(name, resource);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    const { resources } = await this.container(name)
      .items.query<T>({
        query: 'SELECT * FROM c WHERE c.id = @id OFFSET 0 LIMIT 1',
        parameters: [{ name: '@id', value: id }],
      })
      .fetchAll();
    return resources[0] ? this.snapshots.remember(name, resources[0]) : null;
  }

  /** `readById` for many: point reads for those seen before, one query for all the rest. */
  private async readByIds<T extends { id: string }>(name: 'orders' | 'listings', ids: readonly string[]): Promise<T[]> {
    const wanted = [...new Set(ids)];
    if (wanted.length === 0) return [];
    const known = wanted.filter((id) => this.snapshots.whereIs(name, id) !== undefined);
    const unknown = wanted.filter((id) => this.snapshots.whereIs(name, id) === undefined);
    const [read, found] = await Promise.all([
      Promise.all(known.map((id) => this.readById<T>(name, id))),
      unknown.length === 0 ? Promise.resolve([] as T[]) : this.container(name)
        .items.query<T>({
          query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.id)',
          parameters: [{ name: '@ids', value: unknown }],
        })
        .fetchAll()
        .then(({ resources }) => this.snapshots.rememberAll(name, resources)),
    ]);
    return [...read.filter((row): row is NonNullable<typeof row> => row !== null), ...found];
  }

  /**
   * Writes a document read earlier, only if nobody else wrote it in between.
   *
   * A lost race is merged when the two changes touch different fields, and
   * refused with `StaleWriteError` when they touch the same one. A document
   * with no etag was never read from the store, so there is nothing to check
   * it against and it is written as before.
   */
  private async writeChecked<T extends { id: string; _etag?: string }>(
    name: 'orders' | 'listings' | 'users' | 'userParts' | 'lots',
    partition: string,
    doc: T,
  ): Promise<T> {
    const item = this.container(name).item(doc.id, partition);
    if (!doc._etag) {
      const { resource } = name === 'users'
        ? await this.container(name).items.upsert<T>(doc)
        : await item.replace<T>(stamped(name, doc));
      const saved = (resource as T | undefined) ?? doc;
      this.snapshots.remember(name, saved);
      return adopt(doc, saved);
    }

    const base = this.snapshots.recall<T>(name, doc.id, doc._etag);
    let next: T = doc;
    let etag = doc._etag;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const { resource } = await item.replace<T>(stamped(name, next), { accessCondition: { type: 'IfMatch', condition: etag } });
        const saved = (resource as T | undefined) ?? next;
        this.snapshots.remember(name, saved);
        return adopt(doc, saved);
      } catch (error) {
        if ((error as { code?: number }).code !== 412) throw error;
      }
      if (!base) throw new StaleWriteError();
      const { resource: current, etag: currentEtag } = await item.read<T>().catch((error: unknown) => {
        if (isNotFound(error)) return { resource: undefined, etag: undefined };
        throw error;
      });
      if (!current || !currentEtag) throw new StaleWriteError();
      const merged = mergeChanges(base, doc, current);
      if (!merged) throw new StaleWriteError();
      next = merged;
      etag = currentEtag;
    }
    throw new StaleWriteError('This is too busy to change right now. Try again.');
  }

  /** Writes a document only if there is none by its id; null when there is. */
  private async createOnce<T extends { id: string }>(name: keyof typeof CONTAINERS, doc: T): Promise<T | null> {
    try {
      const { resource } = await this.container(name).items.create<T>(doc);
      return resource ?? doc;
    } catch (error) {
      if (isConflict(error)) return null;
      throw error;
    }
  }

  /**
   * Changes one document against what is stored at that moment: replaced only
   * if nobody else wrote in between, and on losing that race read again and
   * the change redone against what won, up to eight times. `change` returns null to
   * leave it alone, and may refuse by throwing.
   */
  private async mutateIn<T extends { id: string }>(
    name: keyof typeof CONTAINERS, partition: string, id: string, change: (doc: T) => T | null,
  ): Promise<T | null> {
    const item = this.container(name).item(id, partition);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      // A crowd on one document (everybody joining a new forum) spreads out rather than colliding again.
      if (attempt > 0) await new Promise((resolve) => { setTimeout(resolve, Math.random() * 25 * attempt); });
      const { resource, etag } = await item.read<T>().catch((error: unknown) => {
        if (isNotFound(error)) return { resource: undefined, etag: undefined };
        throw error;
      });
      if (!resource) return null;
      const next = change(resource);
      if (!next) return resource;
      try {
        const { resource: saved } = await item.replace<T>(next, { accessCondition: { type: 'IfMatch', condition: etag ?? '' } });
        return (saved as T | undefined) ?? next;
      } catch (error) {
        if (isNotFound(error)) return null;
        if ((error as { code?: number }).code !== 412) throw error;
      }
    }
    throw new StaleWriteError('This is too busy to change right now. Try again.');
  }

  async getUserById(id: string): Promise<User | null> {
    let row: User | undefined;
    try {
      // users is partitioned by /id, so this is a point read.
      ({ resource: row } = await this.container('users').item(id, id).read<User>());
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
    if (!row) return null;
    this.snapshots.remember('users', row);
    // The account's growing lists live beside it, in its own partition of
    // userParts: one more single-partition read, and the caller sees one user.
    return joinUser(row, await this.readParts(id));
  }

  private async readParts(userId: string): Promise<UserPartDoc[]> {
    const { resources } = await this.container('userParts')
      .items.query<UserPartDoc>(
        { query: 'SELECT * FROM c WHERE c.userId = @userId', parameters: [{ name: '@userId', value: userId }] },
        { partitionKey: userId },
      )
      .fetchAll();
    return this.snapshots.rememberAll('userParts', resources);
  }

  /**
   * Save one part, checked against the version it was read at.
   *
   * A part with no document yet is created; losing that race (another screen,
   * or another worker moving the same account's inline lists) is merged like
   * any other lost write, against what this one started from.
   */
  private async writePart(userId: string, part: UserPartName, fields: Record<string, unknown>, version: PartVersion): Promise<UserPartDoc> {
    const was = JSON.parse(version.was) as Record<string, unknown>;
    if (version.etag) {
      // What it was read as, so a lost race can be merged field by field.
      this.snapshots.remember('userParts', partDoc(userId, part, was, version.etag));
      return this.writeChecked('userParts', userId, partDoc(userId, part, fields, version.etag));
    }
    const doc = partDoc(userId, part, fields);
    try {
      const { resource } = await this.container('userParts').items.create<UserPartDoc>(doc);
      return this.snapshots.remember('userParts', (resource as UserPartDoc | undefined) ?? doc);
    } catch (error) {
      if (!isConflict(error)) throw error;
    }
    const { resource: current } = await this.container('userParts').item(doc.id, userId).read<UserPartDoc>();
    if (!current?._etag) throw new StaleWriteError();
    const merged = mergeChanges(partDoc(userId, part, was), doc, current);
    if (!merged) throw new StaleWriteError();
    this.snapshots.remember('userParts', current);
    return this.writeChecked('userParts', userId, { ...merged, _etag: current._etag });
  }

  async getUserByIdentifier(identifier: string): Promise<User | null> {
    // Two point reads via the reservation record, rather than a cross-partition
    // query: the same rows that make identifiers unique also make this cheap.
    const key = normaliseIdentifier(identifier);
    let reservation: IdentifierReservation | undefined;
    try {
      const result = await this.container('identifiers').item(key, key).read<IdentifierReservation>();
      reservation = result.resource;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    if (!reservation) return null;
    return this.getUserById(reservation.userId);
  }

  async createUser(user: User): Promise<User> {
    // Reserve every identifier first: the reservation is the uniqueness
    // constraint, so a taken identifier fails before the user row exists
    // rather than leaving a half-registered account.
    const wanted = identifiersOf(user);
    try {
      for (const identifier of wanted) {
        if (!await this.reserve({ id: identifier, userId: user.id })) throw new IdentifierTakenError();
      }
      const { resource } = await this.container('users').items.create(withSearchKey(user));
      return resource ?? user;
    } catch (error) {
      if (!(error instanceof IdentifierTakenError)) {
        // An answer lost on the way back is not a refusal: the account may be there.
        const made = await this.getUserById(user.id).catch(() => undefined);
        if (made) return made;
        // Not even that can be told now, so the account may still need them. If it
        // turns out there is none, they are free again to whoever asks (`reserve`).
        if (made === undefined) throw error;
      }
      for (const identifier of wanted) await this.letGo(identifier, user.id).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Holds an email, a phone number or a handle for an account: false when it is
   * another's.
   *
   * One left behind by something cut short - a sign-up whose account was never
   * made, a change of email that did not finish - belongs to nobody, and would
   * keep its owner out for good. So a row whose account does not have it goes to
   * whoever asks, once it is old enough not to be something still under way.
   */
  private async reserve(row: IdentifierReservation): Promise<boolean> {
    try {
      await this.container('identifiers').items.create(row);
      return true;
    } catch (error) {
      if (!isConflict(error)) throw error;
    }
    const item = this.container('identifiers').item(row.id, row.id);
    const { resource: there } = await item.read<IdentifierReservation & { _etag?: string; _ts?: number }>()
      .catch((error: unknown) => { if (isNotFound(error)) return { resource: undefined }; throw error; });
    if (!there) return false; // Let go this instant: the next try gets it.
    // Its own, asked for twice: a first try whose answer was lost.
    if (there.userId === row.userId) return Boolean(there.isStore) === Boolean(row.isStore) && there.service === row.service;
    if (!there._etag || !there._ts || Date.now() - there._ts * 1000 < UNDER_WAY_MS) return false;
    const holder = await this.getUserById(there.userId);
    if (holder && [...identifiersOf(holder), ...namesHeld(holder).map(handleKey)].includes(row.id)) return false;
    try {
      await item.replace(row, { accessCondition: { type: 'IfMatch', condition: there._etag } });
      return true;
    } catch (error) {
      // Somebody else asked at the same moment.
      if (isNotFound(error) || (error as { code?: number }).code === 412) return false;
      throw error;
    }
  }

  /** Frees a reservation, when it is this account's. */
  private async letGo(id: string, userId: string): Promise<void> {
    const there = await this.readReservation(id);
    if (there?.userId === userId) await this.container('identifiers').item(id, id).delete().catch(ignoreMissing);
  }

  async listSellerCardsByIds(ids: readonly string[]): Promise<SellerCardSource[]> {
    if (ids.length === 0) return [];
    const { resources } = await this.container('users')
      .items.query<SellerCardSource>({
        query: 'SELECT c.id, c.displayName, c.createdAt, c.sellerProfile, c.sellerTrust, c.pro, c.verification FROM c WHERE ARRAY_CONTAINS(@ids, c.id)',
        parameters: [{ name: '@ids', value: [...ids] }],
      })
      .fetchAll();
    return resources;
  }

  async listUsersByIds(ids: readonly string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    const { resources } = await this.container('users')
      .items.query<User>({
        query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.id)',
        parameters: [{ name: '@ids', value: [...ids] }],
      })
      .fetchAll();
    return resources;
  }

  async listForwarders(): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({
        query: 'SELECT * FROM c WHERE IS_DEFINED(c.forwarderProfile) AND c.forwarderProfile.listedInDirectory = true',
      })
      .fetchAll();
    return resources;
  }

  async listTemplates(sellerId: string): Promise<PostTemplate[]> {
    const { resources } = await this.container('postTemplates')
      .items.query<PostTemplate>(
        {
          // Drafts share the container; a template is whatever is not one.
          query: 'SELECT * FROM c WHERE c.sellerId = @sellerId AND NOT IS_DEFINED(c.docType) ORDER BY c.name ASC',
          parameters: [{ name: '@sellerId', value: sellerId }],
        },
        { partitionKey: sellerId },
      )
      .fetchAll();
    return resources;
  }

  async getTemplate(sellerId: string, templateId: string): Promise<PostTemplate | null> {
    try {
      const { resource } = await this.container('postTemplates')
        .item(templateId, sellerId)
        .read<PostTemplate>();
      return resource && !(resource as { docType?: string }).docType ? resource : null;
    } catch {
      return null;
    }
  }

  /* Listing drafts live beside the Quick Fill templates - same shop, same
     partition, the same kind of thing (a form half filled in) - told apart by
     `docType`, so no new container has to exist before this can deploy. */
  async listListingDrafts(sellerId: string): Promise<ListingDraft[]> {
    const { resources } = await this.container('postTemplates')
      .items.query<ListingDraft>(
        {
          query: "SELECT * FROM c WHERE c.sellerId = @sellerId AND c.docType = 'listingDraft'",
          parameters: [{ name: '@sellerId', value: sellerId }],
        },
        { partitionKey: sellerId },
      )
      .fetchAll();
    // Sorted here: a shop keeps a few dozen at most, and no index is asked for.
    return resources.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getListingDraft(sellerId: string, draftId: string): Promise<ListingDraft | null> {
    try {
      const { resource } = await this.container('postTemplates').item(draftId, sellerId).read<ListingDraft>();
      return resource && resource.docType === 'listingDraft' ? resource : null;
    } catch {
      return null;
    }
  }

  async saveListingDraft(draft: ListingDraft): Promise<ListingDraft> {
    const { resource } = await this.container('postTemplates').items.upsert<ListingDraft>(draft);
    return resource ?? draft;
  }

  async listListingDraftsCreatedBefore(beforeIso: string, limit: number): Promise<ListingDraft[]> {
    // Across shops, once a day, and only the few past keeping: a cross-partition read is fine here.
    const { resources } = await this.container('postTemplates')
      .items.query<ListingDraft>({
        query: "SELECT TOP @limit * FROM c WHERE c.docType = 'listingDraft' AND c.createdAt < @before",
        parameters: [{ name: '@before', value: beforeIso }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async deleteListingDraft(sellerId: string, draftId: string): Promise<boolean> {
    try {
      await this.container('postTemplates').item(draftId, sellerId).delete();
      return true;
    } catch {
      return false;
    }
  }

  async saveTemplate(template: PostTemplate): Promise<PostTemplate> {
    const { resource } = await this.container('postTemplates').items.upsert<PostTemplate>(template);
    return resource ?? template;
  }

  async deleteTemplate(sellerId: string, templateId: string): Promise<boolean> {
    try {
      await this.container('postTemplates').item(templateId, sellerId).delete();
      return true;
    } catch {
      return false;
    }
  }

  async listRoutes(sellerId: string): Promise<TrackingRoute[]> {
    const { resources } = await this.container('routes')
      .items.query<TrackingRoute>(
        {
          // Drafts share the container; a template is whatever is not one.
          query: 'SELECT * FROM c WHERE c.sellerId = @sellerId AND NOT IS_DEFINED(c.docType) ORDER BY c.name ASC',
          parameters: [{ name: '@sellerId', value: sellerId }],
        },
        { partitionKey: sellerId },
      )
      .fetchAll();
    return resources;
  }

  async getRoute(sellerId: string, routeId: string): Promise<TrackingRoute | null> {
    try {
      const { resource } = await this.container('routes').item(routeId, sellerId).read<TrackingRoute>();
      return resource ?? null;
    } catch {
      return null;
    }
  }

  async saveRoute(route: TrackingRoute): Promise<TrackingRoute> {
    const { resource } = await this.container('routes').items.upsert<TrackingRoute>(route);
    return resource ?? route;
  }

  async deleteRoute(sellerId: string, routeId: string): Promise<boolean> {
    try {
      await this.container('routes').item(routeId, sellerId).delete();
      return true;
    } catch {
      return false;
    }
  }

  async listOrdersAwaitingLot(sellerId: string): Promise<Order[]> {
    // Single-partition: every waiting item is filed under the one sentinel, so
    // "what is there to put in this lot" is a cheap read however many shops
    // are using the app.
    const { resources } = await this.container('orders')
      .items.query<Order>(
        {
          query:
            'SELECT * FROM c WHERE c.lotId = @lotId AND c.sellerId = @sellerId'
            + ' AND c.status != "cancelled" ORDER BY c.createdAt ASC',
          parameters: [
            { name: '@lotId', value: AWAITING_LOT_ID },
            { name: '@sellerId', value: sellerId },
          ],
        },
        { partitionKey: AWAITING_LOT_ID },
      )
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources.filter(isPlaced);
  }

  async moveOrderToLot(order: Order, fromLotId: string): Promise<Order> {
    // `lotId` is the partition key, so this is not an update. Create in the new
    // partition first: if the delete then fails the item is in two lots,
    // which a manifest makes obvious - the other order would leave it in none,
    // which nothing would.
    const { _etag: etag, ...rest } = order as Order & { _etag?: string };
    const moved: Order = { ...rest, updatedAt: new Date().toISOString() };
    if (fromLotId === moved.lotId) {
      const { resource } = await this.container('orders').items.upsert<Order>(moved);
      return this.snapshots.remember('orders', (resource as Order | undefined) ?? moved);
    }
    /* The old copy is claimed first, checked against the version that was
       read: two moves of one item at once (two tabs, a double tap) used to
       both write a new copy, leaving the item in two lots. Now the second
       finds the old copy gone or changed and is refused. */
    try {
      await this.container('orders').item(moved.id, fromLotId)
        .delete(etag ? { accessCondition: { type: 'IfMatch', condition: etag } } : undefined);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code === 412 || code === 404) {
        throw new StaleWriteError('That item was moved somewhere else at the same moment. Reload and try again.');
      }
      throw error;
    }
    try {
      const { resource } = await this.container('orders').items.create<Order>(moved);
      return this.snapshots.remember('orders', (resource as Order | undefined) ?? moved);
    } catch (error) {
      // Put it back where it was rather than leave it in no lot at all.
      await this.container('orders').items.upsert<Order>({ ...rest, lotId: fromLotId }).catch(() => undefined);
      throw error;
    }
  }

  async listHandlers(): Promise<User[]> {
    // Listed ones only. An unlisted handler still works - a shop names them on
    // a lot by hand - they are simply not on offer to strangers.
    const { resources } = await this.container('users')
      .items.query<User>({
        query: 'SELECT * FROM c WHERE IS_DEFINED(c.handlerProfile) AND c.handlerProfile.listedInDirectory = true',
      })
      .fetchAll();
    return resources.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  /**
   * Saves the row and whichever of its parts changed, each checked against
   * the version it was read at.
   *
   * A user read by id knows every part's version. One from a list query does
   * not, so only the parts it actually carries are saved, against what is
   * stored now. Parts go first: if the row then fails, the parts already hold
   * the data, and a row's old inline copy is never read once its part exists.
   */
  async updateUser(user: User): Promise<User> {
    const joined = user as JoinedUser & Record<string, unknown>;
    const versions: Partial<Record<UserPartName, PartVersion>> = { ...joined._parts };
    for (const part of USER_PART_NAMES) {
      let version = versions[part];
      if (!version) {
        if (!mentions(joined, part)) continue;
        const stored = await this.container('userParts').item(partId(user.id, part), user.id).read<UserPartDoc>()
          .then(({ resource }) => resource, (error: unknown) => {
            if (isNotFound(error)) return undefined;
            throw error;
          });
        version = { etag: stored?._etag ?? null, was: JSON.stringify(stored ? fieldsOf(stored, part) : {}) };
        // Fields this copy does not carry are taken as they are stored.
        if (stored) for (const [key, value] of Object.entries(fieldsOf(stored, part))) if (!(key in joined)) joined[key] = value;
      }
      const fields = fieldsOf(joined, part);
      const now = JSON.stringify(fields);
      if (now === version.was && (version.etag || now === '{}')) {
        versions[part] = version;
        continue;
      }
      const saved = await this.writePart(user.id, part, fields, version);
      Object.assign(joined, fieldsOf(saved, part));
      versions[part] = { etag: saved._etag ?? null, was: JSON.stringify(fieldsOf(saved, part)) };
    }

    const row = await this.writeChecked('users', user.id, withSearchKey(rowOf(joined) as User & { _etag?: string }));
    // The caller keeps using its object: give it the stored row, its parts and their new versions.
    for (const key of Object.keys(rowOf(joined))) if (!(key in row)) delete joined[key];
    Object.assign(joined, row);
    if (joined._parts || Object.keys(versions).length > 0) joined._parts = versions;
    return joined;
  }

  async getByHandle(username: string): Promise<{ user: User; isStore: boolean; service?: StoreKind } | null> {
    const reservation = await this.readReservation(handleKey(username));
    if (!reservation) return null;
    const user = await this.getUserById(reservation.userId);
    return user ? { user, isStore: Boolean(reservation.isStore), ...(reservation.service ? { service: reservation.service } : {}) } : null;
  }

  async reserveHandle(username: string, userId: string, isStore: boolean, service?: StoreKind): Promise<boolean> {
    const key = handleKey(username);
    const existing = await this.readReservation(key);
    // Re-claiming your own is not a clash; somebody else's is.
    if (existing?.userId === userId) return Boolean(existing.isStore) === isStore && existing.service === service;
    // Two claims racing: whoever lost simply did not get it.
    return this.reserve({ id: key, userId, isStore, ...(service ? { service } : {}) });
  }

  async releaseHandle(username: string): Promise<void> {
    const key = handleKey(username);
    await this.container('identifiers').item(key, key).delete().catch(() => {});
  }

  async changePhone(user: User, phone: string): Promise<boolean> {
    return this.moveIdentifier(user, user.phone, phone, () => { user.phone = phone; });
  }

  async dropPhone(user: User): Promise<void> {
    const previous = user.phone ? normaliseIdentifier(user.phone) : null;
    user.phone = null;
    await this.updateUser(user);
    if (previous) await this.container('identifiers').item(previous, previous).delete().catch(() => {});
  }

  async changeEmail(user: User, email: string): Promise<boolean> {
    return this.moveIdentifier(user, user.email, email, () => { user.email = email; });
  }

  async linkGoogle(user: User, sub: string): Promise<boolean> {
    return this.moveIdentifier(user, user.googleSub ? googleIdentifier(user.googleSub) : null, googleIdentifier(sub), () => { user.googleSub = sub; });
  }

  /**
   * Moves one of the account's sign-in identifiers. Reserves the new one
   * first, so one somebody else holds is refused (false) with nothing changed;
   * the old one is released after.
   */
  private async moveIdentifier(user: User, from: string | null, to: string, apply: () => void): Promise<boolean> {
    const next = normaliseIdentifier(to);
    const previous = from ? normaliseIdentifier(from) : null;
    if (next !== previous && !await this.reserve({ id: next, userId: user.id })) return false;
    apply();
    await this.updateUser(user);
    if (previous && previous !== next) {
      await this.container('identifiers').item(previous, previous).delete().catch(() => {});
    }
    return true;
  }

  async listMessages(threadId: string, limit = 200, before?: string): Promise<Message[]> {
    const { resources } = await this.container('messages')
      .items.query<Message>(
        {
          // No `before` reads from the newest: every ISO time sorts below '~'.
          query: 'SELECT * FROM c WHERE c.createdAt <= @before ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
          parameters: [{ name: '@before', value: before ?? '~' }, { name: '@limit', value: limit }],
        },
        { partitionKey: threadId },
      )
      .fetchAll();
    // Read oldest first: a conversation is read downwards.
    return resources.reverse();
  }

  async listMessagesForHandles(handles: readonly string[], limit = 300, before = '~'): Promise<Message[]> {
    if (handles.length === 0) return [];
    const lowered = handles.map((handle) => handle.toLowerCase());
    const { resources } = await this.container('messages')
      .items.query<Message>({
        query:
          // `from` and `to` are reserved words in Cosmos SQL, so they can only
          // be reached through the bracket form: `c.from` is a syntax error and
          // the whole query comes back 400.
          'SELECT * FROM c WHERE (ARRAY_CONTAINS(@handles, c["from"].handle) OR ARRAY_CONTAINS(@handles, c["to"].handle)) AND c.createdAt <= @before' +
            ' ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
        parameters: [
          { name: '@handles', value: lowered },
          { name: '@before', value: before },
          { name: '@limit', value: limit },
        ],
      })
      .fetchAll();
    return resources;
  }

  async sendMessage(message: Message): Promise<Message> {
    const { resource } = await this.container('messages').items.create(message);
    return resource ?? message;
  }

  async deleteMessage(threadId: string, id: string): Promise<void> {
    await this.container('messages').item(id, threadId).delete().catch(ignoreMissing);
  }

  async getMessage(threadId: string, id: string): Promise<Message | null> {
    try {
      const { resource } = await this.container('messages').item(id, threadId).read<Message>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async mutateMessage(threadId: string, id: string, change: (doc: Message) => Message | null): Promise<Message | null> {
    return this.mutateIn('messages', threadId, id, change);
  }

  /**
   * Reviews are partitioned by who they are about, which is how they are read:
   * a profile asks for everything written about one person.
   */
  async listReviewsAbout(subjectId: string): Promise<Review[]> {
    const { resources } = await this.container('reviews')
      .items.query<Review>(
        { query: 'SELECT * FROM c ORDER BY c.createdAt DESC' },
        { partitionKey: subjectId },
      )
      .fetchAll();
    return resources;
  }

  /**
   * The pair of reviews on one order.
   *
   * Cross-partition, because the two sit under different subjects by
   * definition - and it is bounded at two rows, which is the size that makes
   * the scan acceptable.
   */
  async listReviewsForOrder(orderId: string): Promise<Review[]> {
    const { resources } = await this.container('reviews')
      .items.query<Review>({
        query: 'SELECT * FROM c WHERE c.orderId = @orderId',
        parameters: [{ name: '@orderId', value: orderId }],
      })
      .fetchAll();
    return resources;
  }

  // Cross-partition, but bounded by what one person wrote, and read only after they leave a low rating.
  async listReviewsByAuthor(authorId: string): Promise<Review[]> {
    const { resources } = await this.container('reviews')
      .items.query<Review>({
        query: 'SELECT * FROM c WHERE c.authorId = @authorId',
        parameters: [{ name: '@authorId', value: authorId }],
      })
      .fetchAll();
    return resources;
  }

  async listStoreReviewsByAuthor(authorId: string): Promise<StoreReview[]> {
    const { resources } = await this.container('storeReviews')
      .items.query<StoreReview>({
        query: 'SELECT * FROM c WHERE c.authorId = @authorId',
        parameters: [{ name: '@authorId', value: authorId }],
      })
      .fetchAll();
    return resources;
  }

  async createReview(review: Review): Promise<Review | null> {
    return this.createOnce('reviews', review);
  }

  async updateReview(review: Review): Promise<Review> {
    const { resource } = await this.container('reviews').items.upsert<Review>(review);
    return resource ?? review;
  }

  async createDispute(dispute: Dispute): Promise<Dispute | null> {
    return this.createOnce('disputes', dispute);
  }

  async deleteDispute(orderId: string, id: string): Promise<void> {
    await this.container('disputes').item(id, orderId).delete().catch(ignoreMissing);
  }

  async getDispute(orderId: string, id: string): Promise<Dispute | null> {
    try {
      const { resource } = await this.container('disputes').item(id, orderId).read<Dispute>();
      return resource ?? null;
    } catch (error) {
      if ((error as { code?: number }).code === 404) return null;
      throw error;
    }
  }

  async updateDispute(dispute: Dispute): Promise<Dispute> {
    const { resource } = await this.container('disputes').items.upsert<Dispute>(dispute);
    return resource ?? dispute;
  }

  async saveDisputeIfVersion(dispute: Dispute, expectedVersion: number): Promise<Dispute | null> {
    // The version is the rule the routes reason about; the etag makes the
    // check and the write one step, so nothing lands between them.
    const item = this.container('disputes').item(dispute.id, dispute.orderId);
    const { resource: current, etag } = await item.read<Dispute>().catch((error: unknown) => {
      if (isNotFound(error)) return { resource: undefined, etag: undefined };
      throw error;
    });
    if (!current || (current.version ?? 0) !== expectedVersion) return null;
    try {
      const { resource } = await item.replace<Dispute>(dispute, { accessCondition: { type: 'IfMatch', condition: etag ?? '' } });
      return resource ?? dispute;
    } catch (error) {
      if ((error as { code?: number }).code === 412) return null;
      throw error;
    }
  }

  /**
   * By id alone. Cross-partition, because a link into a dispute carries only
   * its id and the order it belongs to is what the row itself says.
   */
  async getDisputeById(id: string): Promise<Dispute | null> {
    const { resources } = await this.container('disputes')
      .items.query<Dispute>({
        query: 'SELECT * FROM c WHERE c.id = @id OFFSET 0 LIMIT 1',
        parameters: [{ name: '@id', value: id }],
      })
      .fetchAll();
    return resources[0] ?? null;
  }

  async listDisputes(status?: string): Promise<Dispute[]> {
    const { resources } = await this.container('disputes')
      .items.query<Dispute>(
        status
          ? {
              query: 'SELECT * FROM c WHERE c.status = @status ORDER BY c.updatedAt DESC',
              parameters: [{ name: '@status', value: status }],
            }
          : { query: 'SELECT * FROM c ORDER BY c.updatedAt DESC' },
      )
      .fetchAll();
    return resources;
  }

  async listDisputesForOrder(orderId: string): Promise<Dispute[]> {
    const { resources } = await this.container('disputes')
      .items.query<Dispute>(
        { query: 'SELECT * FROM c WHERE c.orderId = @orderId', parameters: [{ name: '@orderId', value: orderId }] },
        { partitionKey: orderId },
      )
      .fetchAll();
    return resources;
  }

  /** Cross-partition, bounded by how many disputes one person is ever in. */
  async listDisputesForParty(userId: string): Promise<Dispute[]> {
    const { resources } = await this.container('disputes')
      .items.query<Dispute>({
        query: 'SELECT * FROM c WHERE c.raisedBy = @id OR c.againstUserId = @id ORDER BY c.updatedAt DESC',
        parameters: [{ name: '@id', value: userId }],
      })
      .fetchAll();
    return resources;
  }

  async listDisputesForManager(managerId: string): Promise<Dispute[]> {
    const { resources } = await this.container('disputes')
      .items.query<Dispute>({
        query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(c.managerIds, @id) ORDER BY c.updatedAt DESC',
        parameters: [{ name: '@id', value: managerId }],
      })
      .fetchAll();
    return resources;
  }

  /* ── Operating the marketplace ───────────────────────────────────────── */

  async listAllUsers(): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({ query: 'SELECT * FROM c ORDER BY c.createdAt DESC' })
      .fetchAll();
    return resources;
  }

  async listSignupTimes(since: string): Promise<string[]> {
    const { resources } = await this.container('users')
      .items.query<string>({
        query: 'SELECT VALUE c.createdAt FROM c WHERE c.createdAt >= @since',
        parameters: [{ name: '@since', value: since }],
      })
      .fetchAll();
    return resources;
  }

  async pageUsers(options: { search?: string; limit: number; cursor?: string | null }) {
    const search = (options.search ?? '').trim().toLowerCase();
    const users = this.container('users');
    const paging = { maxItemCount: options.limit, continuationToken: options.cursor ?? undefined };
    const page = search
      ? users.items.query<User>({
        query: 'SELECT * FROM c WHERE CONTAINS(LOWER(c.displayName), @q) OR CONTAINS(LOWER(c.fullName), @q) OR CONTAINS(LOWER(c.email), @q)'
          + ' OR CONTAINS(c.phone, @q) OR CONTAINS(LOWER(c.username), @q)'
          + ' OR CONTAINS(LOWER(c.sellerProfile.storefrontName), @q) ORDER BY c.createdAt DESC',
        parameters: [{ name: '@q', value: search }],
      }, paging)
      : users.items.query<User>({ query: 'SELECT * FROM c ORDER BY c.createdAt DESC' }, paging);
    // The total is everyone, so the list can say "12 of 340"; a count reads the index, not the documents.
    const [found, counted] = await Promise.all([
      page.fetchNext(),
      users.items.query<number>({ query: 'SELECT VALUE COUNT(1) FROM c' }).fetchAll(),
    ]);
    return { users: found.resources, next: found.continuationToken ?? null, total: counted.resources[0] ?? 0 };
  }

  async listReviewRequests(): Promise<User[]> {
    // Few at a time, so sorted here rather than asking the index for a nested path.
    const { resources } = await this.container('users')
      .items.query<User>({ query: 'SELECT * FROM c WHERE IS_DEFINED(c.reviewRequest) AND NOT IS_NULL(c.reviewRequest)' })
      .fetchAll();
    return resources.sort((a, b) => (a.reviewRequest?.at ?? '').localeCompare(b.reviewRequest?.at ?? ''));
  }

  async listBusinessRequests(): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({ query: "SELECT * FROM c WHERE c.verification.businessRegistration = 'pending'" })
      .fetchAll();
    return resources.sort((a, b) => (a.verification.business?.askedAt ?? '').localeCompare(b.verification.business?.askedAt ?? ''));
  }

  async findStoreBySlug(kind: StoreKind, slug: string): Promise<User | null> {
    // An indexed equality, not a scan: one document read, whatever the user count.
    // One fixed statement per kind: the field name is never built from input.
    const users = this.container('users').items;
    const { resources } = kind === 'forwarder'
      ? await users.query<User>({
        query: 'SELECT TOP 1 * FROM c WHERE c.forwarderProfile.directorySlug = @slug',
        parameters: [{ name: '@slug', value: slug }],
      }).fetchAll()
      : await users.query<User>({
        query: 'SELECT TOP 1 * FROM c WHERE c.artistProfile.directorySlug = @slug',
        parameters: [{ name: '@slug', value: slug }],
      }).fetchAll();
    return resources[0] ?? null;
  }

  async listServiceStoreOwners(kind?: StoreKind): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({ query: kind ? STORE_OWNERS[kind] : STORE_OWNERS_ANY })
      .fetchAll();
    return resources;
  }

  async listBoardMembers(boardId: string, limit: number): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({
        query: 'SELECT TOP @limit * FROM c WHERE ARRAY_CONTAINS(c.boards, @board)'
          + ' AND (NOT IS_DEFINED(c.suspended) OR c.suspended != true)',
        parameters: [{ name: '@limit', value: limit }, { name: '@board', value: boardId }],
      })
      .fetchAll();
    return resources;
  }

  async boardCounts(): Promise<{ board: string; members: number }[]> {
    const { resources } = await this.container('users')
      .items.query<{ board: string; members: number }>({
        query: 'SELECT b AS board, COUNT(1) AS members FROM c JOIN b IN c.boards'
          + ' WHERE (NOT IS_DEFINED(c.suspended) OR c.suspended != true) GROUP BY b',
      })
      .fetchAll();
    return resources;
  }

  async searchUsers(needle: string, limit: number): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({
        // The folded words are stored with the account when it is saved
        // (searchFold), so a row is matched without lowercasing five fields of
        // every account; one saved before that is matched the old way, until
        // the clock writes it (see foldOldSearchKeys).
        query: 'SELECT TOP @limit * FROM c WHERE (IS_DEFINED(c.searchFold) ? CONTAINS(c.searchFold, @q)'
          + ' : (CONTAINS(LOWER(c.displayName), @typed) OR CONTAINS(c.username, @typed)'
          + ' OR CONTAINS(LOWER(c.sellerProfile.storefrontName), @typed) OR CONTAINS(c.sellerProfile.username, @typed)'
          + ' OR CONTAINS(LOWER(c.sellerProfile.bio), @typed)))',
        parameters: [{ name: '@q', value: foldText(needle) }, { name: '@typed', value: needle.toLowerCase() }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources;
  }

  async foldOldSearchKeys(limit: number): Promise<number> {
    // Written against the copy read, so a save landing in between - which
    // writes the key itself - is left as it is.
    const fold = async <T extends { id: string; _etag?: string }>(
      name: 'listings' | 'users', partition: (row: T) => string, keyed: (row: T) => T,
    ) => {
      const items = this.container(name);
      const { resources } = await items.items.query<T>({
        query: 'SELECT TOP @limit * FROM c WHERE NOT IS_DEFINED(c.searchFold)',
        parameters: [{ name: '@limit', value: limit }],
      }).fetchAll();
      const done = await mapLimit(resources, 8, async (row) => {
        try {
          await items.item(row.id, partition(row))
            .replace(keyed(row), { accessCondition: { type: 'IfMatch', condition: row._etag ?? '' } });
          return 1;
        } catch (error) {
          if (isNotFound(error) || (error as { code?: number }).code === 412) return 0;
          throw error;
        }
      });
      return done.reduce<number>((sum, one) => sum + one, 0);
    };
    return await fold<Listing & { _etag?: string }>('listings', (row) => row.sellerId, withListingSearchKey)
      + await fold<User & { _etag?: string }>('users', (row) => row.id, withSearchKey);
  }

  async blobReferences(): Promise<Set<string>> {
    const found = new Set<string>();
    for (const definition of CONTAINER_LIST) {
      const pages = this.container(definition.name as keyof typeof CONTAINERS)
        .items.query({ query: 'SELECT * FROM c' })
        .getAsyncIterator();
      for await (const page of pages) {
        for (const name of photoNamesIn(JSON.stringify(page.resources ?? []))) found.add(name);
      }
    }
    return found;
  }

  async listManagers(): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({
        query: 'SELECT * FROM c WHERE IS_DEFINED(c.managerRights) AND c.managerRights != null',
      })
      .fetchAll();
    return resources.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  async listOpenWants(options: { category?: string; limit?: number } = {}): Promise<Want[]> {
    // Cross-partition, bounded, and filtered on the server rather than after:
    // a seller scanning for demand reads the recent end of the board, and an
    // expired hunt is one nobody is still hunting.
    //
    // One fixed query with the category always supplied rather than a WHERE
    // clause built by concatenation. An assembled query cannot be read by the
    // check that verifies every named parameter is actually passed, and losing
    // that check is a worse trade than one redundant comparison: an empty
    // category means "any", which the first half of the OR says outright.
    const { resources } = await this.container('wants')
      .items.query<Want>({
        query:
          "SELECT * FROM c WHERE c.status = 'open' AND c.expiresAt > @now" +
          ' AND (@category = "" OR c.category = @category)' +
          ' ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
        parameters: [
          { name: '@now', value: new Date().toISOString() },
          { name: '@category', value: options.category ?? '' },
          { name: '@limit', value: options.limit ?? 50 },
        ],
      })
      .fetchAll();
    return resources;
  }

  async listWantsBy(buyerId: string): Promise<Want[]> {
    const { resources } = await this.container('wants')
      .items.query<Want>(
        { query: 'SELECT * FROM c ORDER BY c.createdAt DESC' },
        { partitionKey: buyerId },
      )
      .fetchAll();
    return resources;
  }

  async getWant(id: string, buyerId: string): Promise<Want | null> {
    // Partitioned by the person who posted it, so reading one needs both -
    // and the board hands the caller the pair.
    try {
      const { resource } = await this.container('wants').item(id, buyerId).read<Want>();
      return resource ?? null;
    } catch {
      return null;
    }
  }

  async createWant(want: Want): Promise<Want | null> {
    return this.createOnce('wants', want);
  }

  async saveWant(want: Want): Promise<Want> {
    const { resource } = await this.container('wants').items.upsert<Want>(want);
    return resource!;
  }

  async mutateWant(id: string, buyerId: string, change: (doc: Want) => Want | null): Promise<Want | null> {
    return this.mutateIn('wants', buyerId, id, change);
  }

  async listWantOffers(wantId: string): Promise<WantOffer[]> {
    const { resources } = await this.container('wantOffers')
      .items.query<WantOffer>(
        { query: 'SELECT * FROM c ORDER BY c.createdAt DESC' },
        { partitionKey: wantId },
      )
      .fetchAll();
    return resources;
  }

  async saveWantOffer(offer: WantOffer): Promise<WantOffer> {
    const { resource } = await this.container('wantOffers').items.upsert<WantOffer>(offer);
    return resource!;
  }

  async createWantOffer(offer: WantOffer): Promise<WantOffer | null> {
    return this.createOnce('wantOffers', offer);
  }

  async listWantSeekers(wantId: string): Promise<WantSeeker[]> {
    const { resources } = await this.container('wantSeekers')
      .items.query<WantSeeker>({ query: 'SELECT * FROM c' }, { partitionKey: wantId })
      .fetchAll();
    return resources;
  }

  async createWantSeeker(seeker: WantSeeker): Promise<WantSeeker | null> {
    return this.createOnce('wantSeekers', seeker);
  }

  async listWantIdsSeekingBy(userId: string): Promise<string[]> {
    // Cross-partition, and small: it is bounded by how many hunts one person
    // has joined, not by how many exist.
    const { resources } = await this.container('wantSeekers')
      .items.query<string>({
        query: 'SELECT VALUE c.wantId FROM c WHERE c.userId = @userId',
        parameters: [{ name: '@userId', value: userId }],
      })
      .fetchAll();
    return resources;
  }

  async deleteWantSeeker(id: string, wantId: string): Promise<boolean> {
    try {
      await this.container('wantSeekers').item(id, wantId).delete();
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  async listWantsEndedBefore(beforeIso: string, limit: number): Promise<Want[]> {
    // Cross-partition and bounded: the clock takes a handful each run.
    const { resources } = await this.container('wants')
      .items.query<Want>({
        query: 'SELECT * FROM c WHERE c.expiresAt <= @before ORDER BY c.expiresAt ASC OFFSET 0 LIMIT @limit',
        parameters: [{ name: '@before', value: beforeIso }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources;
  }

  async deleteWant(id: string, buyerId: string): Promise<void> {
    try {
      await this.container('wants').item(id, buyerId).delete();
    } catch (err) {
      if ((err as { code?: number }).code !== 404) throw err;
    }
  }

  async deleteWantOffer(id: string, wantId: string): Promise<void> {
    try {
      await this.container('wantOffers').item(id, wantId).delete();
    } catch (err) {
      if ((err as { code?: number }).code !== 404) throw err;
    }
  }

  async listOpenGames(nowIso: string, limit: number): Promise<Post[]> {
    // Every channel's, so cross-partition; IS_STRING is false for absent and null alike.
    const { resources } = await this.container('posts').items.query<Post>({
      query: 'SELECT * FROM c WHERE'
        + ' (IS_OBJECT(c.contest) AND NOT IS_STRING(c.contest.settledAt))'
        + ' OR (IS_OBJECT(c.guess) AND NOT IS_STRING(c.guess.revealedAt))'
        // Revealed or closed, and still waiting on the shop's own pick.
        + " OR (c.guess.prize.judge = 'store' AND NOT IS_STRING(c.guess.paidAt))"
        + " OR (c.debate.prize.judge = 'store' AND NOT IS_OBJECT(c.debate.best))"
        + ' OR (IS_OBJECT(c.referral) AND NOT IS_STRING(c.referral.settledAt))'
        + ' OR (IS_STRING(c.poll.closesAt) AND (c.poll.closesAt >= @now'
        + ' OR (IS_OBJECT(c.debate) AND NOT IS_STRING(c.resultsSentAt))'
        + ' OR (IS_OBJECT(c.poll.reward) AND NOT IS_STRING(c.poll.reward.paidAt))))'
        // Settled, and not everybody has been paid yet.
        + ' OR IS_OBJECT(c.payoutsDue)'
        + ' OFFSET 0 LIMIT @limit',
      parameters: [{ name: '@now', value: nowIso }, { name: '@limit', value: limit }],
    }).fetchAll();
    return resources;
  }

  async listGamePostsSince(sinceIso: string, limit: number): Promise<Post[]> {
    // Every channel's, so cross-partition. A game decided this season may have been posted before it.
    const { resources } = await this.container('posts').items.query<Post>({
      query: 'SELECT * FROM c WHERE (IS_OBJECT(c.contest) OR IS_OBJECT(c.debate) OR IS_OBJECT(c.guess))'
        + ' AND (c.createdAt >= @since OR c.contest.settledAt >= @since'
        + ' OR c.guess.revealedAt >= @since OR c.resultsSentAt >= @since)'
        + ' ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
      parameters: [{ name: '@since', value: sinceIso }, { name: '@limit', value: limit }],
    }).fetchAll();
    return resources;
  }

  async listPreOrdersDue(nowIso: string, limit: number): Promise<Listing[]> {
    // Every seller's, so cross-partition; IS_STRING is false for absent and null alike.
    const { resources } = await this.container('listings').items.query<Listing>({
      query: 'SELECT * FROM c WHERE IS_DEFINED(c.preOrder) AND NOT IS_NULL(c.preOrder)'
        + ' AND NOT IS_STRING(c.preOrder.closedAt) AND ('
        + '(c.preOrder.cutoffAt <= @now AND NOT IS_STRING(c.preOrder.filledAt)'
        + ' AND NOT IS_STRING(c.preOrder.proceededShortAt) AND NOT IS_STRING(c.preOrder.decisionDueAt))'
        + ' OR (IS_STRING(c.preOrder.closing.until) AND c.preOrder.closing.until <= @now)'
        + ' OR (IS_STRING(c.preOrder.decisionDueAt) AND c.preOrder.decisionDueAt <= @now)'
        + ' OR (IS_STRING(c.preOrder.offerCheckAt) AND c.preOrder.offerCheckAt <= @now))'
        + ' OFFSET 0 LIMIT @limit',
      parameters: [{ name: '@now', value: nowIso }, { name: '@limit', value: limit }],
    }).fetchAll();
    return resources;
  }

  async listListingsWithLapsedHolds(nowIso: string, limit: number): Promise<Listing[]> {
    // Every seller's, so cross-partition. Few listings ever carry a hold, and a told one is pruned.
    const { resources } = await this.container('listings').items.query<Listing>({
      query: 'SELECT * FROM c WHERE IS_ARRAY(c.stockHolds) AND EXISTS('
        + 'SELECT VALUE h FROM h IN c.stockHolds WHERE h.until <= @now AND NOT IS_STRING(h.toldAt))'
        + ' OFFSET 0 LIMIT @limit',
      parameters: [{ name: '@now', value: nowIso }, { name: '@limit', value: limit }],
    }).fetchAll();
    return resources;
  }

  async listServiceWork<T extends ServiceWorkDoc>(storeId: string, type: T['type'], limit?: number, upTo?: string): Promise<T[]> {
    const { resources } = await this.container('serviceWork')
      .items.query<T>(limit === undefined ? {
        query: 'SELECT * FROM c WHERE c.type = @type ORDER BY c.createdAt DESC',
        parameters: [{ name: '@type', value: type }],
      } : {
        // Every ISO time sorts below '~', so without a place to start from it is the newest.
        query: 'SELECT TOP @limit * FROM c WHERE c.type = @type AND c.createdAt <= @upTo ORDER BY c.createdAt DESC',
        parameters: [{ name: '@type', value: type }, { name: '@limit', value: limit }, { name: '@upTo', value: upTo ?? '~' }],
      }, { partitionKey: storeId })
      .fetchAll();
    return resources;
  }

  async getServiceWork<T extends ServiceWorkDoc>(storeId: string, id: string): Promise<T | null> {
    try {
      const { resource } = await this.container('serviceWork').item(id, storeId).read<T>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async saveServiceWork<T extends ServiceWorkDoc>(doc: T): Promise<T> {
    // Read earlier, so written only if nobody else wrote it since: two people
    // answering one parcel must not both be told it worked. A document with no
    // etag was made here and is written as it is.
    const etag = (doc as T & { _etag?: string })._etag;
    if (!etag) {
      const { resource } = await this.container('serviceWork').items.upsert<T>(doc);
      return resource ? adopt(doc, resource as T) : doc;
    }
    try {
      const { resource } = await this.container('serviceWork').item(doc.id, doc.storeId)
        .replace<T>(doc, { accessCondition: { type: 'IfMatch', condition: etag } });
      return resource ? adopt(doc, resource as T) : doc;
    } catch (error) {
      if ((error as { code?: number }).code === 412 || isNotFound(error)) throw new StaleWriteError();
      throw error;
    }
  }

  async deleteServiceWork(storeId: string, id: string): Promise<void> {
    try {
      await this.container('serviceWork').item(id, storeId).delete();
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  async listServiceRequestsBy(customerId: string): Promise<ServiceRequest[]> {
    // Cross-partition, and bounded by how much one person has asked for.
    const { resources } = await this.container('serviceWork')
      .items.query<ServiceRequest>({
        query: "SELECT * FROM c WHERE c.customerId = @id AND c.type = 'request' ORDER BY c.createdAt DESC",
        parameters: [{ name: '@id', value: customerId }],
      })
      .fetchAll();
    return resources;
  }

  async listServiceRequestsAssignedTo(userId: string): Promise<ServiceRequest[]> {
    // Cross-partition, bounded by what one person is given.
    const container = this.container('serviceWork');
    const [open, finished] = await Promise.all([
      container.items.query<ServiceRequest>({
        query: "SELECT * FROM c WHERE c.type = 'request' AND c.assigneeId = @id AND NOT ARRAY_CONTAINS(['delivered', 'declined', 'cancelled'], c.status) ORDER BY c.updatedAt DESC",
        parameters: [{ name: '@id', value: userId }],
      }).fetchAll(),
      container.items.query<ServiceRequest>({
        query: "SELECT TOP 100 * FROM c WHERE c.type = 'request' AND c.assigneeId = @id AND ARRAY_CONTAINS(['delivered', 'declined', 'cancelled'], c.status) ORDER BY c.updatedAt DESC",
        parameters: [{ name: '@id', value: userId }],
      }).fetchAll(),
    ]);
    return [...open.resources, ...finished.resources].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listServiceQuotesFor(customerId: string): Promise<CustomQuote[]> {
    // Cross-partition, bounded by what one person asks for: each expires within three months.
    const { resources } = await this.container('serviceWork')
      .items.query<CustomQuote>({
        query: "SELECT * FROM c WHERE c.type = 'quote' AND c.customerId = @id ORDER BY c.createdAt DESC",
        parameters: [{ name: '@id', value: customerId }],
      })
      .fetchAll();
    return resources;
  }

  async listExpiredServiceQuotes(nowIso: string, limit: number): Promise<CustomQuote[]> {
    const { resources } = await this.container('serviceWork')
      .items.query<CustomQuote>({
        query: "SELECT TOP @limit * FROM c WHERE c.type = 'quote' AND c.expiresAt <= @now",
        parameters: [{ name: '@now', value: nowIso }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources;
  }

  async listShippedServiceRequests(beforeIso: string, limit: number, fromIso = ''): Promise<ServiceRequest[]> {
    // Cross-partition, but only what is out for delivery and past its window.
    const { resources } = await this.container('serviceWork')
      .items.query<ServiceRequest>({
        query: "SELECT TOP @limit * FROM c WHERE c.type = 'request' AND c.status = 'shipped' AND c.tracking.at <= @before AND c.tracking.at >= @from ORDER BY c.tracking.at",
        parameters: [{ name: '@from', value: fromIso }, { name: '@before', value: beforeIso }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources;
  }

  async listRequestsOwingRefund(ownerId?: string): Promise<ServiceRequest[]> {
    // Cross-partition for the clock, but only orders cancelled with money still owed.
    const { resources } = await this.container('serviceWork')
      .items.query<ServiceRequest>({
        query: "SELECT * FROM c WHERE c.type = 'request' AND c.status = 'cancelled' AND c.refund.amountMinor > 0 AND IS_NULL(c.refund.sentAt)"
          + ' AND NOT IS_STRING(c.refund.givenUpAt)'
          + " AND (@owner = '' OR c.ownerId = @owner)",
        parameters: [{ name: '@owner', value: ownerId ?? '' }],
      })
      .fetchAll();
    return resources;
  }

  async listCommissionsOwingRefund(artistId?: string): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE c.artistJob.refund.amountMinor > 0 AND IS_NULL(c.artistJob.refund.sentAt)'
          + ' AND NOT IS_STRING(c.artistJob.refund.givenUpAt)'
          + " AND (@artist = '' OR c.artistJob.artistId = @artist)",
        parameters: [{ name: '@artist', value: artistId ?? '' }],
      })
      .fetchAll();
    return resources;
  }

  async listStudioWorkInHand(): Promise<ServiceRequest[]> {
    const { resources } = await this.container('serviceWork')
      .items.query<ServiceRequest>({
        query: "SELECT * FROM c WHERE c.type = 'request' AND c.kind = 'artist' AND c.status IN ('paid', 'received', 'in_progress') AND c.turnaroundDays > 0",
      })
      .fetchAll();
    return resources;
  }

  async listLapsedPieceHolds(nowIso: string, madeBeforeIso: string, limit: number): Promise<ServiceRequest[]> {
    // Cross-partition, but only artworks reserved and not paid for in time.
    const { resources } = await this.container('serviceWork')
      .items.query<ServiceRequest>({
        query: "SELECT TOP @limit * FROM c WHERE c.type = 'request' AND c.work = 'piece' AND c.status = 'accepted' AND IS_NULL(c.payment)"
          + " AND (c.holdUntil <= @now OR (NOT IS_DEFINED(c.holdUntil) AND c.createdAt <= @before)) ORDER BY c.createdAt",
        parameters: [{ name: '@now', value: nowIso }, { name: '@before', value: madeBeforeIso }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources;
  }

  async listServiceStoresFollowedBy(userId: string): Promise<string[]> {
    // Cross-partition, but one small value per store followed.
    const { resources } = await this.container('serviceWork')
      .items.query<string>({
        query: "SELECT VALUE c.storeId FROM c WHERE c.type = 'follow' AND c.userId = @id",
        parameters: [{ name: '@id', value: userId }],
      })
      .fetchAll();
    return resources;
  }

  async countServiceFollowers(storeId: string): Promise<number> {
    const { resources } = await this.container('serviceWork')
      .items.query<number>({ query: "SELECT VALUE COUNT(1) FROM c WHERE c.type = 'follow'" }, { partitionKey: storeId })
      .fetchAll();
    return resources[0] ?? 0;
  }

  async listWaitlist(listingId: string): Promise<WaitlistEntry[]> {
    const { resources } = await this.container('waitlist')
      .items.query<WaitlistEntry>({ query: 'SELECT * FROM c ORDER BY c.createdAt ASC' }, { partitionKey: listingId })
      .fetchAll();
    return resources;
  }

  async saveWaitlistEntry(entry: WaitlistEntry): Promise<WaitlistEntry> {
    const { resource } = await this.container('waitlist').items.upsert<WaitlistEntry>(entry);
    return resource!;
  }

  async mutateWaitlistEntry(id: string, listingId: string, change: (entry: WaitlistEntry) => WaitlistEntry | null): Promise<WaitlistEntry | null> {
    return this.mutateIn('waitlist', listingId, id, change);
  }

  async deleteWaitlistEntry(id: string, listingId: string): Promise<void> {
    try {
      await this.container('waitlist').item(id, listingId).delete();
    } catch (error) {
      // Leaving is idempotent: a second tap must not answer 500.
      if (!isNotFound(error)) throw error;
    }
  }

  async listWaitlistListingIds(userId: string): Promise<string[]> {
    // Cross-partition, and small: bounded by how many waitlists one person is on.
    const { resources } = await this.container('waitlist')
      .items.query<string>({
        query: 'SELECT VALUE c.listingId FROM c WHERE c.userId = @userId',
        parameters: [{ name: '@userId', value: userId }],
      })
      .fetchAll();
    return resources;
  }

  async updateListing(listing: Listing): Promise<Listing> {
    listing.updatedAt = new Date().toISOString();
    return this.writeChecked('listings', listing.sellerId, listing as Listing & { _etag?: string });
  }

  async listPowerSales(sellerId: string): Promise<PowerSale[]> {
    const { resources } = await this.container('powerSales')
      .items.query<PowerSale>({ query: 'SELECT * FROM c ORDER BY c.createdAt DESC' }, { partitionKey: sellerId })
      .fetchAll();
    return resources;
  }

  async listLivePowerSales(): Promise<PowerSale[]> {
    // Cross-partition, and bounded by how many sales are live right now.
    const { resources } = await this.container('powerSales')
      .items.query<PowerSale>({ query: 'SELECT * FROM c WHERE c.status IN ("scheduled", "running")' })
      .fetchAll();
    return resources;
  }

  async getPowerSale(sellerId: string, id: string): Promise<PowerSale | null> {
    try {
      const { resource } = await this.container('powerSales').item(id, sellerId).read<PowerSale>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async savePowerSale(sale: PowerSale): Promise<PowerSale> {
    const { resource } = await this.container('powerSales').items.upsert<PowerSale>(sale);
    return resource!;
  }

  async mutatePowerSale(sellerId: string, id: string, change: (sale: PowerSale) => PowerSale | null): Promise<PowerSale | null> {
    return this.mutateIn('powerSales', sellerId, id, change);
  }

  async listNotifications(userId: string, limit = 40, before?: string): Promise<Notification[]> {
    const { resources } = await this.container('notifications')
      .items.query<Notification>(
        before
          ? {
            query: 'SELECT * FROM c WHERE c.createdAt < @before ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
            parameters: [{ name: '@before', value: before }, { name: '@limit', value: limit }],
          }
          : {
            query: 'SELECT * FROM c ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
            parameters: [{ name: '@limit', value: limit }],
          },
        { partitionKey: userId },
      )
      .fetchAll();
    return resources;
  }

  async saveNotification(notification: Notification): Promise<Notification> {
    const { resource } = await this.container('notifications').items.upsert<Notification>(notification);
    return resource!;
  }

  async deleteNotification(userId: string, id: string): Promise<void> {
    await this.container('notifications').item(id, userId).delete().catch((error: unknown) => {
      if (!isNotFound(error)) throw error;
    });
  }

  /* One partition, answered from the index: `_ts` is stamped by Cosmos on
     every write, and a delete or an expiry shows in the count. */
  async notificationStamp(userId: string): Promise<{ count: number; lastWriteAt: number }> {
    const { resources } = await this.container('notifications')
      .items.query<{ n?: number; ts?: number }>(
        { query: 'SELECT COUNT(1) AS n, MAX(c._ts) AS ts FROM c' },
        { partitionKey: userId },
      )
      .fetchAll();
    return { count: resources[0]?.n ?? 0, lastWriteAt: resources[0]?.ts ?? 0 };
  }

  /* Cross-partition, but bounded to a few minutes of holds, and a clock that
     finds nothing costs one small query. */
  async listHeldNotificationsDue(from: string, until: string): Promise<Notification[]> {
    const { resources } = await this.container('notifications')
      .items.query<Notification>({
        query: 'SELECT * FROM c WHERE IS_DEFINED(c.notBefore) AND c.notBefore >= @since AND c.notBefore <= @until'
          + ' AND NOT IS_DEFINED(c.pushedAt)',
        parameters: [{ name: '@since', value: from }, { name: '@until', value: until }],
      })
      .fetchAll();
    return resources;
  }

  /* Cross-partition over accounts, projected to the two fields the figures
     need; read only when an operator opens the installs page. */
  async listClientDevices(): Promise<Array<{ id: string; clientDevices: ClientDevice[] }>> {
    const { resources } = await this.container('userParts')
      .items.query<{ id: string; clientDevices?: ClientDevice[] }>({
        query: "SELECT c.userId AS id, c.clientDevices FROM c WHERE c.part = 'devices'",
      })
      .fetchAll();
    return resources.map((row) => ({ id: row.id, clientDevices: row.clientDevices ?? [] }));
  }

  /* Cross-partition over the rewards parts, but run at most every quarter of
     an hour, on the back of somebody opening the app (credit-reminders.ts). */
  async listUserIdsWithLapsingCredit(fromIso: string, toIso: string, limit: number): Promise<string[]> {
    const { resources } = await this.container('userParts')
      .items.query<string>({
        query: "SELECT DISTINCT VALUE c.userId FROM c JOIN s IN c.storeCredits WHERE c.part = 'rewards'"
          + ' AND IS_STRING(s.expiresAt) AND s.expiresAt > @from AND s.expiresAt <= @to'
          + ' AND NOT IS_STRING(s.remindedAt) AND s.amountMinor > s.spentMinor'
          + ' OFFSET 0 LIMIT @limit',
        parameters: [{ name: '@from', value: fromIso }, { name: '@to', value: toIso }, { name: '@limit', value: limit }],
      })
      .fetchAll();
    return resources;
  }

  /* Cross-partition over the rewards parts, but only when a store looks at
     what it has paid out, or its owner closes the account. */
  async listUserIdsWithRefundCredit(storeIds: string[]): Promise<string[]> {
    if (storeIds.length === 0) return [];
    const { resources } = await this.container('userParts')
      .items.query<string>({
        query: "SELECT DISTINCT VALUE c.userId FROM c JOIN s IN c.storeCredits WHERE c.part = 'rewards'"
          + ' AND ARRAY_CONTAINS(@stores, s.storeId) AND s.refund = true AND s.amountMinor > s.spentMinor',
        parameters: [{ name: '@stores', value: storeIds }],
      })
      .fetchAll();
    return resources;
  }

  /* Cross-partition over accounts, but only run when a device turns
     notifications on, which is once per device. */
  async listUsersByPushEndpoint(endpoint: string): Promise<User[]> {
    const { resources } = await this.container('userParts')
      .items.query<string>({
        query: "SELECT VALUE c.userId FROM c WHERE c.part = 'push'"
          + ' AND ARRAY_CONTAINS(c.pushEndpoints, { "endpoint": @endpoint }, true)',
        parameters: [{ name: '@endpoint', value: endpoint }],
      })
      .fetchAll();
    // Read whole, so the endpoint list a caller edits is the one stored.
    const users = await Promise.all([...new Set(resources)].map((id) => this.getUserById(id)));
    return users.filter((user): user is User => user !== null && (user.pushEndpoints ?? []).some((entry) => entry.endpoint === endpoint));
  }

  async listStoreReviews(subjectId: string): Promise<StoreReview[]> {
    const { resources } = await this.container('storeReviews')
      .items.query<StoreReview>(
        { query: 'SELECT * FROM c ORDER BY c.createdAt DESC' },
        { partitionKey: subjectId },
      )
      .fetchAll();
    return resources;
  }

  async saveStoreReview(review: StoreReview): Promise<StoreReview> {
    const { resource } = await this.container('storeReviews').items.upsert<StoreReview>(review);
    return resource!;
  }

  async listPostsByAuthor(authorId: string): Promise<Post[]> {
    const { resources } = await this.container('posts')
      .items.query<Post>({
        query: 'SELECT * FROM c WHERE c.authorId = @authorId ORDER BY c.createdAt DESC',
        parameters: [{ name: '@authorId', value: authorId }],
      })
      .fetchAll();
    return resources;
  }

  async listPostsNaming(userId: string, postIds: readonly string[]): Promise<Post[]> {
    const { resources } = await this.container('posts').items.query<Post>({
      query: 'SELECT * FROM c WHERE EXISTS(SELECT VALUE r FROM r IN c.comments WHERE r.authorId = @userId)'
        + ' OR EXISTS(SELECT VALUE r FROM r IN c.contest.entries WHERE r.userId = @userId)'
        + ' OR EXISTS(SELECT VALUE r FROM r IN c.guess.guesses WHERE r.userId = @userId)'
        + ' OR EXISTS(SELECT VALUE r FROM r IN c.referral.sharers WHERE r.userId = @userId)'
        + ' OR ARRAY_CONTAINS(@postIds, c.replyTo.postId)',
      parameters: [{ name: '@userId', value: userId }, { name: '@postIds', value: [...postIds] }],
    }).fetchAll();
    return resources;
  }

  async deleteUser(id: string): Promise<void> {
    const user = await this.getUserById(id);
    if (!user) return;
    // The reservations go back with the row. An identifier still pointing at a
    // deleted account locks that email or handle out of the marketplace for
    // good, which is a worse outcome than the deletion itself.
    for (const identifier of identifiersOf(user)) {
      await this.container('identifiers').item(identifier, identifier).delete().catch(ignoreMissing);
    }
    for (const handle of namesHeld(user)) {
      const key = handleKey(handle);
      await this.container('identifiers').item(key, key).delete().catch(ignoreMissing);
    }
    await this.deleteBelongings(id);
    for (const part of USER_PART_NAMES) {
      await this.container('userParts').item(partId(id, part), id).delete().catch(ignoreMissing);
    }
    // Last, so a deletion that failed part-way still finds the account when it is tried again.
    await this.container('users').item(id, id).delete().catch(ignoreMissing);
  }

  /**
   * What only made sense with the account: its notices, saves, hunts, who it
   * followed and who followed it, and what was said about it. What it took
   * part in on somebody else's page - a waitlist place, an answer to a hunt, a review
   * it wrote - stays, the way its orders do: those are counted there.
   */
  private async deleteBelongings(userId: string): Promise<void> {
    await this.deleteMatching('notifications', { query: 'SELECT c.id, c.userId AS pk FROM c' }, userId);
    // Through toggleLike, so each listing's saved count drops with it.
    for (const like of await this.listLikesBy(userId)) await this.toggleLike(userId, like.listingId);
    // And each page or shop it followed counts one follower fewer.
    for (const follow of await this.listFollowsBy(userId)) {
      await this.container('follows').item(follow.id, userId).delete().catch(ignoreMissing);
      const person = isPersonFollow(follow.sellerId);
      const target = await this.getUserById(person ? follow.sellerId.slice(personFollowId('').length) : follow.sellerId);
      if (!target || (!person && !target.sellerProfile)) continue;
      if (person) target.followerCount = Math.max(0, (target.followerCount ?? 0) - 1);
      else target.sellerProfile!.followerCount = Math.max(0, target.sellerProfile!.followerCount - 1);
      await this.updateUser(target).catch(() => undefined);
    }
    await this.deleteMatching('follows', {
      query: 'SELECT c.id, c.followerId AS pk FROM c WHERE c.sellerId = @shop OR c.sellerId = @person',
      parameters: [{ name: '@shop', value: userId }, { name: '@person', value: personFollowId(userId) }],
    });
    const wants = await this.container('wants')
      .items.query<string>({ query: 'SELECT VALUE c.id FROM c' }, { partitionKey: userId })
      .fetchAll();
    for (const wantId of wants.resources) {
      await this.deleteMatching('wantOffers', { query: 'SELECT c.id, c.wantId AS pk FROM c' }, wantId);
      await this.deleteMatching('wantSeekers', { query: 'SELECT c.id, c.wantId AS pk FROM c' }, wantId);
      await this.container('wants').item(wantId, userId).delete().catch(ignoreMissing);
    }
    await this.deleteMatching('storeReviews', { query: 'SELECT c.id, c.subjectId AS pk FROM c' }, userId);
  }

  /**
   * Deletes every row the query finds. The query projects `id` and the
   * partition key as `pk`; given a partition, it runs inside that one.
   */
  private async deleteMatching(
    name: keyof typeof CONTAINERS,
    spec: { query: string; parameters?: { name: string; value: string }[] },
    partition?: string,
  ): Promise<number> {
    const { resources } = await this.container(name)
      .items.query<{ id: string; pk: string }>(spec, partition === undefined ? {} : { partitionKey: partition })
      .fetchAll();
    for (const row of resources) {
      await this.container(name).item(row.id, row.pk).delete().catch((error: unknown) => {
        if (!isNotFound(error)) throw error;
      });
    }
    return resources.length;
  }

  async deleteListing(sellerId: string, id: string): Promise<void> {
    await this.container('listings').item(id, sellerId).delete().catch(ignoreMissing);
    // Its thread and its campaign have nothing left to hang from; the saves
    // pointing at it would only ever be skipped.
    await this.deleteMatching('comments', { query: 'SELECT c.id, c.listingId AS pk FROM c' }, id);
    await this.deleteMatching('waitlist', { query: 'SELECT c.id, c.listingId AS pk FROM c' }, id);
    await this.deleteMatching('likes', {
      query: 'SELECT c.id, c.userId AS pk FROM c WHERE c.listingId = @listingId',
      parameters: [{ name: '@listingId', value: id }],
    });
  }

  async deletePost(channelId: string, id: string): Promise<void> {
    this.recentCache = null;
    this.recentNext = null;
    await this.container('posts').item(id, channelId).delete().catch(ignoreMissing);
  }

  async deleteLot(sellerId: string, id: string): Promise<void> {
    await this.container('lots').item(id, sellerId).delete().catch(ignoreMissing);
  }

  async deleteReview(subjectId: string, id: string): Promise<void> {
    await this.container('reviews').item(id, subjectId).delete().catch(ignoreMissing);
  }

  async markThreadRead(threadId: string, handle: string): Promise<number> {
    const unread = await this.listMessages(threadId);
    const now = new Date().toISOString();
    let changed = 0;
    for (const message of unread) {
      if (message.to.handle !== handle.toLowerCase() || message.readAt) continue;
      // On top of what is there now: a reaction that landed since stays.
      await this.mutateMessage(threadId, message.id, (fresh) => (fresh.readAt ? null : { ...fresh, readAt: now }));
      changed += 1;
    }
    return changed;
  }

  async listStoreOwners(): Promise<User[]> {
    const { resources } = await this.container('users')
      .items.query<User>({ query: 'SELECT * FROM c WHERE IS_DEFINED(c.sellerProfile) AND c.sellerProfile != null' })
      .fetchAll();
    return resources;
  }

  async listStoresManagedBy(userId: string): Promise<User[]> {
    // A partial match on the manager entry: only its userId has to agree.
    const { resources } = await this.container('users')
      .items.query<User>({
        query: 'SELECT * FROM c WHERE IS_DEFINED(c.sellerProfile.managers)'
          + ' AND ARRAY_CONTAINS(c.sellerProfile.managers, { "userId": @id }, true)',
        parameters: [{ name: '@id', value: userId }],
      })
      .fetchAll();
    return resources;
  }

  async listOrdersCommissionedFrom(artistId: string): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE c.artistJob.artistId = @id',
        parameters: [{ name: '@id', value: artistId }],
      })
      .fetchAll();
    return resources.sort((a, b) => (b.artistJob?.updatedAt ?? '').localeCompare(a.artistJob?.updatedAt ?? ''));
  }

  async listOrderFiguresForSeller(sellerId: string): Promise<OrderFigures[]> {
    // The fields a count reads, not the timelines and photos that make an
    // order heavy: a dashboard over a long-running shop's book costs a
    // fraction of reading every order whole.
    const { resources } = await this.container('orders')
      .items.query<OrderFigures>({
        query:
          'SELECT c.id, c.lotId, c.sellerId, c.buyerId, c.listingId, c.status, c.paymentStatus, c.hold, c.completedAt,'
          + ' c.protection, c.credits, c.accepted, c.paymentClaim, c.reversal, c.payments, c.detailsCheck,'
          + ' c.placedAt, c.receivedAt, c.createdAt, c.updatedAt, c.quantity, c.unitPriceMinor, c.currency,'
          + ' c.checkpoints, c.closure, c.offerDiscountMinor, c.loyaltyOffMinor, c.shippingMinor, c.shippingLater,'
          + ' c.shippingDueAt, c.addOns'
          + ' FROM c WHERE c.sellerId = @sellerId',
        parameters: [{ name: '@sellerId', value: sellerId }],
      })
      .fetchAll();
    return resources.filter(isPlaced);
  }

  async listOrderPlaces(sellerId: string | null, sinceIso: string): Promise<OrderPlaceFacts[]> {
    // A few small fields per order, not the timelines: cheap even across every shop.
    const spec = sellerId === null
      ? {
        query: 'SELECT c.id, c.sellerId, c.status, c.quantity, c.unitPriceMinor, c.offerDiscountMinor, c.loyaltyOffMinor, c.placedAt, c.shipTo FROM c WHERE c.placedAt >= @since',
        parameters: [{ name: '@since', value: sinceIso }],
      }
      : {
        query: 'SELECT c.id, c.sellerId, c.status, c.quantity, c.unitPriceMinor, c.offerDiscountMinor, c.loyaltyOffMinor, c.placedAt, c.shipTo FROM c WHERE c.sellerId = @sellerId AND c.placedAt >= @since',
        parameters: [{ name: '@sellerId', value: sellerId }, { name: '@since', value: sinceIso }],
      };
    const { resources } = await this.container('orders').items.query<OrderPlaceFacts>(spec).fetchAll();
    return resources;
  }

  async listSellerOrdersIn(lotId: string, sellerId: string): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>(
        {
          query: 'SELECT * FROM c WHERE c.lotId = @lotId AND c.sellerId = @sellerId',
          parameters: [
            { name: '@lotId', value: lotId },
            { name: '@sellerId', value: sellerId },
          ],
        },
        { partitionKey: lotId },
      )
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources.filter(isPlaced);
  }

  async listOrdersForSeller(sellerId: string): Promise<Order[]> {
    // Orders are partitioned by lot, so a seller's book is cross-partition.
    // Bounded by one seller's order count, which is the right size for the
    // dashboards that ask for it.
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE c.sellerId = @sellerId',
        parameters: [{ name: '@sellerId', value: sellerId }],
      })
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources.filter(isPlaced);
  }

  /* Cross-partition, read once a day by the closing reminders: delivered and
     still waiting on the buyer - the held ones, and those with nothing held
     the buyer has not confirmed. */
  async listOrdersAwaitingBuyerWord(): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: "SELECT * FROM c WHERE (c.status = 'shipped' OR c.status = 'delivered') AND (NOT IS_DEFINED(c.receivedAt) OR IS_NULL(c.receivedAt))"
          + " AND (c.hold.state = 'held' OR (c.hold.state = 'none' AND (NOT IS_DEFINED(c.trustCountedAt) OR IS_NULL(c.trustCountedAt))))",
      })
      .fetchAll();
    return resources.filter(isPlaced);
  }

  // Cross-partition, once a day, over orders still on their way.
  async listOrdersAwaitingDelivery(): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: "SELECT * FROM c WHERE c.status IN ('confirmed', 'in_fulfilment', 'shipped') AND IS_OBJECT(c.deliveryEta)"
          + " AND (NOT IS_DEFINED(c.receivedAt) OR IS_NULL(c.receivedAt)) AND (NOT IS_DEFINED(c.completedAt) OR IS_NULL(c.completedAt))",
      })
      .fetchAll();
    return resources.filter(isPlaced);
  }

  async listOrdersOwingRefund(): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: "SELECT * FROM c WHERE c.status = 'payment_reversal_pending'",
      })
      .fetchAll();
    return resources;
  }

  async listOrdersOwingReleaseFee(): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE IS_OBJECT(c.releaseFee)',
      })
      .fetchAll();
    return resources;
  }

  async listOrdersWithStudioWork(): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: "SELECT * FROM c WHERE c.artistJob.status = 'working'",
      })
      .fetchAll();
    return resources;
  }

  async listPosts(channelId: string, limit = 50): Promise<Post[]> {
    const { resources } = await this.container('posts')
      .items.query<Post>(
        { query: 'SELECT * FROM c ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit', parameters: [{ name: '@limit', value: limit }] },
        { partitionKey: channelId },
      )
      .fetchAll();
    return resources;
  }

  async listPinnedPosts(channelId: string): Promise<Post[]> {
    const { resources } = await this.container('posts').items
      .query<Post>({ query: 'SELECT * FROM c WHERE c.pinned = true' }, { partitionKey: channelId }).fetchAll();
    return resources.sort(feedOrder);
  }

  async countPosts(channelId: string): Promise<number> {
    const { resources } = await this.container('posts').items
      .query<number>({ query: 'SELECT VALUE COUNT(1) FROM c' }, { partitionKey: channelId }).fetchAll();
    return resources[0] ?? 0;
  }

  /**
   * Newest first across several channels.
   *
   * Posts are partitioned by channel, so a query over a few channels is run
   * once per channel, each inside its own partition, and the answers merged:
   * a handful of small single-partition reads costs far less than one query
   * fanned out over every partition there is, and does not grow with the size
   * of the whole site. Past `FEED_PARTITIONS_MAX` channels the fan-out is the
   * cheaper of the two again, and is used instead.
   *
   * A few more than asked are read so that posts written in the same
   * millisecond can be put in id order (see `feedOrder`) before the page is cut.
   */
  async listPostsForChannels(channelIds: readonly string[], limit = 60, options: PostPageOptions = {}): Promise<Post[]> {
    const ids = [...new Set(channelIds)];
    if (ids.length === 0 || limit <= 0) return [];
    // Every bound is always sent, wide open when not asked for, so the query
    // text never changes. `<=` reads the posts at the edge too, and `inPage`
    // keeps the ones the tie-break lets through.
    const read = limit + FEED_TIE_SLACK;
    // Every ISO time sorts below '~' and above ''.
    const before = options.before ?? '~';
    const after = options.after ?? '';
    const everything = !options.feedOnly;
    const posts = this.container('posts').items;
    const one = async (partitionKey: string) => (await posts.query<Post>({
      query: 'SELECT * FROM c WHERE c.createdAt <= @before AND c.createdAt > @after'
        + " AND (@everything = true OR NOT IS_DEFINED(c.reach) OR c.reach = 'feed')"
        + ' ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
      parameters: [
        { name: '@before', value: before },
        { name: '@after', value: after },
        { name: '@everything', value: everything },
        { name: '@limit', value: read },
      ],
    }, { partitionKey }).fetchAll()).resources;
    const many = async () => (await posts.query<Post>({
      query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.channelId) AND c.createdAt <= @before AND c.createdAt > @after'
        + " AND (@everything = true OR NOT IS_DEFINED(c.reach) OR c.reach = 'feed')"
        + ' ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
      parameters: [
        { name: '@ids', value: ids },
        { name: '@before', value: before },
        { name: '@after', value: after },
        { name: '@everything', value: everything },
        { name: '@limit', value: read },
      ],
    }).fetchAll()).resources;
    const found = ids.length > FEED_PARTITIONS_MAX
      ? await many()
      : (await Promise.all(ids.map((id) => one(id)))).flat();
    return found.filter((post) => inPage(post, options)).sort(feedOrder).slice(0, limit);
  }

  async createPost(post: Post): Promise<Post> {
    this.recentCache = null;
    this.recentNext = null;
    if (post.channel === 'forum') this.forumCache = null;
    const { resource } = await this.container('posts').items.create(post);
    // The forum's own count is denormalised, so a room can show its size
    // without counting its posts.
    if (post.channel === 'forum') {
      const forum = await this.getForum(post.channelId);
      if (forum) {
        forum.postCount += 1;
        forum.updatedAt = new Date().toISOString();
        await this.container('forums').items.upsert(forum);
      }
    }
    return resource ?? post;
  }

  /**
   * The newest posts anywhere, kept for a few seconds per instance.
   *
   * Trending and the home feed both read the same couple of hundred posts on
   * every load, across every partition. Any post written through this
   * instance clears it; one written elsewhere shows within the TTL.
   */
  private recentCache: { at: number; limit: number; posts: Promise<Post[]> } | null = null;
  /** The window being read behind a stale one. Forgotten with the cache, so a post made meanwhile is never missing from it. */
  private recentNext: { at: number; limit: number; posts: Promise<Post[]> } | null = null;

  private readRecent(limit: number): { at: number; limit: number; posts: Promise<Post[]> } {
    const posts = this.container('posts')
      .items.query<Post>({
        query: 'SELECT * FROM c ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
        parameters: [{ name: '@limit', value: limit }],
      })
      .fetchAll()
      .then(({ resources }) => resources);
    return { at: Date.now(), limit, posts };
  }

  /** Read the window again behind the one being handed out, and swap it in when it lands. */
  private refreshRecent(limit: number): void {
    if (this.recentNext) return;
    const next = this.readRecent(limit);
    this.recentNext = next;
    next.posts.then(() => {
      if (this.recentNext?.at !== next.at) return;
      this.recentCache = this.recentNext;
      this.recentNext = null;
    }, () => {
      if (this.recentNext?.at === next.at) this.recentNext = null;
    });
  }

  /**
   * Swap one changed post into the recent-posts cache rather than dropping it.
   * A vote or a reaction changes one post; reading the whole window again on
   * the next feed for that would cost a query a hundred times the size.
   */
  private patchRecent(post: Post): void {
    // A copy: whoever asked for the change keeps the one they were handed.
    const copy = structuredClone(post);
    // One on its way may have been read before this change: patched the same.
    if (this.recentNext) {
      const posts = this.recentNext.posts.then((list) => list.map((entry) =>
        (entry.id === post.id && entry.channelId === post.channelId ? copy : entry)));
      posts.catch(() => undefined);
      this.recentNext = { ...this.recentNext, posts };
    }
    const cached = this.recentCache;
    if (!cached) return;
    const posts = cached.posts.then((list) => list.map((entry) =>
      (entry.id === post.id && entry.channelId === post.channelId ? copy : entry)));
    const entry = { ...cached, posts };
    this.recentCache = entry;
    posts.catch(() => {
      if (this.recentCache === entry) this.recentCache = null;
    });
  }

  async listRecentPosts(limit: number): Promise<Post[]> {
    const cached = this.recentCache;
    const age = cached ? Date.now() - cached.at : Infinity;
    if (cached && cached.limit >= limit && age < RECENT_STALE_MS) {
      if (age >= RECENT_TTL_MS) this.refreshRecent(Math.max(limit, RECENT_MIN));
      return structuredClone((await cached.posts).slice(0, limit));
    }
    this.recentNext = null;
    const entry = this.readRecent(Math.max(limit, RECENT_MIN));
    this.recentCache = entry;
    entry.posts.catch(() => {
      if (this.recentCache === entry) this.recentCache = null;
    });
    return structuredClone((await entry.posts).slice(0, limit));
  }

  async getPost(channelId: string, id: string): Promise<Post | null> {
    try {
      const { resource } = await this.container('posts').item(id, channelId).read<Post>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async mutatePost(channelId: string, id: string, change: (post: Post) => Post | null): Promise<Post | null> {
    // Changed or not, what comes back is the freshest copy there is, so the
    // cache takes it - a game settled elsewhere stops looking due here.
    const post = await this.mutateIn('posts', channelId, id, change);
    if (post) this.patchRecent(post);
    return post;
  }

  /** Forums change rarely and are read by every feed with a forum post in it. */
  private forumCache: { at: number; forums: Promise<Forum[]> } | null = null;

  async listForums(): Promise<Forum[]> {
    const cached = this.forumCache;
    if (cached && Date.now() - cached.at < FORUM_TTL_MS) return structuredClone(await cached.forums);
    const forums = this.container('forums')
      .items.query<Forum>({ query: 'SELECT * FROM c ORDER BY c.name' })
      .fetchAll()
      .then(({ resources }) => resources);
    const entry = { at: Date.now(), forums };
    this.forumCache = entry;
    forums.catch(() => {
      if (this.forumCache === entry) this.forumCache = null;
    });
    return structuredClone(await forums);
  }

  async getForum(id: string): Promise<Forum | null> {
    try {
      const { resource } = await this.container('forums').item(id, id).read<Forum>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async createForum(forum: Forum): Promise<Forum> {
    this.forumCache = null;
    const { resource } = await this.container('forums').items.create(forum);
    return resource ?? forum;
  }

  async mutateForum(id: string, change: (doc: Forum) => Forum | null): Promise<Forum | null> {
    try {
      return await this.mutateIn('forums', id, id, change);
    } finally {
      this.forumCache = null;
    }
  }

  listDemoAccounts(): DemoAccount[] {
    // A database holds real accounts or none: there is never a published
    // password to offer against it.
    return [];
  }

  async revokeSession(token: string, expiresAt: Date): Promise<void> {
    const id = revocationId(token);
    const ttlSeconds = Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
    // The record only needs to outlive the token it revokes, so Cosmos expires
    // it for us rather than us sweeping the container.
    await this.container('siteContent').items.upsert({
      id,
      revokedAt: new Date().toISOString(),
      ttl: ttlSeconds,
    });
  }

  async bumpCounter(id: string, by: number, ttlSeconds: number): Promise<number | null> {
    // Kept in siteContent: rows there can carry their own expiry, and a
    // container of its own would cost a slot under the 25-container ceiling.
    const item = this.container('siteContent').item(id, id);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        if (by === 0) {
          const { resource } = await item.read<{ count?: number }>();
          return resource?.count ?? 0;
        }
        const { resource } = await item.patch<{ count?: number }>([{ op: 'incr', path: '/count', value: by }]);
        return resource?.count ?? by;
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
      if (by <= 0) return 0;
      try {
        await this.container('siteContent').items.create({ id, count: by, ttl: ttlSeconds });
        return by;
      } catch (error) {
        // Created by another instance in between: count on top of theirs.
        if (!isConflict(error)) throw error;
      }
    }
    return null;
  }

  async isSessionRevoked(token: string): Promise<boolean> {
    const id = revocationId(token);
    try {
      const { resource } = await this.container('siteContent').item(id, id).read();
      if (resource !== undefined) return true;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    return false;
  }

  async listLots(query: CatalogQuery = {}): Promise<Lot[]> {
    return this.queryBySeller<Lot>('lots', query);
  }

  async listLotsNaming(userId: string): Promise<Lot[]> {
    const { resources } = await this.container('lots')
      .items.query<Lot>({
        query: 'SELECT * FROM c WHERE c.forwarder.forwarderUserId = @id OR c.handler.handlerUserId = @id'
          + ' OR c.supplier.supplierUserId = @id OR c.exporterUserId = @id ORDER BY c.createdAt DESC',
        parameters: [{ name: '@id', value: userId }],
      })
      .fetchAll();
    return this.snapshots.rememberAll('lots', resources);
  }

  async getLot(sellerId: string, lotId: string): Promise<Lot | null> {
    try {
      const { resource } = await this.container('lots').item(lotId, sellerId).read<Lot>();
      return resource ? this.snapshots.remember('lots', resource) : null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  /**
   * The catalog, narrowed.
   *
   * Everything a chip can set is pushed into the SQL rather than filtered
   * afterwards: this used to return the newest hundred listings and ignore the
   * filters entirely, so every chip on the buy page did nothing in production
   * while passing every test against the in-memory store.
   *
   * One static statement with dead clauses switched off by their own parameter,
   * rather than a WHERE assembled from whichever filters are set. Assembled SQL
   * cannot be checked before it is sent, and an unchecked query is exactly how
   * a reserved word reached production last time.
   *
   * Search is pushed in too, so it reaches every listing rather than only the
   * newest few hundred: one fixed clause per word (see searchClause), up to
   * MAX_SEARCH_WORDS of them. The clause count follows the term but its text
   * never does - each word is a parameter - and every clause is a literal the
   * query check reads like any other.
   */
  async listListings(query: CatalogQuery = {}): Promise<Listing[]> {
    // One shop's whole book - to delete an account, export it, or list it to its
    // owner - is all of it unless the caller asks for less. Only the open
    // catalog has a page size of its own.
    const limit = query.limit ?? (query.includeHidden ? EVERY_LISTING : 100);
    // "Newest" means the later of listed and bumped, which Cosmos cannot ORDER BY.
    const ranked = !query.sort || query.sort === 'newest';
    // One clause per search word. Only the number of clauses follows the term;
    // every word goes in as a parameter, so nothing anybody typed is ever part
    // of the statement.
    const words = searchWords(query.search ?? '');
    // Only the filters in use go into the statement. A clause like
    // `(@cat = "" OR c.category = @cat)` reads the same, but Cosmos plans it
    // without the index on category, so every catalog read scanned every
    // listing. Each value still goes in as a parameter, never as text.
    const clauses: string[] = [];
    const parameters: { name: string; value: string | number | boolean | string[] | null }[] = [];
    const where = (clause: string, name: string, value: string | number | string[]) => {
      clauses.push(clause);
      parameters.push({ name, value });
    };
    if (query.includeHidden !== true) {
      // The operations console reads everything, because it deletes what an
      // account made and cannot do that from a filtered list. Everybody else
      // gets the catalog: active, and not hidden behind a members' window.
      // A search also shows what sold out, after what is on sale (see withEnded).
      clauses.push(query.withEnded === true ? '(c.status = "active" OR c.status = "sold_out")' : 'c.status = "active"',
        '(NOT IS_DEFINED(c.unlisted) OR c.unlisted = false)', '(NOT IS_DEFINED(c.feeHold) OR c.feeHold = false)');
    }
    if (query.onSaleOnly === true) {
      where('(NOT IS_DEFINED(c.expiresAt) OR IS_NULL(c.expiresAt) OR c.expiresAt > @onSaleAt)', '@onSaleAt', new Date().toISOString());
      clauses.push('(NOT IS_DEFINED(c.preOrder) OR IS_NULL(c.preOrder)'
        + ' OR ((NOT IS_DEFINED(c.preOrder.closedAt) OR IS_NULL(c.preOrder.closedAt)) AND c.preOrder.cutoffAt > @onSaleAt))');
    }
    if (query.sellerId) where('c.sellerId = @seller', '@seller', query.sellerId);
    if (query.category) where('c.category = @cat', '@cat', query.category);
    // An empty list means none, which is what an unknown heading is.
    if (query.categories) where('ARRAY_CONTAINS(@cats, c.category)', '@cats', [...query.categories]);
    if (query.condition) where('c.condition = @cond', '@cond', query.condition);
    // What a category asks about lives under `attributes`. `@kindOf` rather
    // than `@type`, which reads like a keyword in a parameter list.
    if (query.type) where('c.attributes["type"] = @kindOf', '@kindOf', query.type);
    if (query.size) where('c.attributes["size"] = @size', '@size', query.size);
    if (query.authenticity) {
      where('ARRAY_CONTAINS(@auths, c.attributes["authenticity"])', '@auths', [...query.authenticity]);
    }
    if (query.maxPriceMinor && query.maxPriceMinor > 0) where('c.priceMinor <= @price', '@price', query.maxPriceMinor);
    if (query.minPriceMinor && query.minPriceMinor > 0) where('c.priceMinor >= @floor', '@floor', query.minPriceMinor);
    const kind = query.kind && query.kind !== 'all' ? query.kind : '';
    if (kind === 'pre_order') clauses.push('IS_DEFINED(c.preOrder) AND NOT IS_NULL(c.preOrder)');
    if (kind === 'mixed_lot') clauses.push('c.bundle = true');
    if (kind === 'in_hand') clauses.push('c.sourcing = "in_hand"');
    if (kind === 'in_stock') clauses.push('(NOT IS_DEFINED(c.preOrder) OR IS_NULL(c.preOrder))');
    words.forEach((word, i) => parameters.push({ name: `@w${i}`, value: word }));
    // The same words as typed, for the rows whose folded key is not written yet.
    const typed = (query.search ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS);
    typed.forEach((word, i) => parameters.push({ name: `@t${i}`, value: word }));
    parameters.push({ name: '@limit', value: limit });
    const searched = words.map((_, i) => searchClause(`@w${i}`)).join('') + typed.map((_, i) => oldSearchClause(`@t${i}`)).join('');
    const whereSql = 'SELECT * FROM c WHERE ' + (clauses.length > 0 ? clauses.join(' AND ') : 'true') + searched;
    const bound = { parameters };
    const options = query.sellerId ? { partitionKey: query.sellerId } : undefined;
    const read = (sql: string, extra: { name: string; value: string }[] = []) =>
      this.container('listings').items.query<Listing>({ query: sql, parameters: [...bound.parameters, ...extra] }, options).fetchAll();

    // A bump is recency without rewriting createdAt, and Cosmos cannot ORDER BY
    // "the later of two fields". So "newest" also reads the latest bumps and
    // merges: the freshest N are always among the newest N listed plus the N
    // most recently bumped.
    const [listed, bumped] = await Promise.all([
      read(whereSql + catalogOrder(query.sort)),
      ranked
        // Only bumps still within their day at the top; an older bump ranks by when it was listed.
        ? read(whereSql + ' AND IS_DEFINED(c.bumpedAt) AND NOT IS_NULL(c.bumpedAt) AND c.bumpedAt >= @bumpSince ORDER BY c.bumpedAt DESC OFFSET 0 LIMIT @limit',
          [{ name: '@bumpSince', value: new Date(Date.now() - BUMP_TOP_MS).toISOString() }])
        : Promise.resolve({ resources: [] as Listing[] }),
    ]);
    if (!ranked) return listed.resources.map((l) => settleDeal(l));
    const resources = [...new Map([...listed.resources, ...bumped.resources].map((l) => [l.id, settleDeal(l)])).values()];
    return resources.sort(newestOrder).slice(0, limit);
  }

  async listOrdersForLot(lotId: string): Promise<Order[]> {
    // orders is partitioned by /lotId, so a manifest is a single-partition read.
    const { resources } = await this.container('orders')
      .items.query<Order>(
        { query: 'SELECT * FROM c WHERE c.lotId = @lotId', parameters: [{ name: '@lotId', value: lotId }] },
        { partitionKey: lotId },
      )
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources.filter(isPlaced);
  }

  async getListing(id: string): Promise<Listing | null> {
    // At the price that applies now: a deal that has ended reads at its full price.
    const listing = await this.readById<Listing>('listings', id);
    return listing ? settleDeal(listing) : null;
  }

  /**
   * Point reads for the listings whose shop is already known, and one query
   * across partitions for all the rest - where asking one by one sent that
   * query again for every item on a page of posts.
   */
  async listListingsByIds(ids: readonly string[]): Promise<Listing[]> {
    return (await this.readByIds<Listing>('listings', ids)).map((listing) => settleDeal(listing));
  }

  async listOrdersByIds(ids: readonly string[]): Promise<Order[]> {
    return this.readByIds<Order>('orders', ids);
  }

  async createListing(listing: Listing): Promise<Listing> {
    const { resource } = await this.container('listings').items.create(withPopularity(listing));
    return this.snapshots.remember('listings', resource ?? listing);
  }

  async bumpListing(sellerId: string, listingId: string): Promise<boolean> {
    const item = this.container('listings').item(listingId, sellerId);
    // Checked against the copy read, so an edit landing between the read and
    // the write is not overwritten with the old listing; read again and retry.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const { resource } = await item.read<Listing & { _etag?: string }>();
        if (!resource) return false;
        const last = resource.bumpedAt ? Date.parse(resource.bumpedAt) : 0;
        if (Date.now() - last < BUMP_COOLDOWN_MS) return false;
        const options = resource._etag ? { accessCondition: { type: 'IfMatch', condition: resource._etag } } : undefined;
        await item.replace({ ...resource, bumpedAt: new Date().toISOString() }, options);
        return true;
      } catch (error) {
        if (isNotFound(error)) return false;
        if ((error as { code?: number }).code !== 412) throw error;
      }
    }
    return false;
  }

  async createLot(lot: Lot): Promise<Lot> {
    const { resource } = await this.container('lots').items.create(lot);
    return resource ?? lot;
  }

  async updateLot(lot: Lot): Promise<Lot> {
    // Checked like an order: a lot is the one record of where a consignment
    // is, so the shop and its forwarder moving it at once, or a note landing
    // while it moves, must merge or be refused - never one quietly lose the
    // other's event.
    lot.updatedAt = new Date().toISOString();
    return this.writeChecked('lots', lot.sellerId, lot as Lot & { _etag?: string });
  }

  async listListingsInLot(lotId: string): Promise<Listing[]> {
    const { resources } = await this.container('listings')
      .items.query<Listing>({
        query: 'SELECT * FROM c WHERE c.lotId = @lotId',
        parameters: [{ name: '@lotId', value: lotId }],
      })
      .fetchAll();
    return resources.map((l) => settleDeal(l));
  }

  async assignListingsToLot(
    sellerId: string,
    listingIds: readonly string[],
    lotId: string | null,
  ): Promise<number> {
    // A few at a time rather than one after another: each is a point read and
    // a write in the seller's own partition.
    const done = await mapLimit(listingIds, 6, async (id) => {
      try {
        // Only the lot moves: an order taking stock, or a new price, at the
        // same moment is kept. Null for one that is gone or another seller's.
        return await this.mutateListing(id, sellerId, (listing) =>
          ({ ...listing, lotId, sourcing: lotId ? 'import' : 'in_hand', updatedAt: new Date().toISOString() })) !== null;
      } catch (error) {
        // Gone between the read and the write: skip rather than fail.
        if (!isNotFound(error)) throw error;
        return false;
      }
    });
    return done.filter(Boolean).length;
  }

  async getOrder(id: string): Promise<Order | null> {
    // Orders are partitioned by lot, so by id alone this was a query across
    // every partition on every order action. Now a point read once the order
    // has been seen - in a list, a manifest, or its last write.
    return this.readById<Order>('orders', id);
  }

  async deleteOrder(order: Order): Promise<void> {
    await this.container('orders').item(order.id, order.lotId).delete();
  }

  async updateOrder(order: Order): Promise<Order> {
    order.updatedAt = new Date().toISOString();
    return this.writeChecked('orders', order.lotId, order as Order & { _etag?: string });
  }

  async listOrdersForBuyer(buyerId: string): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE c.buyerId = @buyerId ORDER BY c.createdAt DESC',
        parameters: [{ name: '@buyerId', value: buyerId }],
      })
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources;
  }

  async listOrdersForListing(listingId: string): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE c.listingId = @listingId ORDER BY c.createdAt ASC',
        parameters: [{ name: '@listingId', value: listingId }],
      })
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources.filter(isPlaced);
  }

  /**
   * Write an order, and move what the order changed.
   *
   * Stock and pre-order fill are denormalised onto the listing so the feed can
   * draw a card without counting orders, and that only holds if placing an
   * order maintains them. It did not here - only the in-memory store did - so
   * on the deployed site stock never went down and no pre-order ever filled,
   * which is the difference between a group-buy and a progress bar that is
   * always at zero.
   *
   * The listing update is deliberately not rolled back if it fails: the order
   * exists, the money is the buyer's, and losing the order because a counter
   * could not be written would be the worse half of the trade.
   */
  async createOrder(order: Order): Promise<Order> {
    const { resource } = await this.container('orders').items.create(order);
    const saved = this.snapshots.remember('orders', resource ?? order);
    if (isPlaced(order)) await this.takeStock(order).catch(() => false);
    return saved;
  }

  async listCheckoutDrafts(sellerId: string): Promise<Order[]> {
    const { resources } = await this.container('orders')
      .items.query<Order>({
        query: 'SELECT * FROM c WHERE c.sellerId = @sellerId AND IS_NULL(c.placedAt) ORDER BY c.updatedAt DESC',
        parameters: [{ name: '@sellerId', value: sellerId }],
      })
      .fetchAll();
    this.snapshots.rememberAll('orders', resources);
    return resources;
  }

  async listLikesForListings(listingIds: readonly string[]): Promise<Like[]> {
    if (listingIds.length === 0) return [];
    const { resources } = await this.container('likes')
      .items.query<Like>({
        query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.listingId)',
        parameters: [{ name: '@ids', value: [...listingIds] }],
      })
      .fetchAll();
    return resources;
  }

  async takeStock(order: Order): Promise<boolean> {
    const listing = await this.getListing(order.listingId);
    if (!listing) return false;
    // Set again on every attempt, like everything a change works out.
    let already = false;
    const taken = await this.mutateListing(listing.id, listing.sellerId, (found) => {
      // Taken already, by a request that was cut short: once is all it takes.
      already = lastMove(found, order.id)?.way === 'out';
      if (already) return null;
      // Somebody else paying the seller for it right now keeps it until their hold lapses.
      if (blockedByHold(found, order)) return null;
      // This order's own hold, if it had one, is spent by taking the stock.
      const current = pruneHolds(found, order.id);
      // Pieces from one photo: every one ticked, or none of them.
      if (order.pieces?.length) {
        const next = takePieces(current, order, new Date().toISOString());
        return next && {
          ...next,
          soldCount: (current.soldCount ?? 0) + order.pieces.length,
          stockMoves: withMove(current, order.id, 'out', new Date().toISOString()),
          updatedAt: new Date().toISOString(),
        };
      }
      // A "multiple" item has no count to run down, so it never sells out.
      const counted = current.quantityMode !== 'multiple';
      if (counted && current.quantityAvailable < order.quantity) return null;
      const quantityAvailable = counted ? current.quantityAvailable - order.quantity : current.quantityAvailable;
      return {
        ...current,
        quantityAvailable,
        status: counted && quantityAvailable === 0 ? 'sold_out' : current.status,
        preOrder: current.preOrder
          ? { ...current.preOrder, filledCount: current.preOrder.filledCount + order.quantity }
          : null,
        // A booking holds the stock but is not a sale until the seller says yes.
        soldCount: (current.soldCount ?? 0) + order.quantity,
        stockMoves: withMove(current, order.id, 'out', new Date().toISOString()),
        updatedAt: new Date().toISOString(),
      };
    });
    return already || taken !== null;
  }

  /**
   * Changes one listing only if nobody else wrote it in between, and on
   * losing that race reads again and redoes the change against what won -
   * which is what stops two buyers both taking the last one. `change`
   * returns null to refuse, and then nothing is written.
   */
  async changeListing(id: string, sellerId: string, change: (listing: Listing) => Listing | null): Promise<Listing | null> {
    return this.mutateListing(id, sellerId, change);
  }

  private async mutateListing(id: string, sellerId: string, change: (listing: Listing) => Listing | null): Promise<Listing | null> {
    const item = this.container('listings').item(id, sellerId);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { resource, etag } = await item.read<Listing>().catch((error: unknown) => {
        if (isNotFound(error)) return { resource: undefined, etag: undefined };
        throw error;
      });
      if (!resource) return null;
      const next = change(settleDeal(resource));
      if (!next) return null;
      try {
        const { resource: saved } = await item.replace<Listing>(withListingSearchKey(next), {
          accessCondition: { type: 'IfMatch', condition: etag ?? '' },
        });
        return this.snapshots.remember('listings', saved ?? next);
      } catch (error) {
        if ((error as { code?: number }).code === 412) continue;
        throw error;
      }
    }
    throw new StaleWriteError('That item is too busy to change right now. Try again.');
  }

  async countView(listing: Listing, source: ViewSource = 'other'): Promise<void> {
    // An increment rather than a read and a write: views never conflict, and
    // a count that misses one under load costs nothing.
    const item = this.container('listings').item(listing.id, listing.sellerId);
    const totals = [{ op: 'incr', path: '/viewCount', value: 1 }, { op: 'incr', path: '/popularity', value: 1 }] as const;
    const day = dayKey();
    // Today's count for this source, when today and this source already have one.
    const counted = await item
      .patch([...totals, { op: 'incr', path: `/viewLog/${day}/${source}`, value: 1 }])
      .then(() => true, () => false);
    if (counted) return;
    // First view of the day, or from this source today: the day is written whole
    // (with what the listing held for it when read), and days past the window go.
    const known = listing.viewLog ?? {};
    const today = { ...(known[day] ?? {}), [source]: (known[day]?.[source] ?? 0) + 1 };
    const oldest = dayKey(Date.now() - VIEW_LOG_DAYS * 86_400_000);
    const stale = Object.keys(known).filter((key) => key < oldest).slice(0, 6)
      .map((key) => ({ op: 'remove' as const, path: `/viewLog/${key}` }));
    const added = await item
      .patch([...totals, { op: 'add', path: `/viewLog/${day}`, value: today }, ...stale])
      .then(() => true, () => false);
    if (added) return;
    // No log on the listing yet at all.
    await item
      .patch([...totals, { op: 'add', path: '/viewLog', value: { [day]: { [source]: 1 } } }])
      .catch(() => undefined);
  }

  async listComments(listingId: string): Promise<ListingComment[]> {
    const { resources } = await this.container('comments')
      .items.query<ListingComment>(
        {
          query: 'SELECT * FROM c WHERE c.listingId = @listingId ORDER BY c.createdAt ASC',
          parameters: [{ name: '@listingId', value: listingId }],
        },
        { partitionKey: listingId },
      )
      .fetchAll();
    return resources;
  }

  async listCommentsBy(authorId: string): Promise<ListingComment[]> {
    const { resources } = await this.container('comments')
      .items.query<ListingComment>({ query: 'SELECT * FROM c WHERE c.authorId = @authorId', parameters: [{ name: '@authorId', value: authorId }] })
      .fetchAll();
    return resources;
  }

  async addComment(comment: ListingComment): Promise<ListingComment> {
    const { resource } = await this.container('comments').items.create(comment);
    return resource ?? comment;
  }

  async mutateComment(listingId: string, id: string, change: (doc: ListingComment) => ListingComment | null): Promise<ListingComment | null> {
    return this.mutateIn('comments', listingId, id, change);
  }

  async toggleLike(userId: string, listingId: string): Promise<boolean> {
    const id = `${userId}__${listingId}`;
    let liked = true;
    try {
      await this.container('likes').item(id, userId).delete();
      liked = false;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    if (liked) {
      const now = new Date().toISOString();
      await this.container('likes').items.create({ id, userId, listingId, createdAt: now, updatedAt: now } satisfies Like);
    }
    // The count on the listing is what rarity and "N saved" read, so it moves
    // with the save rather than being counted on every feed.
    const listing = await this.getListing(listingId);
    if (listing) {
      await this.container('listings').item(listing.id, listing.sellerId)
        .patch([
          { op: 'incr', path: '/likeCount', value: liked ? 1 : -1 },
          { op: 'incr', path: '/popularity', value: liked ? 10 : -10 },
        ])
        .catch(() => undefined);
    }
    return liked;
  }

  async listLikedListingIds(userId: string): Promise<string[]> {
    const { resources } = await this.container('likes')
      .items.query<Like>({ query: 'SELECT * FROM c' }, { partitionKey: userId })
      .fetchAll();
    return resources.map((like) => like.listingId);
  }

  async listLikesBy(userId: string): Promise<Like[]> {
    const { resources } = await this.container('likes')
      .items.query<Like>({ query: 'SELECT * FROM c' }, { partitionKey: userId })
      .fetchAll();
    return resources;
  }

  async toggleFollow(followerId: string, sellerId: string): Promise<boolean> {
    const id = `${followerId}__${sellerId}`;
    try {
      await this.container('follows').item(id, followerId).delete();
      return false;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    const now = new Date().toISOString();
    await this.container('follows').items.create({ id, followerId, sellerId, createdAt: now, updatedAt: now } satisfies Follow);
    return true;
  }

  async listFollowedSellerIds(followerId: string): Promise<string[]> {
    const { resources } = await this.container('follows')
      .items.query<Follow>({ query: 'SELECT * FROM c' }, { partitionKey: followerId })
      .fetchAll();
    return resources.map((follow) => follow.sellerId).filter((id) => !isPersonFollow(id));
  }

  async getSiteContent(id: string): Promise<SiteContent | null> {
    try {
      const { resource } = await this.container('siteContent').item(id, id).read<SiteContent>();
      return resource ?? null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async saveSiteContent(content: SiteContent): Promise<SiteContent> {
    const { resource } = await this.container('siteContent').items.upsert<SiteContent>(content);
    return (resource as SiteContent | undefined) ?? content;
  }

  async claimSiteContent(content: SiteContent): Promise<SiteContent | null> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await this.container('siteContent').items.create<SiteContent>(content);
        return null;
      } catch (error) {
        if (!isConflict(error)) throw error;
      }
      const there = await this.getSiteContent(content.id);
      // Gone again between the two: free after all.
      if (there) return there;
    }
    throw new Error(`${content.id} is too busy to claim right now. Try again.`);
  }

  async mutateSiteContent(id: string, change: (current: SiteContent | null) => SiteContent): Promise<SiteContent> {
    // Optimistic, like mutatePost: on losing a race, read again and redo the
    // change against what won, so an appended fee or action is never dropped.
    const item = this.container('siteContent').item(id, id);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { resource, etag } = await item.read<SiteContent>().catch((error: unknown) => {
        if (isNotFound(error)) return { resource: undefined, etag: undefined };
        throw error;
      });
      const next = change(resource ?? null);
      try {
        const { resource: saved } = resource
          ? await item.replace<SiteContent>(next, { accessCondition: { type: 'IfMatch', condition: etag ?? '' } })
          : await this.container('siteContent').items.create<SiteContent>(next);
        return (saved as SiteContent | undefined) ?? next;
      } catch (error) {
        const code = (error as { code?: number }).code;
        if (code === 412 || code === 409) continue;
        throw error;
      }
    }
    throw new Error(`${id} is too busy to change right now. Try again.`);
  }

  async deleteSiteContent(id: string): Promise<void> {
    try {
      await this.container('siteContent').item(id, id).delete();
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  /* Cross-partition, since each document is its own partition, but the
     container holds a few dozen documents and the id is always indexed. */
  async listSiteContentRange(from: string, to: string): Promise<SiteContent[]> {
    const { resources } = await this.container('siteContent')
      .items.query<SiteContent>({
        query: 'SELECT * FROM c WHERE c.id >= @from AND c.id < @to',
        parameters: [{ name: '@from', value: from }, { name: '@to', value: to }],
      })
      .fetchAll();
    return resources;
  }

  async listFollowsBy(followerId: string): Promise<Follow[]> {
    const { resources } = await this.container('follows')
      .items.query<Follow>({ query: 'SELECT * FROM c' }, { partitionKey: followerId })
      .fetchAll();
    return resources;
  }

  async listFollowsOf(sellerId: string): Promise<Follow[]> {
    const { resources } = await this.container('follows')
      .items.query<Follow>({
        query: 'SELECT * FROM c WHERE c.sellerId = @sellerId',
        parameters: [{ name: '@sellerId', value: sellerId }],
      })
      .fetchAll();
    return resources;
  }

  async listFollowerIds(sellerId: string): Promise<string[]> {
    const { resources } = await this.container('follows')
      .items.query<string>({
        query: 'SELECT VALUE c.followerId FROM c WHERE c.sellerId = @sellerId',
        parameters: [{ name: '@sellerId', value: sellerId }],
      })
      .fetchAll();
    return resources;
  }

  async listBuyerIdsForSeller(sellerId: string, since: string): Promise<string[]> {
    // One column, deduplicated by the database: a shop's whole book would be
    // every order read whole for the sake of a list of names.
    const { resources } = await this.container('orders')
      .items.query<string>({
        query: 'SELECT DISTINCT VALUE c.buyerId FROM c WHERE c.sellerId = @sellerId AND NOT IS_NULL(c.placedAt) AND c.createdAt >= @since',
        parameters: [{ name: '@sellerId', value: sellerId }, { name: '@since', value: since }],
      })
      .fetchAll();
    return [...new Set(resources)];
  }

  private async queryBySeller<T>(name: 'lots', query: CatalogQuery): Promise<T[]> {
    // One shop's lots are read whole: its books and its lots screen count every one.
    const limit = query.limit ?? (query.sellerId ? EVERY_LOT : 100);
    const spec = query.sellerId
      ? {
          query: 'SELECT * FROM c WHERE c.sellerId = @sellerId ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
          parameters: [
            { name: '@sellerId', value: query.sellerId },
            { name: '@limit', value: limit },
          ],
        }
      : {
          query: 'SELECT * FROM c ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
          parameters: [{ name: '@limit', value: limit }],
        };

    const { resources } = await this.container(name)
      .items.query<T>(spec, query.sellerId ? { partitionKey: query.sellerId } : undefined)
      .fetchAll();
    return this.snapshots.rememberAll(name, resources);
  }
}

/**
 * The tail of the catalog query, one complete clause per sort.
 *
 * Whole literals rather than an ORDER BY assembled from a column name and a
 * direction: an ORDER BY over a path excluded from the index is refused at
 * query time rather than merely being slow, and a literal is the only form the
 * static check can read. Every path here is indexed and present on every
 * listing - a document missing the ordered path is dropped from the result set
 * entirely, which would turn a sort into a silent filter.
 */
const CATALOG_ORDER: Record<string, string> = {
  newest: ' ORDER BY c.createdAt DESC OFFSET 0 LIMIT @limit',
  price_asc: ' ORDER BY c.priceMinor ASC OFFSET 0 LIMIT @limit',
  price_desc: ' ORDER BY c.priceMinor DESC OFFSET 0 LIMIT @limit',
  // A sum of two fields, which Cosmos cannot ORDER BY, so it is stored on the
  // row and kept in step by the increments that move the counts.
  popular: ' ORDER BY c.popularity DESC OFFSET 0 LIMIT @limit',
};

/**
 * One search word's clause: the word, passed as the parameter `name`, somewhere
 * in the title, description, category or a tag - the four fields matchesSearch
 * in shared/catalog reads, matched the same way, ignoring case and accents (the
 * word is already folded by searchWords, and so is the stored key): one
 * case-sensitive CONTAINS over one field. See withListingSearchKey.
 */
function searchClause(name: string): string {
  return ' AND (NOT IS_DEFINED(c.searchFold) OR CONTAINS(c.searchFold, ' + name + '))';
}

/** The same for a row saved before the folded key existed: as typed, field by field, until the clock writes its key. */
function oldSearchClause(name: string): string {
  return ' AND (IS_DEFINED(c.searchFold)' +
    ' OR CONTAINS(c.title, ' + name + ', true) OR CONTAINS(c.description, ' + name + ', true)' +
    ' OR CONTAINS(c.category, ' + name + ', true)' +
    ' OR EXISTS(SELECT VALUE t FROM t IN c.tags WHERE CONTAINS(t, ' + name + ', true)))';
}

/** A listing as it is stored: with the popularity the catalog orders by. */
function withPopularity(listing: Listing): Listing {
  return withListingSearchKey({ ...listing, popularity: popularity(listing) });
}

/**
 * A listing as it is stored: with its searchable words folded once into one
 * field (searchFold: lowercase, no accents), so a search reads one field with a plain CONTAINS
 * instead of lowercasing four of them, tags through a subquery, on every row
 * it scans. Lines apart, so a word never matches across two fields - a search
 * word never holds whitespace. Written on every save that can change the text;
 * http.ts strips it from every answer, as it does a user's.
 */
function withListingSearchKey<T extends Listing>(listing: T): T {
  const words = [listing.title, listing.description, listing.category, ...(listing.tags ?? [])];
  // The key's first version, which kept accents, goes: nothing reads it now.
  const { searchKey: _was, ...kept } = listing as T & { searchKey?: string };
  return { ...(kept as unknown as T), searchFold: foldText(words.filter((word) => typeof word === 'string').join('\n')) };
}

/** What writeChecked sends: a listing carries its search key; any other document goes as it is. */
function stamped<T extends { id: string }>(name: string, doc: T): T {
  return name === 'listings' ? withListingSearchKey(doc as unknown as Listing) as unknown as T : doc;
}

/** The clause for one sort, falling back to newest for anything unrecognised. */
function catalogOrder(sort: string | undefined): string {
  // Own keys only: `?sort=constructor` read Object's constructor off the
  // prototype and wrote its source text into the statement.
  return (sort && Object.hasOwn(CATALOG_ORDER, sort) && CATALOG_ORDER[sort]) || CATALOG_ORDER.newest!;
}

/** How long an account may take to be written after its email and handle were reserved. */
const UNDER_WAY_MS = 60_000;

/** An `identifiers` document: the id is the normalised email or phone. */
interface IdentifierReservation {
  id: string;
  userId: string;
  /** Only on a `@handle` row: true when the handle belongs to a storefront. */
  isStore?: boolean;
  /** On a store handle: set when the store is the account's forwarder or studio, not its shop. */
  service?: StoreKind;
}

function isConflict(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 409;
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 404;
}

/**
 * For deletes: already gone is what was asked for; anything else is a delete
 * that did not happen, and saying it did would leave somebody's data behind.
 */
function ignoreMissing(error: unknown): void {
  if (!isNotFound(error)) throw error;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * The account's searchable words, folded once, as people search for them:
 * its name, handle, shop name, shop handle and bio. Never its email or phone.
 */
function withSearchKey<T extends User>(user: T): T {
  const words = [user.displayName, user.username, user.sellerProfile?.storefrontName, user.sellerProfile?.username,
    user.sellerProfile?.bio].filter((word): word is string => typeof word === 'string' && word.length > 0);
  const { searchKey: _was, ...kept } = user as T & { searchKey?: string };
  return { ...(kept as unknown as T), searchFold: foldText(words.join('\n')) };
}
