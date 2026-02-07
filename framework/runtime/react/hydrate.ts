// Client-side hydration entry point.
// After SSR, initializes the client-side router, hydrates the page component,
// and sets up live data subscriptions. Subsequent navigations happen client-side
// without full page reloads.

import { hydrateRoot } from 'react-dom/client'
import React, { useEffect } from 'react'
import { useLiveData } from './useLiveData'
import { useRouter } from './useRouter'
import { initRouter } from './router'
import { loadPageModule } from './pageModules'
import { bindMutations } from '../mutations'
import { autoShape } from '../autoShape'
import { liveUpdates } from './liveUpdates'

// Root component: renders the current page with live-updating data.
// When the router navigates, useRouter() triggers a re-render with the
// new page component and data. useLiveData registers for SSE invalidation.
function App() {
  const { pattern, params, tuples, rawRows, nestingTree, clauseMeta, pageModule, search } = useRouter()

  // Connect SSE with current URL (main page + frame query params).
  // Reconnects on navigation (pattern or search changes).
  useEffect(() => {
    const url = window.location.pathname + (search || '')
    liveUpdates.connect(url)
    return () => liveUpdates.disconnect()
  }, [pattern, search])

  if (!pageModule) return null

  const Page = pageModule.default
  const { data, tupleStore } = useLiveData({
    pattern, params, tuples, rawRows, nestingTree, clauseMeta,
  })

  // Bind mutations with tupleStore for optimistic updates
  // (re-binds on each render, but bindMutations is cheap — just sets _handler)
  if (pageModule.mutations) {
    bindMutations(pageModule.mutations, pattern, params, tupleStore)
  }

  return React.createElement(Page, data as any)
}

async function hydrate() {
  const vp = window.__EGGPLANT__
  if (!vp) return

  const { pattern, params, tuples, rawRows, nestingTree, clauseMeta } = vp
  const routes = window.__EGGPLANT_ROUTES__ ?? []

  const pageModule = await loadPageModule(pattern)
  if (!pageModule) {
    console.error(`No page module registered for pattern "${pattern}"`)
    return
  }

  // Compute initial auto-shaped data client-side (matches what server rendered)
  const data = autoShape(nestingTree, rawRows, tuples)

  // Initialize the client-side router with current route state
  initRouter(routes, {
    pattern,
    params,
    data,
    tuples,
    rawRows,
    nestingTree,
    clauseMeta,
    pageModule,
    loading: false,
    search: window.location.search,
  })

  const root = document.getElementById('root')!
  hydrateRoot(root, React.createElement(App))
}

hydrate()
