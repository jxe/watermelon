// HTML document shell that wraps page content during SSR.

import React from 'react'
import type { ClientNestingTree, ClauseMeta } from '../../runtime/autoShape'

export interface RouteData {
  pattern: string
  params: Record<string, string>
  data: any              // shaped data for SSR rendering
  tuples: Record<string, Record<string, any>[]>
  rawRows: Record<string, Record<string, any>[]>
  nestingTree: ClientNestingTree
  clauseMeta: ClauseMeta[]
}

export interface ShellProps {
  children?: React.ReactNode
  routeData?: RouteData
  clientScript?: string       // path to Vite-built client bundle
  clientStylesheet?: string   // path to Vite-built CSS file
  routes?: Array<{ pattern: string }>  // route patterns for client-side matching
}

export function Shell({ children, routeData, clientScript, clientStylesheet, routes }: ShellProps) {
  return (
    <html>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {clientStylesheet && <link rel="stylesheet" href={clientStylesheet} />}
      </head>
      <body>
        <div id="root">{children}</div>
        {(routeData || routes) && (
          <script dangerouslySetInnerHTML={{ __html:
            (routeData ? `window.__EGGPLANT__=${JSON.stringify(routeData)};` : '') +
            (routes ? `window.__EGGPLANT_ROUTES__=${JSON.stringify(routes)};` : '')
          }} />
        )}
        {clientScript && (
          <script src={clientScript} type="module" />
        )}
      </body>
    </html>
  )
}
