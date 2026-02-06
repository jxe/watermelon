// Server-side tuple cache: stores executed view results keyed by route pattern + params.
// Provides reverse index by table name for efficient invalidation.

export interface CacheKey {
  pattern: string
  params: Record<string, string>
}

export function serializeCacheKey(key: CacheKey): string {
  const paramStr = Object.keys(key.params).sort()
    .map(k => `${k}=${key.params[k]}`).join('&')
  return `${key.pattern}?${paramStr}`
}

// Resolved bindings for a single clause — the actual column=value pairs
// from $params and constants, with param values filled in.
// Used for row-level filtering on notifications.
export interface ResolvedClauseBindings {
  table: string   // lowercase table name
  alias: string
  filters: Record<string, any>  // column -> resolved value
}

export interface CachedView {
  key: CacheKey
  keyStr: string
  tables: Set<string>
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
  shapedData: any
  resolvedBindings: ResolvedClauseBindings[]
  timestamp: number
}

export class TupleCache {
  private entries = new Map<string, CachedView>()
  private tableIndex = new Map<string, Set<string>>()

  get(key: CacheKey): CachedView | undefined {
    return this.entries.get(serializeCacheKey(key))
  }

  set(
    key: CacheKey,
    tables: Set<string>,
    tuples: Record<string, Record<string, any>[]>,
    rawRows: Record<string, Record<string, any>[]>,
    shapedData: any,
    resolvedBindings: ResolvedClauseBindings[]
  ): void {
    const keyStr = serializeCacheKey(key)

    // Remove old table index entries if replacing
    const existing = this.entries.get(keyStr)
    if (existing) {
      for (const t of existing.tables) {
        this.tableIndex.get(t)?.delete(keyStr)
      }
    }

    const entry: CachedView = {
      key, keyStr, tables, tuples, rawRows, shapedData, resolvedBindings,
      timestamp: Date.now(),
    }
    this.entries.set(keyStr, entry)

    for (const table of tables) {
      const lower = table.toLowerCase()
      if (!this.tableIndex.has(lower)) this.tableIndex.set(lower, new Set())
      this.tableIndex.get(lower)!.add(keyStr)
    }
  }

  // Return all cached views that reference a given table
  getByTable(table: string): CachedView[] {
    const keys = this.tableIndex.get(table.toLowerCase())
    if (!keys) return []
    return [...keys].map(k => this.entries.get(k)!).filter(Boolean)
  }

  delete(key: CacheKey): void {
    const keyStr = serializeCacheKey(key)
    const existing = this.entries.get(keyStr)
    if (existing) {
      for (const t of existing.tables) {
        this.tableIndex.get(t.toLowerCase())?.delete(keyStr)
      }
      this.entries.delete(keyStr)
    }
  }

  clear(): void {
    this.entries.clear()
    this.tableIndex.clear()
  }

  get size(): number {
    return this.entries.size
  }
}
