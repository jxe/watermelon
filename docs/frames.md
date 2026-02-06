# Frames

Frames are Viewpoint's mechanism for composable route embedding. The `<Frame>` component embeds another route's rendered output inline --- no iframes, no client-side fetching. During SSR, the sub-route's full pipeline runs server-side: view execution, shaping, and rendering.

## Basic Usage

```tsx
import { Frame } from 'viewpoint/react'

export default function Workspace({ channels }) {
  const defaultChannel = channels[0]

  return (
    <div>
      <nav>{/* sidebar */}</nav>
      <main>
        <Frame
          src={`/channel/${defaultChannel.id}`}
          fallback={<p>Loading chat...</p>}
        />
      </main>
    </div>
  )
}
```

## Props

- **`src`** (required) --- the URL path of the route to embed (e.g., `/channel/ch-1`). Must match a route defined in your routes file.
- **`fallback`** (optional) --- React node shown while the frame is loading. Defaults to a "Loading..." div.

## How Frames Work

When React encounters a `<Frame>` during server rendering:

1. **Match** --- the `src` is matched against the route table to find the target route and extract parameters
2. **Resolve** --- the target route's page module is dynamically imported, providing both the `shape` function and the React component
3. **Execute** --- the target route's view queries run against Prisma, and the shape function transforms the tuples into props
4. **Render** --- the sub-page component renders inline, wrapped in its own `FrameContext`

The Frame uses React 19's `use()` hook to suspend while this pipeline runs. This means Frames are Suspense boundaries --- the outer page shell streams to the browser immediately, and each Frame streams in as its data resolves.

## Streaming Behavior

Because each Frame is a Suspense boundary, they integrate naturally with React 19's streaming SSR:

- The page layout (sidebar, headers, static content) appears in the browser immediately
- Each Frame initially shows its `fallback` content
- As each Frame's data pipeline completes, React streams an inline `<script>` that swaps the fallback for the real rendered content
- Multiple Frames on the same page resolve concurrently

This means the user sees progressive content rather than waiting for every query to finish before anything appears.

## Nesting Frames

Frames can embed pages that themselves contain Frames:

```
/workspace/:workspaceId
  └─ Frame: /channel/:channelId
       └─ Frame: /user/:userId
```

For example, a workspace page might embed a channel page via Frame, and the channel page might embed a user profile via another Frame. Each level runs its own independent data pipeline.

Each nested Frame creates a child `FrameContext` with an incremented depth counter and an updated frame stack.

## Safety Features

### Circular Reference Detection

If a Frame's `src` is already in the current render stack, the Frame renders its fallback instead of recursing infinitely:

```tsx
// If /page-a embeds /page-b and /page-b embeds /page-a,
// the second Frame renders the fallback and logs a warning.
```

The `frameStack` is a `Set<string>` of all URLs currently being rendered in the ancestor chain. Before resolving, each Frame checks whether its `src` is already in the stack.

### Maximum Nesting Depth

Frames can nest up to 5 levels deep (`MAX_FRAME_DEPTH`). Beyond that limit, the Frame renders its fallback and logs a warning. This prevents runaway nesting even without direct circular references.

### Missing Routes

If a Frame's `src` doesn't match any defined route, it renders a `<div>` with a `data-frame-error="not-found"` attribute and an error message. The page continues to render normally.

### No FrameContext

If a Frame renders outside of SSR (e.g., on the client without hydration context), it renders its fallback with a `data-frame-error="no-context"` attribute. This is a graceful degradation rather than a crash.

## Data Attributes

Frame output `<div>` elements include data attributes useful for debugging:

- `data-frame-src` --- always present, the `src` URL of the frame
- `data-frame-error` --- present on error, one of: `"not-found"`, `"circular"`, `"max-depth"`, `"no-context"`

## FrameContext

During SSR, a `FrameContext` is provided at the top of the render tree. It carries everything Frames need to resolve sub-routes:

