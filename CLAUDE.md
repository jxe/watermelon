# Viewpoint

A web framework where a single declarative file defines routes, data views (datalog-style queries), and typed shape functions that transform flat relational tuples into nested JSON — then renders them as streaming SSR React pages.

## Core Idea

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. **A Prisma schema** — ground truth for your data model
2. **A single `views.ts` file** — defines ALL routes, each with:
   - A **datalog-style view** (tagged template) declaring which tuples to fetch and how they join
   - A **shape function** (plain TypeScript) that transforms flat tuples into the nested structure your UI needs
3. **Page components** in `pages/` — pure React components that receive shaped data as props

The framework handles: parsing the datalog → compiling to Prisma queries → executing joins in topological order → passing typed tuple sets to your shape function → rendering the page component via streaming SSR.

## Architecture

```
schema.prisma → Schema Parser → type info
                                    ↓
views.ts (datalog + shape fns) → View Parser → Query Planner → Prisma findMany calls
                                    ↓                               ↓
                              ShapeOf<> types              shaped JSON data
                                    ↓                               ↓
                              pages/*.tsx              renderToPipeableStream
                              (typed props)            (streaming SSR + Frame)
```

### Key Design Decisions

- **Datalog for queries, TypeScript for shapes.** The view (what tuples to fetch) is inherently relational — datalog fits. The shape (how to transform them) is computation — TypeScript is better than inventing a DSL.
- **Variable names flow through.** A `?userName` binding in the datalog becomes `userName` in the typed tuple interface and in the shape function. One namespace, end to end.
- **Joins compile to sequential Prisma queries.** Rather than building raw SQL joins, we resolve join dependencies topologically and execute a series of `findMany` calls, feeding results forward. Simpler, and Prisma handles the SQL.
- **Shape functions are pure.** `(tuples) => shapedJSON`. No side effects, easy to test, can run on server or client.
- **No codegen for types.** Shape function return types flow through TypeScript generics via `satisfies` + `ShapeOf<Routes, '/pattern'>`. Zero build steps for types.
- **Spread props.** Page components destructure shaped data directly: `({ user, posts }: Props)`.
- **Streaming SSR.** `renderToPipeableStream` sends the HTML shell immediately. Frame components are Suspense boundaries that stream in as their sub-routes resolve.
- **Frame = composable routes.** `<Frame src="/other/route" />` embeds another route inline. During SSR, the sub-route's full pipeline runs server-side. No iframes.
- **Case-insensitive model lookup.** Views use lowercase (`user`, `post`), schema uses PascalCase (`User`, `Post`). The framework resolves this.

## Project Structure

```
src/
  schema.ts        — Prisma schema parser (subset), extracts models/fields/relations
  viewParser.ts    — Parses datalog tagged templates into structured clauses
  queryPlanner.ts  — Compiles parsed views into ordered Prisma query execution plans
  codegen.ts       — Generates TypeScript ViewTuples interfaces from schema + views
  index.ts         — Core exports: view(), router(), ShapeOf, compileRoutes(), matchRoute(), executeRoute()
  server.ts        — Hono HTTP server with JSON API + streaming SSR
  react/
    render.ts      — SSR rendering pipeline (renderToPipeableStream + Frame resolution)
    Frame.tsx      — Frame component (Suspense-based async route embedding)
    Shell.tsx      — HTML document shell wrapper
    context.ts     — FrameContext for sub-route resolution during SSR
    pages.ts       — Route pattern → page component filename resolver
    hydrate.ts     — Client-side hydration entry (placeholder)
    index.ts       — React module exports

example/
  schema.prisma    — Example Prisma schema (User, Community, Event, Rsvp, Post, Comment)
  views.ts         — Example views file with two routes
  server.ts        — Example server entry point (works with mock or real Prisma)
  db.ts            — Prisma 7 client singleton with PostgreSQL adapter
  seed.ts          — Database seed script
  pages/
    community.$communityId.events.tsx  — Community events page
    user.$userId.posts.tsx             — User posts page (with Frame embedding)

test/
  test.ts          — End-to-end test with mock Prisma client

prisma.config.ts   — Prisma 7 configuration (datasource URL, schema path)
```

## Datalog View Syntax

```
table(column: ?variable, column: $param, column: "constant", column: true)
alias: table(column: ?variable, ...)
```

- `?variable` — bind column to a named variable (appears in tuple output)
- `$param` — filter by route parameter (auto-coerced to schema type)
- `true`, `false`, `"string"`, `123` — filter by constant value
- `alias: table(...)` — use alias as the key in the tuple output (for when you reference the same table twice)

Variables shared across clauses create joins. The query planner resolves these automatically.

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

- `GET /api/community/comm-1/events` — JSON API (shaped data)
- `GET /community/comm-1/events` — SSR HTML (streaming, with Frame resolution)
- `GET /user/user-1/posts` — SSR HTML with embedded Frame (`/community/comm-1/events`)

## Tech Stack

- TypeScript (strict mode, JSX)
- Prisma 7 (schema format + client with `@prisma/adapter-pg`)
- Hono (HTTP server) + `@hono/node-server`
- React 19 (`renderToPipeableStream` for streaming SSR, `use()` for Suspense)
