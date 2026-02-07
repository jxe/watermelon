# Eggplant 🍆

> A declarative web framework where one file defines your routes, your queries, and your data shape — then everything else happens automatically.

This repo is a **sample app** (a Slack-like messaging tool) built to demo the Eggplant framework, which lives in the [`framework/`](./framework) folder.

**This is a proof of concept.** Eggplant explores one question: what if your framework derived everything — joins, nesting, types, endpoints, live updates, optimistic UI — from a single declarative file? If you're interested in taking this further and turning it into a real thing, let me know.

## What is this?

Instead of writing REST endpoints, loaders, or GraphQL resolvers, you write:

1. 📐 **A Prisma schema** — your data model, the single source of truth
2. 📝 **A `routes.ts` file** — every route and its datalog-style query, all in one place
3. ⚛️ **Page components** in `routes/` — React components that receive auto-shaped nested data as props and also export mutations

The framework handles parsing the datalog, compiling to Prisma queries, executing joins in topological order, nesting flat rows into hierarchical JSON, rendering via streaming SSR, and pushing live updates over SSE.

## Core Features

- 🔮 **Datalog views** — one `routes.ts` file declares every route and its data needs in a concise query syntax
- ⚡ **Automatic live updates** — mutations trigger pg_notify → SSE → client refetch → re-render, zero config
- 🧬 **Isomorphic mutations** — same declaration works server-side and client-side, with automatic optimistic updates
- 📡 **Dead-simple `/live` endpoint** — one SSE connection per client, derived from the current URL; the server figures out what to invalidate
- 🖼 **Frames** — composable route embedding with `<Frame>`, streams during SSR
- 🌊 **Streaming SSR** — React 19 `renderToPipeableStream` sends the shell immediately, Frames fill in progressively
- 🏷️ **Full type generation** — `RouteProps`, typed `mutate()`, route patterns — three exports cover everything your app code needs

### 🔮 Datalog Views in `routes.ts`

One file defines every route and exactly what data it needs, using a datalog-inspired query syntax:

```typescript
import { routes } from 'eggplant'

export default routes({
  '/channel/:channelId': {
    belongsInFrame: 'main',
    page: 'channel.$channelId',
    data: `
      channel(id: $channelId, name, topic)
      message(channelId: $channelId, id, body, authorId: ?authorId, createdAt)
      author: user(id: ?authorId, name, avatar)
    `,
  },
})
```

- `$channelId` binds to the URL parameter
- `?authorId` creates a join between `message` and `user`
- The framework figures out execution order, runs the queries, and auto-shapes flat rows into nested JSON — your component gets `{ channel, message: [{ ..., author }] }` with zero boilerplate

### 🖼 Frames — Composable Route Embedding

`<Frame>` embeds another route's fully-rendered output inline. During SSR, each Frame is a Suspense boundary — the page shell streams immediately, and Frames fill in as their data resolves.

Named Frames bind to URL query parameters, enabling multi-panel layouts where each panel's content is URL-controlled:

```tsx
import { Frame } from 'eggplant/react'

export default function Workspace({ workspace, channel, membership }) {
  return (
    <div style={{ display: 'flex' }}>
      <nav>
        {channel.map(ch => (
          <a href={`?main=/channel/${ch.id}`}># {ch.name}</a>
        ))}
        {membership.map(m => (
          <a href={`?profile=/user/${m.userId}`}>{m.member?.name}</a>
        ))}
      </nav>
      <main>
        <Frame name="main" defaultSrc={`/channel/${channel[0]?.id}`} fallback={<p>Loading chat...</p>} />
      </main>
      <Frame name="profile" />
    </div>
  )
}
```

Links starting with `?` navigate frames without refetching page data. Routes can specify `belongsInFrame: 'frameName'` to restrict which named Frames they render in (and prevent standalone navigation). Frames get live updates, too.

### ⚡ Automatic Live Updates

Mutations trigger a pipeline that broadcasts changes to every connected client in real time:

```
mutation call → Prisma write → pg_notify → PgListener → SSE invalidation → client refetch → re-render
```

- 🏎️ The mutation caller gets an **optimistic update** — the UI updates instantly before the server responds
- 👥 Other clients see the change arrive via SSE-triggered refetch within milliseconds
- 🔄 When the server confirms, optimistic data is silently replaced with the real thing
- 💥 If the POST fails, the optimistic change rolls back automatically

No manual refetch. No polling. No cache invalidation code.

### 🧬 Isomorphic Mutations

Mutations are co-located with page components. Same declaration works server-side (direct Prisma + pg_notify) and client-side (optimistic update + POST):

```typescript
export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}
```

Call them directly from event handlers — no hooks needed. The framework auto-registers POST endpoints and handles optimistic updates.

### 📡 The `/live` Endpoint

