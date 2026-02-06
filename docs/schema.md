# Schema Integration

Viewpoint uses your Prisma schema as the source of truth for your data model. The framework parses the schema to understand models, fields, types, and relations --- then uses that information for query planning, type coercion, and code generation.

## Schema Parsing

At startup, the Prisma schema file is parsed into a structured representation:

```typescript
import { parseSchema } from 'viewpoint'
import * as fs from 'fs'

const schemaSource = fs.readFileSync('schema.prisma', 'utf-8')
const schema = parseSchema(schemaSource)
```

The parser extracts:

- **Models** --- each Prisma model becomes a `SchemaModel` with its fields
- **Fields** --- each field's name, type, optionality, and whether it's a relation
- **Relations** --- `@relation(fields: [...], references: [...])` annotations are parsed to understand foreign keys

### Supported Prisma Features

The parser handles a practical subset of Prisma schema syntax:

- `model` blocks with scalar and relation fields
- Field types: `String`, `Int`, `Float`, `Boolean`, `DateTime`, `BigInt`, `Decimal`, `Bytes`, `Json`
- Optional fields (`String?`)
- List relations (`Post[]`)
- `@id`, `@default`, `@relation` attributes
- `@@unique` model-level attributes

### Primary Key Detection

The parser detects `@id` attributes and tracks which field is the primary key for each model. This enables:

- **`_pk` in tuples**: every tuple includes a `_pk` field with the row's primary key value
- **Tuple diffing**: the live update system uses `_pk` to detect added/removed/changed rows
- **`getPrimaryKey(model)`**: helper function to get a model's PK field name

Currently only single-column `@id` is supported, not composite `@@id`.

### Case-Insensitive Model Lookup

Views use lowercase table names (`user`, `channel`) while Prisma schemas use PascalCase (`User`, `Channel`). The framework resolves this automatically --- you never need to worry about casing in your views.

## Type Coercion

Route parameters arrive as strings from the URL. The query planner uses schema type information to coerce them to the correct type before passing them to Prisma:

| Prisma Type | Coercion |
|---|---|
| `String` | No conversion (already a string) |
| `Int`, `Float`, `Decimal` | `Number(value)` |
| `BigInt` | `BigInt(value)` |
| `Boolean` | `"true"` or `"1"` becomes `true`, else `false` |
| `DateTime` | Passed as-is (Prisma handles ISO strings) |

## Code Generation

The codegen tool reads your routes file and Prisma schema, then generates TypeScript interfaces for type-safe shape functions.

### Running Codegen

```bash
npm run generate
# or directly:
npx tsx src/codegen.ts <routes-module> <schema-file> <output-file> [--prisma <path>] [--framework <path>]
```

For the example app:

```bash
npx tsx src/codegen.ts example/routes.ts example/schema.prisma example/generated/views.types.ts \
  --prisma ../generated/prisma/client \
  --framework ../../src
```

The `--prisma` and `--framework` flags enable generation of a typed `mutate` export (see below).

### Generated Types

For each route, the codegen produces:

1. **A tuple interface per clause** --- fields come from variable bindings (explicit `?variable` names or auto-generated `{alias}_{column}` names for bare columns), types come from the schema

```typescript
export interface WorkspaceWorkspaceId_ChannelTuple {
  channel_id: string
  channel_name: string
  channel_topic: string | null
}
```

2. **An aggregate tuples interface per route** --- keys are clause aliases, values are arrays of the clause tuple type

```typescript
export interface WorkspaceWorkspaceIdTuples {
  workspace: WorkspaceWorkspaceId_WorkspaceTuple[]
  channel: WorkspaceWorkspaceId_ChannelTuple[]
  membership: WorkspaceWorkspaceId_MembershipTuple[]
  member: WorkspaceWorkspaceId_MemberTuple[]
}
```

3. **A `RouteViews` map** --- connects route patterns to their flat tuple types (legacy)

```typescript
export interface RouteViews {
  '/workspace/:workspaceId': WorkspaceWorkspaceIdTuples
  '/channel/:channelId': ChannelChannelIdTuples
  // ...
}
```

