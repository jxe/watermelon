// Watermelon runtime — the public API surface that user code imports.
//   import { routes } from 'watermelon'

import { parseView } from '../build/viewParser'
import type { RouteEntry, RouteDef } from './routes'

// Convert a { pattern: RouteEntry } map into RouteDef[].
export function routes(map: Record<string, RouteEntry>): RouteDef[] {
  return Object.entries(map).map(([pattern, entry]) => ({
    pattern,
    data: { raw: entry.data, parsed: parseView(entry.data) },
    page: entry.page,
    belongsInFrame: entry.belongsInFrame,
  }))
}

// Re-export runtime types and utilities
export { matchRoute, isAllowedInFrame } from './routes'
export type { RouteDef, DataDef, RouteEntry } from './routes'

export { buildNestingTree, autoShape, serializeNestingTree, buildClauseMeta } from './autoShape'
export type { NestingTree, NestingNode, ClientNestingTree, ClientNestingNode, ClauseMeta } from './autoShape'

export { mutate, createMutate, bindMutations } from './mutations'
export type { MutationDescriptor, CallableMutation, MutationOp, InferInput } from './mutations'
