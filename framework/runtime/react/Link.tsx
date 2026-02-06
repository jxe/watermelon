// Optional <Link> component for client-side navigation.
// Uses the router's navigate() to avoid full page reloads.
// Plain <a> tags also work (intercepted by the global click handler),
// but Link provides a cleaner API for page authors.

import React from 'react'
import { navigate } from './router'

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string
}

export function Link({ href, onClick, children, ...rest }: LinkProps) {
  function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (onClick) onClick(e)
    if (e.defaultPrevented) return
    // Let browser handle: modifier clicks (new tab), non-left-click
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    // Let browser handle external links
    try {
      const url = new URL(href, window.location.origin)
      if (url.origin !== window.location.origin) return
    } catch {
      return
    }
    e.preventDefault()
    navigate(href)
  }

  return <a href={href} onClick={handleClick} {...rest}>{children}</a>
}
