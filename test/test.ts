// End-to-end test: parses the schema + views, builds query plans,
// executes against a mock Prisma client, and tests auto-shape + optional shape functions.

import * as fs from 'fs'
import * as path from 'path'
import {
  parseSchema,
  matchRoute,
  compileRoutes,
  executeRoute,
  generateAllTypes,
  RouteViewDef,
} from '../src'
import viewRoutes from '../example/routes'

// Import the channel shape (the only page that still has a custom shape)
import { shape as channelShape } from '../example/pages/channel.$channelId'

// ── Load and parse schema ────────────────────────────────────────
const schemaSource = fs.readFileSync(
  path.join(__dirname, '../example/schema.prisma'),
  'utf-8'
)
const schema = parseSchema(schemaSource)

console.log('=== Parsed Schema ===')
for (const [name, model] of schema.models) {
  const fields = Array.from(model.fields.values())
    .map(f => `${f.name}: ${f.type}${f.isList ? '[]' : ''}${f.isOptional ? '?' : ''}`)
    .join(', ')
  console.log(`  ${name} (${model.tableName}): { ${fields} }`)
}

// ── Compile routes ───────────────────────────────────────────────
compileRoutes(viewRoutes, schema)

console.log('\n=== Compiled Routes ===')
for (const route of viewRoutes) {
  console.log(`  ${route.pattern}`)
  console.log(`    tables: ${[...route.view.parsed.tables].join(', ')}`)
  console.log(`    params: ${[...route.view.parsed.params].join(', ')}`)
  console.log(`    variables: ${[...route.view.parsed.variables.keys()].join(', ')}`)
  if (route.queryPlan) {
    for (const step of route.queryPlan.steps) {
      const wheres = step.where.map(w => {
        if (w.kind === 'param') return `${w.column} = $${w.paramName}`
        if (w.kind === 'constant') return `${w.column} = ${JSON.stringify(w.constantValue)}`
        if (w.kind === 'join') return `${w.column} IN ${w.fromStep}.${w.fromColumn}`
        return '?'
      }).join(', ')
      const selects = step.select.map(s => s.column).join(', ')
      console.log(`    step[${step.alias}]: ${step.prismaModel}.findMany({ where: {${wheres}}, select: {${selects}} })`)
    }
  }
  if (route.nestingTree) {
    console.log(`    nestingTree: ${route.nestingTree.roots.length} root(s)`)
    function printNode(node: any, indent: string) {
      console.log(`${indent}${node.alias} (${node.cardinality})${node.children.length ? ':' : ''}`)
      for (const child of node.children) {
        printNode(child, indent + '  ')
      }
    }
    for (const root of route.nestingTree.roots) {
      printNode(root, '      ')
    }
  }
}

// ── Mock Prisma client ───────────────────────────────────────────
const mockData: Record<string, any[]> = {
  workspace: [
    { id: 'ws1', name: 'Acme Engineering' },
  ],
  channel: [
    { id: 'ch-general', workspaceId: 'ws1', name: 'general', topic: 'Company-wide announcements' },
    { id: 'ch-engineering', workspaceId: 'ws1', name: 'engineering', topic: 'Technical discussions' },
    { id: 'ch-random', workspaceId: 'ws1', name: 'random', topic: null },
  ],
  user: [
    { id: 'u1', name: 'Alice Chen', avatar: 'AC', status: 'Building something cool' },
    { id: 'u2', name: 'Bob Martinez', avatar: 'BM', status: 'In a meeting' },
    { id: 'u3', name: 'Carol Singh', avatar: 'CS', status: null },
    { id: 'u4', name: 'Dan Kim', avatar: 'DK', status: 'On vacation' },
  ],
  membership: [
    { id: 'mem1', workspaceId: 'ws1', userId: 'u1', role: 'admin' },
    { id: 'mem2', workspaceId: 'ws1', userId: 'u2', role: 'member' },
    { id: 'mem3', workspaceId: 'ws1', userId: 'u3', role: 'member' },
    { id: 'mem4', workspaceId: 'ws1', userId: 'u4', role: 'member' },
  ],
  message: [
    { id: 'msg1', channelId: 'ch-general', authorId: 'u1', body: 'Hey everyone! Welcome to the new workspace.', createdAt: new Date('2026-02-03T09:00:00Z') },
    { id: 'msg2', channelId: 'ch-general', authorId: 'u2', body: 'Thanks Alice! Excited to be here.', createdAt: new Date('2026-02-03T09:05:00Z') },
    { id: 'msg3', channelId: 'ch-general', authorId: 'u3', body: 'Same! Looking forward to shipping.', createdAt: new Date('2026-02-03T09:12:00Z') },
    { id: 'msg4', channelId: 'ch-engineering', authorId: 'u1', body: 'Just pushed a big refactor.', createdAt: new Date('2026-02-04T14:00:00Z') },
    { id: 'msg5', channelId: 'ch-engineering', authorId: 'u2', body: "On it — I'll review after lunch.", createdAt: new Date('2026-02-04T14:10:00Z') },
  ],
}

