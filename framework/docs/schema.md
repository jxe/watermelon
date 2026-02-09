# Schema Integration

Watermelon uses your Prisma schema as the source of truth for your data model. The framework parses the schema to understand models, fields, types, and relations --- then uses that information for query planning, type coercion, and code generation.

## Schema Parsing

At startup, the Prisma schema file is parsed into a structured representation:

```typescript
import { parseSchema } from 'watermelon'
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

- **PK always selected**: every query includes the primary key column, ensuring rows can be identified for optimistic updates and reconciliation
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

The codegen tool reads your routes file and Prisma schema, then generates TypeScript interfaces for type-safe page props.

### Running Codegen

```bash
npm run generate
# or directly:
npx tsx framework/build/codegen.ts <routes-module> <schema-file> <output-file>
```

For example:

```bash
npx tsx framework/build/codegen.ts routes.ts schema.prisma generated/watermelon.types.ts
```

### Generated Types

For each route, the codegen produces:

1. **Auto-shape interfaces per clause** --- using column names with nested children, types from the schema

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

2. **A `RouteProps` map** --- connects route patterns to their auto-shaped types

```typescript
export interface RouteProps {
  '/workspace/:workspaceId': WorkspaceWorkspaceIdAutoShape
  '/channel/:channelId': ChannelChannelIdAutoShape
  // ...
}
```

### Using Generated Types

Import `RouteProps` in your page files to type component props:

```typescript
import type { RouteProps } from '../generated/watermelon.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) { ... }
```

### Type Flow

The type chain from schema to component props:

```
Prisma schema (String, Int, Boolean, ...)
  -> codegen maps to TypeScript types (string, number, boolean, ...)
  -> auto-shape interfaces (column names as keys, nested children, schema types as values)
  -> RouteProps['/pattern'] (component props type)
```

No manual type annotations needed beyond the `RouteProps` import.

### Typed Mutations

Codegen also generates a typed `mutate` function:

```typescript
import { createMutate } from 'watermelon/mutations'
import type { Prisma } from '../generated/prisma/client'

export const mutate = createMutate<Prisma.TypeMap>()
```

This `mutate` function is bound to your app's Prisma types, giving you full type inference:

```typescript
import { mutate } from '../generated/watermelon.types'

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
