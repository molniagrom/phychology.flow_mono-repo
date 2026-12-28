import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boundary, parseAudit } from '../src/entities/audit-event/index.ts'

test('strict URL filters and local inclusive calendar dates', () => {
  for (const query of ['page=0','page=1&page=2','actorId=x','limit=101','from=2025-02-29','from=2026-09-02&to=2026-09-01','action=FAKE','extra=x']) {
    assert.equal(parseAudit(new URLSearchParams(query)), null)
  }
  assert.equal(parseAudit(new URLSearchParams())?.page, 1)
  const period = parseAudit(new URLSearchParams('from=2026-03-29&to=2026-03-29&lang=en'))
  assert.equal(period?.from, new Date(2026,2,29).toISOString())
  assert.equal(period?.to, new Date(2026,2,30).toISOString())
  assert.equal(boundary('2024-02-29',true), new Date(2024,2,1).toISOString())
})
