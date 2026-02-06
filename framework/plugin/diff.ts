// Tuple diff algorithm: compares old and new tuple sets by primary key.

export interface TupleDiff {
  added: Record<string, any>[]
  removed: Record<string, any>[]
  changed: { old: Record<string, any>; new: Record<string, any> }[]
}

export function diffTuples(
  oldRows: Record<string, any>[],
  newRows: Record<string, any>[],
  pkField: string = '_pk'
): TupleDiff {
  const oldMap = new Map<any, Record<string, any>>()
  for (const row of oldRows) {
    oldMap.set(row[pkField], row)
  }

  const newMap = new Map<any, Record<string, any>>()
  for (const row of newRows) {
    newMap.set(row[pkField], row)
  }

  const added: Record<string, any>[] = []
  const removed: Record<string, any>[] = []
  const changed: { old: Record<string, any>; new: Record<string, any> }[] = []

  for (const [pk, newRow] of newMap) {
    const oldRow = oldMap.get(pk)
    if (!oldRow) {
      added.push(newRow)
    } else if (!shallowEqual(oldRow, newRow)) {
      changed.push({ old: oldRow, new: newRow })
    }
  }

  for (const [pk, oldRow] of oldMap) {
    if (!newMap.has(pk)) {
      removed.push(oldRow)
    }
  }

  return { added, removed, changed }
}

function shallowEqual(a: Record<string, any>, b: Record<string, any>): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (a[key] !== b[key]) {
      if (a[key] instanceof Date && b[key] instanceof Date) {
        if (a[key].getTime() !== b[key].getTime()) return false
      } else {
        return false
      }
    }
  }
  return true
}

// Check if a diff has any changes at all
export function hasDiffChanges(diff: TupleDiff): boolean {
  return diff.added.length > 0 || diff.removed.length > 0 || diff.changed.length > 0
}
