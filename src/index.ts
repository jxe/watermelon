// Framework core: route definitions, query execution.

import { parseView, ParsedView } from './viewParser'
import { buildQueryPlan, QueryPlan, executePlan } from './queryPlanner'
import { Schema } from './schema'

// ── Core runtime types ──────────────────────────────────────────

export interface ViewDef {
  raw: string
  parsed: ParsedView
}

export interface RouteDef {
  pattern: string
  view: ViewDef
  page?: string       // custom page filename (without extension)
  queryPlan?: QueryPlan
}

// ── Routes: pattern → { view, page? } map ──────────────────────

export interface RouteEntry {
  view: string
  page?: string       // custom page filename (without extension)
}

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
  }
}

// Match a URL path against a route pattern, extract params
export function matchRoute(
  path: string,
  routes: RouteDef[]
): { route: RouteDef; params: Record<string, string> } | null {
  for (const route of routes) {
    const params = matchPattern(route.pattern, path)
    if (params !== null) {
      return { route, params }
    }
  }
  return null
}

function matchPattern(
  pattern: string,
  path: string
): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)

  if (patternParts.length !== pathParts.length) return null

  const params: Record<string, string> = {}

  for (let i = 0; i < patternParts.length; i++) {
    if (patternParts[i].startsWith(':')) {
      params[patternParts[i].slice(1)] = pathParts[i]
    } else if (patternParts[i] !== pathParts[i]) {
      return null
    }
  }

  return params
}

// Execute a matched route's queries, return raw tuples (no shape applied).
export async function executeTuples(
  route: RouteDef,
  params: Record<string, string>,
  prisma: any
): Promise<any> {
  if (!route.queryPlan) {
    throw new Error(`Route ${route.pattern} not compiled — call compileRoutes first`)
  }
  return executePlan(route.queryPlan, prisma, params)
}

// Execute a matched route: run queries + apply shape, return shaped result.
export async function executeRoute(
  route: RouteDef,
  params: Record<string, string>,
  prisma: any,
  shape: (tuples: any) => any
): Promise<any> {
  const tuples = await executeTuples(route, params, prisma)
  return shape(tuples)
}

export { parseSchema, Schema } from './schema'
export { parseView } from './viewParser'
export { generateAllTypes, RouteViewDef } from './codegen'
