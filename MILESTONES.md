# Milestones

## Milestone 1 — Static Views ✅

End-to-end: `views.ts` file → typed tuples → shaped JSON → HTTP server.

### Done
- [x] Prisma schema parser (subset: models, fields, relations, types)
- [x] Datalog view parser (`?variable`, `$param`, constants, aliases)
- [x] Query planner: topological sort of join dependencies → ordered Prisma `findMany` calls
- [x] Execution engine: runs query plan against Prisma client, resolves joins, renames to variable names
- [x] Shape functions: plain TypeScript, receives typed tuple sets, returns nested JSON
- [x] Codegen: generates `ViewTuples` TypeScript interfaces from schema + parsed views
- [x] Route matching with param extraction
- [x] Single `views.ts` file as combined routing + data view definition
- [x] End-to-end test with mock Prisma client
- [x] Hono HTTP server: `matchRoute` → `executeRoute` → JSON response, with `/api/*` prefix
- [x] Type inference via generic `router()` + `ShapeOf<Routes, '/pattern'>` — no codegen CLI needed
- [x] Prisma 7 wiring: `prisma.config.ts`, `@prisma/adapter-pg`, seed script
- [x] Param type coercion: route params auto-coerced to schema types (Int, Boolean, etc.)

---

## Milestone 2 — React SSR + Frame Component ✅

Streaming server-side rendering with composable route embedding.

### Done
- [x] Page component convention: `pages/` directory, filenames use `.` as path separator and `$param` for dynamic segments
- [x] Streaming SSR via React 19's `renderToPipeableStream` — shell streams immediately
- [x] `<Frame src="/other/route" fallback={<p>Loading...</p>} />` component embeds another route inline
- [x] Frame uses `use()` + Suspense for async resolution — frames stream in as they resolve
- [x] Frame resolves sub-routes: match → execute view → shape → import page → render, all server-side
- [x] Circular reference detection (tracks URL stack per render path)
- [x] Maximum nesting depth (5 levels) prevents infinite recursion
- [x] Page components receive shaped data as spread props: `({ user, posts }: Props)` not `({ data })`
- [x] `ShapeOf<Routes, '/pattern'>` utility type — page components get full type inference from shape functions, no codegen step
- [x] Server auto-selects JSON vs SSR HTML based on `Accept` header
- [x] HTML shell with `<meta charset>` and `<div id="root">`

### Key decisions
- **No codegen for types.** Shape function return types flow through TypeScript generics via `satisfies Record<string, RouteConfig>` + `ShapeOf<>`. Zero build steps for types.
- **Spread props, not wrapped.** Components destructure directly: `({ user, posts })` instead of `({ data: { user, posts } })`.
- **Streaming, not blocking.** `renderToPipeableStream` sends the shell immediately. Frames are Suspense boundaries that stream in as their data resolves. Multiple frames resolve concurrently.
- **Frame = composable routes.** A Frame embeds any route's rendered output. During SSR, the sub-route's full pipeline runs (match → query → shape → page component). No iframes.
- **Prisma 7 config pattern.** Datasource URL in `prisma.config.ts` (not in schema), driver adapter (`@prisma/adapter-pg`), generator `prisma-client` (not `prisma-client-js`).

### How types work (no codegen)

```ts
// views.ts
const routes = {
  '/user/:userId/posts': { view: view`...`, shape: (tuples) => ({ user: ..., posts: ... }) },
} satisfies Record<string, RouteConfig>
export type Routes = typeof routes
export default router(routes)

// pages/user.$userId.posts.tsx
import type { ShapeOf } from '../src'
import type { Routes } from '../views'
type Props = ShapeOf<Routes, '/user/:userId/posts'>
export default function UserPosts({ user, posts }: Props) { ... }
```

### How Frame works

```tsx
// In any page component:
<Frame src="/community/comm-1/events" fallback={<p>Loading events...</p>} />
```

During SSR:
1. Outer page shell streams immediately (with fallback shown for Frame)
2. Frame triggers Suspense via `use()` with a promise
3. Promise resolves: `matchRoute` → `executeRoute` → import page component → render
4. React streams the resolved Frame content, replacing the fallback
5. Nested Frames are supported (with depth limit) — each is its own Suspense boundary

---

## Milestone 3 — Error Handling + Validation

Graceful error handling throughout the pipeline.

