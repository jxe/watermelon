// Generates TypeScript type definitions from the schema and parsed views.
// For each route's view, generates a ViewTuples interface where:
// - Each clause alias becomes a key
// - Each bound variable becomes a typed field
// - Types flow from the schema

import * as fs from 'fs'
import * as path from 'path'
import { ParsedView } from './viewParser'
import { Schema, parseSchema, prismaTypeToTS, SchemaModel, getPrimaryKey } from './schema'
import { RouteDef } from './index'
import { buildQueryPlan } from './queryPlanner'
import { buildNestingTree, inferCardinality, NestingNode } from './autoShape'

function findModel(schema: Schema, name: string): SchemaModel | undefined {
  const lower = name.toLowerCase()
  for (const [modelName, model] of schema.models) {
    if (modelName.toLowerCase() === lower) return model
  }
  return undefined
}

export interface RouteDataDef {
  routePattern: string
  data: ParsedView
}

export function generateTupleTypes(route: RouteDataDef, schema: Schema): string {
  const lines: string[] = []
  const routeName = routePatternToName(route.routePattern)

  for (const clause of route.data.clauses) {
    const model = findModel(schema, clause.table)
    if (!model) {
      lines.push(`// WARNING: unknown model "${clause.table}" in clause "${clause.alias}"`)
      continue
    }

    const typeName = `${routeName}_${capitalize(clause.alias)}Tuple`
    lines.push(`export interface ${typeName} {`)

    for (const binding of clause.bindings) {
      if (binding.kind !== 'variable' && binding.kind !== 'bare') continue

      const field = model.fields.get(binding.column)
      if (!field) {
        lines.push(`  // WARNING: unknown column "${binding.column}" on model "${clause.table}"`)
        lines.push(`  ${binding.name}: any`)
        continue
      }

      const tsType = field.isRelation ? 'string' : prismaTypeToTS(field.type)
      const optional = field.isOptional ? ' | null' : ''
      // Bare columns use auto-generated variable name matching queryPlanner
      const fieldName = binding.kind === 'bare' ? `${clause.alias}_${binding.column}` : binding.name
      lines.push(`  ${fieldName}: ${tsType}${optional}`)
    }

    lines.push(`}`)
    lines.push('')
  }

  const tuplesTypeName = `${routeName}Tuples`
  lines.push(`export interface ${tuplesTypeName} {`)
  for (const clause of route.data.clauses) {
    const tupleType = `${routeName}_${capitalize(clause.alias)}Tuple`
    lines.push(`  ${clause.alias}: ${tupleType}[]`)
  }
  lines.push(`}`)
  lines.push('')

  return lines.join('\n')
}

export function generateAutoShapeTypes(route: RouteDataDef, schema: Schema): string {
  const lines: string[] = []
  const routeName = routePatternToName(route.routePattern)

  // Build the query plan and nesting tree for this route
  const plan = buildQueryPlan(route.data, schema)
  const tree = buildNestingTree(plan)

  // Generate an interface for each node (clause) using column names
  function generateNodeType(node: NestingNode): string {
    const typeName = `${routeName}_${capitalize(node.alias)}AutoShape`
    const nodeLines: string[] = []
    nodeLines.push(`export interface ${typeName} {`)

    const model = findModel(schema, node.step.table)
    if (!model) {
      nodeLines.push(`  // WARNING: unknown model "${node.step.table}"`)
      nodeLines.push(`}`)
      return nodeLines.join('\n')
    }

    // Include all selected columns with their schema types
    for (const selectField of node.step.select) {
      const field = model.fields.get(selectField.column)
      if (!field) continue
      // Skip relation fields (they are model types, not scalar columns)
      if (field.isRelation && !field.relationFrom) continue

      const tsType = field.isRelation ? 'string' : prismaTypeToTS(field.type)
      const optional = field.isOptional ? ' | null' : ''
      nodeLines.push(`  ${selectField.column}: ${tsType}${optional}`)
    }

    // Include nested children
    for (const child of node.children) {
      const childTypeName = `${routeName}_${capitalize(child.alias)}AutoShape`
      if (child.cardinality === 'one') {
        nodeLines.push(`  ${child.alias}: ${childTypeName} | null`)
      } else {
        nodeLines.push(`  ${child.alias}: ${childTypeName}[]`)
      }
    }

    nodeLines.push(`}`)
    return nodeLines.join('\n')
  }

  // Generate types for all nodes (depth-first so children are defined before parents reference them)
  function collectNodes(node: NestingNode): NestingNode[] {
    const result: NestingNode[] = []
    for (const child of node.children) {
      result.push(...collectNodes(child))
    }
    result.push(node)
    return result
  }

  const allNodes: NestingNode[] = []
  for (const root of tree.roots) {
    allNodes.push(...collectNodes(root))
  }

  for (const node of allNodes) {
    lines.push(generateNodeType(node))
    lines.push('')
  }

  // Generate the top-level auto-shape interface
  const autoShapeTypeName = `${routeName}AutoShape`
  lines.push(`export interface ${autoShapeTypeName} {`)
  for (const root of tree.roots) {
    const rootTypeName = `${routeName}_${capitalize(root.alias)}AutoShape`
    if (root.cardinality === 'one') {
      lines.push(`  ${root.alias}: ${rootTypeName} | null`)
    } else {
      lines.push(`  ${root.alias}: ${rootTypeName}[]`)
    }
  }
  lines.push(`}`)
  lines.push('')

  return lines.join('\n')
}

