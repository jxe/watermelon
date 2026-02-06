// Client-side router: intercepts link clicks, manages History API,
// fetches data from /api/*, and swaps page components without full reloads.

import { matchRoute } from '../routes'
import { loadPageModule } from './pageModules'
import { autoShape } from '../autoShape'
import type { ClientNestingTree, ClauseMeta } from '../autoShape'

export interface NavigateOptions {
  replace?: boolean
}

export interface RouterState {
  pattern: string
  params: Record<string, string>
  data: any
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
  nestingTree: ClientNestingTree
  clauseMeta: ClauseMeta[]
  pageModule: any
  loading: boolean
}

type Listener = () => void

let routeTable: Array<{ pattern: string }> = []
let currentState: RouterState = {
  pattern: '',
  params: {},
  data: {},
  tuples: {},
  rawRows: {},
  nestingTree: { roots: [] },
  clauseMeta: [],
  pageModule: null,
  loading: false,
}
let listeners = new Set<Listener>()
let initialized = false

function notify() {
  for (const fn of listeners) fn()
}

export function initRouter(
  routes: Array<{ pattern: string }>,
  initial: RouterState
): void {
  if (initialized) return
  initialized = true
  routeTable = routes
  currentState = initial

  // Handle browser back/forward
  window.addEventListener('popstate', () => {
    performNavigation(window.location.pathname, true)
  })

  // Global click interceptor for <a> tags
  document.addEventListener('click', (e) => {
    const anchor = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
    if (!anchor) return
    if (anchor.hasAttribute('data-no-client-nav')) return

    const href = anchor.getAttribute('href')
    if (!href) return

    // Skip modifier clicks (new tab, etc.)
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return

    // Skip external links
    try {
      const url = new URL(href, window.location.origin)
      if (url.origin !== window.location.origin) return
    } catch {
      return
    }

    // Only intercept if we have a matching route
    const match = matchRoute(href, routeTable as any)
    if (!match) return

    e.preventDefault()
    navigate(href)
  })
}

export async function navigate(href: string, opts?: NavigateOptions): Promise<void> {
  const match = matchRoute(href, routeTable as any)
  if (!match) {
    // Unknown route — full page load
    window.location.href = href
    return
  }

  // Update URL
  if (opts?.replace) {
    history.replaceState({ path: href }, '', href)
  } else {
    history.pushState({ path: href }, '', href)
  }

  // Set loading state
  currentState = { ...currentState, loading: true }
  notify()

  try {
    // Fetch data and load page module in parallel
    const [res, pageModule] = await Promise.all([
      fetch('/api' + href),
      loadPageModule(match.route.pattern),
    ])

    if (!res.ok) {
      console.error(`Navigation fetch failed: ${res.status} ${res.statusText}`)
      // On fetch failure, fall back to full page load
      window.location.href = href
      return
    }

    const json = await res.json()

    if (!pageModule) {
      console.error(`No page module for pattern "${match.route.pattern}"`)
      window.location.href = href
      return
    }

    // Compute shaped data client-side
    const autoShaped = autoShape(json.nestingTree, json.rawRows, json.tuples)
    const data = pageModule.shape ? pageModule.shape(autoShaped) : autoShaped

    currentState = {
      pattern: match.route.pattern,
      params: match.params,
      data,
      tuples: json.tuples,
      rawRows: json.rawRows,
      nestingTree: json.nestingTree,
      clauseMeta: json.clauseMeta,
      pageModule,
      loading: false,
    }
    notify()

    // Scroll to top on forward navigation
    window.scrollTo(0, 0)
  } catch (err) {
    console.error('Navigation error:', err)
    window.location.href = href
  }
}

// Internal: used by popstate handler
async function performNavigation(href: string, isPopState: boolean): Promise<void> {
  const match = matchRoute(href, routeTable as any)
  if (!match) {
    window.location.href = href
    return
  }

  currentState = { ...currentState, loading: true }
  notify()

  try {
    const [res, pageModule] = await Promise.all([
      fetch('/api' + href),
      loadPageModule(match.route.pattern),
    ])

    if (!res.ok || !pageModule) {
      window.location.href = href
      return
    }

    const json = await res.json()

    // Compute shaped data client-side
    const autoShaped = autoShape(json.nestingTree, json.rawRows, json.tuples)
    const data = pageModule.shape ? pageModule.shape(autoShaped) : autoShaped

    currentState = {
      pattern: match.route.pattern,
      params: match.params,
      data,
      tuples: json.tuples,
      rawRows: json.rawRows,
      nestingTree: json.nestingTree,
      clauseMeta: json.clauseMeta,
      pageModule,
      loading: false,
    }
    notify()
    // Don't scroll to top on popstate — browser restores scroll position
  } catch {
    window.location.href = href
  }
}

export function getRouterState(): RouterState {
  return currentState
}

export function subscribeRouter(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
