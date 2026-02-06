// Takes a parsed view and produces an execution plan:
// an ordered list of Prisma queries where later queries
// can depend on results from earlier ones (for joins).

import { ParsedView, ViewClause, findJoins, JoinDep } from './viewParser'
import { Schema, SchemaModel, getPrimaryKey, getColumnNames } from './schema'

// Coerce a route param (always a string from the URL) to the type expected by Prisma
function coerceParam(value: any, columnType?: string): any {
  if (value === undefined || value === null || !columnType) return value
  switch (columnType) {
    case 'Int':
    case 'Float':
    case 'Decimal':
      return Number(value)
    case 'BigInt':
      return BigInt(value)
    case 'Boolean':
      return value === 'true' || value === '1'
    default:
      return value  // String, DateTime (Prisma handles ISO strings), etc.
  }
}

// Look up a model by name, case-insensitive (views use "user", schema uses "User")
function findModel(schema: Schema, name: string): SchemaModel | undefined {
  const lower = name.toLowerCase()
  for (const [modelName, model] of schema.models) {
    if (modelName.toLowerCase() === lower) return model
  }
  return undefined
}

export interface QueryStep {
  alias: string
  table: string
  prismaModel: string        // e.g. "user", "post" — the prisma client accessor
  pkColumn: string            // primary key column name, always selected
  where: WhereCondition[]
  select: SelectField[]       // which columns to fetch
  variableBindings: { column: string; variableName: string }[]  // for tuple output
}

export interface WhereCondition {
  column: string
  kind: 'param' | 'constant' | 'join'
  paramName?: string          // for kind=param
  columnType?: string         // Prisma type for param coercion (e.g. "Int", "String")
  constantValue?: any         // for kind=constant
  fromStep?: string           // for kind=join: alias of step that produces values
  fromColumn?: string         // for kind=join: column in that step's results
}

export interface SelectField {
  column: string
}

export interface QueryPlan {
  steps: QueryStep[]
  joins: JoinDep[]
  // Topological order: steps are ordered so dependencies come first
}

export function buildQueryPlan(parsed: ParsedView, schema: Schema): QueryPlan {
  const joins = findJoins(parsed)
  
  // Build dependency graph: clause alias -> set of clause aliases it depends on
  const deps = new Map<string, Set<string>>()
  for (const clause of parsed.clauses) {
    deps.set(clause.alias, new Set())
  }
  for (const join of joins) {
    deps.get(join.toClause)?.add(join.fromClause)
  }
  
  // Topological sort
  const ordered: string[] = []
  const visited = new Set<string>()
  
  function visit(alias: string) {
    if (visited.has(alias)) return
    visited.add(alias)
    for (const dep of deps.get(alias) || []) {
      visit(dep)
    }
    ordered.push(alias)
  }
  
  for (const clause of parsed.clauses) {
    visit(clause.alias)
  }
  
  // Build steps in order
  const steps: QueryStep[] = ordered.map(alias => {
    const clause = parsed.clauses.find(c => c.alias === alias)!
    // Look up by table name (case-insensitive) — views use lowercase, schema uses PascalCase
    const model = findModel(schema, clause.table)
    
    if (!model) {
      throw new Error(`Unknown model "${clause.table}" in view clause "${alias}"`)
    }

    const pkColumn = getPrimaryKey(model)
    const where: WhereCondition[] = []
    const select: SelectField[] = []
    const variableBindings: { column: string; variableName: string }[] = []

    // Expand wildcard: add bare bindings for all scalar columns not already listed
    if (clause.wildcard) {
      const existingColumns = new Set(clause.bindings.map(b => b.column))
      for (const col of getColumnNames(model)) {
        if (!existingColumns.has(col)) {
          clause.bindings.push({ column: col, kind: 'bare', name: col })
        }
      }
    }

    for (const binding of clause.bindings) {
      switch (binding.kind) {
        case 'param': {
          const field = model.fields.get(binding.column)
          where.push({
            column: binding.column,
            kind: 'param',
            paramName: binding.name,
            columnType: field?.type,
          })
          // Also select this column so it's available for joins
          select.push({ column: binding.column })
          break
        }

        case 'constant':
          where.push({ column: binding.column, kind: 'constant', constantValue: binding.constantValue })
          break

        case 'variable':
          // Select this column
          select.push({ column: binding.column })
          variableBindings.push({ column: binding.column, variableName: binding.name })

          // Check if this variable is a join condition (consumed from another clause)
          const joinDep = joins.find(j => j.toClause === alias && j.variable === binding.name)
          if (joinDep) {
            where.push({
              column: binding.column,
              kind: 'join',
              fromStep: joinDep.fromClause,
              fromColumn: joinDep.fromColumn,
            })
          }
          break

        case 'bare':
          // Select this column with auto-generated internal variable name
          select.push({ column: binding.column })
          variableBindings.push({ column: binding.column, variableName: `${alias}_${binding.column}` })
          break
      }
    }
    
    // Ensure PK is always selected (for tuple diffing)
    if (!select.some(s => s.column === pkColumn)) {
      select.push({ column: pkColumn })
    }

    return {
      alias,
      table: clause.table,
      prismaModel: model.tableName,
      pkColumn,
      where,
      select,
      variableBindings,
    }
  })
  
  return { steps, joins }
}

export interface PlanResults {
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
}

export async function executePlan(
  plan: QueryPlan,
  prisma: any,
  params: Record<string, any>
): Promise<PlanResults> {
  const tuples: Record<string, Record<string, any>[]> = {}
  // Keep raw (un-renamed) results for join resolution and auto-shape
  const rawRows: Record<string, Record<string, any>[]> = {}

  for (const step of plan.steps) {
    // Build Prisma where clause
    const where: Record<string, any> = {}
    let skipStep = false

    for (const cond of step.where) {
      switch (cond.kind) {
        case 'param':
          where[cond.column] = coerceParam(params[cond.paramName!], cond.columnType)
          break

        case 'constant':
          where[cond.column] = cond.constantValue
          break

        case 'join': {
          // Use RAW results (original column names) for join resolution
          const depResults = rawRows[cond.fromStep!]
          if (!depResults || depResults.length === 0) {
            skipStep = true
            break
          }
          const values = [...new Set(depResults.map(r => r[cond.fromColumn!]))]
          where[cond.column] = values.length === 1 ? values[0] : { in: values }
          break
        }
      }
      if (skipStep) break
    }

    if (skipStep) {
      tuples[step.alias] = []
      rawRows[step.alias] = []
      continue
    }

    // Build Prisma select clause
    const select: Record<string, boolean> = {}
    for (const field of step.select) {
      select[field.column] = true
    }

    // Execute query
    const queryArgs: any = {}
    if (Object.keys(where).length > 0) queryArgs.where = where
    if (Object.keys(select).length > 0) queryArgs.select = select

    const rows = await prisma[step.prismaModel].findMany(queryArgs)

    // Store raw results for join resolution by later steps and auto-shape
    rawRows[step.alias] = rows

    // Rename columns to variable names for the tuple output
    const renamed = rows.map((row: any) => {
      const tuple: Record<string, any> = { _pk: row[step.pkColumn] }
      for (const { column, variableName } of step.variableBindings) {
        tuple[variableName] = row[column]
      }
      return tuple
    })

    tuples[step.alias] = renamed
  }

  return { tuples, rawRows }
}
