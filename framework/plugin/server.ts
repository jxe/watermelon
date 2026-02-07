// Hono HTTP server: wires matchRoute → executeTuples → autoShape → JSON + streaming SSR.
// Optionally integrates LiveServer (SSE), mutation endpoints, and PgListener.

import * as fs from 'fs'
import * as pathMod from 'path'
import { Hono } from 'hono'
import { stream } from 'hono/streaming'
import type { Pool } from 'pg'
import { RouteDef, matchRoute } from '../runtime/routes'
import { autoShape } from '../runtime/autoShape'
import { executeMutation, MutationDescriptor } from '../runtime/mutations'
import type { Schema } from '../build/schema'
import { compileRoutes, executeTuples } from './execute'
import { renderRoute } from './react/render'
import { resolvePageModule, type ModuleLoader } from './react/pages'
import { LiveServer } from './live'
import { PgListener } from './listener'

export interface ServerOptions {
  routes: RouteDef[]
  schema: Schema
  prisma: any
  pagesDir?: string
  pool?: Pool                   // raw pg pool for mutations + listener
  connectionString?: string     // for PgListener's dedicated connection
  clientScript?: string         // path to Vite-built client bundle (e.g. "/client.js")
  clientStylesheet?: string     // path to Vite-built CSS file (e.g. "/client.css")
  staticDir?: string            // directory to serve static files from
  loadModule?: ModuleLoader     // Vite's ssrLoadModule (for dev mode)
  devMode?: boolean             // inject Vite dev scripts into HTML shell
  enableLive?: boolean          // enable SSE live updates (requires connectionString)
}

export interface ServerResult {
  app: Hono
  listener?: PgListener
  liveServer?: LiveServer
}