### Plan
- [ ] Missing route params → clear error with param name and route pattern
- [ ] No route match → 404 page (SSR) or JSON error
- [ ] Unknown columns in views → error at `compileRoutes()` time with suggestion
- [ ] Query failures → error boundary in SSR, JSON error in API mode
- [ ] Frame resolution failures → fallback rendering with error info
- [ ] Circular join detection at compile time
- [ ] Type mismatches between view bindings and schema types

---

## Milestone 4 — Postgres Watching + Server-Side Tuple Cache

Add live change detection. The server knows when data changes and which views are affected.

### Plan
- [ ] Postgres LISTEN/NOTIFY: add triggers on tables referenced by views (AFTER INSERT/UPDATE/DELETE)
- [ ] View manager: per-active-view, track which tables it depends on (already known from parsed view)
- [ ] Server-side tuple cache: after initial query, cache the tuple set (keyed by route pattern + params)
- [ ] On NOTIFY: identify affected views → re-query → diff against cached tuples → log the diff
- [ ] Diff format: `{ added: TupleRow[], removed: TupleRow[], changed: TupleRow[] }` per clause alias

### Key decision
Re-query the full view on any change to a touched table. No incremental datalog — just diff the results. This is the simplest correct approach and fast enough for most app-sized views (they're already scoped by params).

### Optimization (later)
The NOTIFY payload can include the changed row's key fields. If they don't match the view's bound params, skip the re-query entirely. For example, a change to `event` with `communityId = "other-community"` can be skipped for a view bound to `$communityId = "comm-1"`.

---

## Milestone 5 — WebSocket + Client Live Updates

Push live updates to the browser. The client maintains a tuple store and re-derives the shape on every change.

### Plan
- [ ] WebSocket endpoint: client connects, subscribes to a route + params
- [ ] Initial load: SSR page as in milestone 2, then upgrade to WS for live updates
- [ ] On server diff: send tuple patches (added/removed rows) to subscribed clients
- [ ] Client tuple store: simple `Map<alias, Map<id, row>>`, applies patches
- [ ] On patch: re-run the shape function client-side, re-render the page component with new props
- [ ] The shape function runs identically on server (initial SSR) and client (live updates)

### Tuple store design
```ts
type TupleStore = Map<string, Map<string, Record<string, any>>>
//                     alias      row id     variable → value
```

The shape function is the same one from the views.ts file — it's a pure function that can run anywhere. On the server it runs after the initial query. On the client it re-runs after each patch.

### Open question
How does the client identify rows for diffing? Options:
- Require an `id` binding in every clause (convention)
- Framework infers the primary key from the schema
- Server assigns synthetic row keys

Leaning toward: framework infers PK from schema, includes it automatically in every tuple.

---

## Milestone 6 — DX Polish

Make the developer experience feel as smooth as Prisma's.

### Plan
- [ ] Watch mode: edit `views.ts` or `pages/*.tsx` → server reloads
- [ ] Dev panel: browser overlay showing active tuple store, incoming patches, re-derivation timing
- [ ] Typed shape functions: codegen produces the tuple input type so you get autocomplete inside the shape function (currently `any`)
- [ ] CLI: `npx viewpoint init` scaffolds project, `npx viewpoint dev` runs server + watch
- [ ] Client hydration: ship shaped data as `window.__VIEWPOINT_DATA__`, hydrate page + frames
- [ ] Client-side Frame fetching: on navigation, Frame fetches `/api/...` and re-renders
- [ ] Layout support: optional `pages/_layout.tsx` wrapper component
- [ ] Documentation + examples

---

## Future Ideas (Not Yet Planned)

- **Mutations**: declare what facts to assert/retract, framework auto-invalidates affected views
- **Auth/policies**: row-level security as datalog clauses that compose with view queries
- **Optimistic updates**: client-side tuple store applies mutation locally before server confirms
- **Shape-as-component-tree**: each named node in the shape becomes a React component boundary with automatic memoization — re-renders scoped to the innermost shape node that a tuple change touches
- **Client-side routing**: after initial SSR, navigate between routes without full page reloads, prefetch views
- **Time-dependent shapes**: `now()` in shape functions triggers periodic re-derivation
- **Aggregation in views**: extend the datalog with `count`, `sum`, etc. at the query level (currently done in shape functions which is fine)
- **DataScript on client**: swap the simple tuple store for DataScript if client-side computed views or arbitrary ad-hoc queries become needed
