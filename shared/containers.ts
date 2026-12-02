/**
 * Cosmos DB physical schema, as data.
 *
 * The provisioning script and the Cosmos repository both read this, so the
 * partition keys used at query time can never drift from the ones the
 * containers were actually created with.
 */

export const DATABASE_NAME = 'figmark';

/**
 * The free tier grants 1000 RU/s. Provisioning it as *shared* database
 * throughput means every container draws from that one pool and we stay inside
 * the free allowance. A shared-throughput database allows up to 25 containers,
 * which is the ceiling on what may be defined below.
 */
export const SHARED_THROUGHPUT_RU = 1000;

export interface ContainerDefinition {
  name: string;
  /** Cosmos partition key path, e.g. `/sellerId`. */
  partitionKeyPath: string;
  /** Why this key: kept next to the definition so the trade-off stays visible. */
  rationale: string;
  /** Properties excluded from indexing to keep RU cost down on writes. */
  excludedPaths?: string[];
  /** Composite indexes required by the queries we know we will run. */
  compositeIndexes?: Array<Array<{ path: string; order: 'ascending' | 'descending' }>>;
  /** Unique constraints scoped to a partition. */
  uniqueKeyPaths?: string[][];
  /** Optional TTL default in seconds; -1 enables TTL without expiring items. */
  defaultTtlSeconds?: number;
}

