# Frames

Frames are Watermelon's mechanism for composable route embedding. The `<Frame>` component embeds another route's rendered output inline --- no iframes, no client-side fetching. During SSR, the sub-route's full pipeline runs server-side: view execution, shaping, and rendering.

## Basic Usage

A Frame can be given an explicit `src`, or a `name` that maps it to a URL query parameter:

```tsx
import { Frame } from 'watermelon/react'

export default function Workspace({ workspace, channel, membership }) {
  return (
    <div style={{ display: 'flex' }}>
      <nav>
        {channel.map(ch => (
          <a key={ch.id} href={`?main=/channel/${ch.id}`}>#{ch.name}</a>
        ))}
        {membership.map(m => (
          <a key={m.userId} href={`?profile=/user/${m.userId}`}>{m.member?.name}</a>
        ))}
      </nav>

      {/* Reads src from ?main= in URL, falls back to first channel */}
      <Frame name="main" defaultSrc={`/channel/${channel[0]?.id}`} fallback={<p>Loading...</p>} />

      {/* Renders when ?profile= is in the URL, otherwise renders nothing */}
      <Frame name="profile" />
    </div>
  )
}
```

## Props

- **`src`** (optional) --- explicit URL path to embed (e.g., `/channel/ch-1`). Takes priority over all other resolution.
- **`name`** (optional) --- binds the Frame to a URL query parameter. The Frame reads its src from `?{name}=` in the current URL.
- **`defaultSrc`** (optional) --- fallback URL when no query parameter matches the `name`. If neither a query param nor `defaultSrc` is set, the Frame renders nothing.
- **`fallback`** (optional) --- React node shown while the Frame is loading. Defaults to a "Loading..." div.

### Resolution priority

```
explicit src  >  query param matching name  >  defaultSrc  >  render nothing
```

## Named Frames and Query Param Navigation

Named Frames read their src from the URL query string. This enables multi-panel layouts where each panel's content is controlled by a query parameter:

```
/workspace/ws1?main=/channel/ch-general&profile=/user/u1
```

In this URL:
- The Frame with `name="main"` renders `/channel/ch-general`
- The Frame with `name="profile"` renders `/user/u1`

### Navigating Frames

Links that start with `?` trigger query-only navigation --- the page data stays the same, only the Frame targets change:

```tsx
<a href="?main=/channel/ch-engineering">Switch channel</a>
<a href="?profile=/user/u2">View profile</a>
<a href="?profile=">Close profile</a>  {/* empty value removes the param */}
```

Query params are merged with the current URL. Setting a param to an empty string removes it. This navigation is handled by the client-side router without a data refetch --- only the affected Frames re-render.

Multiple params can be set at once:

```tsx
<a href="?main=/channel/ch-random&profile=">Switch channel and close profile</a>
```

### Programmatic navigation

```typescript
import { navigate } from 'watermelon/react'

navigate('?main=/channel/ch-engineering')      // query-only: merges params, no data refetch
navigate('?modal=', { replace: true })          // empty value removes the param
navigate('/workspace/ws1')                      // path: full client-side navigation
```

## `belongsInFrame` Routes

Routes can specify which named Frame(s) they belong to using `belongsInFrame`. This serves two purposes: it prevents direct navigation (returning 404 for standalone requests), and it constrains which named Frames can render the route.

```typescript
export default routes({
  '/workspace/:workspaceId': {
    data: `...`,
  },

  '/channel/:channelId': {
    belongsInFrame: 'main',          // only renders in the "main" Frame
    data: `...`,
  },

  '/user/:userId': {
    belongsInFrame: ['profile', 'author'],  // renders in "profile" or "author" Frames
    data: `...`,
  },

  '/channel/:channelId/message/:messageId': {
    belongsInFrame: 'detail',        // only renders in a "detail" Frame
    data: `...`,
  },
})
```

### Enforcement

- **Direct navigation** --- any route with `belongsInFrame` returns 404 for standalone requests (`GET /channel/ch-1`). The JSON API endpoint (`/api/channel/ch-1`) still works.
- **Named Frames** --- when a named Frame (e.g., `<Frame name="main">`) resolves a route, the framework checks that the route's `belongsInFrame` includes that frame name. If not, the Frame renders nothing and logs a warning.
- **Unnamed Frames** --- Frames with explicit `src` and no `name` (e.g., `<Frame src="/user/u1" />`) bypass the name check. This is intentional --- explicit `src` means the developer knows what they're embedding.

This is useful for routes that only make sense in context, like a channel panel inside a workspace or a user profile modal.

## How Frames Work

When React encounters a `<Frame>` during server rendering:

1. **Resolve src** --- the effective src is determined from props and query params
2. **Match** --- the src is matched against the route table to find the target route and extract parameters
3. **Resolve** --- the target route's page module is dynamically imported, providing the React component
4. **Execute** --- the target route's view queries run against Prisma, and auto-shape nests the flat rows into props
5. **Render** --- the sub-page component renders inline, wrapped in its own `FrameContext`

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
       └─ Frame: /channel/:channelId/message/:messageId
