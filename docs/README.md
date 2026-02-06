# Viewpoint Documentation

Viewpoint is a declarative web framework where a single file defines routes, data views, and shape functions that transform relational tuples into nested JSON --- then renders them as streaming SSR React pages with automatic live updates.

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. **A Prisma schema** --- ground truth for your data model
2. **A routes file** --- defines all routes, each with a datalog-style view declaring what data to fetch
3. **Page components** --- React components that receive auto-shaped nested data as props, with optional `mutations` and optional `shape` functions for custom transforms

The framework handles parsing the datalog, compiling to Prisma queries, executing joins in topological order, automatically nesting flat tuples into hierarchical JSON via auto-shape, rendering the page via streaming SSR, and pushing live updates to connected clients.

## Quick Start

```bash
npm install --ignore-scripts   # Node 23 needs --ignore-scripts for Prisma 7
npm run dev                    # starts server on :3000 (uses mock data without DATABASE_URL)
```

With a real database:

```bash
# Set DATABASE_URL in .env, then:
npm run db:migrate
npm run db:seed
npm run dev
```

## Endpoints

Every route is accessible multiple ways:

- **SSR HTML** --- `GET /workspace/ws-1` returns a streamed HTML page
- **JSON API** --- `GET /api/workspace/ws-1` returns the shaped JSON data
- **Mutation API** --- `POST /api/workspace/ws-1/mutationName` executes a mutation

## Documentation

- [Routes and Views](./routes.md) --- route definitions, URL patterns, datalog view syntax, joins, tuple output, and server setup
- [Pages and Shape Functions](./pages.md) --- page component structure, shape functions, typing, mutations, and embedding with Frame
- [Mutations](./mutations.md) --- isomorphic mutations, the `mutate()` function, type safety, and live update integration
- [Optimistic Updates](./optimistic-updates.md) --- automatic optimistic mutations, client-side tuple store, reconciliation, and rollback
- [Live Updates](./live-updates.md) --- change notification, caching, diffing, WebSocket broadcast, and client hydration
- [Frames](./frames.md) --- composable route embedding with `<Frame>`, nesting, streaming behavior, live updates, and safety features
- [Streaming SSR](./ssr.md) --- how pages render, the Shell, Suspense boundaries, client hydration, and the rendering pipeline
- [Schema Integration](./schema.md) --- Prisma schema parsing, type generation, primary keys, and the codegen pipeline

## Project Structure

```
src/
  schema.ts        - Prisma schema parser, extracts models/fields/relations
  viewParser.ts    - Parses datalog tagged templates into structured clauses
  queryPlanner.ts  - Compiles parsed views into ordered Prisma query plans
  autoShape.ts     - Automatic nesting of flat tuples into hierarchical JSON
  codegen.ts       - Generates TypeScript tuple and auto-shape interfaces
  index.ts         - Core exports: routes(), compileRoutes(), matchRoute(), executeRoute()
  server.ts        - Hono HTTP server with JSON API, SSR, and mutation endpoints
  cache.ts         - Tuple cache with table-based reverse index
  diff.ts          - PK-based tuple diffing (add/remove/change)
  mutations.ts     - mutate() declaration helper and executeMutation() runtime
  listener.ts      - PgListener for Postgres LISTEN/NOTIFY
  ws.ts            - WebSocket server for live update broadcast
  routes.ts        - Browser-safe route matching (no Node.js deps)
  react/
    render.ts      - SSR rendering pipeline (renderToPipeableStream)
    Frame.tsx      - Frame component (Suspense-based route embedding)
    Shell.tsx      - HTML document shell with hydration data injection
    context.ts     - FrameContext for sub-route resolution during SSR
    pages.ts       - Route pattern to page component resolver
    hydrate.ts     - Client-side hydration with live updates
    tupleStore.ts  - Client-side tuple store with optimistic update support
    useLiveData.ts - React hook for TupleStore + WebSocket subscription
    useMutations.ts - React hook for typed mutation calls

example/
  schema.prisma    - Example Prisma schema (Workspace, Channel, User, Message, Membership)
  routes.ts        - Example routes file with four routes
  server.ts        - Example server entry point with live updates
  client.ts        - Client entry registering page modules
  vite.config.ts   - Vite config for client bundle
  db.ts            - Prisma client + pg Pool setup
  pages/           - Page components for each route
```

## How It Fits Together

```
schema.prisma --> Schema Parser --> type info + PK detection
                                       |
routes.ts (datalog views) --> View Parser --> Query Planner --> Prisma findMany calls
                                       |                            |
                                 generated types             flat tuples (per clause)
                                       |                            |
                                 pages/*.tsx                  autoShape (nesting tree)
                                (typed props)                       |
                                       |                     nested JSON data
                                       |                            |
                                       |                     [optional shape fn]
                                       |                            |
                                       +----> renderToPipeableStream (streaming SSR)
                                       |                            |
                                       |                     TupleCache stores result
                                       |                            |
                                       +----> hydrate.ts (client)   |
                                              |                     |
                                       TupleStore (tuples +  <-- pg_notify --> PgListener
                                        optimistic layer)                          |
                                              |                                    |
                                       autoShape + shape   <--- WS tuples  <------+
                                              |
                                       live re-render (instant for mutations via optimistic updates)
```
