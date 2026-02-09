// Postgres LISTEN + invalidation with row-level filtering.
//
// Listens on watermelon_<table> channels. When a notification arrives,
// checks which subscriptions reference that table, filters by row-level
// param/constant bindings, and calls onInvalidate for matching subscriptions.

import { Client as PgClient } from 'pg'
import type { CacheKey, Subscription } from './live'

export interface ListenerOptions {
  connectionString: string
  getByTable: (table: string) => Subscription[]
  onInvalidate: (keyStr: string, key: CacheKey) => void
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
      const channel = `watermelon_${table.toLowerCase()}`
      if (!this.channels.has(channel)) {
        await this.client.query(`LISTEN ${JSON.stringify(channel)}`)
        this.channels.add(channel)
      }
    }
  }

  private handleNotification(channel: string, payload: string): void {
    let parsed: { table: string; operation: string; row: Record<string, any> }
    try {
      parsed = JSON.parse(payload)
    } catch {
      console.error('PgListener: invalid notification payload:', payload)
      return
    }

    const table = parsed.table.toLowerCase()
    const affected = this.opts.getByTable(table)

    for (const sub of affected) {
      if (!this.matchesRowFilter(sub, table, parsed.row)) {
        continue
      }

      this.opts.onInvalidate(sub.keyStr, sub.key)
    }
  }

  // Check if a notification's row values match a subscription's bound params.
  // If the subscription has a clause for this table with a param/constant filter,
  // and the notification row has a value for that column, they must match.
  // If the notification doesn't include the column, we conservatively invalidate.
  private matchesRowFilter(
    sub: Subscription,
    table: string,
    row: Record<string, any>
  ): boolean {
    for (const binding of sub.resolvedBindings) {
      if (binding.table.toLowerCase() !== table) continue

      for (const [column, boundValue] of Object.entries(binding.filters)) {
        if (column in row && String(row[column]) !== String(boundValue)) {
          return false
        }
      }
    }
    return true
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
