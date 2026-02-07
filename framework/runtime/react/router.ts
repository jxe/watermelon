// Client-side router: intercepts link clicks, manages History API,
// fetches data from /api/*, and swaps page components without full reloads.
// Also handles query-only navigation for named frame targeting.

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
  rawRows: Record<string, Record<string, any>[]>
  nestingTree: ClientNestingTree
  clauseMeta: ClauseMeta[]
  pageModule: any
  loading: boolean
  search: string    // current query string (e.g. "?main=/channel/ch-1")
}

type Listener = () => void

let routeTable: Array<{ pattern: string }> = []
let currentState: RouterState = {
  pattern: '',
  params: {},
  data: {},
  rawRows: {},
  nestingTree: { roots: [] },
  clauseMeta: [],
  pageModule: null,
  loading: false,
  search: '',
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
    const newSearch = window.location.search
    const newPathname = window.location.pathname

    // If only query params changed, just update search — no data refetch
    const currentPathname = window.location.pathname
    if (currentPathname === newPathname || matchRoute(newPathname, routeTable as any)?.route.pattern === currentState.pattern) {
      if (newSearch !== currentState.search) {
        currentState = { ...currentState, search: newSearch }
        notify()
        return
      }
    }

    performNavigation(newPathname + newSearch, true)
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

    // Query-only href: update frame targets without data refetch
    if (href.startsWith('?')) {
      e.preventDefault()
      navigate(href)
      return
    }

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

/**
 * Navigate to a href.
 *
 * Query-only hrefs (starting with "?") update frame targets by merging
 * params without refetching page data. An empty value removes the param.
 *
 * Path hrefs trigger a full client-side navigation with data fetch.
 */
export async function navigate(href: string, opts?: NavigateOptions): Promise<void> {
  // Query-only href: update frame targets without data refetch
  if (href.startsWith('?')) {
    navigateQueryParams(href, opts)
    return
  }

  const match = matchRoute(href, routeTable as any)
  if (!match) {
    // Unknown route — full page load
    window.location.href = href
    return
  }

  // Extract search string from href
  const qIdx = href.indexOf('?')
  const search = qIdx >= 0 ? href.slice(qIdx) : ''
  const pathname = qIdx >= 0 ? href.slice(0, qIdx) : href

  // Update URL
  if (opts?.replace) {
    history.replaceState({ path: href }, '', href)
  } else {
    history.pushState({ path: href }, '', href)
  }

  // Set loading state
  currentState = { ...currentState, loading: true, search }
  notify()

  try {
    // Fetch data and load page module in parallel
    const [res, pageModule] = await Promise.all([
      fetch('/api' + pathname),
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

    // Compute auto-shaped data client-side
    const data = autoShape(json.nestingTree, json.rawRows)

    currentState = {
      pattern: match.route.pattern,
      params: match.params,
      data,
      rawRows: json.rawRows,
      nestingTree: json.nestingTree,
      clauseMeta: json.clauseMeta,
      pageModule,
      loading: false,
      search,
    }
    notify()

    // Scroll to top on forward navigation
    window.scrollTo(0, 0)
  } catch (err) {
    console.error('Navigation error:', err)
    window.location.href = href
  }
}

/** @deprecated Use navigate() instead */
export const navigateFrames = (queryString: string, opts?: NavigateOptions) =>
  navigate(queryString, opts)

/**
 * Update frame query params without refetching page data.
 * Merges new query params with existing ones.
 * An empty value removes the param.
 */
function navigateQueryParams(queryString: string, opts?: NavigateOptions): void {
  const current = new URLSearchParams(currentState.search)
  const incoming = new URLSearchParams(queryString.startsWith('?') ? queryString.slice(1) : queryString)

  for (const [key, value] of incoming) {
    if (value) {
      current.set(key, value)
    } else {
      current.delete(key)
    }
  }

  const newSearch = current.toString() ? '?' + current.toString() : ''
  const newUrl = window.location.pathname + newSearch

  if (opts?.replace) {
    history.replaceState({ path: newUrl }, '', newUrl)
  } else {
    history.pushState({ path: newUrl }, '', newUrl)
  }

  currentState = { ...currentState, search: newSearch }
  notify()
}

// Internal: used by popstate handler
async function performNavigation(href: string, isPopState: boolean): Promise<void> {
  const match = matchRoute(href, routeTable as any)
  if (!match) {
    window.location.href = href
    return
  }

  const qIdx = href.indexOf('?')
  const search = qIdx >= 0 ? href.slice(qIdx) : ''
  const pathname = qIdx >= 0 ? href.slice(0, qIdx) : href

  currentState = { ...currentState, loading: true, search }
  notify()

  try {
    const [res, pageModule] = await Promise.all([
      fetch('/api' + pathname),
      loadPageModule(match.route.pattern),
    ])

    if (!res.ok || !pageModule) {
      window.location.href = href
      return
    }

    const json = await res.json()

    // Compute auto-shaped data client-side
    const data = autoShape(json.nestingTree, json.rawRows)

    currentState = {
      pattern: match.route.pattern,
      params: match.params,
      data,
      rawRows: json.rawRows,
      nestingTree: json.nestingTree,
      clauseMeta: json.clauseMeta,
      pageModule,
      loading: false,
      search,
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
