// Global registry for TupleStores.
//
// Enables sibling stores to share rows by table name. When a store's view
// is missing rows for a joined table (e.g., the channel store doesn't have
// the current user's author row), it can borrow them from a sibling store
// that does (e.g., the workspace store's member rows).

import type { ClauseMeta } from '../autoShape'

// Minimal interface to avoid circular imports with TupleStore
export interface TupleStoreRef {
  getRowsForTable(table: string): Record<string, any>[]
}

class TupleStoreRegistry {
  private stores = new Set<TupleStoreRef>()

  register(store: TupleStoreRef): void {
    this.stores.add(store)
  }

  unregister(store: TupleStoreRef): void {
    this.stores.delete(store)
  }

  // Collect all rawRows for a given table from all registered stores except the caller
  getRowsForTable(table: string, excludeStore: TupleStoreRef): Record<string, any>[] {
    const rows: Record<string, any>[] = []
    for (const store of this.stores) {
      if (store === excludeStore) continue
      rows.push(...store.getRowsForTable(table))
    }
    return rows
  }
}

export const tupleStoreRegistry = new TupleStoreRegistry()
