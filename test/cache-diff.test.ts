// Tests for tuple diff algorithm, tuple cache, and row-level filtering.

import { diffTuples, hasDiffChanges } from '../framework/plugin/diff'
import { TupleCache, ResolvedClauseBindings } from '../framework/plugin/cache'

// ── diffTuples tests ────────────────────────────────────────────

function testDiffAdded() {
  const old = [{ _pk: '1', name: 'Alice' }]
  const newer = [{ _pk: '1', name: 'Alice' }, { _pk: '2', name: 'Bob' }]
  const diff = diffTuples(old, newer)

  assert(diff.added.length === 1, 'should have 1 added')
  assert(diff.added[0]._pk === '2', 'added row should be Bob')
  assert(diff.removed.length === 0, 'should have 0 removed')
  assert(diff.changed.length === 0, 'should have 0 changed')
  assert(hasDiffChanges(diff), 'should have changes')
  console.log('  PASS: diffAdded')
}

function testDiffRemoved() {
  const old = [{ _pk: '1', name: 'Alice' }, { _pk: '2', name: 'Bob' }]
  const newer = [{ _pk: '1', name: 'Alice' }]
  const diff = diffTuples(old, newer)

  assert(diff.added.length === 0, 'should have 0 added')
  assert(diff.removed.length === 1, 'should have 1 removed')
  assert(diff.removed[0]._pk === '2', 'removed row should be Bob')
  assert(diff.changed.length === 0, 'should have 0 changed')
  console.log('  PASS: diffRemoved')
}

function testDiffChanged() {
  const old = [{ _pk: '1', name: 'Alice', status: 'active' }]
  const newer = [{ _pk: '1', name: 'Alice', status: 'away' }]
  const diff = diffTuples(old, newer)

  assert(diff.added.length === 0, 'should have 0 added')
  assert(diff.removed.length === 0, 'should have 0 removed')
  assert(diff.changed.length === 1, 'should have 1 changed')
  assert(diff.changed[0].old.status === 'active', 'old status should be active')
  assert(diff.changed[0].new.status === 'away', 'new status should be away')
  console.log('  PASS: diffChanged')
}

function testDiffEmpty() {
  const diff = diffTuples([], [])
  assert(!hasDiffChanges(diff), 'should have no changes')
  console.log('  PASS: diffEmpty')
}

function testDiffIdentical() {
  const rows = [{ _pk: '1', name: 'Alice' }, { _pk: '2', name: 'Bob' }]
  const diff = diffTuples(rows, rows)
  assert(!hasDiffChanges(diff), 'identical rows should have no changes')
  console.log('  PASS: diffIdentical')
}

function testDiffDates() {
  const d1 = new Date('2026-01-01')
  const d2 = new Date('2026-01-01')
  const d3 = new Date('2026-02-01')

  // Same dates
  const diff1 = diffTuples(
    [{ _pk: '1', date: d1 }],
    [{ _pk: '1', date: d2 }]
  )
  assert(!hasDiffChanges(diff1), 'same dates should be equal')

  // Different dates
  const diff2 = diffTuples(
    [{ _pk: '1', date: d1 }],
    [{ _pk: '1', date: d3 }]
  )
  assert(diff2.changed.length === 1, 'different dates should be changed')
  console.log('  PASS: diffDates')
}

function testDiffMixed() {
  const old = [
    { _pk: '1', name: 'Alice' },
    { _pk: '2', name: 'Bob' },
    { _pk: '3', name: 'Carol' },
  ]
  const newer = [
    { _pk: '1', name: 'Alice' },     // unchanged
    { _pk: '2', name: 'Robert' },    // changed
    { _pk: '4', name: 'Dan' },       // added
  ]
  const diff = diffTuples(old, newer)

  assert(diff.added.length === 1, 'should have 1 added')
  assert(diff.added[0]._pk === '4', 'added should be Dan')
  assert(diff.removed.length === 1, 'should have 1 removed')
  assert(diff.removed[0]._pk === '3', 'removed should be Carol')
  assert(diff.changed.length === 1, 'should have 1 changed')
  assert(diff.changed[0].new.name === 'Robert', 'changed should be Robert')
  console.log('  PASS: diffMixed')
}

// ── TupleCache tests ────────────────────────────────────────────

function testCacheSetGet() {
  const cache = new TupleCache()
  const key = { pattern: '/channel/:channelId', params: { channelId: 'ch-1' } }
  const tables = new Set(['channel', 'message'])
  const tuples = { channel: [{ _pk: 'ch-1', channelName: 'general' }], message: [] }
  const shaped = { channelName: 'general', messages: [] }
  const bindings: ResolvedClauseBindings[] = []

  cache.set(key, tables, tuples, {}, shaped, bindings)

  const cached = cache.get(key)
  assert(cached !== undefined, 'should find cached view')
  assert(cached!.shapedData.channelName === 'general', 'shaped data should match')
  assert(cache.size === 1, 'cache should have 1 entry')
  console.log('  PASS: cacheSetGet')
}