export const CONTAINERS = {
  users: {
    name: 'users',
    partitionKeyPath: '/id',
    rationale:
      'Point reads by user id dominate. Note the absence of a unique key on the identifier fields: Cosmos enforces unique keys within a logical partition, and with /id as the partition key every user is alone in its own partition, so such a constraint would guarantee nothing. Global uniqueness is enforced by the `identifiers` reservation container instead.',
    // Read whole by id; no query filters or sorts on these. The part fields
    // are listed too for rows not yet moved into `userParts`.
    excludedPaths: [
      '/verification/*', '/buyerTrust/*', '/sellerTrust/*', '/notificationPrefs/*', '/standing/*',
      '/challenges/*', '/reversalDetails/*', '/tradeOverride/*', '/bio/?', '/coverUrl/?',
      '/messageBlocks/*', '/mutedThreads/*', '/invitedBy/*',
      '/collection/*', '/collectionGroups/*', '/shareOpens/*', '/shareLog/*', '/invitees/*',
      '/referrals/*', '/affiliateOrderIds/*', '/affiliateLinks/*', '/clientDevices/*',
      '/pushEndpoints/*', '/profitTemplates/*', '/savedCalcs/*', '/podiums/*',
    ],
  },
  userParts: {
    name: 'userParts',
    partitionKeyPath: '/userId',
    rationale:
      'The parts of an account that only grow - the collection and its shelves, share and invite logs, affiliate records, push endpoints, devices, calculator sheets - one document per part, all in the account\'s own partition. Off the `users` row so the row stays small and far from the 2 MB item limit, and so saving a collection card and turning on notifications write different documents with their own etags instead of contending for one. Read together with a single-partition query.',
    excludedPaths: [
      '/collection/*', '/collectionGroups/*', '/shareOpens/*', '/shareLog/*', '/invitees/*',
      '/referrals/*', '/affiliateOrderIds/*', '/affiliateLinks/*', '/clientDevices/*',
      '/profitTemplates/*', '/savedCalcs/*',
    ],
  },
  identifiers: {
    name: 'identifiers',
    partitionKeyPath: '/id',
    rationale:
      'Reservation records making sign-in identifiers globally unique. The document id is the normalised identifier (lowercased email, or E.164 phone), so a create either succeeds or conflicts (409). One row per identifier means an account with both an email and a phone reserves both, and sign-in by either is a point read rather than a cross-partition query.',
  },
  listings: {
    name: 'listings',
    partitionKeyPath: '/sellerId',
    rationale:
      'Storefront pages and seller dashboards read one seller at a time. The unified catalog is a cross-partition query, which is the accepted cost of keeping storefronts single-partition.',
    excludedPaths: ['/description/?', '/photos/*', '/viewLog/*'],
    compositeIndexes: [
      [
        { path: '/status', order: 'ascending' },
        { path: '/createdAt', order: 'descending' },
      ],
      [
        { path: '/category', order: 'ascending' },
        { path: '/priceMinor', order: 'ascending' },
      ],
    ],
  },
  lots: {
    name: 'lots',
    partitionKeyPath: '/sellerId',
    rationale: 'Lots are always listed and managed in the context of their seller.',
    excludedPaths: ['/description/?', '/stageHistory/*'],
  },
  orders: {
    name: 'orders',
    partitionKeyPath: '/lotId',
    rationale:
      'Generating a lot manifest is the hot path and becomes a single-partition read. Buyer order history is cross-partition; revisit with a materialised view if it gets hot.',
    // What an order records about itself - its timeline, photos, payments,
    // shipment - is read with the order and never searched by.
    excludedPaths: [
      '/stageHistory/*', '/photos/*', '/checkpoints/*', '/customTicks/*', '/preLotRoute/*',
      '/payments/*', '/credits/*', '/addOns/*', '/shipment/*', '/hold/*', '/paymentClaim/*',
      '/reversal/*', '/priceChange/*', '/detailsCheck/*', '/affiliate/*', '/itemName/?', '/cancelReason/?',
    ],
    compositeIndexes: [
      [
        { path: '/buyerId', order: 'ascending' },
        { path: '/createdAt', order: 'descending' },
      ],
    ],
  },
  reviews: {
    name: 'reviews',
    partitionKeyPath: '/subjectId',
    rationale:
      'Reviews are read as "everything written about this user", which is exactly one partition.',
    uniqueKeyPaths: [['/orderId', '/direction']],
  },
  wants: {
    name: 'wants',
    partitionKeyPath: '/buyerId',
    rationale:
      'A person reads their own hunts as a list, which is one partition. The board itself is a cross-partition query, the same accepted cost as the unified catalog - and for the same reason: the other read is the one worth keeping cheap.',
    excludedPaths: ['/details/?'],
    compositeIndexes: [
      [
        { path: '/status', order: 'ascending' },
        { path: '/createdAt', order: 'descending' },
      ],
    ],
  },
  wantOffers: {
    name: 'wantOffers',
    partitionKeyPath: '/wantId',
    rationale:
      'A hunt and every answer to it are read together, which is exactly one partition. One answer per seller, enforced by the unique key rather than by remembering to check.',
    uniqueKeyPaths: [['/sellerId']],
  },
  wantSeekers: {
    name: 'wantSeekers',
    partitionKeyPath: '/wantId',
    rationale:
      'Everybody waiting on one hunt is read together - to count them, and to tell them when it is answered. One per person, enforced by the unique key rather than by remembering to check.',
    uniqueKeyPaths: [['/userId']],
  },
  notifications: {
    name: 'notifications',
    partitionKeyPath: '/userId',
    rationale:
      'Read as "everything waiting for me", which is exactly one partition. Written at the moment something happens rather than derived from a read cursor per person per kind, which is a query that gets slower as the app grows. Expires 90 days after its last write: the bell shows the newest forty, so an older notice is only taking up space.',
    // The words are shown, never searched.
    excludedPaths: ['/title/?', '/body/?', '/link/?', '/actors/*'],
    defaultTtlSeconds: 90 * 24 * 60 * 60,
  },
  storeReviews: {
    name: 'storeReviews',
    partitionKeyPath: '/subjectId',
    rationale:
      'Opinions left on somebody\'s page, read as "everything said about this account", which is exactly one partition. Separate from `reviews` because these are not earned by a transaction and must never be averaged in with the ones that are - and because the unique key differs: one per author here, one per order there.',
    uniqueKeyPaths: [['/authorId']],
  },
  waitlist: {
    name: 'waitlist',
    partitionKeyPath: '/listingId',
    rationale:
      'A full pre-order and everyone waiting on it are read together - to count the waitlist, to show the seller who is waiting, and to accept or reject them - which is exactly one partition. One entry per person per pre-order, by its id rather than a unique key, so somebody turned away can join again on the same document.',
  },
  routes: {
    name: 'routes',
    partitionKeyPath: '/sellerId',
    rationale:
      'A route is a template a shop writes once and reuses on every lot, so the only read is "show me mine" - one partition, a handful of documents, never browsed by anyone else. The steps ride inside the document rather than in a container of their own: they are only ever read as a whole list, in order, and a second container would buy nothing but a join.',
    // Step descriptions are prose nobody queries by.
    excludedPaths: ['/steps/[]/description/?'],
  },
  postTemplates: {
    name: 'postTemplates',
    partitionKeyPath: '/sellerId',
    rationale:
      'A shop writes a handful of these and reads all of them every time it lists an item, which is one partition and one query. Nobody else ever reads somebody\'s templates - they are the shop\'s own stationery, not a catalog.',
    excludedPaths: ['/description/?', '/preLotRoute/*'],
  },
  powerSales: {
    name: 'powerSales',
    partitionKeyPath: '/sellerId',
    rationale:
      'A shop reads its own scheduled sales as a list, and the runner that posts them reads one at a time. Both are one partition. Nobody browses other shops\' sale plans, which is the only read this key would make expensive.',
    // `[]` for the array, not `*`: a wildcard only ever terminates a Cosmos
    // indexing path, so `/items/*/description/?` is a syntax error and the
    // container it is attached to simply never gets created. It failed exactly
    // that way on the deployed database, and nothing before then said so.
    excludedPaths: ['/items/[]/description/?'],
  },
  comments: {
    name: 'comments',
    partitionKeyPath: '/listingId',
    rationale: 'A listing page renders every comment on that listing, which is exactly one partition.',
    excludedPaths: ['/body/?', '/authorName/?', '/reactions/*'],
  },
  likes: {
    name: 'likes',
    partitionKeyPath: '/userId',
    rationale:
      "Partitioned by the liker so \"my bookmarks\" is a single-partition read. Per-listing counts live denormalised on the listing itself rather than being counted here.",
    uniqueKeyPaths: [['/listingId']],
  },
  follows: {
    name: 'follows',
    partitionKeyPath: '/followerId',
    rationale:
      'The personalised feed asks "who does this user follow?", which is one partition. Follower counts are denormalised onto the seller profile.',
    uniqueKeyPaths: [['/sellerId']],
  },
  disputes: {
    name: 'disputes',
    partitionKeyPath: '/orderId',
    rationale: 'A dispute belongs to exactly one order and is always fetched with it.',
    excludedPaths: ['/evidence/*'],
  },
  posts: {
    name: 'posts',
    partitionKeyPath: '/channelId',
    rationale:
      "A channel thread and a forum are each exactly one partition, which is how both are read. The cross-partition query is the 'everyone I follow' feed, which is bounded by how many sellers a person follows and is the accepted cost of keeping the two thread views single-partition.",
    excludedPaths: ['/body/?'],
  },
  forums: {
    name: 'forums',
    partitionKeyPath: '/id',
    rationale:
      'A handful of rooms read as a list and opened one at a time. Partitioned by id because there is no other axis: a forum belongs to nobody.',
  },
  messages: {
    name: 'messages',
    partitionKeyPath: '/threadId',
    rationale:
      'A conversation is one partition, and the thread id is derived from the two handles rather than allocated, so either side addresses the same partition without a handshake. The inbox is a cross-partition query over the handles a person speaks as, which is a small set.',
    excludedPaths: ['/body/?'],
  },
  siteContent: {
    name: 'siteContent',
    partitionKeyPath: '/id',
    rationale:
      'Pages the operators write rather than the code - the Learn guide first - and the logs and queues kept as lists: the fee ledger by month, the audit trail by day. Each document is its own partition and is read whole by id, or as a range of ids for a log. TTL is enabled without a default, so a document can set its own expiry. It also holds the short-lived rows that used to have a `sessions` container to themselves - sign-out revocations (`revoked:<digest>`) and shared rate-limit counters (`rl:...`) - which are point reads by id with their own TTL, exactly this container\'s shape. Their prefixes sort apart from the `audit-` and `fee-ledger-` ranges, so a log read never sees them. Folding them in freed a slot under the 25-container ceiling for `serviceWork`.',
    // Read whole, never searched: only the id needs an index.
    excludedPaths: ['/data/*'],
    defaultTtlSeconds: -1,
  },
  serviceWork: {
    name: 'serviceWork',
    partitionKeyPath: '/storeId',
    rationale:
      'Everything a forwarder or artist store does that grows without bound - shipping requests customers send a forwarder, payment links an artist issues for custom work, and the jobs those become - one partition per store (`forwarder:<ownerId>` or `artist:<ownerId>`), so a store console, worked by every member of its team, is one single-partition query. The store itself stays on the owner\'s `users` row; its work does not, because that row has a 2 MB ceiling a busy store would reach. "My requests" for a customer is cross-partition by `customerId`, which the composite index below keeps cheap, and is bounded by how much one person orders.',
    // Briefs, addresses, parcel lists, photos and timelines are read with the
    // document and never searched by.
    excludedPaths: ['/details/*', '/brief/?', '/photos/*', '/history/*', '/payments/*'],
    compositeIndexes: [
      [
        { path: '/customerId', order: 'ascending' },
        { path: '/createdAt', order: 'descending' },
      ],
      [
        { path: '/type', order: 'ascending' },
        { path: '/createdAt', order: 'descending' },
      ],
    ],
  },
} as const satisfies Record<string, ContainerDefinition>;

