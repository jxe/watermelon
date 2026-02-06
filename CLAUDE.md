# Eggplant

A web framework where a single declarative file defines routes and data views (datalog-style queries) — the framework automatically nests flat relational tuples into hierarchical JSON via auto-shape, then renders them as streaming SSR React pages with automatic live updates.

## Core Idea

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. **A Prisma schema** — ground truth for your data model
2. **A single `routes.ts` file** — defines ALL routes, each with a **datalog-style view** declaring which tuples to fetch and how they join
3. **Page components** in `routes/` — React components that receive auto-shaped nested data as props, with optional co-located mutations

The framework handles: parsing the datalog → compiling to Prisma queries → executing joins in topological order → auto-shaping flat tuples into nested JSON → rendering the page component via streaming SSR → pushing live updates to connected clients via WebSocket.

## Architecture

```
schema.prisma → Schema Parser → type info + PK detection
                                    ↓
routes.ts (datalog views) → View Parser → Query Planner → Prisma findMany calls
                                    ↓                               ↓
                         RouteProps types                flat tuples (per clause)
                                    ↓                               ↓
                              routes/*.tsx              autoShape (nesting tree)
                              (typed props)                         ↓
                                    ↓                      nested JSON data
                              mutations export                      ↓
                                    ↓                               ↓
                              auto POST endpoints   renderToPipeableStream (SSR + Frame)
                                                                    ↓
                              Vite plugin injects    TupleCache stores result
                              client hydration                      ↓
                                    ↓                               ↓
                              TupleStore     ←   WS tuples  ← pg_notify → PgListener
                              (tuples + optimistic layer)
                                    ↓
                              autoShape (client-side) → re-render
                              (instant for mutations via optimistic updates)
```

### Key Design Decisions

- **Datalog for queries, auto-shape for nesting.** The view (what tuples to fetch) is relational — datalog fits. The nesting (how to build the hierarchy) is derived automatically from the join graph. Any custom transforms (sorting, computed fields) happen in the component.
- **Auto-shape from join structure.** The framework builds a nesting tree from shared variables in the datalog, infers cardinality from the schema (PK-filtered = singular, otherwise = array), and nests flat tuples into hierarchical JSON automatically. Field names use column names from the schema, not variable names.
- **Joins compile to sequential Prisma queries.** Rather than building raw SQL joins, we resolve join dependencies topologically and execute a series of `findMany` calls, feeding results forward. Simpler, and Prisma handles the SQL.
- **Spread props.** Page components destructure auto-shaped data directly: `({ user, posts }: RouteProps['/...'])`.
- **Streaming SSR.** `renderToPipeableStream` sends the HTML shell immediately. Frame components are Suspense boundaries that stream in as their sub-routes resolve.
- **Frame = composable routes.** `<Frame src="/other/route" />` embeds another route inline. During SSR, the sub-route's full pipeline runs server-side. No iframes.
- **Case-insensitive model lookup.** Views use lowercase (`user`, `post`), schema uses PascalCase (`User`, `Post`). The framework resolves this.
- **Isomorphic mutations with optimistic updates.** Mutations declared in page files work server-side (direct Prisma + pg_notify) and client-side (optimistic local update + POST to auto-registered endpoint). The framework derives optimistic tuples from the mutation descriptor automatically.
- **Client-side tuple store.** The client holds raw tuples + nesting tree metadata, runs autoShape locally. This enables optimistic updates (immediate UI feedback) and efficient live updates (server sends tuples, client re-shapes).
- **Automatic live updates.** Mutations trigger pg_notify → PgListener → cache diff → WS broadcast tuples → client TupleStore reconciles optimistic ops → autoShape → re-render.
- **Vite plugin architecture.** The framework is a Vite plugin. The dev server, SSR, client hydration, and codegen are all handled by the plugin. User code just imports from `eggplant` and `eggplant/react`.

## Project Structure

