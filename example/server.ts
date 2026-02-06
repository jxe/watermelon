// Example server entry point.
// Run with: npm run dev

import 'dotenv/config'
import * as fs from 'fs'
import * as path from 'path'
import { serve } from '@hono/node-server'
import { parseSchema, TupleCache } from '../src'
import { createServer } from '../src/server'
import { prisma, pool } from './db'
import routes from './routes'

// Parse the Prisma schema for type info
const schemaSource = fs.readFileSync(
  path.join(__dirname, 'schema.prisma'),
  'utf-8'
)
const schema = parseSchema(schemaSource)

const cache = new TupleCache()

const { app, wsServer } = createServer({
  routes,
  schema,
  prisma,
  pagesDir: path.join(__dirname, 'pages'),
  pool,
  cache,
  connectionString: process.env.DATABASE_URL,
  clientScript: '/client.js',
  clientStylesheet: '/client.css',
  staticDir: path.join(__dirname, 'dist'),
})

const port = Number(process.env.PORT) || 3000
console.log(`Viewpoint server running on http://localhost:${port}`)

const server = serve({ fetch: app.fetch, port })

// Attach WebSocket upgrade handler
if (wsServer) {
  server.on('upgrade', (req: any, socket: any, head: any) => {
    wsServer.handleUpgrade(req, socket, head)
  })
}
