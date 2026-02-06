// SSR rendering pipeline: executes a route's view, resolves the page component,
// and renders to a pipeable Node.js stream using React 19's streaming SSR.
// Frame components resolve as async Suspense boundaries within the stream.

import React from 'react'
import { renderToPipeableStream } from 'react-dom/server'
import { Writable, PassThrough } from 'stream'
import { RouteDef } from '../../runtime/routes'
import type { Schema } from '../../build/schema'
import { FrameContext, FrameContextValue } from '../../runtime/react/context'
import { resolvePageModule, type ModuleLoader } from './pages'
import { Shell } from './Shell'

import type { ClientNestingTree, ClauseMeta } from '../../runtime/autoShape'

export interface RenderOptions {
  route: RouteDef
  params: Record<string, string>
  data: any              // already-executed shaped data (for SSR Page rendering)
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
  nestingTree: ClientNestingTree
  clauseMeta: ClauseMeta[]
  routes: RouteDef[]     // full route table (for Frame resolution)
  prisma: any
  schema: Schema
  pagesDir: string
  clientScript?: string       // path to Vite-built client bundle
  clientStylesheet?: string   // path to Vite-built CSS file
  loadModule?: ModuleLoader   // Vite's ssrLoadModule (for dev mode)
  devMode?: boolean           // inject Vite dev scripts (HMR, React Refresh)
  searchParams?: URLSearchParams  // query string from the request (for named frame targeting)
}

/**
 * Render a matched route to an HTML stream.
 * Returns a Node.js PassThrough stream that can be piped to an HTTP response.
 *
 * The stream sends the shell immediately, then streams in Suspense boundaries
 * (including Frame components) as they resolve.
 */
export async function renderRoute(opts: RenderOptions): Promise<{
  stream: PassThrough
  statusCode: number
}> {
  const { route, params, data, tuples, rawRows, nestingTree, clauseMeta, routes, prisma, schema, pagesDir, clientScript, clientStylesheet, loadModule, devMode, searchParams } = opts

  // Resolve the page module (component + shape)
  const pageModule = await resolvePageModule(route.pattern, pagesDir, route.page, loadModule)
  const Page = pageModule.default

  // Build the FrameContext for this render
  const frameCtx: FrameContextValue = {
    routes,
    prisma,
    schema,
    pagesDir,
    depth: 0,
    frameStack: new Set(),
    searchParams,
  }

  // Route data for client hydration (includes tuples for client-side autoShape + optimistic updates)
  const routeData = {
    pattern: route.pattern,
    params,
    data,
    tuples,
    rawRows,
    nestingTree,
    clauseMeta,
  }

  // Minimal route table for client-side matching (patterns + belongsInFrame constraint)
  const clientRoutes = routes.map(r => ({
    pattern: r.pattern,
    ...(r.belongsInFrame ? { belongsInFrame: r.belongsInFrame } : {}),
  }))

  // Build the React element tree
  const element = React.createElement(
    Shell,
    { routeData, clientScript, clientStylesheet, routes: clientRoutes, devMode },
    React.createElement(
      FrameContext.Provider,
      { value: frameCtx },
      React.createElement(Page, data)
    )
  )

  // Create a PassThrough stream for the HTTP response
  const passThrough = new PassThrough()
  let statusCode = 200

  return new Promise((resolve) => {
    const { pipe } = renderToPipeableStream(element, {
      onShellReady() {
        // Shell is ready — start streaming
        resolve({ stream: passThrough, statusCode })
        pipe(passThrough)
      },
      onShellError() {
        statusCode = 500
        passThrough.end('<!DOCTYPE html><html><body><h1>Server Error</h1></body></html>')
        resolve({ stream: passThrough, statusCode })
      },
      onError(error: unknown) {
        console.error('SSR streaming error:', error)
      },
    })
  })
}

/**
 * Render a route to a complete HTML string (non-streaming, for simpler use cases).
 */
export async function renderRouteToString(opts: RenderOptions): Promise<{
  html: string
  statusCode: number
}> {
  const { stream, statusCode } = await renderRoute(opts)

  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    stream.on('data', (chunk: Buffer) => chunks.push(chunk))
    stream.on('end', () => {
      resolve({
        html: '<!DOCTYPE html>' + Buffer.concat(chunks).toString('utf-8'),
        statusCode,
      })
    })
  })
}