Live updates use a single SSE connection per client. The browser opens `GET /live?url=/workspace/ws-1?main=/channel/ch-1` — just the current page URL including frame query params. The server parses the URL, matches it against the route table (including every frame's sub-route), and subscribes the client to the relevant tables. When a mutation fires `pg_notify`, the server checks which subscriptions match, and sends a tiny `invalidate` event. The client refetches `/api/*` for just the affected route.

### 🌊 Streaming SSR

React 19's `renderToPipeableStream` sends the HTML shell immediately. Frame components are Suspense boundaries that stream in as their queries complete. The user sees progressive content instead of a blank page.

## Project Layout

```
┌─── Sample App ─────────────────────────────────────────────────────┐
│                                                                    │
│  routes.ts            Route definitions with datalog views         │
│  schema.prisma        Prisma schema (Workspace, Channel, etc.)     │
│  routes/              Page components                              │
│    workspace.$workspaceId.tsx                                      │
│    channel.$channelId.tsx                                          │
│    channel.$channelId.message.$messageId.tsx                       │
│    user.$userId.tsx                                                │
│  vite.config.ts       Vite config using the eggplant plugin        │
│                                                                    │
├─── Generated ──────────────────────────────────────────────────────┤
│                                                                    │
│  generated/                                                        │
│    eggplant.types.ts  Auto-generated RouteProps, mutate, etc.      │
│    prisma/            Prisma generated client                      │
│                                                                    │
├─── Framework ──────────────────────────────────────────────────────┤
│                                                                    │
│  framework/                                                        │
│    runtime/           Importable as 'eggplant' and 'eggplant/react'│
│      autoShape.ts     Nests flat rows into hierarchical JSON       │
│      mutations.ts     mutate() + optimistic update machinery       │
│      routes.ts        Browser-safe route matching                  │
│      react/                                                        │
│        Frame.tsx      Named frames, query param resolution         │
│        router.ts      Client-side router, frame navigation         │
│        hydrate.ts     Client hydration with live update setup      │
│        tupleStore.ts  Client-side store with optimistic support    │
│        liveUpdates.ts SSE-based live update manager (EventSource)  │
│        useLiveData.ts React hook for TupleStore + SSE subscription │
│        useRouter.ts   React hook for route state                   │
│                                                                    │
│    build/             Codegen + parsing (runs at startup)          │
│      codegen.ts       Generates TypeScript types from routes+schema│
│      schema.ts        Prisma schema parser                         │
│      viewParser.ts    Parses datalog view syntax                   │
│      queryPlanner.ts  Compiles views into Prisma query plans       │
│                                                                    │
│    plugin/            Vite plugin + HTTP server + live updates     │
│      index.ts         Vite plugin entry point                      │
│      execute.ts       Route compilation + query execution          │
│      server.ts        Hono HTTP server (JSON API, SSR, mutations)  │
│      live.ts          SSE live server + subscription registry      │
│      listener.ts      PgListener for Postgres LISTEN/NOTIFY        │
│      react/                                                        │
│        render.ts      SSR rendering pipeline                       │
│        Shell.tsx      HTML document shell                          │
│        pages.ts       Route pattern → page component resolver      │
│                                                                    │
└────────────────────────────────────────────────────────────────────┘
```

## How It All Fits Together

```
schema.prisma ──→ Schema Parser ──→ type info + PK detection
                                         │
routes.ts (datalog views) ──→ View Parser ──→ Query Planner ──→ Prisma findMany
                                         │                          │
                                   generated types              rawRows
                                         │                          │
                                   routes/*.tsx              autoShape (nesting)
                                   (typed props)                    │
                                         │                    nested JSON data
                                         │                          │
                              mutations export        renderToPipeableStream (SSR)
                                         │
                              auto POST endpoints     pg_notify → PgListener
                                                                    │
                              Vite plugin injects       LiveServer (SSE)
                              client hydration                      │
                                         │                 invalidation event
                                         ▼                          │
                              TupleStore (client)  ◄── refetch /api/*
                              + optimistic layer
                                         │
                              autoShape (client-side) → re-render
```

## Quick Start

```bash
npm install
# Set DATABASE_URL in .env, then:
npm run db:migrate
npm run db:seed
npm run dev         # Vite dev server on :3000
```

### Endpoints

Every route is accessible multiple ways:

- **SSR HTML** — `GET /workspace/ws-1` → streamed HTML page
- **JSON API** — `GET /api/workspace/ws-1` → shaped JSON data
- **Mutations** — `POST /api/channel/ch-1/sendMessage` → auto-registered from page exports

## Tech Stack

- **TypeScript** — strict mode, JSX
- **React 19** — `renderToPipeableStream`, `use()`, Suspense
- **Prisma 7** — schema + client with `@prisma/adapter-pg`
- **Vite** — dev server + client bundle, eggplant as a plugin
- **Hono** — HTTP server, used as Vite middleware
- **pg** — raw Pool for pg_notify, Client for LISTEN
- **SSE** — Server-Sent Events for live update invalidation
- **Tailwind CSS 4** — styling

## Docs

Detailed documentation for each subsystem lives in [`framework/docs/`](./framework/docs):

- [Routes and Views](./framework/docs/routes.md) — datalog syntax, joins, auto-shape output
- [Pages](./framework/docs/pages.md) — component structure, typing, mutations
- [Mutations](./framework/docs/mutations.md) — isomorphic mutations, `mutate()`, type safety
- [Optimistic Updates](./framework/docs/optimistic-updates.md) — zero-config optimistic UI, reconciliation
- [Live Updates](./framework/docs/live-updates.md) — pg_notify, SSE invalidation, client refetch
- [Frames](./framework/docs/frames.md) — named frames, query param navigation, belongsInFrame routes, streaming
- [Streaming SSR](./framework/docs/ssr.md) — rendering pipeline, hydration, Shell
- [Schema Integration](./framework/docs/schema.md) — Prisma parsing, type generation, codegen
- [API Reference](./framework/docs/api.md) — everything exported from `eggplant` and `eggplant/react`

## Design Notes

**The React layer is swappable.** The core of Eggplant — datalog parsing, query planning, auto-shape, mutations, live invalidation — is framework-agnostic. The `eggplant/react` layer (`Frame`, `TupleStore`, `useLiveData`, hydration) is one possible frontend. It could be replaced with Remix 3 route components, SolidJS, Vue, or anything that can consume JSON and subscribe to SSE events.

**Prisma was convenient.** A better schema language (something more concise, with first-class support for the datalog semantics) would be a natural evolution.