export const CONTAINER_LIST: ContainerDefinition[] = Object.values(CONTAINERS);

/**
 * Containers the schema no longer defines, which still count towards the
 * 25-container ceiling until they are deleted from the database.
 *
 * `npm run azure:provision` copies whatever is still live out of each one and
 * then deletes it, before it creates anything new - so the slot is free by the
 * time the container that replaces it is created.
 */
/**
 * Containers whose data has no further use: dropped, contents and all, the
 * next time the API starts - before any new container is created, since the
 * database holds at most 25. `pledges` held the free "I'm in" pledges of the
 * first group pre-orders, removed in favour of the waitlist.
 */
export const DROPPED_CONTAINERS = ['pledges'] as const;

export const RETIRED_CONTAINERS = [
  {
    name: 'sessions',
    /** Where its rows went. */
    movedTo: 'siteContent',
    /**
     * Revocations are copied under `revoked:<digest>` with what is left of
     * their TTL. Rate-limit counters are not copied: each is a window of at
     * most a day that simply starts again.
     */
    revocationPrefix: 'revoked:',
  },
] as const;

/** Blob container holding listing and condition photos. */
export const PHOTO_CONTAINER_NAME = 'listing-photos';
/**
 * Blob container holding photos sent in chats. Never publicly readable: the API
 * streams a photo only to the two handles in the thread it was sent in.
 */
