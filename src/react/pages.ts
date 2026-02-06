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

/**
 * Resolve a route pattern to its page component module.
 * Returns the module's default export (a React component).
 */
export async function resolvePageComponent(
  pattern: string,
  pagesDir: string
): Promise<{ default: React.ComponentType<any> }> {
  const filename = patternToFilename(pattern)
  const fullPath = path.join(pagesDir, filename)

  // Try .tsx then .ts then .jsx then .js
  for (const ext of ['.tsx', '.ts', '.jsx', '.js']) {
    try {
      return await import(fullPath + ext)
    } catch {
      continue
    }
  }

  throw new Error(`No page component found for pattern "${pattern}" (looked in ${pagesDir}/${filename}.{tsx,ts,jsx,js})`)
}
