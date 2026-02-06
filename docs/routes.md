# Routes and Views

## Route Definitions

Routes are defined using the `routes()` function, which takes a map of URL patterns to route entries:

```typescript
import { routes } from 'viewpoint'

export default routes({
  '/workspace/:workspaceId': {
    view: `
      workspace(id: $workspaceId, name: ?workspaceName)
      channel(workspaceId: $workspaceId, id: ?channelId, name: ?channelName, topic: ?channelTopic)
      membership(workspaceId: $workspaceId, userId: ?memberId, role: ?memberRole)
      member: user(id: ?memberId, name: ?memberName, avatar: ?memberAvatar)
    `,
  },

  '/channel/:channelId': {
    view: `
      channel(id: $channelId, name: ?channelName, topic: ?channelTopic)
      message(channelId: $channelId, id: ?messageId, body: ?messageBody, authorId: ?messageAuthorId, createdAt: ?messageCreatedAt)
      author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
    `,
    page: 'channel.$channelId',   // optional: custom page filename
  },
})
```

### Route Entry Fields

- **`view`** (required) --- a datalog view string declaring what data to fetch
- **`page`** (optional) --- custom page component filename (without extension). If omitted, the filename is derived from the route pattern.

## URL Patterns

Route patterns use `:param` segments for dynamic values:

```
/workspace/:workspaceId          -> params: { workspaceId: "ws-1" }
/channel/:channelId              -> params: { channelId: "ch-1" }
/channel/:channelId/message/:messageId -> params: { channelId: "ch-1", messageId: "m-1" }
```

Parameters extracted from the URL are always strings. The query planner automatically coerces them to the column's Prisma type when building queries (e.g., `"42"` becomes `42` for an `Int` column).

## Accessing Routes

Every route serves two response types from the same URL:

### SSR HTML (default)

```
GET /workspace/ws-1
```

Returns a streamed HTML page rendered server-side.

### JSON API

```
GET /api/workspace/ws-1
```

Returns the shaped JSON data directly. The `/api` prefix is stripped before matching.

You can also request JSON from the primary URL by sending `Accept: application/json`:

```
GET /workspace/ws-1
Accept: application/json
```

### Mutation Endpoints

When a page module exports `mutations`, the server auto-registers POST endpoints:

```
POST /api/channel/:channelId/sendMessage
```

The mutation name becomes the final path segment. Request body is JSON, response is the mutation result. See [Mutations](./mutations.md) for details.

## View Syntax

A view is a multiline string where each line is a **clause**. Each clause names a database table and specifies which columns to select or filter by.

### Clause Syntax

Each clause follows this format:

```
table(column: value, column: value, ...)
```

Or with an alias:

```
alias: table(column: value, column: value, ...)
```

Table names are case-insensitive --- `user` in a view matches `User` in your Prisma schema.

### Value Types

There are three kinds of values you can bind to a column:

#### Variables: `?variableName`

Bind a column's value to a named variable. The variable appears in the output tuples.

```
user(id: ?userId, name: ?userName, avatar: ?userAvatar)
```

This selects the `id`, `name`, and `avatar` columns, and exposes them as `userId`, `userName`, and `userAvatar` in the resulting tuples.

#### Parameters: `$paramName`

Filter by a route parameter. The parameter name must match a `:param` segment in the route pattern.

```
// Route: /channel/:channelId
channel(id: $channelId, name: ?channelName)
```

This generates a `WHERE id = :channelId` filter. Parameters are automatically coerced to the column's Prisma type (e.g., a string URL param becomes an `Int` if the column is `Int`).

#### Constants: literals

Filter by a literal value. Supported types:

```
table(active: true)                // boolean
table(active: false)               // boolean
table(role: "admin")               // string
table(priority: 1)                 // number
```

### Joins via Shared Variables

When the same `?variable` name appears in multiple clauses, the framework creates a join. The first clause that mentions a variable is the **producer** and later clauses are **consumers**.

```
membership(workspaceId: $workspaceId, userId: ?memberId, role: ?memberRole)
member: user(id: ?memberId, name: ?memberName, avatar: ?memberAvatar)
```

Here `?memberId` appears in both `membership` and `member`. The framework:

1. Executes `membership` first (it produces `?memberId` values)
2. Collects all distinct `memberId` values from the results
3. Executes the `user` query with `WHERE id IN (...)` using those values

This topological ordering is automatic --- you never need to think about execution order.

### Aliases

Use an alias when you reference the same table more than once, or when you want a more descriptive key in the tuple output:

```
author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
```

Without the `author:` alias, this clause would use `user` as its key in the tuples object. The alias changes the key to `author`, avoiding a conflict if you also have a `user(...)` clause.

