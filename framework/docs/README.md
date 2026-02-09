# Watermelon Documentation

Watermelon is a declarative web framework where a single file defines routes and data views --- the framework automatically nests flat relational rows into hierarchical JSON via auto-shape, then renders them as streaming SSR React pages with automatic live updates.

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. **A Prisma schema** --- ground truth for your data model
2. **A routes file** --- defines all routes, each with a datalog-style view declaring what data to fetch
3. **Page components** --- React components that receive auto-shaped nested data as props, with optional co-located `mutations`

The framework handles parsing the datalog, compiling to Prisma queries, executing joins in topological order, auto-shaping flat rows into hierarchical JSON, rendering the page via streaming SSR, and pushing live updates to connected clients.

## Quick Start

```bash
npm install --ignore-scripts   # Node 23 needs --ignore-scripts for Prisma 7
npm run dev                    # runs vite dev server on :3000 (uses mock data without DATABASE_URL)
```

With a real database:

```bash
# Set DATABASE_URL in .env, then:
npm run db:migrate
npm run db:seed
npm run dev
```

## Vite Plugin Setup

The server is handled automatically by the Watermelon Vite plugin. There is no need to create a server manually --- the plugin configures the Hono HTTP server, SSE live server, and PgListener internally.

Configure your `vite.config.ts` to use the Watermelon plugin:

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import watermelon from './framework/plugin'

export default defineConfig({
  plugins: [
    watermelon({
      routes: './routes.ts',
      schema: './schema.prisma',
      routesDir: './routes',
    }),
  ],
})
```

The plugin reads your `routes.ts` and `schema.prisma`, compiles query plans for every route at startup, and serves both SSR HTML and JSON API endpoints automatically. Schema or view errors surface immediately at startup rather than at request time.

## Endpoints

Every route is accessible multiple ways:

- **SSR HTML** --- `GET /workspace/ws-1` returns a streamed HTML page
- **JSON API** --- `GET /api/workspace/ws-1` returns the shaped JSON data
- **Mutation API** --- `POST /api/workspace/ws-1/mutationName` executes a mutation

## Documentation

- [Routes and Views](./routes.md) --- route definitions, URL patterns, datalog view syntax, joins, and auto-shape output
- [Pages](./pages.md) --- page component structure, auto-shape, typing, mutations, and embedding with Frame
- [Mutations](./mutations.md) --- isomorphic mutations, the `mutate()` function, type safety, and live update integration
- [Optimistic Updates](./optimistic-updates.md) --- automatic optimistic mutations, client-side TupleStore, reconciliation, and rollback
- [Live Updates](./live-updates.md) --- change notification, SSE invalidation, client refetch, and hydration
- [Frames](./frames.md) --- named frames, query param navigation, `belongsInFrame` routes, composable route embedding, streaming, and safety features
- [Streaming SSR](./ssr.md) --- how pages render, the Shell, Suspense boundaries, client hydration, and the rendering pipeline
- [Schema Integration](./schema.md) --- Prisma schema parsing, type generation, primary keys, and the codegen pipeline

## Project Structure

```
framework/
  runtime/                - User-importable code (aliased as watermelon, watermelon/react, watermelon/mutations)
    autoShape.ts          - Automatic nesting of flat rows into hierarchical JSON
    mutations.ts          - mutate() declaration helper and executeMutation() runtime
    routes.ts             - Browser-safe route matching (no Node.js deps)
    react/
      Frame.tsx           - Frame component (named frames, query param resolution)
      context.ts          - FrameContext for sub-route resolution during SSR
      router.ts           - Client-side router with query-only navigation
      hydrate.ts          - Client-side hydration with live updates
      tupleStore.ts       - Client-side store with optimistic update support
      liveUpdates.ts      - SSE-based live update manager (EventSource)
      useLiveData.ts      - React hook for TupleStore + SSE subscription
      useRouter.ts        - React hook for current route state
  build/                  - Codegen, schema parser, view parser, query planner
    schema.ts             - Prisma schema parser, extracts models/fields/relations
    viewParser.ts         - Parses datalog view syntax into structured clauses
    queryPlanner.ts       - Compiles parsed views into ordered Prisma query plans
    codegen.ts            - Generates TypeScript auto-shape interfaces
  plugin/                 - Vite plugin, Hono server, SSR, listener, live
    server.ts             - Hono HTTP server with JSON API, SSR, and mutation endpoints
    live.ts               - SSE live server + subscription registry
    listener.ts           - PgListener for Postgres LISTEN/NOTIFY (row-level filtering)
    react/
      render.ts           - SSR rendering pipeline (renderToPipeableStream)
      Shell.tsx           - HTML document shell with hydration data injection
      pages.ts            - Route pattern to page component resolver

routes.ts                 - Route definitions (with belongsInFrame support)
schema.prisma             - Prisma schema (Workspace, Channel, User, Message, Membership)
routes/                   - Page components for each route
generated/
  watermelon.types.ts       - Generated TypeScript types
vite.config.ts            - Vite config using the watermelon Vite plugin
lib/db.ts                 - Prisma client + pg Pool setup
scripts/seed.ts           - Database seed script
styles.css                - Styles
```

## How It Fits Together

```
schema.prisma --> Schema Parser --> type info + PK detection
                                       |
routes.ts (datalog views) --> View Parser --> Query Planner --> Prisma findMany calls
                                       |                            |
                                 generated types              rawRows (per clause)
                                       |                            |
                                 routes/*.tsx                 autoShape (nesting tree)
                                (typed props)                       |
                                       |                     nested JSON data
                                       |                            |
                                       +----> renderToPipeableStream (streaming SSR)
                                       |
                                       +----> hydrate.ts (client)
                                              |
                                       TupleStore (rawRows +  <-- pg_notify --> PgListener
                                        optimistic layer)                          |
                                              |                              LiveServer (SSE)
                                       autoShape   <-- refetch /api/*  <-- invalidation event
                                              |
                                       live re-render (instant for mutations via optimistic updates)
```
