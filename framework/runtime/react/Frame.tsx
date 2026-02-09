// Frame component: embeds another route's rendered content inline.
// During SSR, Frame uses React 19's `use()` to trigger Suspense boundaries,
// allowing the outer page to stream while frames resolve their data concurrently.
// On the client, Frame fetches data from the /api/* endpoint, loads the page
// module, subscribes to live updates, and renders the sub-page component.
//
// Usage in a page component:
//   <Frame src="/user/123/posts" fallback={<p>Loading...</p>} />

import React, { use, useContext, useState, useEffect, Suspense, useSyncExternalStore } from 'react'
import { matchRoute, isAllowedInFrame } from '../routes'
import { FrameContext, type FrameContextValue, MAX_FRAME_DEPTH } from './context'
import { getRouterState, subscribeRouter } from './router'

export interface FrameProps {
  src?: string              // explicit src (existing behavior)
  name?: string             // named frame — reads src from URL query string
  defaultSrc?: string       // fallback when no query param matches the name
  fallback?: React.ReactNode
}

/**
 * Resolve the effective src for a Frame.
 * Priority: explicit src > query param matching name > defaultSrc > null
 */
function resolveFrameSrc(
  props: FrameProps,
  searchParams?: URLSearchParams,
): string | null {
  if (props.src) return props.src
  if (props.name) {
    const fromQuery = searchParams?.get(props.name)
    if (fromQuery) return fromQuery
  }
  return props.defaultSrc ?? null
}

// Cache for frame resolution promises — prevents duplicate fetches within a single render
const frameCache = new Map<string, Promise<React.ReactElement>>()

/**
 * Resolve a frame's sub-route: match → execute → import page → return element.
 * Server-only code path — uses dynamic imports to avoid bundling server deps into the client.
 */
async function resolveFrame(
  src: string,
  ctx: FrameContextValue,
  frameName?: string | null
): Promise<React.ReactElement> {
  const match = matchRoute(src, ctx.routes)
  if (!match) {
    return React.createElement('div', {
      'data-frame-src': src,
      'data-frame-error': 'not-found',
    }, `Frame: no route matched "${src}"`)
  }

  // Check belongsInFrame constraint
  if (!isAllowedInFrame(match.route, frameName)) {
    const allowed = Array.isArray(match.route.belongsInFrame) ? match.route.belongsInFrame.join(', ') : match.route.belongsInFrame
    console.warn(`Frame: route "${src}" belongs in frame [${allowed}], not "${frameName}"`)
    return React.createElement('div', {
      'data-frame-src': src,
      'data-frame-error': 'not-allowed',
    }, null)
  }

  // Dynamic imports — these are server-only modules that must not be bundled into the client
  const [{ executeRoute }, { resolvePageModule }] = await Promise.all([
    import('../../plugin/execute'),
    import('../../plugin/react/pages'),
  ])

  // Resolve the sub-route's page module (component + mutations)
  const pageModule = await resolvePageModule(match.route.pattern, ctx.pagesDir, match.route.page)
  const SubPage = pageModule.default

  // Execute the sub-route's view + auto-shape
  const data = await executeRoute(match.route, match.params, ctx.prisma)

  // Create a child FrameContext with incremented depth and updated frame stack
  const childCtx: FrameContextValue = {
    ...ctx,
    depth: ctx.depth + 1,
    frameStack: new Set([...ctx.frameStack, src]),
  }

  // Render the sub-page within a nested FrameContext
  return React.createElement(
    FrameContext.Provider,
    { value: childCtx },
    React.createElement(SubPage, data)
  )
}

/**
 * Inner component that uses `use()` to suspend on the frame resolution promise.
 * This triggers the Suspense boundary, allowing the outer content to stream.
 */
function FrameInner({ src, ctx, frameName }: { src: string; ctx: FrameContextValue; frameName?: string | null }) {
  // Get or create the resolution promise (cached per src+frameName within this render)
  const cacheKey = frameName ? `${src}@${frameName}` : src
  let promise = frameCache.get(cacheKey)
  if (!promise) {
    promise = resolveFrame(src, ctx, frameName)
    frameCache.set(cacheKey, promise)
  }

  const content = use(promise)

  // Match the route to get pattern + params for client-side subscription
  const match = matchRoute(src, ctx.routes)
  const attrs: Record<string, string> = { 'data-frame-src': src }
  if (match) {
    attrs['data-frame-pattern'] = match.route.pattern
    attrs['data-frame-params'] = JSON.stringify(match.params)
  }

  return React.createElement('div', attrs, content)
}

/**
 * Client-side Frame: fetches data from /api/*, loads the page module,
 * creates a local TupleStore, subscribes to SSE updates, and renders.
 */
