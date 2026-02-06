# Viewpoint

A web framework where a single declarative file defines routes and data views (datalog-style queries) — the framework automatically nests flat relational tuples into hierarchical JSON via auto-shape, then renders them as streaming SSR React pages with automatic live updates.

## Core Idea

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. **A Prisma schema** — ground truth for your data model
2. **A single `routes.ts` file** — defines ALL routes, each with a **datalog-style view** (tagged template) declaring which tuples to fetch and how they join
3. **Page components** in `pages/` — React components that receive auto-shaped nested data as props, with optional co-located mutations and optional shape functions for custom transforms

The framework handles: parsing the datalog → compiling to Prisma queries → executing joins in topological order → auto-shaping flat tuples into nested JSON → optionally applying a custom shape function → rendering the page component via streaming SSR → pushing live updates to connected clients via WebSocket.

## Architecture

```
schema.prisma → Schema Parser → type info + PK detection
                                    ↓
routes.ts (datalog views) → View Parser → Query Planner → Prisma findMany calls
                                    ↓                               ↓
                         RouteAutoShapes types            flat tuples (per clause)
                                    ↓                               ↓
                              pages/*.tsx              autoShape (nesting tree)
                              (typed props)                         ↓
                                    ↓                      nested JSON data
                              mutations export                      ↓
                                    ↓               [optional shape fn] → final data
                              auto POST endpoints                   ↓
                                                    renderToPipeableStream (SSR + Frame)
                                                                    ↓
                              client hydration ←  TupleCache stores result
                                    ↓                               ↓
                              WS broadcast   ←   pg_notify → PgListener → cache diff
```

### Key Design Decisions

- **Datalog for queries, auto-shape for nesting, TypeScript for custom transforms.** The view (what tuples to fetch) is relational — datalog fits. The nesting (how to build the hierarchy) is derived automatically from the join graph. Custom transforms (sorting, computed fields) use TypeScript.
- **Auto-shape from join structure.** The framework builds a nesting tree from shared variables in the datalog, infers cardinality from the schema (PK-filtered = singular, otherwise = array), and nests flat tuples into hierarchical JSON automatically. Field names use column names from the schema, not variable names.
- **Shape functions are optional.** When present, they receive auto-shaped data and apply custom transforms: `(autoShaped) => customShaped`. Pure, no side effects, easy to test.
- **Joins compile to sequential Prisma queries.** Rather than building raw SQL joins, we resolve join dependencies topologically and execute a series of `findMany` calls, feeding results forward. Simpler, and Prisma handles the SQL.
- **Spread props.** Page components destructure shaped data directly: `({ user, posts }: Props)`.
- **Streaming SSR.** `renderToPipeableStream` sends the HTML shell immediately. Frame components are Suspense boundaries that stream in as their sub-routes resolve.
- **Frame = composable routes.** `<Frame src="/other/route" />` embeds another route inline. During SSR, the sub-route's full pipeline runs server-side. No iframes.
- **Case-insensitive model lookup.** Views use lowercase (`user`, `post`), schema uses PascalCase (`User`, `Post`). The framework resolves this.
- **Isomorphic mutations.** Mutations declared in page files work server-side (direct Prisma + pg_notify) and client-side (POST to auto-registered endpoint).
- **Automatic live updates.** Mutations trigger pg_notify → PgListener → cache diff → WS broadcast → client re-render.

## Project Structure

```
src/
  schema.ts        — Prisma schema parser (subset), extracts models/fields/relations, detects @id
  viewParser.ts    — Parses datalog tagged templates into structured clauses
  queryPlanner.ts  — Compiles parsed views into ordered Prisma query execution plans
  autoShape.ts     — Automatic nesting of flat tuples into hierarchical JSON via join graph
  codegen.ts       — Generates TypeScript tuple interfaces, auto-shape interfaces, and typed mutate export
  index.ts         — Core exports: routes(), compileRoutes(), matchRoute(), executeRoute(), autoShape()
  server.ts        — Hono HTTP server with JSON API, streaming SSR, and mutation endpoints
  cache.ts         — TupleCache with table-based reverse index for live updates
  diff.ts          — PK-based tuple diffing (add/remove/change detection)
  mutations.ts     — mutate() declaration helper and executeMutation() server-side runtime
  listener.ts      — PgListener for Postgres LISTEN/NOTIFY with row-level filtering
  ws.ts            — WebSocket server for broadcasting live updates to subscribers
  routes.ts        — Browser-safe route matching (no Node.js dependencies)
  react/
    render.ts      — SSR rendering pipeline (renderToPipeableStream + Frame resolution)
    Frame.tsx      — Frame component (Suspense-based async route embedding)
    Shell.tsx      — HTML document shell with hydration data injection
    context.ts     — FrameContext for sub-route resolution during SSR
    pages.ts       — Route pattern → page component filename resolver
    hydrate.ts     — Client-side hydration with live updates and frame subscriptions
    useLiveData.ts — React hook for WebSocket subscription and state management
    useMutations.ts — React hook for typed mutation calls
    index.ts       — React module exports

example/
  schema.prisma    — Example Prisma schema (Workspace, Channel, User, Message, Membership)
  routes.ts        — Example routes file with four routes
  server.ts        — Example server entry point with live updates enabled
  client.ts        — Client entry registering page modules for dynamic import
  vite.config.ts   — Vite config for client bundle
  db.ts            — Prisma 7 client + pg Pool setup
  seed.ts          — Database seed script
  pages/
    workspace.$workspaceId.tsx          — Workspace page with embedded channel Frame
    channel.$channelId.tsx              — Channel page with messages and compose form
    channel.$channelId.message.$messageId.tsx — Message detail with author Frame
    user.$userId.tsx                    — User profile page

test/
  test.ts          — End-to-end test with mock Prisma client
  cache-diff.test.ts — Unit tests for tuple cache and diffing

docs/
  README.md        — Documentation index
  routes.md        — Route definitions and view syntax
  pages.md         — Page components and shape functions
  mutations.md     — Isomorphic mutations
  live-updates.md  — Change notification and WebSocket updates
  frames.md        — Composable route embedding
  ssr.md           — Streaming SSR and hydration
  schema.md        — Schema parsing and codegen

prisma.config.ts   — Prisma 7 configuration (datasource URL, schema path)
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
npm run dev                    # starts Hono server on :3000 (uses mock data without DATABASE_URL)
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
- Hono (HTTP server) + `@hono/node-server`
- React 19 (`renderToPipeableStream` for streaming SSR, `use()` for Suspense)
- pg (raw Pool for pg_notify, Client for LISTEN)
- ws (WebSocket server for live updates)
- Vite (client bundle)
