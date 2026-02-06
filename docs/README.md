# Viewpoint Documentation

Viewpoint is a declarative web framework where a single file defines routes, data views, and shape functions that transform relational tuples into nested JSON --- then renders them as streaming SSR React pages.

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. **A Prisma schema** --- ground truth for your data model
2. **A routes file** --- defines all routes, each with a datalog-style view declaring what data to fetch
3. **Page components** --- React components that export a `shape` function and a default component

The framework handles parsing the datalog, compiling to Prisma queries, executing joins in topological order, passing typed tuple sets to your shape function, and rendering the page via streaming SSR.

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

Every route is accessible two ways:

- **SSR HTML** --- `GET /workspace/ws-1` returns a streamed HTML page
- **JSON API** --- `GET /api/workspace/ws-1` returns the shaped JSON data (or request with `Accept: application/json`)

## Documentation

- [Routes and Views](./routes.md) --- route definitions, URL patterns, datalog view syntax, joins, tuple output, and server setup
- [Pages and Shape Functions](./pages.md) --- page component structure, shape functions, typing, and embedding with Frame
- [Frames](./frames.md) --- composable route embedding with `<Frame>`, nesting, streaming behavior, and safety features
- [Streaming SSR](./ssr.md) --- how pages render, the Shell, Suspense boundaries, and the rendering pipeline
- [Schema Integration](./schema.md) --- Prisma schema parsing, type generation, and the codegen pipeline

## Project Structure

```
src/
  schema.ts        - Prisma schema parser, extracts models/fields/relations
  viewParser.ts    - Parses datalog tagged templates into structured clauses
  queryPlanner.ts  - Compiles parsed views into ordered Prisma query plans
  codegen.ts       - Generates TypeScript tuple interfaces from schema + views
  index.ts         - Core exports: routes(), compileRoutes(), matchRoute(), executeRoute()
  server.ts        - Hono HTTP server with JSON API + streaming SSR
  react/
    render.ts      - SSR rendering pipeline (renderToPipeableStream)
    Frame.tsx      - Frame component (Suspense-based route embedding)
    Shell.tsx      - HTML document shell wrapper
    context.ts     - FrameContext for sub-route resolution during SSR
    pages.ts       - Route pattern to page component resolver
    hydrate.ts     - Client-side hydration entry (placeholder)

example/
  schema.prisma    - Example Prisma schema (Workspace, Channel, User, Message, Membership)
  routes.ts        - Example routes file with four routes
  server.ts        - Example server entry point
  pages/           - Page components for each route
```

## How It Fits Together

```
schema.prisma --> Schema Parser --> type info
                                       |
routes.ts (datalog views) --> View Parser --> Query Planner --> Prisma findMany calls
                                       |                            |
                                 generated types             tuple results
                                       |                            |
                                 pages/*.tsx                  shape(tuples)
                                (typed props)                       |
                                       |                     shaped JSON data
                                       |                            |
                                       +----> renderToPipeableStream (streaming SSR)
```
