# Pages and Shape Functions

Page components are the UI layer of Viewpoint. Each page module exports a **default component** that receives data as props, optional **mutations** for data modification, and an optional **shape function** for custom transforms like sorting or computed fields.

## Auto-Shape

The framework automatically nests flat tuples into hierarchical JSON based on the join structure in your datalog view. This means most pages don't need a shape function at all --- the data arrives already nested with proper column names.

Given this view:

```
channel(id: $channelId, name: ?channelName, topic: ?channelTopic)
message(channelId: $channelId, id: ?messageId, body: ?messageBody, authorId: ?messageAuthorId, createdAt: ?messageCreatedAt)
author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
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

A minimal page module only needs a default component:

```typescript
// pages/workspace.$workspaceId.tsx
import React from 'react'
import type { RouteAutoShapes } from '../generated/views.types'

type Props = RouteAutoShapes['/workspace/:workspaceId']

export default function Workspace({ workspace, channel, membership }: Props) {
  return <div>...</div>
}
```

For custom transforms, add an optional shape function:

```typescript
// pages/channel.$channelId.tsx
import { mutate, type RouteAutoShapes } from '../generated/views.types'

export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}

// Optional: custom shape for sorting (receives auto-shaped data)
export const shape = (data: RouteAutoShapes['/channel/:channelId']) => ({
  ...data.channel,
  messages: [...data.message].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)),
})

type Props = ReturnType<typeof shape>

export default function Channel({ id, name, topic, messages }: Props) {
  return <div>...</div>
}
```

## File Resolution

Page components are resolved from the `pagesDir` directory. The route pattern maps to a filename using dots as separators and `$` prefixes for parameters:

| Route pattern | Filename |
|---|---|
| `/workspace/:workspaceId` | `workspace.$workspaceId.tsx` |
| `/channel/:channelId` | `channel.$channelId.tsx` |
| `/channel/:channelId/message/:messageId` | `channel.$channelId.message.$messageId.tsx` |
| `/user/:userId` | `user.$userId.tsx` |

The framework tries extensions in order: `.tsx`, `.ts`, `.jsx`, `.js`.

If you provide a `page` field in the route entry, that name is used instead of the auto-derived one.

## Shape Functions (Optional)

Shape functions are now **optional**. When present, they receive the auto-shaped data (not raw flat tuples) and can apply custom transforms:

```typescript
export const shape = (data: RouteAutoShapes['/channel/:channelId']) => ({
  ...data.channel,
  messages: [...data.message].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)),
})
```

Shape functions are **pure**: `(autoShaped) => customShaped`. No side effects, no async, easy to test.

### When You Need a Shape Function

You only need a shape function when the auto-shaped structure isn't quite right for your component:

- **Sorting** results (e.g., messages by timestamp)
- **Computing derived fields** (e.g., formatting dates, combining fields)
- **Restructuring** the auto-shaped output (e.g., merging a singleton clause's fields to the top level)

When you don't need any of these, skip the shape export entirely and use auto-shaped data directly as props.

## Typing

Import the generated `RouteAutoShapes` interface to type auto-shaped data:

```typescript
import type { RouteAutoShapes } from '../generated/views.types'

// Without shape: use RouteAutoShapes directly as Props
type Props = RouteAutoShapes['/workspace/:workspaceId']
export default function Workspace({ workspace, channel, membership }: Props) { ... }

// With shape: use ReturnType<typeof shape> as Props
export const shape = (data: RouteAutoShapes['/channel/:channelId']) => ({ ... })
type Props = ReturnType<typeof shape>
export default function Channel(props: Props) { ... }
```

The legacy `RouteViews` interface (flat tuples with variable names) is still generated for backward compatibility.

Run `npm run generate` to produce the type definitions from your routes and schema (see [Schema Integration](./schema.md) for details on codegen).

## Embedding Other Routes with Frame

Page components can embed other routes inline using the `<Frame>` component. This is how you compose pages from multiple independent routes without iframes or client-side fetching:

```tsx
import { Frame } from 'viewpoint/react'

export default function Workspace({ workspaceName, channels, members }: Props) {
  const defaultChannel = channels[0]

  return (
    <div style={{ display: 'flex' }}>
      <nav>
        <h2>{workspaceName}</h2>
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
import { mutate, type RouteViews } from '../generated/views.types'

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
export default function Channel({ messages }: Props) {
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

Given a workspace route that produces tuples for `workspace`, `channel`, `membership`, and `member` (see [Routes and Views](./routes.md) for the view definition), here's the complete page file using auto-shape (no shape function needed):

```typescript
// pages/workspace.$workspaceId.tsx
import React from 'react'
import { Frame } from 'viewpoint/react'
import type { RouteAutoShapes } from '../generated/views.types'

// No shape function needed — auto-shape provides nested data:
// {
//   workspace: { id, name },
//   channel: [{ id, workspaceId, name, topic }],
//   membership: [{ id, workspaceId, userId, role, member: { id, name, avatar } }]
// }

type Props = RouteAutoShapes['/workspace/:workspaceId']

export default function Workspace({ workspace, channel, membership }: Props) {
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
