# Live Updates

Viewpoint provides automatic live updates --- when data changes in the database, all connected clients see the update without refreshing. This works through a pipeline of change notification, caching, diffing, and WebSocket broadcast.

## Architecture Overview

```
Mutation (client-side: optimistic update applied instantly)
    |
    v
POST to server --> Prisma call + pg_notify('viewpoint_<table>', row_data)
    |
    v
PgListener (LISTEN on viewpoint_* channels)
    |
    v
Row-level filtering (skip unrelated views)
    |
    v
Re-query affected views, diff against cache
    |
    v
WebSocket broadcast (tuples + rawRows to subscribers)
    |
    v
Client TupleStore applies patch --> reconcile optimistic ops
    |
    v
autoShape + shape --> re-render with confirmed data
```

## Server Components

### Tuple Cache (`src/cache.ts`)

The server maintains a cache of executed views:

- **Key**: route pattern + params (e.g., `/channel/:channelId?channelId=ch-1`)
- **Value**: raw tuples, shaped data, timestamp, and resolved clause bindings

The cache enables:
- Fast responses for repeated requests
- Diffing old vs new data after changes
- Row-level filtering (knowing which params a view was executed with)

### PgListener (`src/listener.ts`)

A dedicated Postgres connection that listens for change notifications:

```sql
LISTEN viewpoint_message;
LISTEN viewpoint_channel;
-- etc for each table referenced by routes
```

When a notification arrives:
1. Parse the payload to get `table` and affected `row` data
2. Find cached views that reference this table
3. **Row-level filter**: skip views whose bound params don't match the affected row
4. Re-execute matching views and diff against cached data
5. Update cache and call `onDiff` callback

### Row-Level Filtering

Not every cached view needs to update when a row changes. If a message is created in `channel-A`, views cached for `channel-B` are unaffected.

The listener compares the notification payload against each view's resolved bindings:

```typescript
// Notification: { table: 'message', row: { channelId: 'ch-A' } }
// Cached view: /channel/:channelId with params { channelId: 'ch-B' }
// -> Skip (channelId doesn't match)

// Cached view: /channel/:channelId with params { channelId: 'ch-A' }
// -> Revalidate (channelId matches)
```

### Tuple Diff (`src/diff.ts`)

After re-querying a view, the new tuples are diffed against the cached tuples:

```typescript
interface TupleDiff {
  added: Record<string, any>[]
  removed: Record<string, any>[]
  changed: { old: Record<string, any>; new: Record<string, any> }[]
}
```

Diffing uses the `_pk` (primary key) field that's automatically included in every tuple. Rows with new PKs are "added", missing PKs are "removed", and same-PK rows with different values are "changed".

### WebSocket Server (`src/ws.ts`)

Clients subscribe to routes via WebSocket:

```typescript
// Client -> Server
{ type: 'subscribe', pattern: '/channel/:channelId', params: { channelId: 'ch-1' } }

// Server -> Client (on data change)
{ type: 'patch', pattern: '/channel/:channelId', params: { channelId: 'ch-1' },
  tuples: { message: [...], author: [...] },
  rawRows: { message: [...], author: [...] } }
```

The WS server maintains:
- A map of connected clients and their subscriptions
- A reverse index from cache keys to subscribed clients

When `onDiff` is called, the server broadcasts the updated tuples and rawRows to all subscribers of that cache key. The client then runs `autoShape` + `shape` locally to derive the final component props.

## Client Components

### Hydration (`src/react/hydrate.ts`)

On page load, the client:

1. Reads `window.__VIEWPOINT__` (pattern, params, tuples, rawRows, nestingTree, clauseMeta)
2. Dynamically imports the page module
3. Verifies client-side shaping matches server by running `autoShape(nestingTree, rawRows, tuples)` + `shape()`
4. Initializes the router with tuple data
5. Renders with `hydrateRoot` --- the `App` component creates a `TupleStore` and binds mutations with optimistic update support
6. Subscribes to WebSocket for the current route

### TupleStore (`src/react/tupleStore.ts`)

The client-side tuple store holds raw tuples and re-derives shaped data locally:

- Stores base `tuples` and `rawRows` (from server)
- Layers optimistic ops on top (creates, updates, deletes from pending mutations)
- Runs `autoShape` + optional `shape` function to produce component props
- Uses `useSyncExternalStore` for efficient React integration
- Reconciles optimistic ops when server patches arrive

### useLiveData Hook (`src/react/useLiveData.ts`)

The `App` component uses this hook to manage live data:

```typescript
function useLiveData(opts: {
  pattern, params, tuples, rawRows, nestingTree, clauseMeta
}): { data: any; tupleStore: TupleStore }
```

- Creates a `TupleStore` from the initial tuples and nesting metadata
- Subscribes to WebSocket for the route pattern + params
- On `patch` message, calls `tupleStore.applyServerPatch()` with the new tuples
- Returns current auto-shaped data and the tupleStore (for mutation binding)

### Frame Live Updates

Frames emit data attributes during SSR:

```html
<div data-frame-pattern="/channel/:channelId" data-frame-params='{"channelId":"ch-1"}'>
  <!-- frame content -->
</div>
```

On hydration, `subscribeToFrames()` finds all frame elements and subscribes to their routes. When a patch arrives for a frame's route, the frame re-renders with the new data using `createRoot`.

## Enabling Live Updates

### Server Setup

Pass the required options to `createServer`:

```typescript
import { Pool } from 'pg'
import { createServer } from 'viewpoint/server'

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

const { app, wsServer, listener, cache } = createServer({
  routes,
  schema,
  prisma,
  pagesDir,
  pool,                    // Required for pg_notify
  connectionString: process.env.DATABASE_URL,  // For PgListener
})

// Handle WebSocket upgrades
server.on('upgrade', (req, socket, head) => {
  wsServer?.handleUpgrade(req, socket, head)
})

// Start listening for changes
await listener?.start()
```

### Client Setup

The client entry registers page modules for dynamic import:

```typescript
// example/client.ts
window.__VIEWPOINT_PAGES__ = {
  '/channel/:channelId': () => import('./pages/channel.$channelId'),
  '/workspace/:workspaceId': () => import('./pages/workspace.$workspaceId'),
  // ...
}
```

The Shell includes the hydration script:

```html
<script src="/client.js" type="module"></script>
```

## Data Flow Example

1. User A views `/channel/ch-1` --- SSR renders the page, client hydrates with tuples and subscribes via WS
2. User B sends a message in `ch-1` --- `mutations.sendMessage()` optimistically inserts a tuple, then POSTs to server
3. User B sees the message **instantly** (optimistic update)
4. Server executes `prisma.message.create()` and `pg_notify('viewpoint_message', { channelId: 'ch-1', ... })`
5. PgListener receives notification, finds cached view for `/channel/ch-1`
6. Re-queries the channel view, diffs tuples, updates cache
7. WS broadcasts `{ type: 'patch', pattern, params, tuples, rawRows }` to User A and User B
8. Both clients' TupleStores apply the server patch, reconcile optimistic ops, run `autoShape` + `shape`
9. React re-renders with the confirmed data (User B's optimistic message is seamlessly replaced with the real one)

All of this happens automatically --- no manual refetch or polling needed.

## Primary Keys

Live updates rely on primary keys to diff tuples. The framework:

1. Parses `@id` from your Prisma schema
2. Automatically includes the PK column in every query
3. Adds `_pk` to every tuple in the output
4. Uses `_pk` for add/remove/change detection in diffs

Shape functions don't need to use `_pk` --- it's there for the framework's internal diffing.

## Known Limitations

- **No cache eviction**: the server cache grows unbounded (no LRU/TTL yet)
- **No composite PK support**: only single-column `@id` is supported, not `@@id`
- **Full tuple broadcast**: patches send the full tuples/rawRows for all aliases, not granular per-alias diffs (simpler reconciliation, same bandwidth as before)
- **Optimistic reconciliation timing**: rapid successive creates may briefly show apparent duplicates during the window between the optimistic insert and the server confirmation (see [Optimistic Updates](./optimistic-updates.md))