```

Each level runs its own independent data pipeline. Each nested Frame creates a child `FrameContext` with an incremented depth counter and an updated frame stack.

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

## Data Attributes

Frame output `<div>` elements include data attributes useful for debugging:

- `data-frame-src` --- always present, the `src` URL of the frame
- `data-frame-error` --- present on error, one of: `"not-found"`, `"circular"`, `"max-depth"`

## FrameContext

During SSR, a `FrameContext` is provided at the top of the render tree. It carries everything Frames need to resolve sub-routes:

```typescript
interface FrameContextValue {
  routes: RouteDef[]              // full route table for matching
  prisma: any                     // Prisma client for executing queries
  schema: Schema                  // parsed schema for query planning
  pagesDir: string                // path to page component files
  depth: number                   // current nesting level (starts at 0)
  frameStack: Set<string>         // URLs currently rendering (circular detection)
  searchParams?: URLSearchParams  // query string from the request (for named frames)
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

The `searchParams` field is populated from the incoming request during SSR. Named Frames use it to resolve their src server-side. On the client, Frames read from `window.location.search` via the router state instead.

## Client-Side Frames

On the client after hydration, Frames work differently:

1. **Resolve src** --- from props and the router's current query string
2. **Fetch** --- `GET /api/{src}` to get rawRows and nesting metadata
3. **Load module** --- dynamically import the page component
4. **Create TupleStore** --- for optimistic updates and live data
5. **Subscribe** --- register with the SSE LiveUpdateManager for the frame's route
6. **Render** --- render the page component with shaped data

Client Frames subscribe to the router state. When query params change (e.g., the user clicks a link that targets a named Frame), the Frame re-resolves its src and fetches new data if the src changed.

## Caching

Frame resolution promises are cached per `src` within a single render pass. If the same `src` appears in multiple Frames on the same page, the data pipeline only runs once.

## Live Updates

Frames receive live updates via SSE, just like top-level pages.

### Server-Side Data Attributes

During SSR, each Frame's outer `<div>` includes data attributes for client-side discovery:

```html
<div data-frame-src="/channel/ch-1"
     data-frame-pattern="/channel/:channelId"
     data-frame-params='{"channelId":"ch-1"}'>
  <!-- frame content -->
</div>
```

## Example: Workspace with Named Frames

```typescript
// routes.ts
export default routes({
  '/workspace/:workspaceId': {
    data: `
      workspace(id: $workspaceId, name)
      channel(workspaceId: $workspaceId, id, name)
      membership(workspaceId: $workspaceId, userId: ?memberId, role)
      member: user(id: ?memberId, name, avatar)
    `,
  },
  '/channel/:channelId': {
    belongsInFrame: 'main',
    data: `
      channel(id: $channelId, name, topic)
      message(channelId: $channelId, id, body, authorId: ?authorId)
      author: user(id: ?authorId, name)
    `,
  },
  '/user/:userId': {
    belongsInFrame: ['profile', 'author'],
    data: `
      user(id: $userId, name, avatar, status)
      membership(userId: $userId, workspaceId: ?workspaceId)
      workspace: workspace(id: ?workspaceId, name)
    `,
  },
})
```

```tsx
// routes/workspace.$workspaceId.tsx
import { Frame } from 'watermelon/react'
import type { RouteProps } from '../generated/watermelon.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) {
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <nav>
        <h2>{workspace?.name}</h2>
        <ul>
          {channel.map(ch => (
            <li key={ch.id}>
              <a href={`?main=/channel/${ch.id}`}># {ch.name}</a>
            </li>
          ))}
        </ul>
        <ul>
          {membership.map(m => (
            <li key={m.userId}>
              <a href={`?profile=/user/${m.userId}`}>{m.member?.name}</a>
            </li>
          ))}
        </ul>
      </nav>

      <main>
        <Frame
          name="main"
          defaultSrc={channel[0] ? `/channel/${channel[0].id}` : undefined}
          fallback={<p>Loading chat...</p>}
        />
      </main>

      <Frame name="profile" />
    </div>
  )
}
```

When a user visits `/workspace/ws-1`:

1. The workspace view executes, fetching workspace, channel, and member data
2. The page shell (sidebar with channel and member lists) streams immediately
3. The `main` Frame resolves --- no `?main=` in the URL, so it uses `defaultSrc` and loads the first channel
4. The `profile` Frame has no query param and no `defaultSrc`, so it renders nothing

When the user clicks a channel link (`?main=/channel/ch-engineering`):

1. The URL updates to `/workspace/ws-1?main=/channel/ch-engineering`
2. No page data refetch --- only the `main` Frame re-resolves
3. The `main` Frame fetches `/api/channel/ch-engineering` and renders the new channel

When the user clicks a member link (`?profile=/user/u1`):

1. The URL updates to `/workspace/ws-1?main=/channel/ch-engineering&profile=/user/u1`
2. The `profile` Frame now has a src and renders the user profile (which includes its own modal UI)
