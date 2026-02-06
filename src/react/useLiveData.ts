// Client hook: manages a TupleStore, subscribes to WS for server patches,
// and provides live-updating shaped data via useSyncExternalStore.

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { wsManager } from './wsManager'
import { TupleStore } from './tupleStore'
import type { ClientNestingTree, ClauseMeta } from '../autoShape'

export interface LiveDataOptions {
  pattern: string
  params: Record<string, string>
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
  nestingTree: ClientNestingTree
  clauseMeta: ClauseMeta[]
  shapeFn?: (data: any) => any
}

export interface LiveDataResult {
  data: any
  tupleStore: TupleStore
}

export function useLiveData(opts: LiveDataOptions): LiveDataResult {
  const { pattern, params, tuples, rawRows, nestingTree, clauseMeta, shapeFn } = opts
  const paramsKey = JSON.stringify(params)

  // Create or reinitialize the TupleStore
  const storeRef = useRef<TupleStore | null>(null)
  if (!storeRef.current) {
    storeRef.current = new TupleStore({ tuples, rawRows, nestingTree, clauseMeta, shapeFn })
  }

  // Reinitialize when route changes (navigation)
  useEffect(() => {
    storeRef.current!.reinitialize({ tuples, rawRows, nestingTree, clauseMeta, shapeFn })
  }, [pattern, paramsKey])

  // Subscribe to WS for server patches
  useEffect(() => {
    return wsManager.subscribe(pattern, params, (patch) => {
      storeRef.current!.applyServerPatch(patch)
    })
  }, [pattern, paramsKey])

  // Subscribe to TupleStore for React re-renders
  const data = useSyncExternalStore(
    storeRef.current.subscribe,
    storeRef.current.getSnapshot
  )

  return { data, tupleStore: storeRef.current }
}
