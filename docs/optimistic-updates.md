# Optimistic Updates

Mutations in Viewpoint are **optimistic by default**. When you call a mutation, the UI updates instantly --- before the server confirms the change. No extra code, no pending states, no manual cache updates. The framework derives an optimistic tuple from your mutation descriptor and applies it to the local tuple store immediately.

## How It Works

```
User calls mutation(input)
    |
    v
argsFn(params, input) --> Prisma args
    |
    +------> TupleStore.pushOptimistic()
    |           --> derive tuple from args.data
    |           --> insert into local tuple store
    |           --> autoShape --> instant re-render
    |
    +------> POST /api/.../mutationName (in parallel)
                |
                v
            Server executes Prisma call + pg_notify
                |
                v
            PgListener --> revalidate --> WS broadcast
                |
                v
            TupleStore.applyServerPatch()
                --> replace base tuples with server data
                --> reconcile optimistic ops (remove confirmed)
                --> autoShape --> re-render with real data
```

The key insight: the POST and the optimistic update happen **simultaneously**. The user sees the result immediately, and when the server confirms (typically within milliseconds), the optimistic data is silently replaced with real server data.

## Zero-Config

No changes to your mutation declarations are needed. This mutation:

```typescript
export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}
```

...is already optimistic. When `mutations.sendMessage({ body: 'Hello', authorId: 'u1' })` is called:

1. The framework reads the `data` fields from `argsFn` (`channelId`, `body`, `authorId`)
2. A temporary tuple is created with those fields plus a placeholder PK
3. The tuple is inserted into the `message` clause's local tuple array
4. `autoShape` runs, producing updated props
5. React re-renders immediately with the new message visible

## What Gets Optimistic Treatment

The framework handles different mutation operations:

| Operation | Optimistic Behavior |
|-----------|-------------------|
| `create` | New tuple inserted with temp PK. Missing fields (server defaults, timestamps) are `null`. |
| `update` | Existing tuple found by PK from `where`, merged with `data` fields. |
| `delete` | Existing tuple removed by PK from `where`. |

If the mutation targets a table that isn't referenced in the current view's clauses, no optimistic update occurs --- the server patch will update the data when it arrives.

## Client-Side Tuple Store

The optimistic update system is built on the `TupleStore` --- a client-side store that holds the same raw tuples the server uses, runs `autoShape` locally, and layers optimistic operations on top.

```
Base tuples (from server)
    + optimistic creates (appended)
    + optimistic updates (merged)
    - optimistic deletes (filtered)
    |
    v
autoShape(nestingTree, mergedRawRows, mergedTuples)
    |
    v
React component props
```

The TupleStore uses React's `useSyncExternalStore` for efficient re-rendering --- only subscribers whose data actually changed will re-render.

## Reconciliation

When the server's WebSocket patch arrives with the real data, the framework reconciles optimistic ops:

**Creates**: The framework checks if any server row matches all the non-PK fields you provided in the mutation's `data`. If a match is found, the optimistic op is considered confirmed and removed. The real server row (with the actual PK, timestamps, and any server-generated fields) takes over.

**Updates**: The framework checks if the server row with the matching PK now reflects the updated values. If so, the op is confirmed and removed.

**Deletes**: The framework checks if the row is absent from the server data. If so, the op is confirmed and removed.

**Unconfirmed ops survive** --- if you fire multiple rapid mutations, earlier server patches won't remove ops from later mutations. Each op is reconciled independently when its own server confirmation arrives.

## Error Handling and Rollback

If the mutation POST fails (network error, server error, validation failure), the optimistic op is **automatically rolled back**:

```typescript
const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault()
  try {
    // Optimistic update happens immediately before await
    await mutations.sendMessage({ body: text, authorId: 'user-1' })
    setText('')
  } catch (err) {
    // Optimistic update is already rolled back at this point
    console.error('Failed to send:', err)
  }
}
```

The rollback removes the optimistic tuple, re-runs `autoShape`, and the UI reverts to its previous state.

## Hydration Data

The server sends raw tuples alongside shaped data during SSR:

```typescript
window.__VIEWPOINT__ = {
  pattern: '/channel/:channelId',
  params: { channelId: 'ch-1' },
  data: { /* shaped data for SSR */ },
  tuples: { /* per-clause tuples with _pk */ },
  rawRows: { /* per-clause raw DB rows */ },
  nestingTree: { /* join structure for autoShape */ },
  clauseMeta: [ /* table/PK/column info for optimistic mutation derivation */ ],
}
```

On hydration, the client verifies that `autoShape(nestingTree, rawRows, tuples)` produces the same result as the server, then takes over with the TupleStore for all subsequent updates.

## Known Limitations

- **Placeholder values**: Optimistic creates use `null` for server-generated fields (auto-increment IDs, `createdAt` timestamps, database defaults). Your components should handle `null` gracefully for these fields. The real values arrive with the server patch.
- **Rapid creates**: If you fire multiple creates in quick succession, earlier server patches may not match later optimistic ops (since reconciliation uses field matching). The unmatched ops survive until their own patch arrives, which may briefly show apparent duplicates. In practice the latency is low enough that this is imperceptible.
- **Table must be in the view**: Optimistic updates only work for mutations targeting tables that appear as clauses in the current route's view. Cross-route optimistic updates are not supported.
- **Batch operations**: `createMany`, `updateMany`, and `deleteMany` are not optimistically applied (the framework doesn't know how to derive individual tuples from batch args).
