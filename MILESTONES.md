# Milestones

## Milestone 1 —

- [ ] remove shape concept. autoShape is all; what was in shape can be moved into the component
- [ ] I'm not so sure the client side tuplestores and wireformat stuff for updating and so on is right

---

## Milestone 2 — Vite Plugin & other improvements

- **Vite plugin**: formalize the framework as a Vite plugin

## Milestone 3 — Other Improvements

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
