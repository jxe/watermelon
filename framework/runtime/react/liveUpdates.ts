// SSE-based live update manager for the client.
//
// Single EventSource connection derived from the current page URL.
// Components register invalidation handlers keyed by pattern + params.
// When the server sends an "invalidate" event, the matching handler is called
// to trigger a refetch.

type RefetchFn = () => void

class LiveUpdateManager {
  private source: EventSource | null = null
  private currentUrl: string | null = null
  private handlers = new Map<string, Set<RefetchFn>>()

  // Connect (or reconnect) to the SSE endpoint with the current page URL.
  // Call this on hydration and on each client-side navigation.
  connect(url: string): void {
    if (this.currentUrl === url && this.source && this.source.readyState !== EventSource.CLOSED) {
      return
    }

    this.disconnect()
    this.currentUrl = url

    const sseUrl = '/live?url=' + encodeURIComponent(url)
    this.source = new EventSource(sseUrl)

    this.source.addEventListener('invalidate', (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data)
        this.handleInvalidation(data.pattern, data.params)
      } catch {
        // ignore malformed events
      }
    })
  }

  disconnect(): void {
    this.source?.close()
    this.source = null
    this.currentUrl = null
  }

  // Register a handler that will be called when the given pattern + params
  // are invalidated. Returns an unregister function.
  registerHandler(
    pattern: string,
    params: Record<string, string>,
    refetch: RefetchFn
  ): () => void {
    const key = this.keyStr(pattern, params)
    if (!this.handlers.has(key)) this.handlers.set(key, new Set())
    this.handlers.get(key)!.add(refetch)

    return () => {
      this.handlers.get(key)?.delete(refetch)
      if (this.handlers.get(key)?.size === 0) this.handlers.delete(key)
    }
  }

  private handleInvalidation(pattern: string, params: Record<string, string>): void {
    const key = this.keyStr(pattern, params)
    const fns = this.handlers.get(key)
    if (fns) {
      for (const fn of fns) fn()
    }
  }

  private keyStr(pattern: string, params: Record<string, string>): string {
    const sorted = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&')
    return `${pattern}?${sorted}`
  }
}

export const liveUpdates = new LiveUpdateManager()
