// Shared page module loader for the client.
// Used by hydrate.ts, Frame.tsx (ClientFrame), and router.ts.

import type { ClientNestingTree, ClauseMeta } from '../autoShape'

declare global {
  interface Window {
    __EGGPLANT__: {
      pattern: string
      params: Record<string, string>
      data: any
      tuples: Record<string, Record<string, any>[]>
      rawRows: Record<string, Record<string, any>[]>
      nestingTree: ClientNestingTree
      clauseMeta: ClauseMeta[]
    }
    __EGGPLANT_ROUTES__: Array<{ pattern: string; belongsInFrame?: string | string[] }>
    // Map of route pattern → async page module loader.
    // Set by the app's client entry (not by the framework).
    __EGGPLANT_PAGES__: Record<string, () => Promise<any>>
  }
}

const pageModuleCache = new Map<string, any>()

export async function loadPageModule(pattern: string): Promise<any> {
  const cached = pageModuleCache.get(pattern)
  if (cached) return cached

  const pages = window.__EGGPLANT_PAGES__
  if (!pages || !pages[pattern]) return null

  const mod = await pages[pattern]()
  pageModuleCache.set(pattern, mod)
  return mod
}
