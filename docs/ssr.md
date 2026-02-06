# Streaming SSR

Viewpoint uses React 19's `renderToPipeableStream` for streaming server-side rendering. The HTML shell is sent immediately, and Suspense boundaries (including Frames) stream in as their data resolves. After hydration, pages receive live updates via WebSocket.

## Rendering Pipeline

When a request hits a page route:

1. **Match** --- the URL is matched against the route table, extracting parameters
2. **Cache check** --- if the route is cached, use cached shaped data; otherwise continue
3. **Execute** --- the route's query plan runs against Prisma, producing tuples
4. **Shape** --- the page module's `shape` function transforms tuples into props
5. **Cache store** --- tuples and shaped data are stored in the TupleCache
6. **Resolve** --- the page component module is dynamically imported from `pagesDir`
7. **Render** --- React's `renderToPipeableStream` renders the component tree to a Node.js stream

```typescript
const { stream, statusCode } = await renderRoute({
  route,         // matched RouteDef
  params,        // extracted URL parameters
  data,          // already-shaped props
  routes,        // full route table (for Frame resolution)
  prisma,        // Prisma client
  schema,        // parsed schema
  pagesDir,      // path to page components
})
```

## The Shell

Every page is wrapped in a `Shell` component that provides the HTML document structure:

```html
<!DOCTYPE html>
<html>
  <head></head>
  <body>
    <div id="root">
      <!-- page content streams here -->
    </div>
    <script>
      window.__VIEWPOINT__ = {
        pattern: "/channel/:channelId",
        params: { channelId: "ch-1" },
        data: { /* shaped data */ }
      }
    </script>
    <script src="/client.js" type="module"></script>
  </body>
</html>
```

The shell:
- Sends immediately via `onShellReady`, establishing the HTTP connection
- Injects `window.__VIEWPOINT__` with route metadata and shaped data for hydration
- Includes the client bundle script for hydration and live updates

## Streaming with Suspense

Frame components are Suspense boundaries. When a Frame's data isn't ready yet, React renders the fallback and continues streaming the rest of the page. As each Frame resolves, React streams an inline `<script>` tag that swaps the fallback for the real content.

In practice, this means:

- The page layout (sidebar, headers, static content) appears immediately
- Each Frame streams in independently as its queries complete
- The user sees progressive content rather than waiting for everything

## FrameContext

During SSR, a `FrameContext` is provided at the top of the render tree. It carries everything Frames need to resolve sub-routes:

- `routes` --- the full route table
- `prisma` --- the Prisma client
- `schema` --- the parsed schema
- `pagesDir` --- path to page component files
- `depth` --- current nesting level (starts at 0)
- `frameStack` --- set of URLs currently being rendered (for circular detection)

Each nested Frame creates a child context with `depth + 1` and the Frame's `src` added to `frameStack`.

## Error Handling

The rendering pipeline handles errors at multiple levels:

- **Shell error** --- if the initial React tree fails to render, a 500 status with a basic error page is returned
- **Streaming error** --- errors during streaming are logged to the console (the shell has already been sent)
- **SSR fallback** --- if the entire SSR process throws, the server falls back to returning the shaped JSON data directly

## Non-Streaming Rendering

For cases where you need the complete HTML string (testing, static generation), use `renderRouteToString`:

```typescript
import { renderRouteToString } from 'viewpoint/react'

const { html, statusCode } = await renderRouteToString({
  route, params, data, routes, prisma, schema, pagesDir,
})
// html is the complete HTML document as a string
```

This collects all streamed chunks and concatenates them into a single string.

## Client Hydration

After the server-rendered HTML loads, the client:

1. **Read context** --- `window.__VIEWPOINT__` provides pattern, params, and initial data
2. **Load page module** --- dynamically imports the page component based on pattern
3. **Bind mutations** --- patches the page's `mutations` export to POST to server endpoints
4. **Hydrate** --- calls `hydrateRoot()` with a `LivePage` wrapper component
5. **Subscribe** --- opens a WebSocket and subscribes to the current route
6. **Discover frames** --- finds all `[data-frame-pattern]` elements and subscribes to their routes

```typescript
// src/react/hydrate.ts
async function hydrate() {
  const { pattern, params, data } = window.__VIEWPOINT__

  const pageModule = await loadPageModule(pattern)
  const Page = pageModule.default

  if (pageModule.mutations) {
    bindMutations(pageModule.mutations, pattern, params)
  }

  function LivePage() {
    const liveData = useLiveData({ pattern, params, initialData: data })
    return React.createElement(Page, liveData)
  }

  hydrateRoot(document.getElementById('root')!, React.createElement(LivePage))
  subscribeToFrames()
}
```

### useLiveData Hook

The `LivePage` wrapper uses this hook to manage live data:

```typescript
function useLiveData<T>({ pattern, params, initialData }): T
```

- Initializes state with `initialData` (from SSR)
- Opens a WebSocket connection to `/ws`
- Subscribes to the route pattern + params
- On `patch` message, updates state with new `shapedData`
- Returns current data (initially SSR data, then live updates)

### Frame Discovery

Frames emit data attributes during SSR:

```html
<div data-frame-pattern="/channel/:channelId" data-frame-params='{"channelId":"ch-1"}'>
  <!-- frame content -->
</div>
```

The `subscribeToFrames()` function:
1. Queries all `[data-frame-pattern]` elements
2. Opens a WebSocket if there are frames
3. Subscribes to each frame's route
4. On patch, loads the page module and re-renders the frame with `createRoot`

### Client Entry

The client entry file registers page modules for dynamic import:

```typescript
// example/client.ts
import './src/react/hydrate'

window.__VIEWPOINT_PAGES__ = {
  '/workspace/:workspaceId': () => import('./pages/workspace.$workspaceId'),
  '/channel/:channelId': () => import('./pages/channel.$channelId'),
  '/channel/:channelId/message/:messageId': () => import('./pages/channel.$channelId.message.$messageId'),
  '/user/:userId': () => import('./pages/user.$userId'),
}
```

This is built with Vite and served as `/client.js`.

## Live Update Flow

After hydration, pages automatically receive updates:

1. Server mutation triggers `pg_notify`
2. PgListener receives notification, re-queries affected views
3. WebSocket broadcasts new `shapedData` to subscribers
4. `useLiveData` hook receives patch, updates React state
5. Component re-renders with new data

No manual refetch or polling needed --- changes propagate automatically to all connected clients.
