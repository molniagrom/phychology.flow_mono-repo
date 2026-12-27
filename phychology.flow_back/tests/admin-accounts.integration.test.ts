import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { z } from 'zod'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'
import { adminCommands } from '../src/modules/admin/admin.service.js'
import { auditPool, auditService } from '../src/modules/audit/audit.service.js'

// FRONT-03 wire contract, strict to catch unexpected private fields.
const admin = z.strictObject({
  id: z.uuid(), displayName: z.string().min(1), email: z.email(), role: z.literal('ADMIN'),
})
const identity = z.strictObject({ admin })
const page = <T extends z.ZodType>(item: T) => z.strictObject({
  items: z.array(item), page: z.int().positive(), limit: z.int().min(1).max(100), total: z.int().nonnegative(),
})
const accounts = page(admin.extend({ role: z.literal('PSYCHOLOGIST'), createdAt: z.iso.datetime() }))
const events = page(z.strictObject({
  id: z.uuid(), actorType: z.string(), actorId: z.uuid().nullable(), action: z.string().min(1),
  outcome: z.enum(['SUCCESS', 'FAILURE', 'DENIED']), resourceType: z.string().nullable(),
  resourceId: z.uuid().nullable(), errorCode: z.string().nullable(), httpStatus: z.int().nullable(),
  requestId: z.uuid(), createdAt: z.iso.datetime(),
}))

test('FRONT-03 examples and live account views distinguish two administrators', async () => {
  const server = createServer(app)
  const ids: string[] = []
  let psychologistId = ''
  const requests: string[] = []
  const origin = process.env.APP_ORIGIN
  try {
    assert.equal(process.env.NODE_ENV, 'test')
    assert.ok(origin)
    const url = new URL(process.env.DATABASE_URL ?? '')
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && !url.search)
    assert.equal(url.username, 'flow_test_app')
    assert.equal(url.pathname, '/phychology_flow_test')
    assert.deepEqual((await pool.query('SELECT current_database() AS db, current_user AS role')).rows[0],
      { db: 'phychology_flow_test', role: 'flow_test_app' })
    assert.equal((await pool.query('SELECT 1 FROM admin_accounts LIMIT 1')).rowCount, 0)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const base = 'http://127.0.0.1:' + address.port
    const doc = await (await fetch(base + '/api/docs/openapi.json')).json()
    const root = '/api/v1/admin/'
    const sample = identity.parse(doc.components.responses.AdminSuccess.content['application/json'].example)
    assert.equal(identity.safeParse({ admin: { ...sample.admin, role: 'PSYCHOLOGIST' } }).success, false)
    accounts.parse(doc.paths[root + 'accounts'].get.responses[200].content['application/json'].example)
    events.parse(doc.paths[root + 'audit-logs'].get.responses[200].content['application/json'].example)

    async function call(path: string, init: RequestInit) {
      const response = await fetch(base + root + path, init)
      const requestId = z.uuid().parse(response.headers.get('x-request-id'))
      requests.push(requestId)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      return { response, requestId }
    }
    const psychologistEmail = randomUUID() + '@example.test'
    const registration = await fetch(base + '/api/v1/auth/register', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Example', email: psychologistEmail, password: randomUUID() }),
    })
    assert.equal(registration.status, 201)
    psychologistId = z.uuid().parse((await registration.json()).user.id)
    requests.push(z.uuid().parse(registration.headers.get('x-request-id')))
    const views: string[] = []
    let cookie = ''
    for (const displayName of ['First', 'Second']) {
      const email = randomUUID() + '@example.test'
      const password = randomUUID()
      const created = await adminCommands(pool).createAdmin({ email, password, displayName })
      ids.push(created.id)
      const login = await call('auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }) })
      assert.equal(login.response.status, 200)
      assert.deepEqual(identity.parse(await login.response.json()).admin, created)
      cookie = login.response.headers.get('set-cookie')?.split(';')[0] ?? ''
      const headers = { Cookie: cookie }
      const me = await call('auth/me', { headers })
      assert.deepEqual(identity.parse(await me.response.json()).admin, created)
      const list = await call('accounts?search=' + encodeURIComponent(psychologistEmail), { headers })
      const result = accounts.parse(await list.response.json())
      assert.equal(result.total, 1)
      assert.equal(result.items[0].id, psychologistId)
      assert.equal(result.items[0].email, psychologistEmail)
      views.push(list.requestId)
    }
    assert.notEqual(ids[0], ids[1])
    await auditService.flush()
    for (const [index, id] of ids.entries()) {
      const log = await call('audit-logs?requestId=' + views[index], { headers: { Cookie: cookie } })
      const result = events.parse(await log.response.json())
      assert.equal(result.total, 1)
      assert.equal(result.items[0].actorId, id)
      assert.equal(result.items[0].actorType, 'ADMIN')
      assert.equal(result.items[0].action, 'ADMIN_ACCOUNTS_VIEW')
    }
  } finally {
    try {
      if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()))
      await auditService.flush()
      if (ids.length || requests.length) {
        await pool.query(`DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])
          OR (actor_type='SYSTEM' AND resource_type='ADMIN' AND resource_id=ANY($2::uuid[]))`, [requests, ids])
        await pool.query('DELETE FROM admin_sessions WHERE admin_id=ANY($1::uuid[])', [ids])
        await pool.query('DELETE FROM admin_accounts WHERE id=ANY($1::uuid[])', [ids])
      }
      if (psychologistId) await pool.query('DELETE FROM users WHERE id=$1', [psychologistId])
    } finally {
      await Promise.all([auditPool.end(), pool.end()])
    }
  }
})
