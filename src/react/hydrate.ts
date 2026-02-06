// Client-side hydration entry point.
// After SSR, initializes the client-side router, hydrates the page component,
// and sets up live data subscriptions. Subsequent navigations happen client-side
// without full page reloads.

import { hydrateRoot } from 'react-dom/client'
import React from 'react'
import { useLiveData } from './useLiveData'
import { useRouter } from './useRouter'
import { initRouter } from './router'
import { loadPageModule } from './pageModules'
import { bindMutations } from '../mutations'
import { autoShape } from '../autoShape'

// Root component: renders the current page with live-updating data.
// When the router navigates, useRouter() triggers a re-render with the
// new page component and data. useLiveData subscribes to WS updates.
function App() {
  const { pattern, params, tuples, rawRows, nestingTree, clauseMeta, pageModule } = useRouter()

  if (!pageModule) return null

  const Page = pageModule.default
  const { data, tupleStore } = useLiveData({
    pattern, params, tuples, rawRows, nestingTree, clauseMeta,
    shapeFn: pageModule.shape,
  })

  // Bind mutations with tupleStore for optimistic updates
  // (re-binds on each render, but bindMutations is cheap — just sets _handler)
  if (pageModule.mutations) {
    bindMutations(pageModule.mutations, pattern, params, tupleStore)
  }

  return React.createElement(Page, data as any)
}

async function hydrate() {
  const vp = window.__VIEWPOINT__
  if (!vp) return

  const { pattern, params, tuples, rawRows, nestingTree, clauseMeta } = vp
  const routes = window.__VIEWPOINT_ROUTES__ ?? []

  const pageModule = await loadPageModule(pattern)
  if (!pageModule) {
    console.error(`No page module registered for pattern "${pattern}"`)
    return
  }

  // Compute initial shaped data client-side (matches what server rendered)
  const autoShaped = autoShape(nestingTree, rawRows, tuples)
  const data = pageModule.shape ? pageModule.shape(autoShaped) : autoShaped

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
  })

  const root = document.getElementById('root')!
  hydrateRoot(root, React.createElement(App))
}

hydrate()