function testCacheGetByTable() {
  const cache = new TupleCache()
  const key1 = { pattern: '/channel/:channelId', params: { channelId: 'ch-1' } }
  const key2 = { pattern: '/channel/:channelId', params: { channelId: 'ch-2' } }
  const key3 = { pattern: '/workspace/:workspaceId', params: { workspaceId: 'ws-1' } }

  cache.set(key1, new Set(['channel', 'message']), {}, {}, {}, [])
  cache.set(key2, new Set(['channel', 'message']), {}, {}, {}, [])
  cache.set(key3, new Set(['workspace', 'channel']), {}, {}, {}, [])

  const messageViews = cache.getByTable('message')
  assert(messageViews.length === 2, 'should find 2 views referencing message')

  const channelViews = cache.getByTable('channel')
  assert(channelViews.length === 3, 'should find 3 views referencing channel')

  const workspaceViews = cache.getByTable('workspace')
  assert(workspaceViews.length === 1, 'should find 1 view referencing workspace')

  const userViews = cache.getByTable('user')
  assert(userViews.length === 0, 'should find 0 views referencing user')
  console.log('  PASS: cacheGetByTable')
}

function testCacheDelete() {
  const cache = new TupleCache()
  const key = { pattern: '/channel/:channelId', params: { channelId: 'ch-1' } }

  cache.set(key, new Set(['channel']), {}, {}, {}, [])
  assert(cache.size === 1, 'should have 1 entry')

  cache.delete(key)
  assert(cache.size === 0, 'should have 0 entries after delete')
  assert(cache.get(key) === undefined, 'should not find deleted entry')
  assert(cache.getByTable('channel').length === 0, 'table index should be cleaned up')
  console.log('  PASS: cacheDelete')
}

function testCacheOverwrite() {
  const cache = new TupleCache()
  const key = { pattern: '/channel/:channelId', params: { channelId: 'ch-1' } }

  cache.set(key, new Set(['channel', 'message']), {}, {}, { v: 1 }, [])
  cache.set(key, new Set(['channel']), {}, {}, { v: 2 }, [])

  assert(cache.size === 1, 'should still have 1 entry')
  assert(cache.get(key)!.shapedData.v === 2, 'should have updated data')

  // Old table index entry for 'message' should be cleaned up
  assert(cache.getByTable('message').length === 0, 'message index should be cleared')
  assert(cache.getByTable('channel').length === 1, 'channel index should remain')
  console.log('  PASS: cacheOverwrite')
}

// ── Row-level filter tests ──────────────────────────────────────

function testRowLevelFilterMatch() {
  // Simulate: cached view for /channel/ch-general has channelId bound to 'ch-general'
  // Notification for message table with channelId: 'ch-general' should match
  const bindings: ResolvedClauseBindings[] = [
    { table: 'channel', alias: 'channel', filters: { id: 'ch-general' } },
    { table: 'message', alias: 'message', filters: { channelId: 'ch-general' } },
  ]

  const notificationRow = { channelId: 'ch-general' }
  const matches = matchesFilter(bindings, 'message', notificationRow)
  assert(matches, 'should match when values are equal')
  console.log('  PASS: rowFilterMatch')
}

function testRowLevelFilterMismatch() {
  const bindings: ResolvedClauseBindings[] = [
    { table: 'message', alias: 'message', filters: { channelId: 'ch-general' } },
  ]

  const notificationRow = { channelId: 'ch-other' }
  const matches = matchesFilter(bindings, 'message', notificationRow)
  assert(!matches, 'should not match when values differ')
  console.log('  PASS: rowFilterMismatch')
}

function testRowLevelFilterNoColumn() {
  // Notification doesn't include the filtered column — should conservatively match
  const bindings: ResolvedClauseBindings[] = [
    { table: 'message', alias: 'message', filters: { channelId: 'ch-general' } },
  ]

  const notificationRow = { body: 'hello' }  // no channelId
  const matches = matchesFilter(bindings, 'message', notificationRow)
  assert(matches, 'should match when notification lacks the filtered column')
  console.log('  PASS: rowFilterNoColumn')
}

function testRowLevelFilterNoBindings() {
  // View has no filters on the notified table — should match
  const bindings: ResolvedClauseBindings[] = [
    { table: 'channel', alias: 'channel', filters: { id: 'ch-general' } },
  ]

  const notificationRow = { channelId: 'ch-other' }
  const matches = matchesFilter(bindings, 'message', notificationRow)
  assert(matches, 'should match when table has no bindings')
  console.log('  PASS: rowFilterNoBindings')
}

// Simulate the row-level filter logic from PgListener
function matchesFilter(
  bindings: ResolvedClauseBindings[],
  table: string,
  row: Record<string, any>
): boolean {
  for (const binding of bindings) {
    if (binding.table.toLowerCase() !== table.toLowerCase()) continue
    for (const [column, boundValue] of Object.entries(binding.filters)) {
      if (column in row && String(row[column]) !== String(boundValue)) {
        return false
      }
    }
  }
  return true
}

// ── Helpers ─────────────────────────────────────────────────────

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`FAIL: ${message}`)
  }
}

// ── Run ─────────────────────────────────────────────────────────

async function main() {
  console.log('=== Diff Tests ===')
  testDiffAdded()
  testDiffRemoved()
  testDiffChanged()
  testDiffEmpty()
  testDiffIdentical()
  testDiffDates()
  testDiffMixed()

  console.log('\n=== Cache Tests ===')
  testCacheSetGet()
  testCacheGetByTable()
  testCacheDelete()
  testCacheOverwrite()

  console.log('\n=== Row-Level Filter Tests ===')
  testRowLevelFilterMatch()
  testRowLevelFilterMismatch()
  testRowLevelFilterNoColumn()
  testRowLevelFilterNoBindings()

  console.log('\nAll tests passed!')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
