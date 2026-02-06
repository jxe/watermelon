// End-to-end test: parses the schema + views, builds query plans,
// executes against a mock Prisma client, and runs the shape functions.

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
import views from '../example/views'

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
compileRoutes(views, schema)

console.log('\n=== Compiled Routes ===')
for (const route of views) {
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
}

// ── Mock Prisma client ───────────────────────────────────────────
const mockData = {
  community: [
    { id: 'comm-1', name: 'AI Safety Berlin' },
  ],
  event: [
    { id: 'evt-1', communityId: 'comm-1', title: 'Alignment Workshop', startTime: new Date('2026-03-15'), rsvpOpen: true },
    { id: 'evt-2', communityId: 'comm-1', title: 'Past Meetup', startTime: new Date('2025-01-10'), rsvpOpen: false },
    { id: 'evt-3', communityId: 'comm-1', title: 'Reading Group', startTime: new Date('2026-04-01'), rsvpOpen: true },
  ],
  rsvp: [
    { id: 'rsvp-1', eventId: 'evt-1', userId: 'user-1' },
    { id: 'rsvp-2', eventId: 'evt-1', userId: 'user-2' },
    { id: 'rsvp-3', eventId: 'evt-2', userId: 'user-1' },
    { id: 'rsvp-4', eventId: 'evt-3', userId: 'user-3' },
  ],
  user: [
    { id: 'user-1', name: 'Alice', email: 'alice@example.com', avatar: 'alice.png' },
    { id: 'user-2', name: 'Bob', email: 'bob@example.com', avatar: 'bob.png' },
    { id: 'user-3', name: 'Charlie', email: 'charlie@example.com', avatar: null },
  ],
  post: [
    { id: 'post-1', authorId: 'user-1', title: 'On Alignment', body: 'Some thoughts...', published: true },
    { id: 'post-2', authorId: 'user-1', title: 'Draft Post', body: 'Not ready', published: false },
    { id: 'post-3', authorId: 'user-1', title: 'Value Theory', body: 'More thoughts...', published: true },
  ],
  comment: [
    { id: 'cmt-1', postId: 'post-1', authorId: 'user-2', body: 'Great post!' },
    { id: 'cmt-2', postId: 'post-1', authorId: 'user-3', body: 'Interesting take.' },
    { id: 'cmt-3', postId: 'post-3', authorId: 'user-2', body: 'I agree.' },
  ],
}

// Build a mock Prisma client that filters based on where clauses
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

// ── Test: community events ───────────────────────────────────────
async function testCommunityEvents() {
  console.log('\n=== Test: /community/comm-1/events ===')
  
  const match = matchRoute('/community/comm-1/events', views)
  if (!match) {
    console.error('No route matched!')
    return
  }
  
  console.log(`  Matched: ${match.route.pattern}`)
  console.log(`  Params: ${JSON.stringify(match.params)}`)
  
  const result = await executeRoute(match.route, match.params, mockPrisma)
  console.log(`  Result:`)
  console.log(JSON.stringify(result, null, 2))
}

// ── Test: user posts ─────────────────────────────────────────────
async function testUserPosts() {
  console.log('\n=== Test: /user/user-1/posts ===')
  
  const match = matchRoute('/user/user-1/posts', views)
  if (!match) {
    console.error('No route matched!')
    return
  }
  
  console.log(`  Matched: ${match.route.pattern}`)
  console.log(`  Params: ${JSON.stringify(match.params)}`)
  
  const result = await executeRoute(match.route, match.params, mockPrisma)
  console.log(`  Result:`)
  console.log(JSON.stringify(result, null, 2))
}

// ── Test: codegen ────────────────────────────────────────────────
function testCodegen() {
  console.log('\n=== Generated Types ===')
  
  const routeViewDefs: RouteViewDef[] = views.map(r => ({
    routePattern: r.pattern,
    view: r.view.parsed,
  }))
  
  const types = generateAllTypes(routeViewDefs, schema)
  console.log(types)
}

// ── Run all ──────────────────────────────────────────────────────
async function main() {
  await testCommunityEvents()
  await testUserPosts()
  testCodegen()
}

main().catch(console.error)
