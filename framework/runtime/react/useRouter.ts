// React hook for the client-side router.
// Re-renders when navigation occurs.

import { useSyncExternalStore } from 'react'
import { getRouterState, subscribeRouter } from './router'
import type { RouterState } from './router'

export type { RouterState }

export function useRouter(): RouterState {
  return useSyncExternalStore(subscribeRouter, getRouterState, getRouterState)
}
