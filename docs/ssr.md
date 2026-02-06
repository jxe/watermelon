# Streaming SSR

Viewpoint uses React 19's `renderToPipeableStream` for streaming server-side rendering. The HTML shell is sent immediately, and Suspense boundaries (including Frames) stream in as their data resolves.

## Rendering Pipeline

When a request hits a page route:

1. **Match** --- the URL is matched against the route table, extracting parameters
2. **Execute** --- the route's query plan runs against Prisma, producing tuples
3. **Shape** --- the page module's `shape` function transforms tuples into props
4. **Resolve** --- the page component module is dynamically imported from `pagesDir`
5. **Render** --- React's `renderToPipeableStream` renders the component tree to a Node.js stream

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
  </body>
</html>
```

The shell sends immediately via `onShellReady`, establishing the HTTP connection and starting the HTML stream. This gives the browser something to parse and display while Frame data is still loading.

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

Client-side hydration is currently a placeholder (`src/react/hydrate.ts`). The intended approach:

1. Embed shaped data as `window.__VIEWPOINT_DATA__` in the HTML
2. Embed the route pattern as `window.__VIEWPOINT_ROUTE__`
3. Dynamically import the page component on the client
4. Call `hydrateRoot` from `react-dom/client` with the component and data

This would make the server-rendered HTML interactive without a full page reload.
