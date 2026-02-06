// FrameContext: provides route table, prisma, and schema to Frame components
// during SSR so they can resolve sub-routes inline.

import { createContext } from 'react'
import type { RouteDef } from '../routes'
import type { Schema } from '../../build/schema'

export interface FrameContextValue {
  routes: RouteDef[]
  prisma: any
  schema: Schema
  pagesDir: string
  depth: number
  frameStack: Set<string>  // URLs currently being rendered (circular reference detection)
  searchParams?: URLSearchParams  // query string from the request (for named frame targeting)
}

export const FrameContext = createContext<FrameContextValue | null>(null)

export const MAX_FRAME_DEPTH = 5
