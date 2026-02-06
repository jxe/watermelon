// Client-side tuple store with optimistic update support.
// Holds raw tuples + rawRows, runs autoShape + shape locally,
// and exposes a useSyncExternalStore-compatible interface.

import { autoShape } from '../autoShape'
import type { ClientNestingTree, ClauseMeta } from '../autoShape'
import type { MutationDescriptor, MutationOp } from '../mutations'

export interface OptimisticOp {
  tempId: string
  alias: string
  table: string
  operation: 'create' | 'update' | 'delete'
  rawRow: Record<string, any>
  tuple: Record<string, any>
  // Non-PK fields from the mutation data — used to match against server rows for reconciliation
  matchFields: Record<string, any>
  // For update/delete: the real PK value from `where`
  realPk?: any
}

let optimisticCounter = 0

export class TupleStore {
  private tuples: Record<string, Record<string, any>[]>
  private rawRows: Record<string, Record<string, any>[]>
  private nestingTree: ClientNestingTree
  private clauseMeta: ClauseMeta[]
  private shapeFn?: (data: any) => any
  private optimisticOps: OptimisticOp[] = []
  private snapshot: any = null
  private listeners = new Set<() => void>()

  constructor(opts: {
    tuples: Record<string, Record<string, any>[]>
    rawRows: Record<string, Record<string, any>[]>
    nestingTree: ClientNestingTree
    clauseMeta: ClauseMeta[]
    shapeFn?: (data: any) => any
  }) {
    this.tuples = opts.tuples
    this.rawRows = opts.rawRows
    this.nestingTree = opts.nestingTree
    this.clauseMeta = opts.clauseMeta
    this.shapeFn = opts.shapeFn
    this.derive()
  }

