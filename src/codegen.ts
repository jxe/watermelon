// Generates TypeScript type definitions from the schema and parsed views.
// For each route's view, generates a ViewTuples interface where:
// - Each clause alias becomes a key
// - Each bound variable becomes a typed field
// - Types flow from the schema

import * as fs from 'fs'
import * as path from 'path'
import { ParsedView } from './viewParser'
import { Schema, parseSchema, prismaTypeToTS, SchemaModel } from './schema'
import { RouteDef } from './index'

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

export interface GenerateOptions {
  prismaImportPath?: string   // e.g. '../prisma/client' — relative from output file
  frameworkImportPath?: string // e.g. '../../src/mutations' — relative from output file
}

export function generateAllTypes(routes: RouteViewDef[], schema: Schema, opts?: GenerateOptions): string {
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

  const routeMap: string[] = []
  routeMap.push('export interface RouteViews {')
  for (const route of routes) {
    const name = routePatternToName(route.routePattern)
    routeMap.push(`  '${route.routePattern}': ${name}Tuples`)
  }
  routeMap.push('}')

  return lines.join('\n') + '\n' + bodies.join('\n') + '\n' + routeMap.join('\n') + '\n'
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

  const routeViewDefs: RouteViewDef[] = routeDefs.map(r => ({
    routePattern: r.pattern,
    view: r.view.parsed,
  }))

  const types = generateAllTypes(routeViewDefs, schema, opts)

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
