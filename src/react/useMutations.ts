// Client hook: creates typed callable functions from mutation descriptors.
// Each mutation POSTs to the auto-registered /api/<pattern>/<name> endpoint.

import { useMemo } from 'react'
import type { MutationDescriptor, InferInput } from '../mutations'

// Resolve a route pattern with actual param values.
// /channel/:channelId -> /channel/ch-general
function resolvePattern(pattern: string, params: Record<string, string>): string {
  return pattern.replace(/:(\w+)/g, (_, name) => params[name] ?? `:${name}`)
}

// Maps a mutations record to callable functions with preserved TInput types
export type BoundMutations<T extends Record<string, MutationDescriptor>> = {
  [K in keyof T]: (input: InferInput<T[K]>) => Promise<any>
}

export function useMutations<T extends Record<string, MutationDescriptor>>(
  mutations: T,
  pattern: string,
  params: Record<string, string>
): BoundMutations<T> {
  return useMemo(() => {
    const resolved = resolvePattern(pattern, params)
    const bound: Record<string, (input: any) => Promise<any>> = {}

    for (const [name, _descriptor] of Object.entries(mutations)) {
      bound[name] = async (input: any) => {
        const res = await fetch(`/api${resolved}/${name}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        })
        if (!res.ok) {
          throw new Error(`Mutation ${name} failed: ${res.status}`)
        }
        return res.json()
      }
    }

    return bound as BoundMutations<T>
  }, [mutations, pattern, JSON.stringify(params)])
}
