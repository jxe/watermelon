// HTML document shell that wraps page content during SSR.

import React from 'react'

export interface RouteData {
  pattern: string
  params: Record<string, string>
  data: any
}

export interface ShellProps {
  children: React.ReactNode
  routeData?: RouteData
  clientScript?: string  // path to Vite-built client bundle
}

export function Shell({ children, routeData, clientScript }: ShellProps) {
  return (
    <html>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>
        <div id="root">{children}</div>
        {routeData && (
          <script dangerouslySetInnerHTML={{ __html:
            `window.__VIEWPOINT__=${JSON.stringify(routeData)}`
          }} />
        )}
        {clientScript && (
          <script src={clientScript} type="module" />
        )}
      </body>
    </html>
  )
}
