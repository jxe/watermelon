# Milestones

## Milestone 2 — Client-side Routing + Frames

### Plan
- [ ] Client-side routing: after initial SSR, navigate between routes without full page reloads
- [ ] Make sure Frames can change their src dynamically (e.g. based on user input or other state)
- [ ] Make sure when Frames navigate or pages navigate, old subscriptions are cleaned up and new ones are made

---

## Milestone 3 — Optimistic Updates

### Plan
- [ ] Client-side tuple store applies mutation locally before server confirms
- [ ] Rollback on server rejection

---

## Milestone 4 — Vite Plugin & other improvements

- Improve the format of 'view' inside routes.ts to be more concise, by allowing a shorthand of just listing column names if they don't need to match each other
- **Vite plugin**: formalize the framework as a Vite plugin

## Milestone 5 — Other Improvements

- Consider using the fetch-router from github.com/remix-run/remix/ on both server and client for routing, instead of our custom implementation
- Consider droping hono for node-fetch-server

## Someday Maybe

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
- **Auth/policies**: row-level security as datalog clauses that compose with view queries