function ClientFrame({ src, name, defaultSrc, fallback }: FrameProps) {
  // Subscribe to router state so we re-render when query params change
  const routerState = useSyncExternalStore(subscribeRouter, getRouterState, getRouterState)
  const searchParams = new URLSearchParams(routerState.search)
  const resolvedSrc = src ?? (name ? searchParams.get(name) : null) ?? defaultSrc ?? null

  // All hooks must be called unconditionally (Rules of Hooks).
  // The early return for no src is below, after all hooks.
  const [state, setState] = useState<{
    data: any
    pageModule: any
    store: any  // TupleStore instance
    pattern: string
    params: Record<string, string>
  } | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!resolvedSrc) {
      setState(null)
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setState(null)

    async function load() {
      const [{ matchRoute: match }, { loadPageModule }, { bindMutations }, { autoShape: as_ }, { TupleStore }] = await Promise.all([
        import('../routes'),
        import('./pageModules'),
        import('../mutations'),
        import('../autoShape'),
        import('./tupleStore'),
      ])

      const routes = window.__WATERMELON_ROUTES__ ?? []
      const m = match(resolvedSrc!, routes as any)
      if (!m || cancelled) return

      // Check belongsInFrame constraint on client
      const { isAllowedInFrame: allowed } = await import('../routes')
      if (!allowed(m.route as any, name ?? null)) {
        if (!cancelled) setLoading(false)
        return
      }

      const res = await fetch('/api' + resolvedSrc)
      if (!res.ok || cancelled) return
      const json = await res.json()

      const pageModule = await loadPageModule(m.route.pattern)
      if (!pageModule || cancelled) return

      // Create a local TupleStore for this frame
      const store = new TupleStore({
        rawRows: json.rawRows,
        nestingTree: json.nestingTree,
        clauseMeta: json.clauseMeta,
      })

      if (pageModule.mutations) {
        bindMutations(pageModule.mutations, m.route.pattern, m.params, store)
      }

      setState({
        data: store.getSnapshot(),
        pageModule,
        store,
        pattern: m.route.pattern,
        params: m.params,
      })
      setLoading(false)
    }

    load()
    return () => {
      cancelled = true
      // Dispose the previous store when src changes or frame unmounts
      setState(prev => {
        prev?.store?.dispose?.()
        return prev
      })
    }
  }, [resolvedSrc])

  // Subscribe to TupleStore changes and SSE invalidation
  useEffect(() => {
    if (!state) return

    const { store, pattern, params } = state

    // Subscribe to store changes for re-rendering
    const unsubStore = store.subscribe(() => {
      setState(prev => prev ? { ...prev, data: store.getSnapshot() } : prev)
    })

    // Register for SSE invalidation — refetch when told to
    let unsubLive: (() => void) | undefined

    async function setupSubscription() {
      const { liveUpdates } = await import('./liveUpdates')
      const resolved = pattern.replace(/:(\w+)/g, (_: string, name: string) => params[name] ?? `:${name}`)
      unsubLive = liveUpdates.registerHandler(pattern, params, async () => {
        try {
          const res = await fetch('/api' + resolved)
          if (!res.ok) return
          const json = await res.json()
          store.applyServerPatch({ rawRows: json.rawRows })
        } catch {
          // Will retry on next invalidation
        }
      })
    }

    setupSubscription()
    return () => {
      unsubStore()
      unsubLive?.()
    }
  }, [resolvedSrc, state?.store])

  if (!resolvedSrc) return null

  if (loading || !state) {
    return React.createElement('div', { 'data-frame-src': resolvedSrc }, fallback ?? null)
  }

  const Page = state.pageModule.default
  return React.createElement('div', { 'data-frame-src': resolvedSrc },
    React.createElement(Page, state.data)
  )
}

/**
 * Frame component: embeds another route's content inline.
 *
 * During SSR with streaming, the Frame wraps its content in a Suspense boundary.
 * The outer page shell streams immediately, and each Frame streams in as its
 * sub-route data resolves.
 *
 * On the client, Frame fetches data from the API and renders the sub-page.
 *
 * Safety checks (server-side):
 * - Circular reference detection (src already in the render stack)
 * - Maximum nesting depth (prevents infinite recursion)
 */
export function Frame(props: FrameProps) {
  const { fallback } = props
  const ctx = useContext(FrameContext)

  if (!ctx) {
    // Client-side: fetch data and render
    return React.createElement(ClientFrame, props)
  }

  // SSR: resolve src from props + query params in context
  const src = resolveFrameSrc(props, ctx.searchParams)
  if (!src) return null

  // Circular reference detection
  if (ctx.frameStack.has(src)) {
    console.warn(`Frame: circular reference detected for "${src}"`)
    return React.createElement('div', {
      'data-frame-src': src,
      'data-frame-error': 'circular',
    }, fallback ?? null)
  }

  // Depth limit
  if (ctx.depth >= MAX_FRAME_DEPTH) {
    console.warn(`Frame: maximum nesting depth (${MAX_FRAME_DEPTH}) reached for "${src}"`)
    return React.createElement('div', {
      'data-frame-src': src,
      'data-frame-error': 'max-depth',
    }, fallback ?? null)
  }

  return React.createElement(
    Suspense,
    { fallback: fallback ?? React.createElement('div', null, 'Loading...') },
    React.createElement(FrameInner, { src, ctx, frameName: props.name })
  )
}