export interface GenerateOptions {
  prismaImportPath?: string   // e.g. '../prisma/client' — relative from output file
  frameworkImportPath?: string // e.g. '../../src/mutations' — relative from output file
}

export function generateAllTypes(routes: RouteDataDef[], schema: Schema, opts?: GenerateOptions): string {
  const lines: string[] = [
    '// AUTO-GENERATED — do not edit',
    '// Generated from views and schema',
    '',
  ]

  // Emit typed mutate export if Prisma import path is provided
  if (opts?.prismaImportPath && opts?.frameworkImportPath) {
    lines.push(`import { createMutate } from '${opts.frameworkImportPath}'`)
    lines.push(`import type { Prisma } from '${opts.prismaImportPath}'`)
    lines.push('')
    lines.push('export const mutate = createMutate<Prisma.TypeMap>()')
    lines.push('')
  }

  const bodies = routes.map(r => generateTupleTypes(r, schema))
  const autoShapeBodies = routes.map(r => generateAutoShapeTypes(r, schema))

  const routeMap: string[] = []
  routeMap.push('export interface RouteViews {')
  for (const route of routes) {
    const name = routePatternToName(route.routePattern)
    routeMap.push(`  '${route.routePattern}': ${name}Tuples`)
  }
  routeMap.push('}')
  routeMap.push('')

  const autoShapeMap: string[] = []
  autoShapeMap.push('export interface RouteAutoShapes {')
  for (const route of routes) {
    const name = routePatternToName(route.routePattern)
    autoShapeMap.push(`  '${route.routePattern}': ${name}AutoShape`)
  }
  autoShapeMap.push('}')

  return lines.join('\n') + '\n' + bodies.join('\n') + '\n' + autoShapeBodies.join('\n') + '\n' + routeMap.join('\n') + '\n' + autoShapeMap.join('\n') + '\n'
}

// CLI: generate types from a views module + schema file.
//   npx tsx src/codegen.ts <views-module> <schema-file> <output-file> [--prisma <import-path>] [--framework <import-path>]
export async function generate(
  viewsModulePath: string,
  schemaFilePath: string,
  outputPath: string,
  opts?: GenerateOptions,
): Promise<void> {
  const schemaSource = fs.readFileSync(schemaFilePath, 'utf-8')
  const schema = parseSchema(schemaSource)

  // Import the views module — it exports RouteDef[] as default
  const viewsModule = await import(path.resolve(viewsModulePath))
  const routeDefs: RouteDef[] = viewsModule.default

  const routeDataDefs: RouteDataDef[] = routeDefs.map(r => ({
    routePattern: r.pattern,
    data: r.data.parsed,
  }))

  const types = generateAllTypes(routeDataDefs, schema, opts)

  const dir = path.dirname(outputPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  fs.writeFileSync(outputPath, types, 'utf-8')
  console.log(`Generated ${outputPath}`)
}

// Run as CLI
if (require.main === module || process.argv[1]?.endsWith('codegen.ts')) {
  const args = process.argv.slice(2)
  const positional: string[] = []
  const flags: Record<string, string> = {}

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--prisma' && args[i + 1]) {
      flags.prisma = args[++i]
    } else if (args[i] === '--framework' && args[i + 1]) {
      flags.framework = args[++i]
    } else {
      positional.push(args[i])
    }
  }

  const [viewsModule, schemaFile, outputFile] = positional
  if (!viewsModule || !schemaFile || !outputFile) {
    console.error('Usage: npx tsx src/codegen.ts <views-module> <schema-file> <output-file> [--prisma <import-path>] [--framework <import-path>]')
    process.exit(1)
  }
  generate(viewsModule, schemaFile, outputFile, {
    prismaImportPath: flags.prisma,
    frameworkImportPath: flags.framework,
  }).catch(err => {
    console.error(err)
    process.exit(1)
  })
}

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
