# Pages and Shape Functions

Page components are the UI layer of Viewpoint. Each page module exports a **shape function** that transforms flat tuples into nested props, optional **mutations** for data modification, and a **default component** that renders those props.

## Page Component Structure

Every page module exports:

```typescript
// pages/channel.$channelId.tsx
import { mutate, type RouteViews } from '../generated/views.types'

// 1. Optional: mutations for this route
export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}

// 2. Required: shape function (transforms tuples to props)
export const shape = ({ channel, message, author }: RouteViews['/channel/:channelId']) => {
  return { /* nested data for the component */ }
}

// 3. Required: React component
export default function Channel(props) {
  return <div>...</div>
}
```

The component receives the return value of `shape` as its props.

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

## Shape Functions

Shape functions transform the flat tuples produced by a view into the nested structure your component needs. They receive the tuple output (an object keyed by clause alias, where each value is an array of tuples) and return the props for the component.

```typescript
// pages/channel.$channelId.tsx

export const shape = ({ channel, message, author }: RouteViews['/channel/:channelId']) => {
  const messages = message
    .map(m => {
      const a = author.find(a => a.messageAuthorId === m.messageAuthorId)
      return {
        id: m.messageId,
        body: m.messageBody,
        createdAt: m.messageCreatedAt,
        authorName: a?.authorName ?? 'Unknown',
        authorAvatar: a?.authorAvatar ?? null,
      }
    })
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))

  return {
    channelName: channel[0]?.channelName ?? '',
    topic: channel[0]?.channelTopic ?? null,
    messages,
  }
}
```

Shape functions are **pure**: `(tuples) => shapedJSON`. No side effects, no async, easy to test.

### What Shape Functions Do

Views produce flat, relational data --- separate arrays of tuples for each clause. Shape functions are where you:

- **Join** related tuples together (e.g., matching authors to messages by a shared ID)
- **Nest** data into the hierarchy your UI expects (e.g., messages grouped under a channel)
- **Sort** results (e.g., messages by timestamp)
- **Extract** singleton values from arrays (e.g., `channel[0]?.channelName`)
- **Provide defaults** for missing or optional data (e.g., `?? 'Unknown'`)

## Typing Shape Functions

Import the generated `RouteViews` interface to type the tuples argument:

```typescript
import type { RouteViews } from '../generated/views.types'

export const shape = ({ channel, message, author }: RouteViews['/channel/:channelId']) => {
  // channel, message, author are all properly typed arrays
}
```

The component props type flows from the shape function's return type:

```typescript
type Props = ReturnType<typeof shape>

export default function Channel({ channelName, topic, messages }: Props) {
  // ...
}
```

No manual type annotations needed beyond the `RouteViews` import. Run `npm run generate` to produce the type definitions from your routes and schema (see [Schema Integration](./schema.md) for details on codegen).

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

Given a workspace route that produces tuples for `workspace`, `channel`, `membership`, and `member` (see [Routes and Views](./routes.md) for the view definition), here's the complete page file:

```typescript
// pages/workspace.$workspaceId.tsx
import React from 'react'
import { Frame } from 'viewpoint/react'
import type { RouteViews } from '../generated/views.types'

export const shape = ({ workspace, channel, membership, member }: RouteViews['/workspace/:workspaceId']) => {
  const members = membership.map(m => {
    const u = member.find(u => u.memberId === m.memberId)
    return {
      userId: m.memberId,
      name: u?.memberName ?? 'Unknown',
      avatar: u?.memberAvatar ?? null,
      role: m.memberRole,
    }
  })

  return {
    workspaceName: workspace[0]?.workspaceName ?? '',
    channels: channel.map(c => ({
      id: c.channelId,
      name: c.channelName,
      topic: c.channelTopic ?? null,
    })),
    members,
  }
}

type Props = ReturnType<typeof shape>

export default function Workspace({ workspaceName, channels, members }: Props) {
  const defaultChannel = channels[0]

  return (
    <div style={{ display: 'flex', height: '100vh', fontFamily: 'sans-serif' }}>
      <nav style={{ width: 240, background: '#3f0e40', color: '#fff', padding: '1em' }}>
        <h2>{workspaceName}</h2>

        <h3>Channels</h3>
        <ul>
          {channels.map(ch => (
            <li key={ch.id}># {ch.name}</li>
          ))}
        </ul>

        <h3>Members ({members.length})</h3>
        <ul>
          {members.map(m => (
            <li key={m.userId}>{m.name} {m.role === 'admin' && '(admin)'}</li>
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
