// Example server entry point.
// Run with: npm run dev

import 'dotenv/config'
import * as fs from 'fs'
import * as path from 'path'
import { serve } from '@hono/node-server'
import { parseSchema } from '../src'
import { createServer } from '../src/server'
import { prisma } from './db'
import routes from './routes'

// Parse the Prisma schema for type info
const schemaSource = fs.readFileSync(
  path.join(__dirname, 'schema.prisma'),
  'utf-8'
)
const schema = parseSchema(schemaSource)

const app = createServer({
  routes,
  schema,
  prisma,
  pagesDir: path.join(__dirname, 'pages'),
})

const port = Number(process.env.PORT) || 3000
console.log(`Viewpoint server running on http://localhost:${port}`)
serve({ fetch: app.fetch, port })
