// Server-side route execution: compile routes, execute queries, auto-shape results.

import { buildQueryPlan, executePlan } from '../build/queryPlanner'
import type { PlanResults } from '../build/queryPlanner'
import type { Schema } from '../build/schema'
import type { RouteDef } from '../runtime/routes'
import { buildNestingTree, autoShape, serializeNestingTree, buildClauseMeta } from '../runtime/autoShape'

// Compile all routes against a schema (called at startup)
export function compileRoutes(routes: RouteDef[], schema: Schema): void {
  for (const route of routes) {
    route.queryPlan = buildQueryPlan(route.data.parsed, schema)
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

// Execute a matched route: run queries + auto-shape, return nested result.
export async function executeRoute(
  route: RouteDef,
  params: Record<string, string>,
  prisma: any
): Promise<any> {
  const { tuples, rawRows } = await executeTuples(route, params, prisma)
  if (!route.nestingTree) {
    throw new Error(`Route ${route.pattern} not compiled — call compileRoutes first`)
  }
  return autoShape(route.nestingTree, rawRows, tuples)
}
