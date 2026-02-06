# Milestones

## Milestone 4 — Server-Side Tuple Cache + App-Level Change Notification ✅

Tuple cache with PK-based diffing, isomorphic mutations with `pg_notify`, row-level filtering, and a Postgres LISTEN-based revalidation pipeline.

### What was built
- **`@id` parsing** (`src/schema.ts`): `isId` on `SchemaField`, `getPrimaryKey()` helper
- **PK in every tuple** (`src/queryPlanner.ts`): `pkColumn` on `QueryStep`, `_pk` auto-included in tuple output
- **Tuple diff** (`src/diff.ts`): PK-based add/remove/change detection via `diffTuples()`
- **Tuple cache** (`src/cache.ts`): `TupleCache` with table-based reverse index and resolved clause bindings for row-level filtering
- **Isomorphic mutations** (`src/mutations.ts`): `mutate()` declaration helper with Prisma TypeMap inference via `createMutate<TypeMap>()`, `executeMutation()` server-side executor with `pg_notify`
- **Row-level filtering** (`src/listener.ts`): NOTIFY payload includes FK values, `PgListener` skips views whose bound params don't match
- **Postgres LISTEN** (`src/listener.ts`): dedicated `pg.Client` connection, listens on `viewpoint_<table>` channels, revalidates matching cache entries
- **Server integration** (`src/server.ts`): cache-aware route execution, auto-registered mutation POST endpoints from page module exports
- **Codegen** (`src/codegen.ts`): generates typed `mutate` export pre-bound to app's Prisma TypeMap (`--prisma` and `--framework` flags)

---

## Milestone 5 — WebSocket + Client Hydration + Live Updates ✅

Full React hydration via Vite, WebSocket-powered live updates for both pages and Frames, directly-callable mutations.

### What was built
- **WebSocket server** (`src/ws.ts`): `ViewpointWsServer` using `ws` with `noServer: true`, subscribe/unsubscribe by route pattern + params, broadcasts `shapedData` on diff
- **Client hydration** (`src/react/hydrate.ts`): `hydrateRoot()` with `useLiveData` hook for WS subscription, `bindMutations()` to make mutations directly callable
- **useLiveData hook** (`src/react/useLiveData.ts`): WS subscribe + `useState` for live shaped data updates
- **Directly callable mutations**: `mutate()` returns a callable function (not just a descriptor). During hydration, `bindMutations()` patches each mutation to POST to the auto-registered endpoint. Components call `mutations.sendMessage({ body, authorId })` directly — no hooks needed
- **Prisma type inference**: codegen generates `export const mutate = createMutate<Prisma.TypeMap>()`. Page files import this typed `mutate` and get automatic args type checking from model name + operation
- **Shell** (`src/react/Shell.tsx`): injects `window.__VIEWPOINT__` with route data and `<script src="/client.js" type="module">`
- **Frame live updates** (`src/react/hydrate.ts`): Frames emit `data-frame-pattern`/`data-frame-params` attributes during SSR. Client-side `subscribeToFrames()` discovers frames, subscribes via WS, and on patch renders the page component directly with `shapedData` using `createRoot`
- **Server-safe Frame imports**: `Frame.tsx` uses dynamic imports for server-only modules (`executeRoute`, `resolvePageModule`), static imports only from `routes.ts` (browser-safe)
- **Route extraction** (`src/routes.ts`): `matchRoute()` and route types extracted to a browser-safe module with no Node.js dependencies
- **Vite config** (`example/vite.config.ts`): client bundle entry, code-split page modules
- **Client entry** (`example/client.ts`): registers page module loaders in `window.__VIEWPOINT_PAGES__`
- **Example compose area** (`example/pages/channel.$channelId.tsx`): real form using directly-callable `mutations.sendMessage()`

### Known limitations (first pass)
- No WS reconnection with exponential backoff
- No cache eviction (LRU/TTL)
- No composite PK support (`@@id`)

---

## Milestone 6 — Client-side Routing + Frames

### Plan
- [ ] Client-side routing: after initial SSR, navigate between routes without full page reloads
- [ ] Make sure Frames can change their src dynamically (e.g. based on user input or other state)
- [ ] Make sure when Frames navigate or pages navigate, old subscriptions are cleaned up and new ones are made

---

## Milestone 7 — Optimistic Updates

### Plan
- [ ] Client-side tuple store applies mutation locally before server confirms
- [ ] Rollback on server rejection

---

## Future Ideas (Not Yet Planned)

- **Vite plugin**: formalize the framework as a Vite plugin

## Cool Features to Explore

- **Shape-as-component-tree**: each named node in the shape becomes a React component boundary with automatic memoization — re-renders scoped to the innermost shape node that a tuple change touches

## Someday Maybe

- [ ] Watch mode: edit `views.ts` or `pages/*.tsx` → server reloads
- [ ] Dev panel: browser overlay showing active tuple store, incoming patches, re-derivation timing
- [ ] CLI: `npx viewpoint init` scaffolds project, `npx viewpoint dev` runs server + watch
- [ ] Layout support: optional `pages/_layout.tsx` wrapper component
- [ ] Missing route params → clear error with param name and route pattern
- [ ] Unknown columns in views → error at `compileRoutes()` time with suggestion
- [ ] Query failures → error boundary in SSR, JSON error in API mode
- [ ] Frame resolution failures → fallback rendering with error info
- [ ] Circular join detection at compile time
- [ ] Type mismatches between view bindings and schema types
- **Auth/policies**: row-level security as datalog clauses that compose with view queries
