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
  shape?: (data: any) => any
  mutations?: Record<string, any>
}

/**
 * Resolve a route pattern to its page module.
 * Returns the module's default export (component) and optional named shape export.
 * If customPage is set, uses that as the filename instead of deriving from pattern.
 * shape is now optional — when absent, auto-shape is used directly as props.
 */
export async function resolvePageModule(
  pattern: string,
  pagesDir: string,
  customPage?: string
): Promise<PageModule> {
  const filename = customPage ?? patternToFilename(pattern)
  const fullPath = path.join(pagesDir, filename)

  // Try .tsx then .ts then .jsx then .js
  for (const ext of ['.tsx', '.ts', '.jsx', '.js']) {
    try {
      const mod = await import(fullPath + ext)
      return mod as PageModule
    } catch {
      continue
    }
  }

  throw new Error(`No page component found for pattern "${pattern}" (looked in ${pagesDir}/${filename}.{tsx,ts,jsx,js})`)
}
