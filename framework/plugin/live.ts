// SSE-based live update server + subscription registry.
//
// Replaces the WebSocket server. Clients connect to GET /live?url=<page URL>.
// The server parses the URL to derive subscriptions (main page + frames),
// then sends "invalidate" events when data changes. Clients refetch /api/*.

import type { Context } from 'hono'
import { stream } from 'hono/streaming'
import { RouteDef, matchRoute } from '../runtime/routes'

export interface CacheKey {
  pattern: string
  params: Record<string, string>
}

export function serializeCacheKey(key: CacheKey): string {
  const paramStr = Object.keys(key.params).sort()
    .map(k => `${k}=${key.params[k]}`).join('&')
  return `${key.pattern}?${paramStr}`
}

// Resolved bindings for a single clause — the actual column=value pairs
// from $params and constants, with param values filled in.
// Used for row-level filtering on notifications.
export interface ResolvedClauseBindings {
  table: string   // lowercase table name
  alias: string
  filters: Record<string, any>  // column -> resolved value
}

// A subscription tracks which tables and filter bindings are relevant
// for a given route pattern + params, so PgListener can do row-level filtering.
export interface Subscription {
  key: CacheKey
  keyStr: string
  tables: Set<string>
  resolvedBindings: ResolvedClauseBindings[]
}

interface SseClient {
  write: (data: string) => void
  subscriptions: Map<string, Subscription>  // keyStr -> Subscription
}

export class LiveServer {
  private routes: RouteDef[]
  private clients = new Set<SseClient>()
  // Reverse index: keyStr -> set of clients subscribed to it
  private subscriptionIndex = new Map<string, Set<SseClient>>()
  // Forward index: table -> set of keyStrs (for PgListener row-level filtering)
  private tableIndex = new Map<string, Set<string>>()

  constructor(routes: RouteDef[]) {
    this.routes = routes
  }

  // Build resolved bindings for a route + params (for row-level cache filtering)
  private buildResolvedBindings(
    route: RouteDef,
    params: Record<string, string>
  ): ResolvedClauseBindings[] {
    return route.data.parsed.clauses.map(clause => {
      const filters: Record<string, any> = {}
      for (const binding of clause.bindings) {
        if (binding.kind === 'param' && binding.name in params) {
          filters[binding.column] = params[binding.name]
        } else if (binding.kind === 'constant') {
          filters[binding.column] = binding.constantValue
        }
      }
      return { table: clause.table, alias: clause.alias, filters }
    })
  }

  // Parse a URL into all the subscriptions it implies (main page + frame query params)
  private deriveSubscriptions(url: string): Subscription[] {
    const subs: Subscription[] = []
    const seen = new Set<string>()

    // Parse the URL into pathname + search params
    const qIdx = url.indexOf('?')
    const pathname = qIdx >= 0 ? url.slice(0, qIdx) : url
    const search = qIdx >= 0 ? new URLSearchParams(url.slice(qIdx + 1)) : new URLSearchParams()

    // 1. Match the main page route
    const mainMatch = matchRoute(pathname, this.routes)
    if (mainMatch) {
      const key: CacheKey = { pattern: mainMatch.route.pattern, params: mainMatch.params }
      const keyStr = serializeCacheKey(key)
      if (!seen.has(keyStr)) {
        seen.add(keyStr)
        subs.push({
          key,
          keyStr,
          tables: mainMatch.route.data.parsed.tables,
          resolvedBindings: this.buildResolvedBindings(mainMatch.route, mainMatch.params),
        })
      }
    }

    // 2. Match each frame query param (e.g. ?main=/channel/ch-1&profile=/user/u1)
    for (const [, frameSrc] of search) {
      const frameMatch = matchRoute(frameSrc, this.routes)
      if (frameMatch) {
        const key: CacheKey = { pattern: frameMatch.route.pattern, params: frameMatch.params }
        const keyStr = serializeCacheKey(key)
        if (!seen.has(keyStr)) {
          seen.add(keyStr)
          subs.push({
            key,
            keyStr,
            tables: frameMatch.route.data.parsed.tables,
            resolvedBindings: this.buildResolvedBindings(frameMatch.route, frameMatch.params),
          })
        }
      }
    }

    return subs
  }

  // Register a client and its subscriptions in the indexes
  private registerClient(client: SseClient, subs: Subscription[]): void {
    this.clients.add(client)

    for (const sub of subs) {
      client.subscriptions.set(sub.keyStr, sub)

      // Subscription index
      if (!this.subscriptionIndex.has(sub.keyStr)) {
        this.subscriptionIndex.set(sub.keyStr, new Set())
      }
      this.subscriptionIndex.get(sub.keyStr)!.add(client)

      // Table index
      for (const table of sub.tables) {
        const lower = table.toLowerCase()
        if (!this.tableIndex.has(lower)) this.tableIndex.set(lower, new Set())
        this.tableIndex.get(lower)!.add(sub.keyStr)
      }
    }
  }

  // Remove a client and clean up indexes
  private unregisterClient(client: SseClient): void {
    for (const [keyStr, sub] of client.subscriptions) {
      this.subscriptionIndex.get(keyStr)?.delete(client)
      if (this.subscriptionIndex.get(keyStr)?.size === 0) {
        this.subscriptionIndex.delete(keyStr)

        // Clean up table index entries if no clients remain for this key
        for (const table of sub.tables) {
          const lower = table.toLowerCase()
          this.tableIndex.get(lower)?.delete(keyStr)
          if (this.tableIndex.get(lower)?.size === 0) this.tableIndex.delete(lower)
        }
      }
    }
    this.clients.delete(client)
  }

  // Return all subscriptions that reference a given table (for PgListener)
  getByTable(table: string): Subscription[] {
    const keyStrs = this.tableIndex.get(table.toLowerCase())
    if (!keyStrs) return []
    const result: Subscription[] = []
    const seen = new Set<string>()
    for (const keyStr of keyStrs) {
      if (seen.has(keyStr)) continue
      seen.add(keyStr)
      // Find the subscription data from any client that has it
      for (const client of this.subscriptionIndex.get(keyStr) ?? []) {
        const sub = client.subscriptions.get(keyStr)
        if (sub) {
          result.push(sub)
          break
        }
      }
    }
    return result
  }

  // Called by PgListener — sends invalidation events to subscribed clients
  broadcastInvalidation(keyStr: string, key: CacheKey): void {
    const subscribers = this.subscriptionIndex.get(keyStr)
    if (!subscribers || subscribers.size === 0) return

    const event = `event: invalidate\ndata: ${JSON.stringify({
      pattern: key.pattern,
      params: key.params,
    })}\n\n`

    for (const client of subscribers) {
      client.write(event)
    }
  }

  // Hono handler for GET /live
  handleRequest(c: Context): Response {
    const url = c.req.query('url')
    if (!url) {
      return c.text('Missing url parameter', 400) as any
    }

    const subs = this.deriveSubscriptions(url)

    const responseStream = new ReadableStream({
      start: (controller) => {
        const encoder = new TextEncoder()
        const client: SseClient = {
          write: (data: string) => {
            try {
              controller.enqueue(encoder.encode(data))
            } catch {
              // Stream closed
            }
          },
          subscriptions: new Map(),
        }

        this.registerClient(client, subs)

        // Send initial connected event
        client.write('event: connected\ndata: {}\n\n')

        // Clean up on close
        c.req.raw.signal.addEventListener('abort', () => {
          this.unregisterClient(client)
        })
      },
    })

    return new Response(responseStream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    })
  }

  get connectionCount(): number {
    return this.clients.size
  }
}
