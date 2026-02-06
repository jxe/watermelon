// Client hook: subscribes to a route via WebSocket and updates state
// when the server pushes new shaped data.

import { useState, useEffect, useRef } from 'react'

export interface LiveDataOptions {
  pattern: string
  params: Record<string, string>
  initialData: any
}

export function useLiveData<T>(opts: LiveDataOptions): T {
  const { pattern, params, initialData } = opts
  const [data, setData] = useState<T>(initialData)
  const wsRef = useRef<WebSocket | null>(null)
  const paramsKey = JSON.stringify(params)

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`)
    wsRef.current = ws

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'subscribe', pattern, params }))
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data)
        if (msg.type === 'patch' && msg.pattern === pattern) {
          setData(msg.shapedData)
        }
      } catch {
        // ignore malformed messages
      }
    }

    ws.onclose = () => {
      wsRef.current = null
    }

    return () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
    }
  }, [pattern, paramsKey])

  return data
}
