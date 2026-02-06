// Framework core: view tagged template, router, and shape.

import { parseView, ParsedView } from './viewParser'
import { buildQueryPlan, QueryPlan, executePlan } from './queryPlanner'
import { Schema } from './schema'

// A parsed view with its raw source
export interface ViewDef {
  raw: string
  parsed: ParsedView
}

// A route definition: view + shape function
export interface RouteDef {
  pattern: string
  view: ViewDef
  shape: (tuples: any) => any
  // Compiled at startup:
  queryPlan?: QueryPlan
}

// The view tagged template literal
// Returns a ViewDef that can be passed to the router
export function view(strings: TemplateStringsArray, ...values: any[]): ViewDef {
  // Reconstruct the template — for now, no interpolation needed
  // (params come from route, not from JS)
  const raw = strings.join('')
  const parsed = parseView(raw)
  return { raw, parsed }
}

// Route definition helper — generic over shape return type
export interface RouteConfig<TShape = any> {
  view: ViewDef
  shape: (tuples: any) => TShape
}

// Utility type: extract the shape return type for a given route pattern.
// Usage in page components:
//   import type { Routes } from '../views'
//   type Props = ShapeOf<Routes, '/user/:userId/posts'>
//   export default function UserPosts({ user, posts }: Props) { ... }
export type ShapeOf<
  T extends Record<string, RouteConfig>,
  K extends keyof T
> = ReturnType<T[K]['shape']>

// The router function: takes a map of route patterns to configs.
// Users should define routes with `satisfies` to preserve literal types:
//   const routes = { '/path': { view: ..., shape: ... } } satisfies Record<string, RouteConfig>
//   export type Routes = typeof routes
//   export default router(routes)
export function router<T extends Record<string, RouteConfig>>(routes: T): RouteDef[] {
  return Object.entries(routes).map(([pattern, config]) => ({
    pattern,
    view: config.view,
    shape: config.shape,
  }))
}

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

// Execute a matched route: run queries, apply shape, return result
export async function executeRoute(
  route: RouteDef,
  params: Record<string, string>,
  prisma: any
): Promise<any> {
  if (!route.queryPlan) {
    throw new Error(`Route ${route.pattern} not compiled — call compileRoutes first`)
  }
  
  const tuples = await executePlan(route.queryPlan, prisma, params)
  const shaped = route.shape(tuples)
  return shaped
}

export { parseSchema, Schema } from './schema'
export { parseView } from './viewParser'
export { generateAllTypes, RouteViewDef } from './codegen'
