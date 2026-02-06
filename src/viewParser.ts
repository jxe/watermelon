// Parses the datalog-style view template into structured clauses.
//
// Syntax:
//   table(column: ?variable, column: $param, column: "constant", column: true)
//   alias: table(column: ?variable, ...)
//
// ?variable  — bind this column to a named variable (appears in tuple output)
// $param     — filter: column must equal the route param of this name
// literal    — filter: column must equal this constant (true, false, "string", 123)

export interface ViewBinding {
  column: string
  kind: 'variable' | 'param' | 'constant'
  name: string           // variable name, param name, or stringified constant
  constantValue?: any    // for constants: the actual value
}

export interface ViewClause {
  alias: string          // display name in tuple output (defaults to table name)
  table: string          // actual model/table name
  bindings: ViewBinding[]
}

export interface ParsedView {
  clauses: ViewClause[]
  // Derived: all unique variable names across all clauses
  variables: Map<string, { clause: string; column: string; table: string }[]>
  // Derived: all tables referenced
  tables: Set<string>
  // Derived: all param names referenced  
  params: Set<string>
}

function parseValue(raw: string): { kind: ViewBinding['kind']; name: string; constantValue?: any } {
  raw = raw.trim()
  
  if (raw.startsWith('?')) {
    return { kind: 'variable', name: raw.slice(1) }
  }
  if (raw.startsWith('$')) {
    return { kind: 'param', name: raw.slice(1) }
  }
  if (raw === 'true') {
    return { kind: 'constant', name: 'true', constantValue: true }
  }
  if (raw === 'false') {
    return { kind: 'constant', name: 'false', constantValue: false }
  }
  if (raw.startsWith('"') && raw.endsWith('"')) {
    const val = raw.slice(1, -1)
    return { kind: 'constant', name: val, constantValue: val }
  }
  if (!isNaN(Number(raw))) {
    return { kind: 'constant', name: raw, constantValue: Number(raw) }
  }
  
  throw new Error(`Cannot parse view value: ${raw}`)
}

function parseClause(line: string): ViewClause {
  // Check for alias: table(...)
  let alias: string | null = null
  let rest = line.trim()
  
  const aliasMatch = rest.match(/^(\w+)\s*:\s*(.+)$/)
  if (aliasMatch) {
    // But we need to check it's not just column: value inside parens
    // An alias is only before the table name, so check if what follows starts with word(
    const afterAlias = aliasMatch[2].trim()
    if (afterAlias.match(/^\w+\s*\(/)) {
      alias = aliasMatch[1]
      rest = afterAlias
    }
  }
  
  // Parse table(bindings)
  const match = rest.match(/^(\w+)\s*\(\s*(.*)\s*\)$/)
  if (!match) {
    throw new Error(`Cannot parse view clause: ${line}`)
  }
  
  const table = match[1]
  const bindingsStr = match[2]
  
  // Parse comma-separated key: value pairs
  // Need to handle nested parens/strings carefully, but for now simple split works
  const bindings: ViewBinding[] = []
  
  if (bindingsStr.trim()) {
    const pairs = bindingsStr.split(',')
    for (const pair of pairs) {
      const colonIdx = pair.indexOf(':')
      if (colonIdx === -1) {
        throw new Error(`Expected column: value in clause, got: ${pair}`)
      }
      const column = pair.slice(0, colonIdx).trim()
      const rawValue = pair.slice(colonIdx + 1).trim()
      const parsed = parseValue(rawValue)
      
      bindings.push({
        column,
        kind: parsed.kind,
        name: parsed.name,
        constantValue: parsed.constantValue,
      })
    }
  }
  
  return {
    alias: alias || table,
    table,
    bindings,
  }
}

export function parseView(template: string): ParsedView {
  const lines = template
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('//'))
  
  const clauses = lines.map(parseClause)
  
  // Build variable index
  const variables = new Map<string, { clause: string; column: string; table: string }[]>()
  const tables = new Set<string>()
  const params = new Set<string>()
  
  for (const clause of clauses) {
    tables.add(clause.table)
    for (const binding of clause.bindings) {
      if (binding.kind === 'variable') {
        if (!variables.has(binding.name)) {
          variables.set(binding.name, [])
        }
        variables.get(binding.name)!.push({
          clause: clause.alias,
          column: binding.column,
          table: clause.table,
        })
      }
      if (binding.kind === 'param') {
        params.add(binding.name)
      }
    }
  }
  
  return { clauses, variables, tables, params }
}

// Find join dependencies: which clauses depend on variables from other clauses
export interface JoinDep {
  fromClause: string      // alias of the clause that produces the variable
  fromColumn: string      // column in that clause
  toClause: string        // alias of the clause that consumes the variable
  toColumn: string        // column in that clause
  variable: string        // the shared variable name
}

export function findJoins(parsed: ParsedView): JoinDep[] {
  const joins: JoinDep[] = []
  
  for (const [varName, occurrences] of parsed.variables) {
    if (occurrences.length > 1) {
      // This variable appears in multiple clauses — it's a join
      // First occurrence is the "producer", rest are "consumers"
      const producer = occurrences[0]
      for (let i = 1; i < occurrences.length; i++) {
        joins.push({
          fromClause: producer.clause,
          fromColumn: producer.column,
          toClause: occurrences[i].clause,
          toColumn: occurrences[i].column,
          variable: varName,
        })
      }
    }
  }
  
  return joins
}