  // ── useSyncExternalStore interface ────────────────────────────

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): any => {
    return this.snapshot
  }

  // ── Server patch application ──────────────────────────────────

  applyServerPatch(patch: {
    tuples: Record<string, Record<string, any>[]>
    rawRows: Record<string, Record<string, any>[]>
  }): void {
    // Replace base state with server data
    this.tuples = patch.tuples
    this.rawRows = patch.rawRows

    // Reconcile optimistic ops — remove confirmed ones
    this.optimisticOps = this.optimisticOps.filter(op => {
      const serverRawRows = patch.rawRows[op.alias]
      if (!serverRawRows) return true  // alias not in patch, keep op

      const meta = this.findClauseMeta(op.table)
      if (!meta) return true

      if (op.operation === 'create') {
        // Check if any server row matches all of op.matchFields
        const confirmed = serverRawRows.some(row =>
          Object.entries(op.matchFields).every(([key, val]) => row[key] === val)
        )
        return !confirmed
      }

      if (op.operation === 'update') {
        // Check if the server row with this PK has the updated values
        const serverRow = serverRawRows.find(row => row[meta.pkColumn] === op.realPk)
        if (!serverRow) return true  // row not found, keep op
        const confirmed = Object.entries(op.matchFields).every(([key, val]) => serverRow[key] === val)
        return !confirmed
      }

      if (op.operation === 'delete') {
        // Check if the row is gone from server data
        const stillExists = serverRawRows.some(row => row[meta.pkColumn] === op.realPk)
        return stillExists  // keep op if row still exists (not yet deleted)
      }

      return true
    })

    this.derive()
  }

  // ── Reinitialize (e.g., on navigation) ────────────────────────

  reinitialize(opts: {
    tuples: Record<string, Record<string, any>[]>
    rawRows: Record<string, Record<string, any>[]>
    nestingTree: ClientNestingTree
    clauseMeta: ClauseMeta[]
    shapeFn?: (data: any) => any
  }): void {
    this.tuples = opts.tuples
    this.rawRows = opts.rawRows
    this.nestingTree = opts.nestingTree
    this.clauseMeta = opts.clauseMeta
    this.shapeFn = opts.shapeFn
    this.optimisticOps = []
    this.derive()
  }

  // ── Optimistic mutations ──────────────────────────────────────

  pushOptimistic(
    descriptor: MutationDescriptor,
    args: any,
    params: Record<string, string>
  ): string {
    const meta = this.findClauseMeta(descriptor.table)
    if (!meta) {
      // No matching clause in this view — nothing to optimistically update
      return ''
    }

    const tempId = `__optimistic_${++optimisticCounter}`
    const op = this.buildOptimisticOp(tempId, meta, descriptor.operation, args)
    if (op) {
      this.optimisticOps.push(op)
      this.derive()
    }
    return tempId
  }

  rollbackOptimistic(tempId: string): void {
    if (!tempId) return
    const idx = this.optimisticOps.findIndex(op => op.tempId === tempId)
    if (idx >= 0) {
      this.optimisticOps.splice(idx, 1)
      this.derive()
    }
  }

  // ── Internal ──────────────────────────────────────────────────

  private findClauseMeta(table: string): ClauseMeta | undefined {
    const lower = table.toLowerCase()
    return this.clauseMeta.find(m => m.table === lower)
  }

  private buildOptimisticOp(
    tempId: string,
    meta: ClauseMeta,
    operation: MutationOp,
    args: any
  ): OptimisticOp | null {
    const data = args?.data ?? {}
    const where = args?.where ?? {}

    if (operation === 'create') {
      // Build rawRow from the create data
      const rawRow: Record<string, any> = {}
      for (const col of meta.selectColumns) {
        if (col === meta.pkColumn) {
          rawRow[col] = tempId
        } else if (col in data) {
          rawRow[col] = data[col]
        } else {
          rawRow[col] = null
        }
      }

      // Build tuple using variable bindings
      const tuple: Record<string, any> = { _pk: tempId }
      for (const { column, variableName } of meta.variableBindings) {
        tuple[variableName] = rawRow[column]
      }

      // matchFields: non-PK data fields (for reconciliation)
      const matchFields: Record<string, any> = {}
      for (const [key, val] of Object.entries(data)) {
        if (key !== meta.pkColumn && val !== null && val !== undefined) {
          matchFields[key] = val
        }
      }

      return {
        tempId, alias: meta.alias, table: meta.table,
        operation: 'create', rawRow, tuple, matchFields,
      }
    }

    if (operation === 'update') {
      const realPk = where[meta.pkColumn]
      if (realPk === undefined) return null

      // Build partial rawRow from the update data
      const rawRow: Record<string, any> = {}
      for (const [key, val] of Object.entries(data)) {
        rawRow[key] = val
      }

      // Build partial tuple using variable bindings
      const tuple: Record<string, any> = {}
      for (const { column, variableName } of meta.variableBindings) {
        if (column in rawRow) {
          tuple[variableName] = rawRow[column]
        }
      }

      const matchFields: Record<string, any> = {}
      for (const [key, val] of Object.entries(data)) {
        if (val !== null && val !== undefined) {
          matchFields[key] = val
        }
      }

      return {
        tempId, alias: meta.alias, table: meta.table,
        operation: 'update', rawRow, tuple, matchFields, realPk,
      }
    }

    if (operation === 'delete' || operation === 'deleteMany') {
      const realPk = where[meta.pkColumn]
      if (realPk === undefined) return null

      return {
        tempId, alias: meta.alias, table: meta.table,
        operation: 'delete', rawRow: {}, tuple: {}, matchFields: {}, realPk,
      }
    }

    return null
  }

  private derive(): void {
    // Merge base tuples with optimistic ops
    const mergedTuples: Record<string, Record<string, any>[]> = {}
    const mergedRawRows: Record<string, Record<string, any>[]> = {}

    // Copy base state
    for (const alias of Object.keys(this.tuples)) {
      mergedTuples[alias] = [...this.tuples[alias]]
      mergedRawRows[alias] = [...this.rawRows[alias]]
    }

    // Apply optimistic ops
    for (const op of this.optimisticOps) {
      if (!mergedTuples[op.alias]) {
        mergedTuples[op.alias] = []
        mergedRawRows[op.alias] = []
      }

      if (op.operation === 'create') {
        mergedTuples[op.alias].push(op.tuple)
        mergedRawRows[op.alias].push(op.rawRow)
      }

      if (op.operation === 'update') {
        const meta = this.findClauseMeta(op.table)
        if (meta) {
          const tupleIdx = mergedTuples[op.alias].findIndex(t => t._pk === op.realPk)
          if (tupleIdx >= 0) {
            mergedTuples[op.alias][tupleIdx] = { ...mergedTuples[op.alias][tupleIdx], ...op.tuple }
          }
          const rawIdx = mergedRawRows[op.alias].findIndex(r => r[meta.pkColumn] === op.realPk)
          if (rawIdx >= 0) {
            mergedRawRows[op.alias][rawIdx] = { ...mergedRawRows[op.alias][rawIdx], ...op.rawRow }
          }
        }
      }

      if (op.operation === 'delete') {
        const meta = this.findClauseMeta(op.table)
        if (meta) {
          mergedTuples[op.alias] = mergedTuples[op.alias].filter(t => t._pk !== op.realPk)
          mergedRawRows[op.alias] = mergedRawRows[op.alias].filter(r => r[meta.pkColumn] !== op.realPk)
        }
      }
    }

    // Run autoShape + optional shape function
    const autoShaped = autoShape(this.nestingTree, mergedRawRows, mergedTuples)
    this.snapshot = this.shapeFn ? this.shapeFn(autoShaped) : autoShaped

    // Notify subscribers
    for (const listener of this.listeners) {
      listener()
    }
  }
}
