// Frame component: embeds another route's rendered content inline.
// During SSR, Frame uses React 19's `use()` to trigger Suspense boundaries,
// allowing the outer page to stream while frames resolve their data concurrently.
// On the client, Frame renders a placeholder div with data attributes
// that the hydration script uses to set up live update subscriptions.
//
// Usage in a page component:
//   <Frame src="/user/123/posts" fallback={<p>Loading...</p>} />

import React, { use, useContext, Suspense } from 'react'
import { matchRoute } from '../routes'
import { FrameContext, FrameContextValue, MAX_FRAME_DEPTH } from './context'

export interface FrameProps {
  src: string
  fallback?: React.ReactNode
}

// Cache for frame resolution promises — prevents duplicate fetches within a single render
const frameCache = new Map<string, Promise<React.ReactElement>>()

/**
 * Resolve a frame's sub-route: match → execute → import page → return element.
 * Server-only code path — uses dynamic imports to avoid bundling server deps into the client.
 */
async function resolveFrame(
  src: string,
  ctx: FrameContextValue
): Promise<React.ReactElement> {
  const match = matchRoute(src, ctx.routes)
  if (!match) {
    return React.createElement('div', {
      'data-frame-src': src,
      'data-frame-error': 'not-found',
    }, `Frame: no route matched "${src}"`)
  }

  // Dynamic imports — these are server-only modules that must not be bundled into the client
  const [{ executeRoute }, { resolvePageModule }] = await Promise.all([
    import('../index'),
    import('./pages'),
  ])

  // Resolve the sub-route's page module (shape + component)
  const pageModule = await resolvePageModule(match.route.pattern, ctx.pagesDir, match.route.page)
  const SubPage = pageModule.default

  // Execute the sub-route's view + shape
  const data = await executeRoute(match.route, match.params, ctx.prisma, pageModule.shape)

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
function FrameInner({ src, ctx }: { src: string; ctx: FrameContextValue }) {
  // Get or create the resolution promise (cached per src within this render)
  let promise = frameCache.get(src)
  if (!promise) {
    promise = resolveFrame(src, ctx)
    frameCache.set(src, promise)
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
 * Frame component: embeds another route's content inline.
 *
 * During SSR with streaming, the Frame wraps its content in a Suspense boundary.
 * The outer page shell streams immediately, and each Frame streams in as its
 * sub-route data resolves.
 *
 * Safety checks:
 * - Circular reference detection (src already in the render stack)
 * - Maximum nesting depth (prevents infinite recursion)
 */
export function Frame({ src, fallback }: FrameProps) {
  const ctx = useContext(FrameContext)

  if (!ctx) {
    // No FrameContext — we're probably on the client without SSR context
    return React.createElement('div', {
      'data-frame-src': src,
      'data-frame-error': 'no-context',
    }, fallback ?? null)
  }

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
    React.createElement(FrameInner, { src, ctx })
  )
}
