// Automatic nesting of flat tuples into hierarchical JSON
// based on the join dependency graph from the view parser.
//
// The join structure in the datalog view already encodes parent-child
// relationships via shared variables. This module derives a nesting tree
// from that structure and uses it to transform flat per-clause tuple
// arrays into nested objects/arrays at runtime.

import type { QueryPlan, QueryStep } from '../build/queryPlanner'
import type { JoinDep } from '../build/viewParser'

// Client-safe nesting types — no QueryStep reference, serializable as JSON.
// autoShape() operates on these; the server's NestingNode extends them.
export interface ClientNestingNode {
  alias: string
  cardinality: 'one' | 'many'
  children: ClientNestingNode[]
  parentJoinColumn?: string  // column on the parent's rawRow (e.g., "authorId")
  childJoinColumn?: string   // column on this node's rawRow (e.g., "id")
}

export interface ClientNestingTree {
  roots: ClientNestingNode[]
}

// Server-side nesting types — extend client types with the full QueryStep.
export interface NestingNode extends ClientNestingNode {
  step: QueryStep
  children: NestingNode[]
}

export interface NestingTree {
  roots: NestingNode[]
}

// Metadata about each clause, needed by the client for optimistic mutations.
export interface ClauseMeta {
  alias: string
  table: string        // lowercase table name
  pkColumn: string
  selectColumns: string[]
}

/**
 * Infer whether a clause produces a single row or many rows.
 *
 * - Filtered by param on PK → singular ('one')
 * - Joined on PK (consumer column = PK) → singular ('one')
 * - Otherwise → array ('many')
 */
export function inferCardinality(step: QueryStep): 'one' | 'many' {
  // If filtered by a param on the PK column, it's a singleton
  const hasPkParamFilter = step.where.some(
    w => w.kind === 'param' && w.column === step.pkColumn
  )
  if (hasPkParamFilter) return 'one'

  // If joined on the PK column (all join conditions target the PK), it's many-to-1
  const joinConditions = step.where.filter(w => w.kind === 'join')
  if (joinConditions.length > 0) {
    const allOnPK = joinConditions.every(j => j.column === step.pkColumn)
    if (allOnPK) return 'one'
  }

  return 'many'
}

/**
 * Build a nesting tree from the query plan and join dependencies.
 *
 * Roots = clauses with no `kind: 'join'` in their where conditions.
 * Children = clauses whose join fromStep points to a given parent.
 */
export function buildNestingTree(plan: QueryPlan): NestingTree {
  const joins = plan.joins

  // Map from alias to its join parent alias and column names on each side
  const parentMap = new Map<string, { parent: string; parentJoinColumn: string; childJoinColumn: string }>()
  for (const step of plan.steps) {
    const joinWhere = step.where.find(w => w.kind === 'join')
    if (joinWhere) {
      parentMap.set(step.alias, {
        parent: joinWhere.fromStep!,
        parentJoinColumn: joinWhere.fromColumn!,   // column on the parent's rawRow
        childJoinColumn: joinWhere.column,          // column on this step's rawRow
      })
    }
  }

  // Build step lookup
  const stepMap = new Map<string, QueryStep>()
  for (const step of plan.steps) {
    stepMap.set(step.alias, step)
  }

  // Build children lookup
  const childrenMap = new Map<string, NestingNode[]>()

  // Create nodes for all steps
  const nodeMap = new Map<string, NestingNode>()
  for (const step of plan.steps) {
    const parentInfo = parentMap.get(step.alias)
    nodeMap.set(step.alias, {
      alias: step.alias,
      step,
      cardinality: inferCardinality(step),
      children: [],
      parentJoinColumn: parentInfo?.parentJoinColumn,
      childJoinColumn: parentInfo?.childJoinColumn,
    })
  }

  // Attach children to parents
  const roots: NestingNode[] = []
  for (const step of plan.steps) {
    const node = nodeMap.get(step.alias)!
    const parentInfo = parentMap.get(step.alias)
    if (parentInfo) {
      const parentNode = nodeMap.get(parentInfo.parent)
      if (parentNode) {
        parentNode.children.push(node)
      } else {
        roots.push(node)
      }
    } else {
      roots.push(node)
    }
  }

  return { roots }
}

/**
 * Transform flat per-clause raw rows into nested JSON using the nesting tree.
 *
 * rawRows: original Prisma results per step alias (column names from DB)
 */
export function autoShape(
  tree: ClientNestingTree,
  rawRows: Record<string, Record<string, any>[]>,
): Record<string, any> {
  const result: Record<string, any> = {}

  for (const root of tree.roots) {
    const rows = rawRows[root.alias] || []
    const nested = nestRows(root, rows, rawRows)

    if (root.cardinality === 'one') {
      result[root.alias] = nested[0] ?? null
    } else {
      result[root.alias] = nested
    }
  }

  return result
}

/**
 * For a given node, map its raw rows into objects with column-name fields,
 * then recursively attach children.
 */
function nestRows(
  node: ClientNestingNode,
  rawRowsForNode: Record<string, any>[],
  allRawRows: Record<string, Record<string, any>[]>,
): Record<string, any>[] {
  return rawRowsForNode.map((rawRow) => {
    // Start with all columns from the raw row (column names from the DB)
    const obj: Record<string, any> = { ...rawRow }

    // Nest children
    for (const child of node.children) {
      const childRawRows = allRawRows[child.alias] || []

      // Filter child rows to those matching this parent row via join columns
      const matchingRaw: Record<string, any>[] = []
      if (child.parentJoinColumn && child.childJoinColumn) {
        const parentVal = rawRow[child.parentJoinColumn]
        for (let j = 0; j < childRawRows.length; j++) {
          if (childRawRows[j][child.childJoinColumn] === parentVal) {
            matchingRaw.push(childRawRows[j])
          }
        }
      }

      const nestedChildren = nestRows(child, matchingRaw, allRawRows)

      if (child.cardinality === 'one') {
        obj[child.alias] = nestedChildren[0] ?? null
      } else {
        obj[child.alias] = nestedChildren
      }
    }

    return obj
  })
}

/**
 * Strip QueryStep references from a NestingTree, producing a JSON-serializable
 * ClientNestingTree suitable for sending to the browser.
 */
export function serializeNestingTree(tree: NestingTree): ClientNestingTree {
  function serializeNode(node: NestingNode): ClientNestingNode {
    return {
      alias: node.alias,
      cardinality: node.cardinality,
      children: node.children.map(serializeNode),
      parentJoinColumn: node.parentJoinColumn,
      childJoinColumn: node.childJoinColumn,
    }
  }
  return { roots: tree.roots.map(serializeNode) }
}

/**
 * Build clause metadata from a query plan — needed by the client for
 * optimistic tuple construction.
 */
export function buildClauseMeta(plan: QueryPlan): ClauseMeta[] {
  return plan.steps.map(step => ({
    alias: step.alias,
    table: step.table.toLowerCase(),
    pkColumn: step.pkColumn,
    selectColumns: step.select.map(s => s.column),
  }))
}
