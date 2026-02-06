// Page component resolver: maps route patterns to page component modules.
// Convention: /community/:communityId/events → community.$communityId.events.tsx

import * as path from 'path'

/**
 * Convert a route pattern to a page filename.
 * /community/:communityId/events → community.$communityId.events
 */
export function patternToFilename(pattern: string): string {
  return pattern
    .split('/')
    .filter(Boolean)
    .map(seg => seg.startsWith(':') ? `$${seg.slice(1)}` : seg)
    .join('.')
}

export interface PageModule {
  default: React.ComponentType<any>
  mutations?: Record<string, any>
}

export type ModuleLoader = (id: string) => Promise<any>

/**
 * Resolve a route pattern to its page module.
 * Returns the module's default export (component) and optional named mutations export.
 * If customPage is set, uses that as the filename instead of deriving from pattern.
 * Uses loadModule (e.g. Vite's ssrLoadModule) when provided, otherwise falls back to import().
 */
export async function resolvePageModule(
  pattern: string,
  pagesDir: string,
  customPage?: string,
  loadModule?: ModuleLoader,
): Promise<PageModule> {
  const filename = customPage ?? patternToFilename(pattern)
  const fullPath = path.join(pagesDir, filename)
  const load = loadModule ?? ((id: string) => import(id))

  // Try .tsx then .ts then .jsx then .js
  for (const ext of ['.tsx', '.ts', '.jsx', '.js']) {
    try {
      const mod = await load(fullPath + ext)
      return mod as PageModule
    } catch {
      continue
    }
  }

  throw new Error(`No page component found for pattern "${pattern}" (looked in ${pagesDir}/${filename}.{tsx,ts,jsx,js})`)
}
