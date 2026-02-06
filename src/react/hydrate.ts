// Client-side hydration entry point.
// Reads the shaped data from window.__VIEWPOINT__, hydrates the page component,
// and sets up WebSocket subscriptions for live updates (including frames).

import { hydrateRoot, createRoot } from 'react-dom/client'
import React from 'react'
import { useLiveData } from './useLiveData'
import { bindMutations } from '../mutations'

declare global {
  interface Window {
    __VIEWPOINT__: {
      pattern: string
      params: Record<string, string>
      data: any
    }
    // Map of route pattern → async page module loader.
    // Set by the example app's client entry (not by the framework).
    __VIEWPOINT_PAGES__: Record<string, () => Promise<any>>
  }
}

// Cache of loaded page modules (pattern → module)
const pageModuleCache = new Map<string, any>()

async function loadPageModule(pattern: string): Promise<any> {
  const cached = pageModuleCache.get(pattern)
  if (cached) return cached

  const pages = window.__VIEWPOINT_PAGES__
  if (!pages || !pages[pattern]) return null

  const mod = await pages[pattern]()
  pageModuleCache.set(pattern, mod)
  return mod
}

async function hydrate() {
  const vp = window.__VIEWPOINT__
  if (!vp) return

  const { pattern, params, data } = vp

  const pageModule = await loadPageModule(pattern)
  if (!pageModule) {
    console.error(`No page module registered for pattern "${pattern}"`)
    return
  }

  const Page = pageModule.default

  // Bind mutations so they're directly callable from components
  if (pageModule.mutations) {
    bindMutations(pageModule.mutations, pattern, params)
  }

  // Wrapper component that provides live-updating data
  function LivePage() {
    const liveData = useLiveData({ pattern, params, initialData: data })
    return React.createElement(Page, liveData)
  }

  const root = document.getElementById('root')!
  hydrateRoot(root, React.createElement(LivePage))

  // Subscribe to frame routes for live updates
  subscribeToFrames()
}

// Track React roots for frame elements so we can re-render in place
const frameRoots = new Map<Element, ReturnType<typeof createRoot>>()

// Find all Frame elements in the DOM (they have data-frame-pattern attributes
// emitted during SSR) and subscribe to their routes via WebSocket.
// On patch: re-render the frame's component with the new shaped data.
function subscribeToFrames() {
  const frameElements = document.querySelectorAll('[data-frame-pattern]')
  if (frameElements.length === 0) return

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(`${protocol}//${window.location.host}/ws`)

  ws.onopen = () => {
    frameElements.forEach(el => {
      const pattern = el.getAttribute('data-frame-pattern')
      const paramsStr = el.getAttribute('data-frame-params')
      if (!pattern || !paramsStr) return

      const params = JSON.parse(paramsStr)
      ws.send(JSON.stringify({ type: 'subscribe', pattern, params }))
    })
  }

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data)
      if (msg.type !== 'patch') return

      // Find frame element(s) matching this patch
      frameElements.forEach(el => {
        const elPattern = el.getAttribute('data-frame-pattern')
        const elParamsStr = el.getAttribute('data-frame-params')
        if (elPattern !== msg.pattern || !elParamsStr) return

        const elParams = JSON.parse(elParamsStr)
        if (JSON.stringify(elParams) !== JSON.stringify(msg.params)) return

        // Re-render the frame component with the new shaped data
        renderFrameData(el, msg.pattern, msg.shapedData)
      })
    } catch {
      // ignore malformed messages
    }
  }
}

// Render a frame element with new shaped data using the page's component
async function renderFrameData(el: Element, pattern: string, shapedData: any) {
  const pageModule = await loadPageModule(pattern)
  if (!pageModule) {
    console.error(`No page module for frame pattern "${pattern}"`)
    return
  }

  const Page = pageModule.default

  // Get or create a React root for this frame element
  let root = frameRoots.get(el)
  if (!root) {
    root = createRoot(el)
    frameRoots.set(el, root)
  }

  root.render(React.createElement(Page, shapedData))
}

hydrate()
