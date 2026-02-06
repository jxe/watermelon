// Client hook: subscribes to a route via the shared WebSocket manager
// and updates state when the server pushes new shaped data.

import { useState, useEffect } from 'react'
import { wsManager } from './wsManager'

export interface LiveDataOptions {
  pattern: string
  params: Record<string, string>
  initialData: any
}

export function useLiveData<T>(opts: LiveDataOptions): T {
  const { pattern, params, initialData } = opts
  const [data, setData] = useState<T>(initialData)
  const paramsKey = JSON.stringify(params)

  // Sync initialData when route changes (navigation)
  useEffect(() => {
    setData(initialData)
  }, [pattern, paramsKey])

  // Subscribe via shared WS manager
  useEffect(() => {
    return wsManager.subscribe(pattern, params, (shapedData) => {
      setData(shapedData)
    })
  }, [pattern, paramsKey])

  return data
}
