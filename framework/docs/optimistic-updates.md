# Optimistic Updates

Mutations in Watermelon are **optimistic by default**. When you call a mutation, the UI updates instantly --- before the server confirms the change. No extra code, no pending states, no manual cache updates. The framework derives an optimistic row from your mutation descriptor and applies it to the local TupleStore immediately.

## How It Works

```
User calls mutation(input)
    |
    v
argsFn(params, input) --> Prisma args
    |
    +------> TupleStore.pushOptimistic()
    |           --> derive rawRow from args.data
    |           --> insert into local store
    |           --> autoShape --> instant re-render
    |
    +------> POST /api/.../mutationName (in parallel)
                |
                v
            Server executes Prisma call + pg_notify
                |
                v
            PgListener --> SSE invalidation --> client refetch
                |
                v
            TupleStore.applyServerPatch()
                --> replace base rawRows with server data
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
2. A temporary rawRow is created with those fields plus a placeholder PK
3. The row is inserted into the `message` clause's local rawRows array
4. `autoShape` runs, producing updated props
5. React re-renders immediately with the new message visible

## What Gets Optimistic Treatment

The framework handles different mutation operations:

| Operation | Optimistic Behavior |
|-----------|-------------------|
| `create` | New row inserted with temp PK. Missing fields (server defaults, timestamps) are `null`. |
| `update` | Existing row found by PK from `where`, merged with `data` fields. |
| `delete` | Existing row removed by PK from `where`. |

If the mutation targets a table that isn't referenced in the current view's clauses, no optimistic update occurs --- the server patch will update the data when it arrives.

## Client-Side TupleStore

The optimistic update system is built on the `TupleStore` --- a client-side store that holds rawRows (the same Prisma results the server produces), runs `autoShape` locally, and layers optimistic operations on top.

```
Base rawRows (from server)
    + optimistic creates (appended)
    + optimistic updates (merged)
    - optimistic deletes (filtered)
    |
    v
autoShape(nestingTree, mergedRawRows)
    |
    v
React component props
```

The TupleStore uses React's `useSyncExternalStore` for efficient re-rendering --- only subscribers whose data actually changed will re-render.

## Reconciliation

When the server patch arrives (via SSE-triggered refetch) with the real data, the framework reconciles optimistic ops:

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

The rollback removes the optimistic row, re-runs `autoShape`, and the UI reverts to its previous state.

## Hydration Data

The server sends rawRows alongside shaped data during SSR:

```typescript
window.__WATERMELON__ = {
  pattern: '/channel/:channelId',
  params: { channelId: 'ch-1' },
  data: { /* shaped data for SSR */ },
  rawRows: { /* per-clause raw DB rows */ },
  nestingTree: { /* join structure for autoShape */ },
  clauseMeta: [ /* table/PK/column info for optimistic mutation derivation */ ],
}
```

On hydration, the client runs `autoShape(nestingTree, rawRows)` to verify it matches the server output, then takes over with the TupleStore for all subsequent updates.

## Known Limitations

- **Placeholder values**: Optimistic creates use `null` for server-generated fields (auto-increment IDs, `createdAt` timestamps, database defaults). Your components should handle `null` gracefully for these fields. The real values arrive with the server patch.
- **Rapid creates**: If you fire multiple creates in quick succession, earlier server patches may not match later optimistic ops (since reconciliation uses field matching). The unmatched ops survive until their own patch arrives, which may briefly show apparent duplicates. In practice the latency is low enough that this is imperceptible.
- **Table must be in the view**: Optimistic updates only work for mutations targeting tables that appear as clauses in the current route's view. Cross-route optimistic updates are not supported.
- **Batch operations**: `createMany`, `updateMany`, and `deleteMany` are not optimistically applied (the framework doesn't know how to derive individual rows from batch args).
