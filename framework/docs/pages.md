# Pages

Page components are the UI layer of Eggplant. Each page module exports a **default component** that receives auto-shaped data as props, and an optional **mutations** object for data modification.

## Auto-Shape

The framework automatically nests flat tuples into hierarchical JSON based on the join structure in your datalog view. Data arrives already nested with proper column names.

Given this view:

```
channel(id: $channelId, name, topic)
message(channelId: $channelId, id, body, authorId: ?authorId, createdAt)
author: user(id: ?authorId, name, avatar)
```

Auto-shape produces:

```json
{
  "channel": { "id": "ch-1", "name": "general", "topic": "..." },
  "message": [
    {
      "id": "msg1", "channelId": "ch-1", "body": "Hello",
      "authorId": "u1", "createdAt": "2026-02-03T09:00:00Z",
      "author": { "id": "u1", "name": "Alice", "avatar": "AC" }
    }
  ]
}
```

Key properties of auto-shape:

- **Field names are column names** from the schema (`body`, not `messageBody`)
- **Primary keys included** as real fields (`id`)
- **Param-filtered columns included** (e.g., `channelId` on message)
- **Cardinality detected automatically**: PK-filtered or PK-joined clauses become singular objects; others become arrays
- **Children nested by join graph**: shared variables determine parent-child relationships

## Page Component Structure

A page module only needs a default component:

```typescript
// routes/workspace.$workspaceId.tsx
import React from 'react'
import type { RouteProps } from '../generated/eggplant.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) {
  return <div>...</div>
}
```

Any transforms like sorting can be done directly in the component:

```typescript
// routes/channel.$channelId.tsx
import { mutate, type RouteProps } from '../generated/eggplant.types'

export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}

export default function Channel({ channel, message }: RouteProps['/channel/:channelId']) {
  const messages = [...message].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
  return <div>...</div>
}
```

## File Resolution

Page components are resolved from the `routes/` directory. The route pattern maps to a filename using dots as separators and `$` prefixes for parameters:

| Route pattern | Filename |
|---|---|
| `/workspace/:workspaceId` | `workspace.$workspaceId.tsx` |
| `/channel/:channelId` | `channel.$channelId.tsx` |
| `/channel/:channelId/message/:messageId` | `channel.$channelId.message.$messageId.tsx` |
| `/user/:userId` | `user.$userId.tsx` |

The framework tries extensions in order: `.tsx`, `.ts`, `.jsx`, `.js`.

If you provide a `page` field in the route entry, that name is used instead of the auto-derived one.

## Typing

Import the generated `RouteProps` interface to type auto-shaped data:

```typescript
import type { RouteProps } from '../generated/eggplant.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) { ... }
```

The `RouteViews` interface (flat tuples with internal variable names) is still generated for the cache/diff system.

Run `npm run generate` to produce the type definitions from your routes and schema (see [Schema Integration](./schema.md) for details on codegen).

## Embedding Other Routes with Frame

Page components can embed other routes inline using the `<Frame>` component. This is how you compose pages from multiple independent routes without iframes or client-side fetching:

```tsx
import { Frame } from 'eggplant/react'

export default function Workspace({ workspace, channel }: RouteProps['/workspace/:workspaceId']) {
  const defaultChannel = channel[0]

  return (
    <div style={{ display: 'flex' }}>
      <nav>
        <h2>{workspace?.name}</h2>
        {/* channel list, member list */}
      </nav>
      <main>
        {defaultChannel ? (
          <Frame
            src={`/channel/${defaultChannel.id}`}
            fallback={<p>Loading chat...</p>}
          />
        ) : (
          <p>No channels yet.</p>
        )}
      </main>
    </div>
  )
}
```

During SSR, each Frame is a Suspense boundary --- the outer page streams immediately while Frames resolve their data concurrently. See [Frames](./frames.md) for the full details on nesting, safety features, and streaming behavior.

## Mutations

Pages can export mutations for data modification. Mutations are directly callable functions:

```typescript
import { mutate, type RouteViews } from '../generated/eggplant.types'

export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}
```

Call mutations directly from event handlers:

```tsx
export default function Channel({ channel, message }: RouteProps['/channel/:channelId']) {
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

See [Mutations](./mutations.md) for full documentation on the `mutate()` function, type safety, and live update integration.

## Full Example

Given a workspace route that produces tuples for `workspace`, `channel`, `membership`, and `member` (see [Routes and Views](./routes.md) for the view definition), here's the complete page file:

```typescript
// routes/workspace.$workspaceId.tsx
import React from 'react'
import { Frame } from 'eggplant/react'
import type { RouteProps } from '../generated/eggplant.types'

// Auto-shape provides nested data:
// {
//   workspace: { id, name },
//   channel: [{ id, workspaceId, name, topic }],
//   membership: [{ id, workspaceId, userId, role, member: { id, name, avatar } }]
// }

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) {
  const defaultChannel = channel[0]

  return (
    <div style={{ display: 'flex', height: '100vh', fontFamily: 'sans-serif' }}>
      <nav style={{ width: 240, background: '#3f0e40', color: '#fff', padding: '1em' }}>
        <h2>{workspace?.name ?? ''}</h2>

        <h3>Channels</h3>
        <ul>
          {channel.map(ch => (
            <li key={ch.id}># {ch.name}</li>
          ))}
        </ul>

        <h3>Members ({membership.length})</h3>
        <ul>
          {membership.map(m => (
            <li key={m.userId}>
              {m.member?.name ?? 'Unknown'} {m.role === 'admin' && '(admin)'}
            </li>
          ))}
        </ul>
      </nav>

      <main style={{ flex: 1 }}>
        {defaultChannel ? (
          <Frame
            src={`/channel/${defaultChannel.id}`}
            fallback={<p>Loading chat...</p>}
          />
        ) : (
          <p>No channels yet.</p>
        )}
      </main>
    </div>
  )
}
```
