// Generates TypeScript type definitions from the schema and parsed views.
// For each route's view, generates a ViewTuples interface where:
// - Each clause alias becomes a key
// - Each bound variable becomes a typed field
// - Types flow from the schema

import { ParsedView } from './viewParser'
import { Schema, prismaTypeToTS, SchemaModel } from './schema'

function findModel(schema: Schema, name: string): SchemaModel | undefined {
  const lower = name.toLowerCase()
  for (const [modelName, model] of schema.models) {
    if (modelName.toLowerCase() === lower) return model
  }
  return undefined
}

export interface RouteViewDef {
  routePattern: string
  view: ParsedView
}

export function generateTupleTypes(route: RouteViewDef, schema: Schema): string {
  const lines: string[] = []
  const routeName = routePatternToName(route.routePattern)
  
  // Generate a type for each clause's tuples
  for (const clause of route.view.clauses) {
    const model = findModel(schema, clause.table)
    if (!model) {
      lines.push(`// WARNING: unknown model "${clause.table}" in clause "${clause.alias}"`)
      continue
    }
    
    const typeName = `${routeName}_${capitalize(clause.alias)}Tuple`
    lines.push(`export interface ${typeName} {`)
    
    for (const binding of clause.bindings) {
      if (binding.kind !== 'variable') continue
      
      // Find the type from the schema
      const field = model.fields.get(binding.column)
      if (!field) {
        lines.push(`  // WARNING: unknown column "${binding.column}" on model "${clause.table}"`)
        lines.push(`  ${binding.name}: any`)
        continue
      }
      
      const tsType = field.isRelation ? 'string' : prismaTypeToTS(field.type)
      const optional = field.isOptional ? ' | null' : ''
      lines.push(`  ${binding.name}: ${tsType}${optional}`)
    }
    
    lines.push(`}`)
    lines.push('')
  }
  
  // Generate the combined ViewTuples type
  const tuplesTypeName = `${routeName}Tuples`
  lines.push(`export interface ${tuplesTypeName} {`)
  for (const clause of route.view.clauses) {
    const tupleType = `${routeName}_${capitalize(clause.alias)}Tuple`
    lines.push(`  ${clause.alias}: ${tupleType}[]`)
  }
  lines.push(`}`)
  lines.push('')
  
  return lines.join('\n')
}

export function generateAllTypes(routes: RouteViewDef[], schema: Schema): string {
  const header = `// AUTO-GENERATED — do not edit\n// Generated from views and schema\n\n`
  const bodies = routes.map(r => generateTupleTypes(r, schema))
  
  // Also generate a route map type
  const routeMap: string[] = []
  routeMap.push('export interface RouteViews {')
  for (const route of routes) {
    const name = routePatternToName(route.routePattern)
    routeMap.push(`  '${route.routePattern}': ${name}Tuples`)
  }
  routeMap.push('}')
  
  return header + bodies.join('\n') + '\n' + routeMap.join('\n') + '\n'
}

// Convert "/user/:userId/posts" → "UserUserIdPosts"
function routePatternToName(pattern: string): string {
  return pattern
    .split('/')
    .filter(Boolean)
    .map(seg => {
      if (seg.startsWith(':')) {
        return capitalize(seg.slice(1))
      }
      return capitalize(seg)
    })
    .join('')
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