export const CHAT_PHOTO_CONTAINER_NAME = 'chat-photos';
/** Blob container holding dispute evidence. Never publicly readable. */
export const EVIDENCE_CONTAINER_NAME = 'dispute-evidence';

/**
 * A container definition as the Cosmos SDK wants it.
 *
 * Shared by the provisioning script and the API, because a container the code
 * knows how to query is a container the code should be able to create: the two
 * had drifted once already, and the symptom was a screen that answered every
 * request with a 500 until somebody remembered to re-provision by hand.
 */
export function containerBody(definition: ContainerDefinition): Record<string, unknown> {
  const body: Record<string, unknown> = {
    id: definition.name,
    partitionKey: { paths: [definition.partitionKeyPath] },
    indexingPolicy: {
      indexingMode: 'consistent',
      automatic: true,
      includedPaths: [{ path: '/*' }],
      excludedPaths: [
        { path: '/"_etag"/?' },
        ...(definition.excludedPaths ?? []).map((path) => ({ path })),
      ],
      ...(definition.compositeIndexes ? { compositeIndexes: definition.compositeIndexes } : {}),
    },
  };
  if (definition.uniqueKeyPaths) {
    body.uniqueKeyPolicy = { uniqueKeys: definition.uniqueKeyPaths.map((paths) => ({ paths })) };
  }
  if (definition.defaultTtlSeconds !== undefined) body.defaultTtl = definition.defaultTtlSeconds;
  return body;
}
