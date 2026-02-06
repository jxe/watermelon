# Streaming SSR

Eggplant uses React 19's `renderToPipeableStream` for streaming server-side rendering. The HTML shell is sent immediately, and Suspense boundaries (including Frames) stream in as their data resolves. After hydration, pages receive live updates via WebSocket.

## Rendering Pipeline

When a request hits a page route:

1. **Match** --- the URL is matched against the route table, extracting parameters
2. **Cache check** --- if the route is cached, use cached shaped data; otherwise continue
3. **Execute** --- the route's query plan runs against Prisma, producing tuples
4. **Auto-shape** --- flat tuples are nested into hierarchical JSON via the join graph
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
      window.__EGGPLANT__ = {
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
- Injects `window.__EGGPLANT__` with route metadata and shaped data for hydration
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
- `searchParams` --- the request's query string as `URLSearchParams` (for named frame resolution)

Each nested Frame creates a child context with `depth + 1` and the Frame's `src` added to `frameStack`. The `searchParams` field allows named Frames to resolve their src server-side from the request's query string (e.g., `?main=/channel/ch-1`).

## Error Handling

The rendering pipeline handles errors at multiple levels:

- **Shell error** --- if the initial React tree fails to render, a 500 status with a basic error page is returned
- **Streaming error** --- errors during streaming are logged to the console (the shell has already been sent)
- **SSR fallback** --- if the entire SSR process throws, the server falls back to returning the shaped JSON data directly

## Non-Streaming Rendering

For cases where you need the complete HTML string (testing, static generation), use `renderRouteToString`:

```typescript
import { renderRouteToString } from 'eggplant/react'

const { html, statusCode } = await renderRouteToString({
  route, params, data, routes, prisma, schema, pagesDir,
})
// html is the complete HTML document as a string
```

This collects all streamed chunks and concatenates them into a single string.

## Client Hydration

After the server-rendered HTML loads, the client:

1. **Read context** --- `window.__EGGPLANT__` provides pattern, params, tuples, rawRows, nestingTree, and clauseMeta
2. **Load page module** --- dynamically imports the page component based on pattern
3. **Verify shaping** --- runs `autoShape(nestingTree, rawRows, tuples)` client-side to confirm it matches server output
4. **Hydrate** --- calls `hydrateRoot()` with an `App` component that creates a `TupleStore`
5. **Bind mutations** --- patches the page's `mutations` export with the TupleStore for optimistic updates
6. **Subscribe** --- opens a WebSocket and subscribes to the current route

```typescript
// framework/runtime/react/hydrate.ts (simplified)
async function hydrate() {
  const { pattern, params, tuples, rawRows, nestingTree, clauseMeta } = window.__EGGPLANT__

  const pageModule = await loadPageModule(pattern)
  const data = autoShape(nestingTree, rawRows, tuples)

  initRouter(routes, { pattern, params, data, tuples, rawRows, nestingTree, clauseMeta, pageModule })
  hydrateRoot(root, React.createElement(App))
}
```

### useLiveData Hook

The `App` component uses this hook to manage live data via a client-side TupleStore:

```typescript
function useLiveData(opts: {
  pattern, params, tuples, rawRows, nestingTree, clauseMeta
}): { data: any; tupleStore: TupleStore }
```

- Creates a `TupleStore` from the initial tuples and nesting metadata
- Subscribes to WebSocket for the route pattern + params
- On `patch` message, calls `tupleStore.applyServerPatch()` with the new tuples/rawRows
- The TupleStore runs `autoShape` locally and notifies React via `useSyncExternalStore`
- Returns current auto-shaped data and the TupleStore (used by mutations for optimistic updates)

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

The Vite plugin automatically generates the client entry, registering page modules from `routes/` for dynamic import. The `window.__EGGPLANT_PAGES__` map and hydration script are injected by the plugin --- no manual client entry file is needed.

## Live Update Flow

After hydration, pages automatically receive updates:

1. Server mutation triggers `pg_notify`
2. PgListener receives notification, re-queries affected views
3. WebSocket broadcasts new tuples/rawRows to subscribers
4. `TupleStore` applies the server patch, reconciles optimistic ops, runs `autoShape`
5. Component re-renders with confirmed data

For the mutation caller, the update is **optimistic** --- the UI updates instantly before step 1, and the server confirmation silently replaces the optimistic data. For other clients, the update arrives via WebSocket. No manual refetch or polling needed.
