# Mutations

Mutations in Viewpoint are **isomorphic** --- the same declaration works server-side (direct Prisma call + change notification) and client-side (POST to auto-registered endpoint). Mutations are co-located with page components and are directly callable functions.

## Declaring Mutations

Export a `mutations` object from your page file alongside `shape` and the default component:

```typescript
// pages/channel.$channelId.tsx
import { mutate, type RouteProps } from '../generated/views.types'

export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}

export default function Channel({ channel, message }: RouteProps['/channel/:channelId']) {
  // ...
}
```

## The `mutate()` Function

`mutate()` creates a mutation descriptor that's also a directly callable function:

```typescript
mutate(table, operation, argsFn)
```

- **`table`** --- Prisma model name (e.g., `'message'`, `'user'`)
- **`operation`** --- Prisma operation (`'create'`, `'update'`, `'delete'`, `'upsert'`)
- **`argsFn`** --- function that receives route params and user input, returns Prisma args

### Type Safety

The `mutate` export from your generated types file is pre-bound to your Prisma TypeMap:

```typescript
import { mutate } from '../generated/views.types'

// TypeScript enforces that the return value matches Prisma.MessageCreateArgs
export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: 'user-1' },
    })
  ),
}
```

If you return an object that doesn't match the expected Prisma args structure, TypeScript will error.

## Calling Mutations from Components

Mutations are directly callable --- no hooks needed:

```tsx
export default function Channel({ channelId, messages }: Props) {
  const [text, setText] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setText('')
    await mutations.sendMessage({ body: text, authorId: 'user-1' })
  }

  return (
    <form onSubmit={handleSubmit}>
      <input value={text} onChange={e => setText(e.target.value)} />
      <button type="submit">Send</button>
    </form>
  )
}
```

The input type is inferred from the `argsFn` parameter, so `mutations.sendMessage({ body, authorId })` is fully typed.

## How It Works

### Server-Side

When a page module exports `mutations`, the server automatically registers POST endpoints:

```
POST /api/channel/:channelId/sendMessage
```

The endpoint:
1. Deserializes the request body as the mutation's input type
2. Calls `argsFn(params, input)` to build Prisma args
3. Executes `prisma.message.create(args)`
4. Sends `pg_notify('viewpoint_message', payload)` with the affected row data
5. Returns the result as JSON

### Client-Side

During hydration, `bindMutations()` patches each mutation so calling it both applies an **optimistic update** and POSTs to the auto-registered endpoint:

```typescript
// What happens when you call mutations.sendMessage({ body: 'Hello' })
// 1. Optimistic: TupleStore inserts a new message tuple immediately
// 2. POST: fetch('/api/channel/ch-1/sendMessage', { body, authorId })
// 3. On error: optimistic tuple is rolled back
```

The route params (e.g., `channelId: 'ch-1'`) come from the hydration context --- you only pass the user input. The TupleStore is provided automatically by the framework during hydration.

## Optimistic Updates

Mutations are **optimistic by default**. When you call a mutation, the UI updates instantly --- before the server responds:

1. The framework derives a tuple from your `argsFn` result and inserts it into the local tuple store
2. `autoShape` + your `shape` function run client-side, producing updated props
3. React re-renders immediately with the new data visible
4. The POST to the server happens in parallel
5. When the server confirms via WebSocket, the optimistic data is silently replaced with real data

If the POST fails, the optimistic change is automatically rolled back.

See [Optimistic Updates](./optimistic-updates.md) for the full details on reconciliation, error handling, and known limitations.

## Live Updates

After a mutation executes on the server:

1. **pg_notify** sends a notification on `viewpoint_<table>` with the affected row data
2. **PgListener** receives the notification and checks which cached views might be affected
3. Affected views are re-queried and diffed against the cache
4. **WebSocket** broadcasts the updated tuples to subscribed clients
5. The client's **TupleStore** applies the server patch, reconciles any pending optimistic ops, and re-derives shaped data via `autoShape` + `shape`
6. React re-renders with the confirmed data

This means after `sendMessage()` resolves, the new message automatically appears for **all** users viewing that channel --- the sender saw it immediately (optimistic), and other users see it as soon as the WebSocket patch arrives.

## Mutation Operations

Supported Prisma operations:

| Operation | Description |
|-----------|-------------|
| `create` | Insert a new row |
| `update` | Update an existing row |
| `delete` | Delete a row |
| `upsert` | Insert or update based on unique constraint |

## Route Params in argsFn

The `argsFn` receives the current route's params as its first argument:

```typescript
mutate('message', 'create',
  (params, input: { body: string }) => ({
    data: {
      channelId: params.channelId,  // from /channel/:channelId
      body: input.body,
      authorId: input.authorId,
    },
  })
)
```

This lets mutations reference the current context (channel, workspace, user, etc.) without the component needing to pass it explicitly.

## Error Handling

If a mutation fails, the promise rejects with an error. Handle it in your component:

```tsx
const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault()
  try {
    await mutations.sendMessage({ body: text, authorId: 'user-1' })
    setText('')
  } catch (err) {
    console.error('Failed to send message:', err)
    // Show error UI
  }
}
```

## Codegen

To get the typed `mutate` function, run codegen with the `--prisma` and `--framework` flags:

```bash
npx tsx src/codegen.ts example/routes.ts example/schema.prisma example/generated/views.types.ts \
  --prisma ../generated/prisma/client \
  --framework ../../src
```

This generates:

```typescript
import { createMutate } from '../../src'
import type { Prisma } from '../generated/prisma/client'

export const mutate = createMutate<Prisma.TypeMap>()
```

The `mutate` function is now bound to your app's Prisma types, giving you full type inference for model names, operations, and args.
