// WebSocket server for live updates.
// Clients subscribe to route pattern + params; server broadcasts
// updated shapedData when the PgListener detects changes.

import { WebSocketServer, WebSocket } from 'ws'
import { IncomingMessage } from 'http'
import { serializeCacheKey, CacheKey, CachedView } from './cache'
import { TupleDiff } from './diff'

interface ClientState {
  ws: WebSocket
  subscriptions: Map<string, CacheKey>  // keyStr -> CacheKey
}

export class ViewpointWsServer {
  private wss: WebSocketServer
  private clients = new Map<WebSocket, ClientState>()
  // Reverse index: cache keyStr -> set of subscribed clients
  private subscriptionIndex = new Map<string, Set<WebSocket>>()

  constructor() {
    this.wss = new WebSocketServer({ noServer: true })
    this.wss.on('connection', (ws) => this.handleConnection(ws))
  }

  // Called by the HTTP server's 'upgrade' event
  handleUpgrade(request: IncomingMessage, socket: any, head: Buffer): void {
    if (request.url?.startsWith('/ws')) {
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.wss.emit('connection', ws, request)
      })
    } else {
      socket.destroy()
    }
  }

  private handleConnection(ws: WebSocket): void {
    const state: ClientState = { ws, subscriptions: new Map() }
    this.clients.set(ws, state)

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString())
        this.handleMessage(ws, state, msg)
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON' }))
      }
    })

    ws.on('close', () => {
      for (const [keyStr] of state.subscriptions) {
        this.subscriptionIndex.get(keyStr)?.delete(ws)
      }
      this.clients.delete(ws)
    })
  }

  private handleMessage(ws: WebSocket, state: ClientState, msg: any): void {
    switch (msg.type) {
      case 'subscribe': {
        const key: CacheKey = { pattern: msg.pattern, params: msg.params }
        const keyStr = serializeCacheKey(key)

        state.subscriptions.set(keyStr, key)

        if (!this.subscriptionIndex.has(keyStr)) {
          this.subscriptionIndex.set(keyStr, new Set())
        }
        this.subscriptionIndex.get(keyStr)!.add(ws)

        ws.send(JSON.stringify({ type: 'subscribed', pattern: msg.pattern, params: msg.params }))
        break
      }

      case 'unsubscribe': {
        const key: CacheKey = { pattern: msg.pattern, params: msg.params }
        const keyStr = serializeCacheKey(key)

        state.subscriptions.delete(keyStr)
        this.subscriptionIndex.get(keyStr)?.delete(ws)

        ws.send(JSON.stringify({ type: 'unsubscribed', pattern: msg.pattern, params: msg.params }))
        break
      }
    }
  }

  // Called by PgListener.onDiff — pushes updated tuples to subscribed clients.
  // Sends full tuples + rawRows so the client can re-run autoShape + shape locally.
  broadcastDiff(keyStr: string, cachedView: CachedView, _diff: Record<string, TupleDiff>): void {
    const subscribers = this.subscriptionIndex.get(keyStr)
    if (!subscribers || subscribers.size === 0) return

    const message = JSON.stringify({
      type: 'patch',
      pattern: cachedView.key.pattern,
      params: cachedView.key.params,
      tuples: cachedView.tuples,
      rawRows: cachedView.rawRows,
    })

    for (const ws of subscribers) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(message)
      }
    }
  }

  get connectionCount(): number {
    return this.clients.size
  }
}
