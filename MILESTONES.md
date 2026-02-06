# Milestones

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

## Milestone 6 — Client-side Routing + Frames

### Plan
- [ ] Client hydration: ship shaped data as `window.__VIEWPOINT_DATA__`, hydrate page + frames
- [ ] Client-side Frame fetching: on navigation, Frame fetches `/api/...` and re-renders
- [ ] Client-side routing: after initial SSR, navigate between routes without full page reloads, prefetch views

---

## Milestone 7 — Mutations + Optimistic Updates

### Plan
- [ ] Mutations: declare what facts to assert/retract, framework auto-invalidates affected views
- [ ] Optimistic updates: client-side tuple store applies mutation locally before server confirms

---

## Future Ideas (Not Yet Planned)

- **Auth/policies**: row-level security as datalog clauses that compose with view queries
- **Shape-as-component-tree**: each named node in the shape becomes a React component boundary with automatic memoization — re-renders scoped to the innermost shape node that a tuple change touches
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
