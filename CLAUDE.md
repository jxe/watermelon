# Watermelon

A web framework where a single declarative file defines routes and data views (datalog-style queries) — the framework automatically nests flat relational rows into hierarchical JSON via auto-shape, then renders them as streaming SSR React pages with automatic live updates.

See [README.md](./README.md) for the full project overview, architecture, and feature walkthrough. See [docs/](./framework/docs/) for detailed documentation on each subsystem.

## Key Design Decisions

- **Datalog for queries, auto-shape for nesting.** The view (what rows to fetch) is relational — datalog fits. The nesting (how to build the hierarchy) is derived automatically from the join graph. Any custom transforms (sorting, computed fields) happen in the component.
- **Auto-shape from join structure.** The framework builds a nesting tree from shared variables in the datalog, infers cardinality from the schema (PK-filtered = singular, otherwise = array), and nests flat rows into hierarchical JSON automatically. Field names use column names from the schema, not variable names.
- **Joins compile to sequential Prisma queries.** Rather than building raw SQL joins, we resolve join dependencies topologically and execute a series of `findMany` calls, feeding results forward. Simpler, and Prisma handles the SQL.
- **Spread props.** Page components destructure auto-shaped data directly: `({ user, posts }: RouteProps['/...'])`.
- **Streaming SSR.** `renderToPipeableStream` sends the HTML shell immediately. Frame components are Suspense boundaries that stream in as their sub-routes resolve.
- **Frame = composable routes.** `<Frame src="/other/route" />` embeds another route inline. During SSR, the sub-route's full pipeline runs server-side. No iframes.
- **Case-insensitive model lookup.** Views use lowercase (`user`, `post`), schema uses PascalCase (`User`, `Post`). The framework resolves this.
- **Isomorphic mutations with optimistic updates.** Mutations declared in page files work server-side (direct Prisma + pg_notify) and client-side (optimistic local update + POST to auto-registered endpoint). The framework derives optimistic rows from the mutation descriptor automatically.
- **Client-side TupleStore.** The client holds rawRows + nesting tree metadata, runs autoShape locally. This enables optimistic updates (immediate UI feedback) and efficient live updates (SSE invalidation triggers refetch, client re-shapes).
- **Automatic live updates.** Mutations trigger pg_notify → PgListener → SSE invalidation → client refetch → TupleStore reconciles optimistic ops → autoShape → re-render.
- **Vite plugin architecture.** The framework is a Vite plugin. The dev server, SSR, client hydration, and codegen are all handled by the plugin. User code just imports from `watermelon` and `watermelon/react`.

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
npm run dev                    # starts Vite dev server with watermelon plugin
npm run generate               # regenerate watermelon.types.ts from routes + schema
npm test                       # runs end-to-end test with mock Prisma client
```

### With a real database

```bash
# Set DATABASE_URL in .env, then:
npm run db:migrate
npm run db:seed
npm run dev
```

## Tech Stack

- TypeScript (strict mode, JSX)
- Prisma 7 (schema format + client with `@prisma/adapter-pg`)
- Vite (dev server + client bundle) with watermelon plugin
- Hono (HTTP server, used as Vite middleware)
- React 19 (`renderToPipeableStream` for streaming SSR, `use()` for Suspense)
- pg (raw Pool for pg_notify, Client for LISTEN)
- SSE (Server-Sent Events for live update invalidation)
