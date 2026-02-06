// Core route types and matching — no Node.js or server-only dependencies.
// This module is safe to import from both server and client code.

import type { ParsedView } from '../build/viewParser'
import type { QueryPlan } from '../build/queryPlanner'
import type { NestingTree, ClientNestingTree, ClauseMeta } from './autoShape'

export interface DataDef {
  raw: string
  parsed: ParsedView
}

export interface RouteDef {
  pattern: string
  data: DataDef
  page?: string       // custom page filename (without extension)
  frameOnly?: boolean  // route can only render inside a Frame, not as a standalone page
  queryPlan?: QueryPlan
  nestingTree?: NestingTree
  clientNestingTree?: ClientNestingTree  // JSON-serializable, for hydration
  clauseMeta?: ClauseMeta[]             // clause metadata for client-side optimistic mutations
}

export interface RouteEntry {
  data: string
  page?: string       // custom page filename (without extension)
  frameOnly?: boolean  // route can only render inside a Frame, not as a standalone page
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
  // Strip query string before matching
  const pathWithoutQuery = path.split('?')[0]
  const pathParts = pathWithoutQuery.split('/').filter(Boolean)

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
