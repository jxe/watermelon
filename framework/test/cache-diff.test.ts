// Tests for row-level filtering logic used by PgListener.

import type { ResolvedClauseBindings } from '../plugin/live'

// ── Row-level filter tests ──────────────────────────────────────

function testRowLevelFilterMatch() {
  // Simulate: subscription for /channel/ch-general has channelId bound to 'ch-general'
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
  // Subscription has no filters on the notified table — should match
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
  console.log('=== Row-Level Filter Tests ===')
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
