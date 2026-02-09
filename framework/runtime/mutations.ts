// Isomorphic mutation declarations.
//
// The codegen step generates a typed `mutate` function pre-bound to the app's
// Prisma TypeMap. Page files import it and get full type inference:
//
//   import { mutate } from '../generated/views.types'
//
//   export const mutations = {
//     sendMessage: mutate('message', 'create',
//       (params, input: { body: string; authorId: string }) => ({
//         data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
//       })
//     ),
//   }
//
// On the server, executeMutation() runs the Prisma call + pg_notify.
// On the client, mutations are directly callable after hydration binds them:
//   await mutations.sendMessage({ body: 'hello', authorId: 'user-1' })

import type { Pool } from 'pg'

export type MutationOp = 'create' | 'createMany' | 'update' | 'updateMany' | 'delete' | 'deleteMany' | 'upsert'

export interface MutationDescriptor<TInput = any> {
  table: string
  operation: MutationOp
  argsFn: (params: Record<string, string>, input: TInput) => any
  _inputType?: TInput
}

// A callable mutation: a function you can invoke directly, with descriptor properties attached.
export type CallableMutation<TInput = any> =
  ((input: TInput) => Promise<any>) & MutationDescriptor<TInput>

// ── Type-level helpers for Prisma TypeMap inference ─────────────

// Prisma TypeMap shape (minimal subset we need)
interface TypeMapShape {
  meta: { modelProps: string }
  model: Record<string, {
    operations: Record<string, { args: any }>
  }>
}

// Resolve args type from TypeMap, model name (lowercase), and operation.
// Uses Capitalize<> to map "message" → "Message".
type ResolveArgs<
  TMap extends TypeMapShape,
  Model extends string,
  Op extends string
> = Capitalize<Model> extends keyof TMap['model']
  ? Op extends keyof TMap['model'][Capitalize<Model>]['operations']
    ? TMap['model'][Capitalize<Model>]['operations'][Op]['args']
    : never
  : never

// ── Runtime: untyped mutate (framework internal) ────────────────

function _mutate<TInput>(
  table: string,
  operation: MutationOp,
  argsFn: (params: Record<string, string>, input: TInput) => any
): CallableMutation<TInput> {
  const fn = function (input: TInput): Promise<any> {
    if (!(fn as any)._bound) {
      throw new Error(`Mutation "${table}.${operation}" not yet bound — call bindMutations() first`)
    }
    return (fn as any)._handler(input)
  } as CallableMutation<TInput>

  fn.table = table
  fn.operation = operation
  fn.argsFn = argsFn as any

  return fn
}

// ── Public API: typed mutate factory ────────────────────────────

// Creates a typed mutate function bound to a Prisma TypeMap.
// Called by codegen to generate a pre-bound export.
//
// Usage in codegen output:
//   import { createMutate } from '../../src/mutations'
//   import type { Prisma } from '../prisma/client'
//   export const mutate = createMutate<Prisma.TypeMap>()
export function createMutate<TMap extends TypeMapShape>() {
  return function mutate<
    Model extends TMap['meta']['modelProps'] & string,
    Op extends MutationOp & string,
    TInput,
  >(
    table: Model,
    operation: Op,
    argsFn: (params: Record<string, string>, input: TInput) => ResolveArgs<TMap, Model, Op>
  ): CallableMutation<TInput> {
    return _mutate(table, operation, argsFn as any)
  }
}

// Fallback for use without TypeMap (untyped, still works at runtime).
export function mutate<TPrismaArgs, TInput>(
  table: string,
  operation: MutationOp,
  argsFn: (params: Record<string, string>, input: TInput) => TPrismaArgs
): CallableMutation<TInput> {
  return _mutate(table, operation, argsFn as any)
}

// ── Binding (client-side) ───────────────────────────────────────

// Minimal interface for optimistic update support — avoids circular import with tupleStore.
interface OptimisticStore {
  pushOptimistic(descriptor: MutationDescriptor, args: any, params: Record<string, string>): string
  rollbackOptimistic(tempId: string): void
}

// Bind all mutations in a record so they POST to the server.
// Called by the framework during hydration with the route's pattern + params.
// If a tupleStore is provided, mutations push optimistic updates before the POST.
export function bindMutations(
  mutations: Record<string, CallableMutation>,
  pattern: string,
  params: Record<string, string>,
  tupleStore?: OptimisticStore
): void {
  const resolved = pattern.replace(/:(\w+)/g, (_, name) => params[name] ?? `:${name}`)
  for (const [name, mutation] of Object.entries(mutations)) {
    ;(mutation as any)._bound = true
    ;(mutation as any)._handler = async (input: any) => {
      // Compute Prisma args (needed for both optimistic update and the POST)
      const args = mutation.argsFn(params, input)

      // Optimistic: immediately update the local tuple store
      let tempId: string | undefined
      if (tupleStore) {
        tempId = tupleStore.pushOptimistic(mutation, args, params)
      }

      try {
        const res = await fetch(`/api${resolved}/${name}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        })
        if (!res.ok) {
          throw new Error(`Mutation ${name} failed: ${res.status}`)
        }
        return res.json()
      } catch (err) {
        // Rollback the optimistic update on error
        if (tempId && tupleStore) {
          tupleStore.rollbackOptimistic(tempId)
        }
        throw err
      }
    }
  }
}

// ── Type inference helpers ──────────────────────────────────────

export type InferInput<T> = T extends CallableMutation<infer I> ? I :
  T extends MutationDescriptor<infer I> ? I : never

// ── Server-side execution ───────────────────────────────────────

// Runs the Prisma operation and fires pg_notify.
export async function executeMutation<TInput>(
  descriptor: MutationDescriptor<TInput>,
  params: Record<string, string>,
  input: TInput,
  prisma: any,
  pool: Pool
): Promise<any> {
  const prismaArgs = descriptor.argsFn(params, input)

  const model = prisma[descriptor.table]
  if (!model || typeof model[descriptor.operation] !== 'function') {
    throw new Error(`Unknown model or operation: ${descriptor.table}.${descriptor.operation}`)
  }
  const result = await model[descriptor.operation](prismaArgs)

  const row = extractRowValues(descriptor.operation, prismaArgs)

  const channel = `watermelon_${descriptor.table.toLowerCase()}`
  const payload = JSON.stringify({
    table: descriptor.table.toLowerCase(),
    operation: descriptor.operation,
    row,
  })

  const client = await pool.connect()
  try {
    await client.query('SELECT pg_notify($1, $2)', [channel, payload])
  } finally {
    client.release()
  }

  return result
}

function extractRowValues(operation: MutationOp, args: any): Record<string, any> {
  const row: Record<string, any> = {}

  const data = args?.data
  const where = args?.where

  if (where && typeof where === 'object') {
    for (const [key, value] of Object.entries(where)) {
      if (value !== null && value !== undefined && typeof value !== 'object') {
        row[key] = value
      }
    }
  }

  if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data)) {
      if (value !== null && value !== undefined && typeof value !== 'object') {
        row[key] = value
      }
    }
  }

  return row
}
