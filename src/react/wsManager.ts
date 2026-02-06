// Shared WebSocket manager for the client.
// Manages a single WS connection with reference-counted subscriptions.
// Used by useLiveData and ClientFrame to avoid multiple connections.

export interface TuplePatch {
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
}

type Callback = (patch: TuplePatch) => void

interface Sub {
  pattern: string
  params: Record<string, string>
  callback: Callback
}

class WsManager {
  private ws: WebSocket | null = null
  private subs = new Map<string, Sub[]>()  // keyStr -> callbacks
  private queue: string[] = []  // messages to send once connected
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectDelay = 1000

  subscribe(
    pattern: string,
    params: Record<string, string>,
    callback: Callback
  ): () => void {
    const key = this.keyStr(pattern, params)
    const sub: Sub = { pattern, params, callback }

    const existing = this.subs.get(key)
    if (existing) {
      existing.push(sub)
    } else {
      this.subs.set(key, [sub])
      // First subscriber for this key — send subscribe message
      this.sendOrQueue(JSON.stringify({ type: 'subscribe', pattern, params }))
    }

    this.ensureConnection()

    // Return unsubscribe function
    return () => {
      const list = this.subs.get(key)
      if (!list) return
      const idx = list.indexOf(sub)
      if (idx >= 0) list.splice(idx, 1)
      if (list.length === 0) {
        this.subs.delete(key)
        // Last subscriber gone — send unsubscribe
        this.sendOrQueue(JSON.stringify({ type: 'unsubscribe', pattern, params }))
      }
    }
  }

  private ensureConnection(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`)
    this.ws = ws

    ws.onopen = () => {
      this.reconnectDelay = 1000
      // Flush queued messages
      for (const msg of this.queue) {
        ws.send(msg)
      }
      this.queue = []
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data)
        if (msg.type !== 'patch') return

        const key = this.keyStr(msg.pattern, msg.params)
        const list = this.subs.get(key)
        if (list) {
          for (const sub of list) {
            sub.callback({ tuples: msg.tuples, rawRows: msg.rawRows })
          }
        }
      } catch {
        // ignore malformed messages
      }
    }

    ws.onclose = () => {
      this.ws = null
      // Reconnect if there are active subscriptions
      if (this.subs.size > 0) {
        this.scheduleReconnect()
      }
    }

    ws.onerror = () => {
      // onclose will fire after onerror
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.subs.size === 0) return

      // Re-queue all active subscriptions so they're sent on reconnect
      for (const [, list] of this.subs) {
        if (list.length > 0) {
          const { pattern, params } = list[0]
          this.queue.push(JSON.stringify({ type: 'subscribe', pattern, params }))
        }
      }

      this.ensureConnection()
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30000)
    }, this.reconnectDelay)
  }

  private sendOrQueue(msg: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(msg)
    } else {
      this.queue.push(msg)
    }
  }

  private keyStr(pattern: string, params: Record<string, string>): string {
    const sorted = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&')
    return `${pattern}?${sorted}`
  }
}

export const wsManager = new WsManager()
