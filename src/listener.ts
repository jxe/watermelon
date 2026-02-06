// Postgres LISTEN + cache revalidation with row-level filtering.
//
// Listens on viewpoint_<table> channels. When a notification arrives,
// checks which cached views reference that table, filters by row-level
// param/constant bindings, re-queries matching views, diffs, and calls onDiff.

import { Client as PgClient } from 'pg'
import { TupleCache, CachedView, ResolvedClauseBindings } from './cache'
import { diffTuples, TupleDiff, hasDiffChanges } from './diff'
import { RouteDef, executeTuples, autoShape } from './index'
import { Schema } from './schema'
import { resolvePageModule } from './react/pages'

export interface ListenerOptions {
  connectionString: string
  cache: TupleCache
  routes: RouteDef[]
  prisma: any
  schema: Schema
  pagesDir: string
  onDiff: (keyStr: string, view: CachedView, diff: Record<string, TupleDiff>) => void
}

export class PgListener {
  private client: PgClient
  private channels = new Set<string>()
  private opts: ListenerOptions

  constructor(opts: ListenerOptions) {
    this.opts = opts
    this.client = new PgClient({ connectionString: opts.connectionString })
  }

  async start(tables: string[]): Promise<void> {
    await this.client.connect()

    this.client.on('notification', (msg) => {
      if (msg.channel && msg.payload) {
        this.handleNotification(msg.channel, msg.payload)
      }
    })

    for (const table of tables) {
      const channel = `viewpoint_${table.toLowerCase()}`
      if (!this.channels.has(channel)) {
        await this.client.query(`LISTEN ${JSON.stringify(channel)}`)
        this.channels.add(channel)
      }
    }
  }

  private async handleNotification(channel: string, payload: string): Promise<void> {
    let parsed: { table: string; operation: string; row: Record<string, any> }
    try {
      parsed = JSON.parse(payload)
    } catch {
      console.error('PgListener: invalid notification payload:', payload)
      return
    }

    const table = parsed.table.toLowerCase()
    const affected = this.opts.cache.getByTable(table)

    for (const cached of affected) {
      // Row-level filtering: skip views whose bound params don't match
      if (!this.matchesRowFilter(cached, table, parsed.row)) {
        continue
      }

      try {
        await this.revalidate(cached)
      } catch (err) {
        console.error(`PgListener: revalidation failed for ${cached.keyStr}:`, err)
      }
    }
  }

  // Check if a notification's row values match a cached view's bound params.
  // If the view has a clause for this table with a param/constant filter on a column,
  // and the notification row has a value for that same column, they must match.
  // If the notification doesn't include the column, we conservatively revalidate.
  private matchesRowFilter(
    cached: CachedView,
    table: string,
    row: Record<string, any>
  ): boolean {
    for (const binding of cached.resolvedBindings) {
      if (binding.table.toLowerCase() !== table) continue

      for (const [column, boundValue] of Object.entries(binding.filters)) {
        if (column in row && String(row[column]) !== String(boundValue)) {
          return false
        }
      }
    }
    return true
  }

  private async revalidate(cached: CachedView): Promise<void> {
    const route = this.opts.routes.find(r => r.pattern === cached.key.pattern)
    if (!route) return

    // Re-execute the query plan
    const { tuples: newTuples, rawRows: newRawRows } = await executeTuples(route, cached.key.params, this.opts.prisma)

    // Diff against cached tuples per step alias
    const diff: Record<string, TupleDiff> = {}
    let hasChanges = false

    for (const step of route.queryPlan!.steps) {
      const oldRows = cached.tuples[step.alias] || []
      const newRows = newTuples[step.alias] || []
      const stepDiff = diffTuples(oldRows, newRows)
      diff[step.alias] = stepDiff
      if (hasDiffChanges(stepDiff)) {
        hasChanges = true
      }
    }

    if (!hasChanges) return

    // Auto-shape then optionally apply custom shape function
    const autoShaped = autoShape(route.nestingTree!, newRawRows, newTuples)
    const pageModule = await resolvePageModule(route.pattern, this.opts.pagesDir, route.page)
    const newShaped = pageModule.shape ? pageModule.shape(autoShaped) : autoShaped

    // Update the cache
    this.opts.cache.set(
      cached.key,
      cached.tables,
      newTuples,
      newRawRows,
      newShaped,
      cached.resolvedBindings
    )

    // Notify subscribers
    this.opts.onDiff(cached.keyStr, this.opts.cache.get(cached.key)!, diff)
  }

  async stop(): Promise<void> {
    for (const channel of this.channels) {
      try {
        await this.client.query(`UNLISTEN ${JSON.stringify(channel)}`)
      } catch {
        // ignore errors during shutdown
      }
    }
    await this.client.end()
  }
}