```
routes.ts          — Route definitions importing { routes } from 'eggplant'
schema.prisma      — Prisma schema (ground truth for data model)
vite.config.ts     — Vite config importing the eggplant plugin
db.ts              — Prisma 7 client + pg Pool setup
seed.ts            — Database seed script
styles.css         — Tailwind CSS entry

routes/            — Page components (file-based routing convention)
  workspace.$workspaceId.tsx
  channel.$channelId.tsx
  channel.$channelId.message.$messageId.tsx
  user.$userId.tsx

generated/
  eggplant.types.ts  — Auto-generated typed tuple interfaces, RouteProps, and mutate export
  prisma/            — Prisma generated client

framework/
  runtime/           — User-importable code ('eggplant', 'eggplant/react', 'eggplant/mutations')
    index.ts         — routes(), matchRoute, autoShape, type re-exports
    autoShape.ts     — Automatic nesting of flat tuples into hierarchical JSON via join graph
    mutations.ts     — mutate(), createMutate(), bindMutations(), executeMutation()
    routes.ts        — Browser-safe route matching (no Node.js dependencies)
    react/
      index.ts       — React module exports (Frame, Link, useRouter, useLiveData, etc.)
      Frame.tsx      — Frame component (Suspense-based async route embedding)
      Link.tsx       — Client-side navigation link
      hydrate.ts     — Client-side hydration with live updates and frame subscriptions
      tupleStore.ts  — Client-side tuple store with optimistic update support
      useLiveData.ts — React hook for TupleStore + WebSocket subscription
      useRouter.ts   — React hook for current route state
      router.ts      — Client-side route navigation
      pageModules.ts — Dynamic page module loading
      wsManager.ts   — WebSocket connection management
      context.ts     — FrameContext for sub-route resolution

  build/             — Build-time tools (codegen, parsing)
    codegen.ts       — Generates TypeScript types from routes + schema
    schema.ts        — Prisma schema parser, extracts models/fields/relations, detects @id
    viewParser.ts    — Parses datalog view syntax into structured clauses
    queryPlanner.ts  — Compiles parsed views into ordered Prisma query execution plans

  plugin/            — Vite plugin + server
    index.ts         — Vite plugin entry: eggplant({ routes, schema, routesDir })
    execute.ts       — compileRoutes(), executeTuples(), executeRoute()
    server.ts        — Hono HTTP server with JSON API, streaming SSR, and mutation endpoints
    cache.ts         — TupleCache with table-based reverse index for live updates
    diff.ts          — PK-based tuple diffing (add/remove/change detection)
    listener.ts      — PgListener for Postgres LISTEN/NOTIFY with row-level filtering
    ws.ts            — WebSocket server for broadcasting live updates to subscribers
    react/
      render.ts      — SSR rendering pipeline (renderToPipeableStream + Frame resolution)
      Shell.tsx      — HTML document shell with hydration data injection
      pages.ts       — Route pattern → page component filename resolver

test/
  test.ts            — End-to-end test with mock Prisma client
  cache-diff.test.ts — Unit tests for tuple cache and diffing

docs/                — Documentation
  README.md, routes.md, pages.md, mutations.md, optimistic-updates.md,
  live-updates.md, frames.md, ssr.md, schema.md

prisma.config.ts     — Prisma 7 configuration (datasource URL, schema path)
```

## Datalog View Syntax

```
table(column, column: ?variable, column: $param, column: "constant", *)
alias: table(column: ?variable, ...)
```

- `column` — bare column name: SELECT this column (no join)
- `*` — wildcard: SELECT all scalar columns not already listed
- `column: ?variable` — bind column to a named variable (only needed for cross-clause joins)
- `column: $param` — filter by route parameter (auto-coerced to schema type)
- `true`, `false`, `"string"`, `123` — filter by constant value
- `alias: table(...)` — use alias as the key in the output (for when you reference the same table twice)

Only `?variable` bindings shared across clauses create joins. Bare columns never create joins. The query planner resolves join ordering automatically.

## Running

```bash
npm install --ignore-scripts   # Node 23 needs --ignore-scripts for Prisma 7
npm run dev                    # starts Vite dev server with eggplant plugin
npm run generate               # regenerate eggplant.types.ts from routes + schema
npm test                       # runs end-to-end test with mock Prisma client
```

### With a real database

```bash
# Set DATABASE_URL in .env, then:
npm run db:migrate
npm run db:seed
npm run dev
```

### Endpoints

- `GET /api/workspace/ws-1` — JSON API (shaped data)
- `GET /workspace/ws-1` — SSR HTML (streaming, with Frame resolution)
- `POST /api/channel/ch-1/sendMessage` — Mutation endpoint (auto-registered from page module)

## Tech Stack

- TypeScript (strict mode, JSX)
- Prisma 7 (schema format + client with `@prisma/adapter-pg`)
- Vite (dev server + client bundle) with eggplant plugin
- Hono (HTTP server, used as Vite middleware)
- React 19 (`renderToPipeableStream` for streaming SSR, `use()` for Suspense)
- pg (raw Pool for pg_notify, Client for LISTEN)
- ws (WebSocket server for live updates)
