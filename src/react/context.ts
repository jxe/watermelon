// FrameContext: provides route table, prisma, and schema to Frame components
// during SSR so they can resolve sub-routes inline.

import { createContext } from 'react'
import { RouteDef } from '../index'
import { Schema } from '../schema'

export interface FrameContextValue {
  routes: RouteDef[]
  prisma: any
  schema: Schema
  pagesDir: string
  depth: number
  frameStack: Set<string>  // URLs currently being rendered (circular reference detection)
}

export const FrameContext = createContext<FrameContextValue | null>(null)

export const MAX_FRAME_DEPTH = 5
