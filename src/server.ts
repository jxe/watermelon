// Hono HTTP server: wires matchRoute → executeRoute → JSON + streaming SSR.

import { Hono } from 'hono'
import { stream } from 'hono/streaming'
import { RouteDef, matchRoute, executeRoute, compileRoutes } from './index'
import { Schema } from './schema'
import { renderRoute } from './react/render'

export interface ServerOptions {
  routes: RouteDef[]
  schema: Schema
  prisma: any
  pagesDir?: string  // directory containing page components for SSR
}

export function createServer(opts: ServerOptions): Hono {
  const { routes, schema, prisma, pagesDir } = opts

  // Compile query plans at startup
  compileRoutes(routes, schema)

  const app = new Hono()

  // JSON API: /api/* strips the prefix and matches against route patterns
  app.get('/api/*', async (c) => {
    const path = c.req.path.replace(/^\/api/, '')
    const match = matchRoute(path, routes)
    if (!match) {
      return c.json({ error: 'Not found' }, 404)
    }
    const data = await executeRoute(match.route, match.params, prisma)
    return c.json(data)
  })

  // Page routes: match directly, return JSON or SSR HTML
  app.get('*', async (c) => {
    const match = matchRoute(c.req.path, routes)
    if (!match) {
      return c.json({ error: 'Not found' }, 404)
    }

    const data = await executeRoute(match.route, match.params, prisma)

    // If client wants JSON, return it directly
    const accept = c.req.header('Accept') || ''
    if (accept.includes('application/json')) {
      return c.json(data)
    }

    // If no pages directory configured, fall back to JSON
    if (!pagesDir) {
      return c.json(data)
    }

    // SSR: render the page component with streaming
    try {
      const { stream: ssrStream, statusCode } = await renderRoute({
        route: match.route,
        params: match.params,
        data,
        routes,
        prisma,
        schema,
        pagesDir,
      })

      // Stream the SSR HTML to the response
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
      // Fall back to JSON if SSR fails (e.g., missing page component)
      return c.json(data)
    }
  })

  return app
}