```typescript
interface FrameContextValue {
  routes: RouteDef[]       // full route table for matching
  prisma: any              // Prisma client for executing queries
  schema: Schema           // parsed schema for query planning
  pagesDir: string         // path to page component files
  depth: number            // current nesting level (starts at 0)
  frameStack: Set<string>  // URLs currently rendering (circular detection)
}
```

Each nested Frame creates a child context:

```typescript
const childCtx = {
  ...parentCtx,
  depth: parentCtx.depth + 1,
  frameStack: new Set([...parentCtx.frameStack, src]),
}
```

## Caching

Frame resolution promises are cached per `src` within a single render pass. If the same `src` appears in multiple Frames on the same page, the data pipeline only runs once.

## Live Updates

Frames receive live updates via WebSocket, just like top-level pages.

### Server-Side Data Attributes

During SSR, each Frame's outer `<div>` includes data attributes for client-side discovery:

```html
<div data-frame-src="/channel/ch-1"
     data-frame-pattern="/channel/:channelId"
     data-frame-params='{"channelId":"ch-1"}'>
  <!-- frame content -->
</div>
```

- `data-frame-src` --- the literal URL of the frame
- `data-frame-pattern` --- the route pattern (for subscription)
- `data-frame-params` --- JSON-encoded route params

### Client-Side Subscription

After hydration, `subscribeToFrames()` discovers all frame elements:

1. Queries `[data-frame-pattern]` to find all frames
2. Opens a WebSocket connection to `/ws`
3. Subscribes to each frame's route pattern + params
4. On receiving a `patch` message, re-renders the matching frame

### Re-rendering on Update

When a patch arrives for a frame's route:

1. Match the patch's pattern + params to frame elements
2. Load the page module for that pattern
3. Get or create a React root for the frame element
4. Render the page component with the new `shapedData`

This uses `createRoot` (not `hydrateRoot`) since we're replacing content, not hydrating server HTML.

### Example Flow

1. User views `/workspace/ws-1` which embeds `/channel/ch-1` via Frame
2. Both routes are subscribed via WebSocket
3. A message is sent in `ch-1` (by any user)
4. Server re-queries the channel view, broadcasts via WS
5. Client receives patch for `/channel/:channelId` with `channelId: "ch-1"`
6. Frame element is found and re-rendered with new data
7. New message appears without page refresh

## Example: Workspace with Embedded Channel

```typescript
// routes.ts
export default routes({
  '/workspace/:workspaceId': {
    view: `
      workspace(id: $workspaceId, name: ?workspaceName)
      channel(workspaceId: $workspaceId, id: ?channelId, name: ?channelName)
    `,
  },
  '/channel/:channelId': {
    view: `
      channel(id: $channelId, name: ?channelName, topic: ?channelTopic)
      message(channelId: $channelId, id: ?messageId, body: ?messageBody, authorId: ?messageAuthorId)
      author: user(id: ?messageAuthorId, name: ?authorName)
    `,
  },
})
```

```tsx
// pages/workspace.$workspaceId.tsx
import { Frame } from 'viewpoint/react'

export const shape = ({ workspace, channel }) => ({
  workspaceName: workspace[0]?.workspaceName ?? '',
  channels: channel.map(c => ({ id: c.channelId, name: c.channelName })),
})

type Props = ReturnType<typeof shape>

export default function Workspace({ workspaceName, channels }: Props) {
  const defaultChannel = channels[0]

  return (
    <div style={{ display: 'flex' }}>
      <nav>
        <h2>{workspaceName}</h2>
        <ul>
          {channels.map(ch => (
            <li key={ch.id}># {ch.name}</li>
          ))}
        </ul>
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

When a user visits `/workspace/ws-1`:

1. The workspace view executes, fetching workspace and channel data
2. The page shell (sidebar with channel list) streams immediately
3. The Frame for `/channel/ch-1` starts resolving --- its view executes, fetching channel, message, and author data
4. Once the channel data is ready, the Frame's content streams in, replacing the "Loading chat..." fallback
