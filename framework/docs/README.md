# Watermelon Documentation

See the [project README](../../README.md) for an overview, feature walkthrough, project layout, and architecture diagram.

## Vite Plugin Setup

The server is handled automatically by the Watermelon Vite plugin. There is no need to create a server manually --- the plugin configures the Hono HTTP server, SSE live server, and PgListener internally.

Configure your `vite.config.ts` to use the Watermelon plugin:

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import watermelon from './framework/plugin'

export default defineConfig({
  plugins: [
    watermelon({
      routes: './routes.ts',
      schema: './schema.prisma',
      routesDir: './routes',
    }),
  ],
})
```

The plugin reads your `routes.ts` and `schema.prisma`, compiles query plans for every route at startup, and serves both SSR HTML and JSON API endpoints automatically. Schema or view errors surface immediately at startup rather than at request time.

## Documentation

- [Routes and Views](./routes.md) --- route definitions, URL patterns, datalog view syntax, joins, and auto-shape output
- [Pages](./pages.md) --- page component structure, auto-shape, typing, mutations, and embedding with Frame
- [Mutations](./mutations.md) --- isomorphic mutations, the `mutate()` function, type safety, and live update integration
- [Optimistic Updates](./optimistic-updates.md) --- automatic optimistic mutations, client-side TupleStore, reconciliation, and rollback
- [Live Updates](./live-updates.md) --- change notification, SSE invalidation, client refetch, and hydration
- [Frames](./frames.md) --- named frames, query param navigation, `belongsInFrame` routes, composable route embedding, streaming, and safety features
- [Streaming SSR](./ssr.md) --- how pages render, the Shell, Suspense boundaries, client hydration, and the rendering pipeline
- [Schema Integration](./schema.md) --- Prisma schema parsing, type generation, primary keys, and the codegen pipeline
