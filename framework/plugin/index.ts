// Watermelon Vite plugin.
// Usage in vite.config.ts:
//   import watermelon from './framework/plugin'
//   export default defineConfig({ plugins: [watermelon({ routes: './routes.ts', schema: './schema.prisma', routesDir: './routes' })] })

import * as fs from 'fs'
import * as path from 'path'
import type { Plugin, ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { parseSchema } from '../build/schema'
import { generateAllTypes } from '../build/codegen'
import { createServer } from './server'
import type { RouteDef } from '../runtime/routes'

export interface WatermelonOptions {
  /** Path to routes.ts (relative to project root) */
  routes: string
  /** Path to schema.prisma (relative to project root) */
  schema: string
  /** Path to the routes/pages directory (relative to project root) */
  routesDir: string
  /** Path to db module exporting { prisma, pool } (relative to project root) */
  db?: string
  /** Path to generated output dir (relative to project root). Defaults to './generated' */
  generatedDir?: string
}

const VIRTUAL_CLIENT_ID = 'virtual:watermelon-client'
const RESOLVED_VIRTUAL_CLIENT_ID = '\0' + VIRTUAL_CLIENT_ID

export default function watermelon(opts: WatermelonOptions): Plugin[] {
  const generatedDir = opts.generatedDir ?? './generated'
  let root: string
  let routeDefs: RouteDef[]

  const watermelonPlugin: Plugin = {
    name: 'watermelon',
    enforce: 'pre',

    config(_config, _env) {
      return {
        resolve: {
          alias: {
            'watermelon/react': path.resolve(__dirname, '../runtime/react/index.ts'),
            'watermelon/mutations': path.resolve(__dirname, '../runtime/mutations.ts'),
            'watermelon/hydrate': path.resolve(__dirname, '../runtime/react/hydrate.ts'),
            'watermelon': path.resolve(__dirname, '../runtime/index.ts'),
          },
        },
      }
    },

    resolveId(id) {
      if (id === VIRTUAL_CLIENT_ID) {
        return RESOLVED_VIRTUAL_CLIENT_ID
      }
    },

    load(id) {
      if (id === RESOLVED_VIRTUAL_CLIENT_ID) {
        // Generate the client entry module dynamically from route config
        if (!routeDefs) return 'console.warn("watermelon: routes not loaded yet")'

        const imports: string[] = []
        const entries: string[] = []

        for (const route of routeDefs) {
          const filename = route.page ?? patternToFilename(route.pattern)
          // Use relative path from project root
          const importPath = `./${opts.routesDir}/${filename}`
          entries.push(`  '${route.pattern}': () => import('${importPath}')`)
        }

        return [
          `import './styles.css'`,
          ``,
          `window.__WATERMELON_PAGES__ = {`,
          entries.join(',\n'),
          `}`,
          ``,
          `import('watermelon/hydrate')`,
        ].join('\n')
      }
    },

    async configureServer(server: ViteDevServer) {
      root = server.config.root

      const routesPath = path.resolve(root, opts.routes)
      const schemaPath = path.resolve(root, opts.schema)
      const routesDir = path.resolve(root, opts.routesDir)

      // Load routes via Vite (resolves 'watermelon' alias)
      const routesModule = await server.ssrLoadModule(routesPath)
      routeDefs = routesModule.default as RouteDef[]

      // Parse schema
      const schemaSource = fs.readFileSync(schemaPath, 'utf-8')
      const schema = parseSchema(schemaSource)

      // Run codegen with already-loaded routes (avoids raw import that can't resolve aliases)
      const outputPath = path.resolve(root, generatedDir, 'watermelon.types.ts')
      try {
        const routeDataDefs = routeDefs.map(r => ({
          routePattern: r.pattern,
          data: r.data.parsed,
        }))
        const types = generateAllTypes(routeDataDefs, schema)
        const dir = path.dirname(outputPath)
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(outputPath, types, 'utf-8')
        console.log(`Generated ${outputPath}`)
      } catch (err) {
        console.error('watermelon: codegen failed:', err)
      }

      // Load db module
      let prisma: any = null
      let pool: any = null
      if (opts.db) {
        const dbPath = path.resolve(root, opts.db)
        try {
          const dbModule = await server.ssrLoadModule(dbPath)
          prisma = dbModule.prisma
          pool = dbModule.pool
        } catch (err) {
          console.warn(`watermelon: could not load ${opts.db}, running without database:`, err)
        }
      }

      const { app } = createServer({
        routes: routeDefs,
        schema,
        prisma,
        pagesDir: routesDir,
        pool,
        connectionString: process.env.DATABASE_URL,
        clientScript: `/@id/${VIRTUAL_CLIENT_ID}`,
        loadModule: (id) => server.ssrLoadModule(id),
        devMode: true,
        enableLive: !!process.env.DATABASE_URL,
      })

      // Use Hono as middleware in Vite's dev server
      server.middlewares.use(async (req, res, next) => {
        // Let Vite handle its own requests (HMR, static files, etc.)
        if (req.url?.startsWith('/@') || req.url?.startsWith('/node_modules')) {
          return next()
        }

        try {
          const response = await app.fetch(
            new Request(`http://localhost${req.url}`, {
              method: req.method,
              headers: req.headers as any,
              body: req.method !== 'GET' && req.method !== 'HEAD'
                ? await new Promise<string>((resolve) => {
                    let body = ''
                    req.on('data', (chunk: Buffer) => { body += chunk.toString() })
                    req.on('end', () => resolve(body))
                  })
                : undefined,
            }),
          )

          // If Hono returned 404, let Vite handle it
          if (response.status === 404) {
            return next()
          }

          res.statusCode = response.status
          response.headers.forEach((value, key) => {
            res.setHeader(key, value)
          })

          // SSE and other streaming responses: pipe the body through
          if (response.body) {
            const reader = response.body.getReader()
            const pump = async () => {
              while (true) {
                const { done, value } = await reader.read()
                if (done) { res.end(); break }
                res.write(value)
              }
            }
            pump().catch(() => res.end())
            // Clean up if client disconnects
            res.on('close', () => reader.cancel())
          } else {
            res.end()
          }
        } catch {
          next()
        }
      })

      // Watch for route/schema changes and re-run codegen
      server.watcher.add([routesPath, schemaPath])
      server.watcher.on('change', async (file) => {
        if (file === routesPath || file === schemaPath) {
          console.log('watermelon: routes or schema changed, regenerating types...')
          try {
            // Invalidate and reload routes through Vite
            const mod = server.moduleGraph.getModuleById(routesPath)
            if (mod) server.moduleGraph.invalidateModule(mod)
            const freshModule = await server.ssrLoadModule(routesPath)
            routeDefs = freshModule.default as RouteDef[]

            const freshSchema = parseSchema(fs.readFileSync(schemaPath, 'utf-8'))
            const routeDataDefs = routeDefs.map(r => ({
              routePattern: r.pattern,
              data: r.data.parsed,
            }))
            const types = generateAllTypes(routeDataDefs, freshSchema)
            fs.writeFileSync(outputPath, types, 'utf-8')
            console.log(`Regenerated ${outputPath}`)
          } catch (err) {
            console.error('watermelon: codegen failed:', err)
          }
        }
      })
    },
  }

  return [react(), watermelonPlugin]
}

function patternToFilename(pattern: string): string {
  return pattern
    .split('/')
    .filter(Boolean)
    .map(seg => seg.startsWith(':') ? `$${seg.slice(1)}` : seg)
    .join('.')
}
