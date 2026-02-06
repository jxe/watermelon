// Framework core: route definitions, query execution.

import { parseView } from './viewParser'
import { buildQueryPlan, executePlan } from './queryPlanner'
import type { PlanResults } from './queryPlanner'
import type { Schema } from './schema'
import type { RouteDef, RouteEntry } from './routes'
import { buildNestingTree, autoShape, serializeNestingTree, buildClauseMeta } from './autoShape'

// Re-export core route types + matchRoute (defined in routes.ts, no server-only deps)
export { matchRoute } from './routes'
export type { RouteDef, ViewDef, RouteEntry } from './routes'

// Convert a { pattern: RouteEntry } map into RouteDef[].
//   export default routes({
//     '/workspace/:workspaceId': {
//       view: `workspace(id: $workspaceId, name: ?workspaceName) ...`,
//     },
//     '/channel/:channelId': {
//       view: `channel(id: $channelId, ...) ...`,
//       page: 'chat',
//     },
//   })
export function routes(map: Record<string, RouteEntry>): RouteDef[] {
  return Object.entries(map).map(([pattern, entry]) => ({
    pattern,
    view: { raw: entry.view, parsed: parseView(entry.view) },
    page: entry.page,
  }))
}

// ── Query execution ─────────────────────────────────────────────

// Compile all routes against a schema (called at startup)
export function compileRoutes(routes: RouteDef[], schema: Schema): void {
  for (const route of routes) {
    route.queryPlan = buildQueryPlan(route.view.parsed, schema)
    route.nestingTree = buildNestingTree(route.queryPlan)
    route.clientNestingTree = serializeNestingTree(route.nestingTree)
    route.clauseMeta = buildClauseMeta(route.queryPlan)
  }
}

// Execute a matched route's queries, return plan results with tuples and rawRows.
export async function executeTuples(
  route: RouteDef,
  params: Record<string, string>,
  prisma: any
): Promise<PlanResults> {
  if (!route.queryPlan) {
    throw new Error(`Route ${route.pattern} not compiled — call compileRoutes first`)
  }
  return executePlan(route.queryPlan, prisma, params)
}

// Execute a matched route: run queries + apply shape, return shaped result.
// If shape is provided, auto-shape is applied first and then passed to shape.
// If shape is omitted, auto-shape result is returned directly.
export async function executeRoute(
  route: RouteDef,
  params: Record<string, string>,
  prisma: any,
  shape?: (data: any) => any
): Promise<any> {
  const { tuples, rawRows } = await executeTuples(route, params, prisma)
  if (!route.nestingTree) {
    throw new Error(`Route ${route.pattern} not compiled — call compileRoutes first`)
  }
  const shaped = autoShape(route.nestingTree, rawRows, tuples)
  return shape ? shape(shaped) : shaped
}

export { buildNestingTree, autoShape, serializeNestingTree, buildClauseMeta } from './autoShape'
export type { NestingTree, NestingNode, ClientNestingTree, ClientNestingNode, ClauseMeta } from './autoShape'
export type { PlanResults } from './queryPlanner'
export { parseSchema, getPrimaryKey } from './schema'
export type { Schema } from './schema'
export { parseView } from './viewParser'
export { generateAllTypes } from './codegen'
export type { RouteViewDef } from './codegen'
export { TupleCache } from './cache'
export { diffTuples, hasDiffChanges } from './diff'
export { mutate, createMutate, bindMutations, executeMutation } from './mutations'
export type { MutationDescriptor, CallableMutation, MutationOp, InferInput } from './mutations'
export { PgListener } from './listener'
export { ViewpointWsServer } from './ws'