function createMockPrisma(data: Record<string, any[]>) {
  const handler: Record<string, any> = {}

  for (const [table, rows] of Object.entries(data)) {
    handler[table] = {
      findMany: async (args?: { where?: Record<string, any>; select?: Record<string, boolean> }) => {
        let result = [...rows]

        if (args?.where) {
          result = result.filter(row => {
            for (const [col, val] of Object.entries(args.where!)) {
              if (val && typeof val === 'object' && 'in' in val) {
                if (!val.in.includes(row[col])) return false
              } else {
                if (row[col] !== val) return false
              }
            }
            return true
          })
        }

        if (args?.select) {
          result = result.map(row => {
            const filtered: Record<string, any> = {}
            for (const col of Object.keys(args.select!)) {
              if (args.select![col]) filtered[col] = row[col]
            }
            return filtered
          })
        }

        return result
      },
    }
  }

  return handler
}

const mockPrisma = createMockPrisma(mockData)

// ── Test: workspace (auto-shape, no custom shape) ────────────────
async function testWorkspace() {
  console.log('\n=== Test: /workspace/ws1 (auto-shape) ===')

  const match = matchRoute('/workspace/ws1', viewRoutes)
  if (!match) {
    console.error('No route matched!')
    return
  }

  console.log(`  Matched: ${match.route.pattern}`)
  console.log(`  Params: ${JSON.stringify(match.params)}`)

  // No shape function — auto-shape output is used directly
  const result = await executeRoute(match.route, match.params, mockPrisma)
  console.log(`  Result:`)
  console.log(JSON.stringify(result, null, 2))
}

// ── Test: channel chat (auto-shape + custom shape for sorting) ───
async function testChannel() {
  console.log('\n=== Test: /channel/ch-general (auto-shape + sort) ===')

  const match = matchRoute('/channel/ch-general', viewRoutes)
  if (!match) {
    console.error('No route matched!')
    return
  }

  console.log(`  Matched: ${match.route.pattern}`)
  console.log(`  Params: ${JSON.stringify(match.params)}`)

  // Channel has a custom shape that sorts messages
  const result = await executeRoute(match.route, match.params, mockPrisma, channelShape)
  console.log(`  Result:`)
  console.log(JSON.stringify(result, null, 2))
}

// ── Test: user profile (auto-shape, no custom shape) ─────────────
async function testUser() {
  console.log('\n=== Test: /user/u1 (auto-shape) ===')

  const match = matchRoute('/user/u1', viewRoutes)
  if (!match) {
    console.error('No route matched!')
    return
  }

  console.log(`  Matched: ${match.route.pattern}`)
  console.log(`  Params: ${JSON.stringify(match.params)}`)

  // No shape function — auto-shape output is used directly
  const result = await executeRoute(match.route, match.params, mockPrisma)
  console.log(`  Result:`)
  console.log(JSON.stringify(result, null, 2))
}

// ── Test: message detail (auto-shape, no custom shape) ───────────
async function testMessageDetail() {
  console.log('\n=== Test: /channel/ch-general/message/msg1 (auto-shape) ===')

  const match = matchRoute('/channel/ch-general/message/msg1', viewRoutes)
  if (!match) {
    console.error('No route matched!')
    return
  }

  console.log(`  Matched: ${match.route.pattern}`)
  console.log(`  Params: ${JSON.stringify(match.params)}`)

  // No shape function — auto-shape output is used directly
  const result = await executeRoute(match.route, match.params, mockPrisma)
  console.log(`  Result:`)
  console.log(JSON.stringify(result, null, 2))
}

// ── Test: codegen ────────────────────────────────────────────────
function testCodegen() {
  console.log('\n=== Generated Types ===')

  const routeViewDefs: RouteViewDef[] = viewRoutes.map(r => ({
    routePattern: r.pattern,
    view: r.view.parsed,
  }))

  const types = generateAllTypes(routeViewDefs, schema)
  console.log(types)
}

// ── Run all ──────────────────────────────────────────────────────
async function main() {
  await testWorkspace()
  await testChannel()
  await testUser()
  await testMessageDetail()
  testCodegen()
}

main().catch(console.error)
