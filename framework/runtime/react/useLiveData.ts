// Client hook: manages a TupleStore, registers for SSE invalidation,
// and provides live-updating shaped data via useSyncExternalStore.

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { liveUpdates } from './liveUpdates'
import { TupleStore } from './tupleStore'
import type { ClientNestingTree, ClauseMeta } from '../autoShape'

export interface LiveDataOptions {
  pattern: string
  params: Record<string, string>
  rawRows: Record<string, Record<string, any>[]>
  nestingTree: ClientNestingTree
  clauseMeta: ClauseMeta[]
}

export interface LiveDataResult {
  data: any
  tupleStore: TupleStore
}

export function useLiveData(opts: LiveDataOptions): LiveDataResult {
  const { pattern, params, rawRows, nestingTree, clauseMeta } = opts
  const paramsKey = JSON.stringify(params)

  // Create or reinitialize the TupleStore
  const storeRef = useRef<TupleStore | null>(null)
  if (!storeRef.current) {
    storeRef.current = new TupleStore({ rawRows, nestingTree, clauseMeta })
  }

  // Reinitialize when route changes (navigation)
  useEffect(() => {
    storeRef.current!.reinitialize({ rawRows, nestingTree, clauseMeta })
  }, [pattern, paramsKey])

  // Dispose the store on unmount
  useEffect(() => {
    const store = storeRef.current
    return () => { store?.dispose() }
  }, [])

  // Register for SSE invalidation — refetch /api/* when told to
  useEffect(() => {
    const resolved = pattern.replace(/:(\w+)/g, (_, name) => params[name] ?? `:${name}`)

    return liveUpdates.registerHandler(pattern, params, async () => {
      try {
        const res = await fetch('/api' + resolved)
        if (!res.ok) return
        const json = await res.json()
        storeRef.current!.applyServerPatch({
          rawRows: json.rawRows,
        })
      } catch {
        // Refetch failed — will retry on next invalidation
      }
    })
  }, [pattern, paramsKey])

  // Subscribe to TupleStore for React re-renders
  const data = useSyncExternalStore(
    storeRef.current.subscribe,
    storeRef.current.getSnapshot
  )

  return { data, tupleStore: storeRef.current }
}