export function createServer(opts: ServerOptions): ServerResult {
  const { routes, schema, prisma, pagesDir, pool, connectionString, clientScript, clientStylesheet, staticDir, loadModule, devMode, enableLive } = opts

  // Compile query plans at startup
  compileRoutes(routes, schema)

  const app = new Hono()

  const liveServer = enableLive ? new LiveServer(routes) : undefined
  const result: ServerResult = { app, liveServer }

  // Execute a route: always fresh (no cache).
  interface ExecuteResult {
    data: any
    tuples: Record<string, Record<string, any>[]>
    rawRows: Record<string, Record<string, any>[]>
  }

  async function executeRoute(
    route: RouteDef,
    params: Record<string, string>
  ): Promise<ExecuteResult> {
    const { tuples, rawRows } = await executeTuples(route, params, prisma)
    const data = autoShape(route.nestingTree!, rawRows, tuples)
    return { data, tuples, rawRows }
  }

  // ── Auto-register mutation POST endpoints ─────────────────────────

  if (pagesDir && pool) {
    const registerMutations = async () => {
      for (const route of routes) {
        try {
          const pageModule = await resolvePageModule(route.pattern, pagesDir, route.page, loadModule)
          if (!pageModule.mutations) continue

          for (const [name, descriptor] of Object.entries(pageModule.mutations as Record<string, MutationDescriptor>)) {
            const apiPath = `/api${route.pattern}/${name}`
            app.post(apiPath, async (c) => {
              const routeMatch = matchRoute(c.req.path.replace(/^\/api/, '').replace(`/${name}`, ''), routes)
              if (!routeMatch) {
                return c.json({ error: 'Route not found' }, 404)
              }

              const input = await c.req.json()
              const result = await executeMutation(descriptor, routeMatch.params, input, prisma, pool)
              return c.json(result)
            })
          }
        } catch {
          // Page module may not exist or may not export mutations — skip
        }
      }
    }
    registerMutations()
  }

  // ── SSE live updates: /live ─────────────────────────────────────────

  if (liveServer) {
    app.get('/live', (c) => {
      return liveServer.handleRequest(c)
    })
  }

  // ── JSON API: /api/* ──────────────────────────────────────────────

  app.get('/api/*', async (c) => {
    const path = c.req.path.replace(/^\/api/, '')
    const match = matchRoute(path, routes)
    if (!match) {
      return c.json({ error: 'Not found' }, 404)
    }

    if (!pagesDir) {
      return c.json({ error: 'No pages directory configured' }, 500)
    }
    const result = await executeRoute(match.route, match.params)
    return c.json({
      data: result.data,
      tuples: result.tuples,
      rawRows: result.rawRows,
      nestingTree: match.route.clientNestingTree,
      clauseMeta: match.route.clauseMeta,
    })
  })

  // ── Static files (client bundle) ────────────────────────────────

  if (staticDir) {
    app.get('/client.js', async (c) => {
      const filePath = pathMod.join(staticDir, 'client.js')
      try {
        const content = fs.readFileSync(filePath, 'utf-8')
        c.header('Content-Type', 'application/javascript')
        return c.body(content)
      } catch {
        return c.text('Not found', 404)
      }
    })

    app.get('/client.css', async (c) => {
      const filePath = pathMod.join(staticDir, 'client.css')
      try {
        const content = fs.readFileSync(filePath, 'utf-8')
        c.header('Content-Type', 'text/css')
        return c.body(content)
      } catch {
        return c.text('Not found', 404)
      }
    })
  }

  // ── Page routes: SSR HTML or JSON ─────────────────────────────────

  app.get('*', async (c) => {
    const match = matchRoute(c.req.path, routes)
    if (!match) {
      return c.json({ error: 'Not found' }, 404)
    }

    // belongsInFrame routes can only render inside a Frame, not as standalone pages
    if (match.route.belongsInFrame) {
      return c.text('Not found', 404)
    }

    if (!pagesDir) {
      return c.json({ error: 'No pages directory configured' }, 500)
    }

    const result = await executeRoute(match.route, match.params)

    // If client wants JSON, return it directly
    const accept = c.req.header('Accept') || ''
    if (accept.includes('application/json')) {
      return c.json({
        data: result.data,
        tuples: result.tuples,
        rawRows: result.rawRows,
        nestingTree: match.route.clientNestingTree,
        clauseMeta: match.route.clauseMeta,
      })
    }

    // SSR: render the page component with streaming
    try {
      const { stream: ssrStream, statusCode } = await renderRoute({
        route: match.route,
        params: match.params,
        data: result.data,
        tuples: result.tuples,
        rawRows: result.rawRows,
        nestingTree: match.route.clientNestingTree!,
        clauseMeta: match.route.clauseMeta!,
        routes,
        prisma,
        schema,
        pagesDir,
        clientScript,
        clientStylesheet,
        loadModule,
        devMode,
        searchParams: new URLSearchParams(c.req.query()),
      })

      c.status(statusCode as any)
      c.header('Content-Type', 'text/html; charset=utf-8')
      c.header('Transfer-Encoding', 'chunked')

      return stream(c, async (s) => {
        const reader = ssrStream
        return new Promise<void>((resolve, reject) => {
          reader.on('data', (chunk: Buffer) => {
            s.write(chunk.toString())
          })
          reader.on('end', () => {
            resolve()
          })
          reader.on('error', (err: Error) => {
            reject(err)
          })
        })
      })
    } catch (err) {
      console.error('SSR error:', err)
      return c.json(result.data)
    }
  })

  // ── PgListener setup ──────────────────────────────────────────────

  if (liveServer && connectionString) {
    const allTables = new Set<string>()
    for (const route of routes) {
      for (const table of route.data.parsed.tables) {
        allTables.add(table.toLowerCase())
      }
    }

    const listener = new PgListener({
      connectionString,
      getByTable: (table) => liveServer.getByTable(table),
      onInvalidate: (keyStr, key) => {
        liveServer.broadcastInvalidation(keyStr, key)
      },
    })

    result.listener = listener
    listener.start([...allTables]).catch(err =>
      console.error('PgListener start failed:', err)
    )
  }

  return result
}