4. **Auto-shape interfaces per clause** --- using column names (not variable names) with nested children

```typescript
export interface ChannelChannelId_MessageAutoShape {
  id: string
  channelId: string
  body: string
  authorId: string
  createdAt: Date
  author: ChannelChannelId_AuthorAutoShape | null  // nested child
}
```

5. **A `RouteAutoShapes` map** --- connects route patterns to their auto-shaped types

```typescript
export interface RouteAutoShapes {
  '/workspace/:workspaceId': WorkspaceWorkspaceIdAutoShape
  '/channel/:channelId': ChannelChannelIdAutoShape
  // ...
}
```

### Using Generated Types

Import `RouteAutoShapes` in your page files to type auto-shaped props:

```typescript
import type { RouteAutoShapes } from '../generated/views.types'

// Without shape function: use auto-shaped type directly
type Props = RouteAutoShapes['/workspace/:workspaceId']
export default function Workspace({ workspace, channel, membership }: Props) { ... }

// With shape function: receives auto-shaped data, returns custom structure
export const shape = (data: RouteAutoShapes['/channel/:channelId']) => ({
  ...data.channel,
  messages: [...data.message].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)),
})
type Props = ReturnType<typeof shape>
```

The `RouteViews` interface (flat tuples with internal variable names) is still generated for the cache/diff system.

### Type Flow

The type chain from schema to component props:

```
Prisma schema (String, Int, Boolean, ...)
  -> codegen maps to TypeScript types (string, number, boolean, ...)
  -> auto-shape interfaces (column names as keys, nested children, schema types as values)
  -> RouteAutoShapes['/pattern'] (component props or shape function input type)
  -> ReturnType<typeof shape> (component props when using a custom shape)
```

No manual type annotations needed beyond the `RouteAutoShapes` import.

### Typed Mutations

When you pass `--prisma` and `--framework` flags to codegen, it also generates a typed `mutate` function:

```typescript
import { createMutate } from '../../src'
import type { Prisma } from '../generated/prisma/client'

export const mutate = createMutate<Prisma.TypeMap>()
```

This `mutate` function is bound to your app's Prisma types, giving you full type inference:

```typescript
import { mutate } from '../generated/views.types'

export const mutations = {
  // TypeScript knows this should return Prisma.MessageCreateArgs
  sendMessage: mutate('message', 'create',
    (params, input: { body: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: 'user-1' },
    })
  ),
}
```

If the return value of `argsFn` doesn't match the expected Prisma args structure, TypeScript will error.

## Query Planning

The schema is also used during query plan compilation. For each clause in a view:

1. The table name is resolved to a Prisma model (case-insensitive)
2. Column types are looked up for parameter coercion
3. Scalar fields are identified for `SELECT` clauses
4. Relations inform the join dependency graph

Query plans are compiled once at startup via `compileRoutes()`, so any schema mismatches (unknown models, unknown columns) surface immediately.

## Example Schema

The example app uses a Slack-like messaging schema:

```prisma
model Workspace {
  id         String       @id @default(uuid())
  name       String
  channels   Channel[]
  members    Membership[]
}

model Channel {
  id          String    @id @default(uuid())
  workspaceId String
  workspace   Workspace @relation(fields: [workspaceId], references: [id])
  name        String
  topic       String?
  messages    Message[]
}

model User {
  id          String       @id @default(uuid())
  name        String
  avatar      String?
  status      String?
  messages    Message[]
  memberships Membership[]
}

model Message {
  id        String   @id @default(uuid())
  channelId String
  channel   Channel  @relation(fields: [channelId], references: [id])
  authorId  String
  author    User     @relation(fields: [authorId], references: [id])
  body      String
  createdAt DateTime @default(now())
}

model Membership {
  id          String    @id @default(uuid())
  workspaceId String
  workspace   Workspace @relation(fields: [workspaceId], references: [id])
  userId      String
  user        User      @relation(fields: [userId], references: [id])
  role        String    @default("member")

  @@unique([workspaceId, userId])
}
```

This schema supports the four example routes: workspace overview, channel chat, user profile, and message detail.