## Auto-Shape Output

When a view executes, the framework automatically nests the results into hierarchical JSON based on the join structure. Field names use the original column names from your schema (not variable names).

```typescript
// For the channel view above, auto-shape produces:
{
  channel: {                          // singular (PK-filtered by $channelId)
    id: "ch-1",
    name: "general",
    topic: "General discussion"
  },
  message: [                          // array (non-PK filter)
    {
      id: "m1", channelId: "ch-1", body: "Hello",
      authorId: "u1", createdAt: "2024-...",
      author: {                       // singular child (PK-joined)
        id: "u1", name: "Alice", avatar: null
      }
    },
    {
      id: "m2", channelId: "ch-1", body: "Hi there",
      authorId: "u2", createdAt: "2024-...",
      author: { id: "u2", name: "Bob", avatar: null }
    },
  ],
}
```

### How nesting works

- **Join graph determines hierarchy**: shared variables (`?var`) create parent-child relationships. The clause that first mentions a variable is the parent; clauses that consume it become children.
- **Cardinality is inferred from the schema**: if a clause is filtered/joined on its primary key column, it produces a singular object (or `null`). Otherwise it produces an array.
- **Root clauses** (no join dependency) become top-level keys in the output.

### Flat tuples (legacy)

The underlying flat tuple arrays (with variable names like `messageBody` instead of `body`) are still available for backward compatibility via `RouteViews` types and the cache/diff system.

## Server Setup

The server is created with `createServer()`:

```typescript
import { parseSchema } from 'viewpoint'
import { createServer } from 'viewpoint/server'
import { Pool } from 'pg'
import routes from './routes'

const schema = parseSchema(fs.readFileSync('schema.prisma', 'utf-8'))
const pool = new Pool({ connectionString: process.env.DATABASE_URL })

const { app, wsServer, listener, cache } = createServer({
  routes,                 // RouteDef[] from routes()
  schema,                 // parsed Prisma schema
  prisma,                 // Prisma client instance
  pagesDir: path.join(__dirname, 'pages'),
  pool,                   // pg Pool for mutations (optional)
  connectionString: process.env.DATABASE_URL,  // for PgListener (optional)
})

const server = serve({ fetch: app.fetch, port: 3000 })

// Enable WebSocket upgrades for live updates
server.on('upgrade', (req, socket, head) => {
  wsServer?.handleUpgrade(req, socket, head)
})

// Start listening for database changes
await listener?.start()
```

### Server Options

| Option | Required | Description |
|--------|----------|-------------|
| `routes` | Yes | Route definitions from `routes()` |
| `schema` | Yes | Parsed Prisma schema |
| `prisma` | Yes | Prisma client instance |
| `pagesDir` | Yes | Path to page component files |
| `pool` | No | pg Pool for `pg_notify` in mutations |
| `connectionString` | No | Postgres connection string for PgListener |
| `cache` | No | Custom TupleCache instance |

### Server Result

| Property | Description |
|----------|-------------|
| `app` | Hono application instance |
| `wsServer` | WebSocket server (if `connectionString` provided) |
| `listener` | PgListener instance (if `connectionString` provided) |
| `cache` | TupleCache instance |

`createServer` calls `compileRoutes()` at startup, which builds query plans for every route. This means schema or view errors surface immediately at startup rather than at request time.

## Full Example

Given this schema:

```prisma
model Workspace {
  id       String       @id
  name     String
  channels Channel[]
  members  Membership[]
}

model Channel {
  id          String    @id
  workspaceId String
  workspace   Workspace @relation(fields: [workspaceId], references: [id])
  name        String
  topic       String?
}

model Membership {
  id          String    @id
  workspaceId String
  userId      String
  role        String    @default("member")
}

model User {
  id     String  @id
  name   String
  avatar String?
}
```

A workspace route with its view:

```typescript
// routes.ts
export default routes({
  '/workspace/:workspaceId': {
    view: `
      workspace(id: $workspaceId, name: ?workspaceName)
      channel(workspaceId: $workspaceId, id: ?channelId, name: ?channelName, topic: ?channelTopic)
      membership(workspaceId: $workspaceId, userId: ?memberId, role: ?memberRole)
      member: user(id: ?memberId, name: ?memberName, avatar: ?memberAvatar)
    `,
  },
})
```

The query planner executes in this order:

1. `workspace` --- filtered by `$workspaceId`
2. `channel` --- filtered by `$workspaceId`
3. `membership` --- filtered by `$workspaceId`, produces `?memberId`
4. `member` (user) --- joined on `?memberId` from step 3

The auto-shape output from this view is ready to use directly as component props. See [Pages and Shape Functions](./pages.md) for how to use auto-shaped data and optional custom transforms.
