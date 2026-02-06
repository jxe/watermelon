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

// Root component: renders the current page with live-updating data.
// When the router navigates, useRouter() triggers a re-render with the
// new page component and data. useLiveData subscribes to WS updates.
function App() {
  const { pattern, params, data, pageModule } = useRouter()

  if (!pageModule) return null

  const Page = pageModule.default
  const liveData = useLiveData({ pattern, params, initialData: data })
  return React.createElement(Page, liveData as any)
}

async function hydrate() {
  const vp = window.__VIEWPOINT__
  if (!vp) return

  const { pattern, params, data } = vp
  const routes = window.__VIEWPOINT_ROUTES__ ?? []

  const pageModule = await loadPageModule(pattern)
  if (!pageModule) {
    console.error(`No page module registered for pattern "${pattern}"`)
    return
  }

  // Bind mutations so they're directly callable from components
  if (pageModule.mutations) {
    bindMutations(pageModule.mutations, pattern, params)
  }

  // Initialize the client-side router with current route state
  initRouter(routes, {
    pattern,
    params,
    data,
    pageModule,
    loading: false,
  })

  const root = document.getElementById('root')!
  hydrateRoot(root, React.createElement(App))
}

hydrate()
