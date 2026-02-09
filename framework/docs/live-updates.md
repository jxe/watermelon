# Live Updates

Watermelon provides automatic live updates --- when data changes in the database, all connected clients see the update without refreshing. This works through a pipeline of change notification, SSE invalidation, and client-side refetch.

## Architecture Overview

```
Mutation (client-side: optimistic update applied instantly)
    |
    v
POST to server --> Prisma call + pg_notify('watermelon_<table>', row_data)
    |
    v
PgListener (LISTEN on watermelon_* channels)
    |
    v
Row-level filtering (skip unrelated subscriptions)
    |
    v
SSE "invalidate" event to subscribed clients
    |
    v
Client refetches /api/* for affected route
    |
    v
TupleStore applies patch --> reconcile optimistic ops
    |
    v
autoShape --> re-render with confirmed data
```

## Server Components

### LiveServer (`framework/plugin/live.ts`)

The SSE-based live server manages client connections and subscription routing:

- **SSE endpoint**: `GET /live?url=<page URL>` opens a persistent EventSource connection
- **Subscription derivation**: parses the page URL to derive subscriptions for the main page route and all frame query params (e.g., `?main=/channel/ch-1&profile=/user/u1`)
- **Subscription index**: reverse index from cache key to connected clients
- **Table index**: forward index from table name to subscription keys (for PgListener)
- **Invalidation broadcast**: when PgListener reports a change, sends `event: invalidate` to all clients subscribed to the affected route

The server does not cache query results or diff data --- it simply tells clients to refetch. This keeps the server stateless (aside from connection tracking) and avoids stale cache issues.

### PgListener (`framework/plugin/listener.ts`)

A dedicated Postgres connection that listens for change notifications:

```sql
LISTEN watermelon_message;
LISTEN watermelon_channel;
-- etc for each table referenced by routes
```

When a notification arrives:
1. Parse the payload to get `table` and affected `row` data
2. Find subscriptions that reference this table (via LiveServer's table index)
3. **Row-level filter**: skip subscriptions whose bound params don't match the affected row
4. Call `broadcastInvalidation()` for matching subscriptions

### Row-Level Filtering

Not every subscription needs to invalidate when a row changes. If a message is created in `channel-A`, subscriptions for `channel-B` are unaffected.

The listener compares the notification payload against each subscription's resolved bindings:

```typescript
// Notification: { table: 'message', row: { channelId: 'ch-A' } }
// Subscription: /channel/:channelId with params { channelId: 'ch-B' }
// -> Skip (channelId doesn't match)

// Subscription: /channel/:channelId with params { channelId: 'ch-A' }
// -> Invalidate (channelId matches)
```

If the notification doesn't include the filtered column, the subscription is conservatively invalidated.

## Client Components

### Hydration (`framework/runtime/react/hydrate.ts`)

On page load, the client:

1. Reads `window.__WATERMELON__` (pattern, params, rawRows, nestingTree, clauseMeta)
2. Dynamically imports the page module
3. Runs `autoShape(nestingTree, rawRows)` client-side to verify it matches server output
4. Initializes the router with route data
5. Renders with `hydrateRoot` --- the `App` component creates a `TupleStore` and binds mutations with optimistic update support
6. Opens an SSE connection for the current page URL

### LiveUpdateManager (`framework/runtime/react/liveUpdates.ts`)

A singleton that manages the SSE connection:

- **Single EventSource** per page, derived from the current URL (including frame query params)
- **Reconnects** on client-side navigation (new URL = new connection)
- **Handler registry**: components register refetch callbacks keyed by pattern + params
- On `invalidate` event, calls the matching handler which refetches `/api/*` and applies the server patch

### TupleStore (`framework/runtime/react/tupleStore.ts`)

The client-side store holds rawRows and re-derives shaped data locally:

- Stores base `rawRows` (from server)
- Layers optimistic ops on top (creates, updates, deletes from pending mutations)
- Runs `autoShape` to produce component props
- Uses `useSyncExternalStore` for efficient React integration
- Reconciles optimistic ops when server patches arrive

### useLiveData Hook (`framework/runtime/react/useLiveData.ts`)

The `App` component uses this hook to manage live data:

```typescript
function useLiveData(opts: {
  pattern, params, rawRows, nestingTree, clauseMeta
}): { data: any; tupleStore: TupleStore }
```

- Creates a `TupleStore` from the initial rawRows and nesting metadata
- Registers a refetch handler with the LiveUpdateManager for the route pattern + params
- On invalidation, refetches `/api/*` and calls `tupleStore.applyServerPatch()` with the new rawRows
- Returns current auto-shaped data and the TupleStore (for mutation binding)

### Frame Live Updates

Client-side Frames create their own TupleStore and register their own refetch handler with the LiveUpdateManager. Since the SSE connection is derived from the full page URL (including frame query params), invalidation events for frame routes are automatically delivered.

## Enabling Live Updates

### Server Setup

Live updates are configured automatically by the Watermelon Vite plugin. When `DATABASE_URL` is set in your environment, the plugin sets up the pg pool, PgListener, and LiveServer internally. No manual setup is needed.

### Client Setup

The Vite plugin automatically generates the client entry, registering page modules from `routes/` for dynamic import. The `window.__WATERMELON_PAGES__` map and hydration script are injected by the plugin --- no manual `client.ts` is needed.

## Data Flow Example

1. User A views `/channel/ch-1` --- SSR renders the page, client hydrates and opens SSE connection
2. User B sends a message in `ch-1` --- `mutations.sendMessage()` optimistically inserts a row, then POSTs to server
3. User B sees the message **instantly** (optimistic update)
4. Server executes `prisma.message.create()` and `pg_notify('watermelon_message', { channelId: 'ch-1', ... })`
5. PgListener receives notification, finds subscriptions for `/channel/ch-1`
6. LiveServer sends `event: invalidate` to User A and User B via SSE
7. Both clients refetch `/api/channel/ch-1`, receive fresh rawRows
8. Both clients' TupleStores apply the server patch, reconcile optimistic ops, run `autoShape`
9. React re-renders with the confirmed data (User B's optimistic message is seamlessly replaced with the real one)

All of this happens automatically --- no manual refetch or polling needed.

## Primary Keys

The framework relies on primary keys for optimistic update reconciliation:

1. Parses `@id` from your Prisma schema
2. Automatically includes the PK column in every query
3. Uses the PK column for optimistic create/update/delete matching

Components don't need special handling for PKs --- they're just regular fields in the auto-shaped data.

## Known Limitations

- **No composite PK support**: only single-column `@id` is supported, not `@@id`
- **Full refetch on invalidation**: clients refetch the entire route's data on invalidation, not granular per-alias patches (simpler implementation, works well for typical view sizes)
- **Optimistic reconciliation timing**: rapid successive creates may briefly show apparent duplicates during the window between the optimistic insert and the server confirmation (see [Optimistic Updates](./optimistic-updates.md))
