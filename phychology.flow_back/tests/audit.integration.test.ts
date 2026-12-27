import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { after, before, mock, test } from 'node:test'
import express from 'express'
import { Pool, type QueryResult } from 'pg'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'
import { adminCommands } from '../src/modules/admin/admin.service.js'
import { createAuditMiddleware } from '../src/modules/audit/audit.middleware.js'
import { auditPool, auditService, buildAuditEvent, createAuditService } from '../src/modules/audit/audit.service.js'
import { deleteExpiredAuditLogs } from '../src/modules/audit/audit.repository.js'
import { auditCleanupConfig } from '../scripts/audit-cleanup-config.js'

const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173'
const email = randomUUID() + '@example.test'
const password = 'private-control-' + randomUUID()
const requestIds = new Set<string>()
let server: Server
let base = ''
let adminId = ''
let userId = ''
let adminCookie = ''
type AuditRow = {
  action: string; actor_type: string; actor_id: string | null; resource_type: string | null
  resource_id: string | null; outcome: string; http_status: number; error_code: string | null
}

async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(base + path, init)
  const id = response.headers.get('x-request-id')
  if (id) requestIds.add(id)
  return response
}

function post(body: unknown, cookie?: string) {
  return { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) }
}

async function eventFor(response: Response): Promise<AuditRow> {
  const id = response.headers.get('x-request-id')
  assert.ok(id)
  const deadline = Date.now() + 3000
  while (Date.now() < deadline) {
    const result: QueryResult<AuditRow> = await pool.query<AuditRow>('SELECT * FROM audit_logs WHERE request_id=$1', [id])
    assert.ok(result.rows.length <= 1, 'Duplicate audit events for one HTTP request')
    if (result.rows.length === 1) {
      await auditService.flush()
      assert.equal((await pool.query('SELECT 1 FROM audit_logs WHERE request_id=$1', [id])).rowCount, 1)
      return result.rows[0]
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.fail('Audit event did not arrive')
}

before(async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  assert.deepEqual((await pool.query('SELECT current_database() AS db,current_user AS role')).rows[0],
    { db: 'phychology_flow_test', role: 'flow_test_app' })
  assert.equal((await pool.query('SELECT 1 FROM admin_accounts LIMIT 1')).rowCount, 0)
  adminId = (await adminCommands(pool).createAdmin({ email, password, displayName: 'Audit fixture' })).id
  server = createServer(app)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  base = `http://127.0.0.1:${address.port}`
})

after(async () => {
  try {
    if (server?.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await auditService.flush()
    if (requestIds.size || adminId) await pool.query(
      "DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[]) OR (actor_type='SYSTEM' AND resource_type='ADMIN' AND resource_id=$2)",
      [[...requestIds], adminId || null],
    )
    if (adminId) {
      await pool.query('DELETE FROM admin_sessions WHERE admin_id=$1', [adminId])
      await pool.query('DELETE FROM admin_accounts WHERE id=$1', [adminId])
    }
    if (userId) {
      await pool.query('DELETE FROM auth_sessions WHERE user_id=$1', [userId])
      await pool.query('DELETE FROM users WHERE id=$1', [userId])
    }
  } finally {
    await Promise.all([auditPool.end(), pool.end()])
  }
})

test('event builder whitelists fields and distinguishes authentication, access and server errors', () => {
  const requestId = randomUUID()
  const context = { action: 'ADMIN_LOGIN' as const, password, cookie: password, email, body: { password }, search: password }
  const event = buildAuditEvent(context, 200, requestId)
  assert.deepEqual(Object.keys(event).sort(), ['action', 'actorId', 'actorType', 'errorCode', 'httpStatus',
    'outcome', 'requestId', 'resourceId', 'resourceType'].sort())
  assert.ok(!JSON.stringify(event).includes(password))
  assert.ok(!JSON.stringify(event).includes(email))
  for (const [code, status, action, outcome] of [
    ['INVALID_CREDENTIALS', 401, 'ADMIN_LOGIN', 'FAILURE'],
    ['UNAUTHENTICATED', 401, 'ACCESS_DENIED', 'DENIED'],
    ['ORIGIN_FORBIDDEN', 403, 'ACCESS_DENIED', 'DENIED'],
    ['RATE_LIMITED', 429, 'RATE_LIMITED', 'DENIED'],
    ['INTERNAL_ERROR', 500, 'API_ERROR', 'FAILURE'],
  ] as const) {
    const row = buildAuditEvent({ action: 'ADMIN_LOGIN', errorCode: code }, status, requestId)
    assert.equal(row.action, action)
    assert.equal(row.outcome, outcome)
    assert.equal(row.actorType, 'GUEST')
    assert.equal(row.actorId, null)
  }
})

test('blocked background audit writes do not exhaust the application connection pool', async () => {
  await auditService.flush()
  const blocker = await pool.connect()
  let tasks: Promise<unknown>[] = []
  let health: Promise<Response> | undefined
  let result: Response | undefined
  try {
    await blocker.query('BEGIN')
    await blocker.query('LOCK TABLE audit_logs IN ACCESS EXCLUSIVE MODE')
    tasks = Array.from({ length: 30 }, () => {
      const id = randomUUID()
      requestIds.add(id)
      return auditService.record(buildAuditEvent({ action: 'ADMIN_LOGIN' }, 401, id))
    })
    // Attach handlers immediately; the deliberately blocked writes may time out.
    const settled = Promise.allSettled(tasks)
    await blocker.query('SELECT pg_sleep(0.3)')
    health = request('/api/v1/health')
    result = await Promise.race([
      health,
      new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), 500)),
    ])
    void settled
  } finally {
    await blocker.query('ROLLBACK')
    blocker.release()
    await Promise.allSettled(tasks)
    await health
    await auditService.flush()
  }
  assert.ok(result, 'Background audit blocked the unrelated health request')
  assert.equal(result.status, 200)
})

test('real HTTP events record authenticated actors once without secrets, queries or submitted identity', async () => {
  const input = post({ email, password })
  const response = await request('/API/v1/ADMIN/AUTH/LOGIN/?search=' + password, {
    ...input, headers: { ...input.headers, 'X-Request-Id': 'submitted-control-id', 'X-Private': password },
  })
  assert.equal(response.status, 200)
  adminCookie = response.headers.get('set-cookie')?.match(/pf_admin_session=[a-f\d]{64}/i)?.[0] ?? ''
  assert.ok(adminCookie)
  const event = await eventFor(response)
  assert.equal(event.action, 'ADMIN_LOGIN')
  assert.equal(event.actor_type, 'ADMIN')
  assert.equal(event.actor_id, adminId)
  assert.equal(event.outcome, 'SUCCESS')
  assert.equal(event.http_status, 200)
  assert.notEqual(response.headers.get('x-request-id'), 'submitted-control-id')
  const stored = JSON.stringify(event)
  assert.ok(!stored.includes(password) && !stored.includes(email) && !stored.includes(adminCookie.split('=')[1]))
  const failed = await request('/api/v1/admin/auth/login', post({ email, password: randomUUID() }))
  const failedEvent = await eventFor(failed)
  assert.equal(failedEvent.action, 'ADMIN_LOGIN')
  assert.equal(failedEvent.actor_type, 'GUEST')
  assert.equal(failedEvent.actor_id, null)
  assert.equal(failedEvent.resource_id, null)
  assert.equal(failedEvent.error_code, 'INVALID_CREDENTIALS')
  const check = await request('/api/v1/admin/auth/me', { headers: { Cookie: adminCookie } })
  assert.equal((await eventFor(check)).action, 'ADMIN_SESSION_CHECK')
})

test('background audit queue is bounded and drains after dependency failures', async () => {
  const storage = new Pool({ connectionString: process.env.DATABASE_URL })
  const service = createAuditService(storage)
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  const replacement = mock.method(storage, 'query', async () => { await gate; throw new Error('synthetic failure') })
  const event = buildAuditEvent({ action: 'ADMIN_LOGIN' }, 401, randomUUID())
  const tasks = Array.from({ length: 100 }, () => service.record(event))
  const completed = Promise.allSettled(tasks)
  try {
    await assert.rejects(service.record(event), /capacity/)
  } finally {
    release()
    await completed
    replacement.mock.restore()
    await service.flush()
    await storage.end()
  }
})

test('origin denial, access denial, validation and 500 have one correctly classified event', async () => {
  const denied = await request('/api/v1/admin/auth/logout', { method: 'POST' })
  assert.equal(denied.status, 403)
  assert.equal((await eventFor(denied)).action, 'ACCESS_DENIED')
  const anonymous = await request('/api/v1/admin/auth/me')
  const event = await eventFor(anonymous)
  assert.equal(event.action, 'ACCESS_DENIED')
  assert.equal(event.outcome, 'DENIED')
  const invalid = await request('/api/v1/admin/auth/login', post({ email, password, role: 'ADMIN' }))
  assert.equal((await eventFor(invalid)).error_code, 'VALIDATION_ERROR')
  await auditService.flush()
  const replacement = mock.method(pool, 'connect', async () => { throw new Error('private SQL details') })
  let failed: Response
  try {
    failed = await request('/api/v1/admin/auth/me', { headers: { Cookie: adminCookie } })
    assert.equal(failed.status, 500)
  } finally {
    replacement.mock.restore()
  }
  // A failure confined to the application pool must not prevent the independent audit INSERT.
  await auditService.flush()
  assert.deepEqual(await failed!.json(), { error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } })
  assert.equal((await eventFor(failed!)).action, 'API_ERROR')
})

test('registration is a guest action on the new user; login and logout identify the psychologist', async () => {
  const address = randomUUID() + '@example.test'
  const registered = await request('/api/v1/auth/register', post({ email: address, password, displayName: 'Audit psychologist' }))
  userId = (await registered.json() as { user: { id: string } }).user.id
  const registration = await eventFor(registered)
  assert.equal(registration.actor_type, 'GUEST')
  assert.equal(registration.resource_type, 'USER')
  assert.equal(registration.resource_id, userId)
  const login = await request('/api/v1/auth/login', post({ email: address, password }))
  const cookie = login.headers.get('set-cookie')?.match(/pf_session=[a-f\d]{64}/i)?.[0] ?? ''
  assert.equal((await eventFor(login)).actor_id, userId)
  const logout = await request('/api/v1/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: cookie } })
  const event = await eventFor(logout)
  assert.equal(event.actor_type, 'PSYCHOLOGIST')
  assert.equal(event.actor_id, userId)
  assert.equal(event.action, 'PSYCHOLOGIST_LOGOUT')
})

test('a server-side insert failure is recorded as API_ERROR when audit storage is available', async () => {
  const suffix = randomUUID().replaceAll('-', '')
  const fn = `audit_http_failure_${suffix}`
  const trigger = `audit_http_trigger_${suffix}`
  try {
    await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$`)
    await pool.query(`CREATE TRIGGER ${trigger} BEFORE INSERT ON admin_sessions FOR EACH ROW EXECUTE FUNCTION ${fn}()`)
    const response = await request('/api/v1/admin/auth/login', post({ email, password }))
    assert.equal(response.status, 500)
    const event = await eventFor(response)
    assert.equal(event.action, 'API_ERROR')
    assert.equal(event.outcome, 'FAILURE')
    assert.equal(event.error_code, 'INTERNAL_ERROR')
    assert.equal(event.http_status, 500)
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS ${trigger} ON admin_sessions`)
    await pool.query(`DROP FUNCTION IF EXISTS ${fn}()`)
  }
})

test('admin logout identifies the actor before revocation; repeated logout is anonymous', async () => {
  const logout = await request('/api/v1/admin/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: adminCookie } })
  const event = await eventFor(logout)
  assert.equal(event.actor_id, adminId)
  assert.equal(event.actor_type, 'ADMIN')
  assert.equal(event.action, 'ADMIN_LOGOUT')
  const repeated = await request('/api/v1/admin/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: adminCookie } })
  assert.equal((await eventFor(repeated)).actor_type, 'GUEST')
})

test('a real audit INSERT failure preserves the HTTP response and logs one safe diagnostic', async () => {
  await auditService.flush()
  const suffix = randomUUID().replaceAll('-', '')
  const fn = `audit_store_fail_${suffix}`
  const trigger = `audit_store_trigger_${suffix}`
  const calls: unknown[][] = []
  const diagnostic = mock.method(console, 'error', (...args: unknown[]) => { calls.push(args) })
  try {
    await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private storage failure'; END; $$`)
    await pool.query(`CREATE TRIGGER ${trigger} BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION ${fn}()`)
    const response = await request('/api/v1/admin/auth/logout', { method: 'POST', headers: { Origin: origin } })
    assert.equal(response.status, 204)
    assert.equal(await response.text(), '')
    assert.match(response.headers.get('set-cookie') ?? '', /^pf_admin_session=;/)
    await auditService.flush()
    const id = response.headers.get('x-request-id')
    assert.deepEqual(calls, [['audit_write_failed', id]])
    assert.equal((await pool.query('SELECT 1 FROM audit_logs WHERE request_id=$1', [id])).rowCount, 0)
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS ${trigger} ON audit_logs`)
    await pool.query(`DROP FUNCTION IF EXISTS ${fn}()`)
    diagnostic.mock.restore()
  }
})

test('background audit failure changes no response and emits one safe diagnostic', async () => {
  const mini = express()
  const id = randomUUID()
  const calls: unknown[][] = []
  const diagnostic = mock.method(console, 'error', (...args: unknown[]) => { calls.push(args) })
  mini.use((_req, res, next) => { res.locals.requestId = id; next() })
  mini.use(createAuditMiddleware(async () => { throw new Error(password) }))
  mini.post('/api/v1/admin/auth/logout', (_req, res) => { res.status(204).end() })
  const local = createServer(mini)
  try {
    await new Promise<void>(resolve => local.listen(0, '127.0.0.1', resolve))
    const address = local.address()
    assert.ok(address && typeof address !== 'string')
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/auth/logout`, { method: 'POST' })
    assert.equal(response.status, 204)
    assert.equal(await response.text(), '')
    assert.deepEqual(calls, [['audit_write_failed', id]])
  } finally {
    await new Promise<void>(resolve => local.close(() => resolve()))
    diagnostic.mock.restore()
  }
})

test('retention deletes only rows older than 90 days and keeps the exact boundary', async () => {
  const client = await pool.connect()
  const ids = [randomUUID(), randomUUID(), randomUUID()]
  try {
    await client.query('BEGIN')
    for (const [index, days] of [91, 90, 89].entries()) {
      await client.query(`INSERT INTO audit_logs(id,actor_type,action,outcome,request_id,created_at)
        VALUES ($1,'SYSTEM','ADMIN_CREATED','SUCCESS',$2,now()-($3 * interval '1 day'))`, [ids[index], randomUUID(), days])
    }
    await deleteExpiredAuditLogs(client)
    const rows = await client.query('SELECT id FROM audit_logs WHERE id=ANY($1::uuid[])', [ids])
    assert.deepEqual(rows.rows.map(row => row.id).sort(), ids.slice(1).sort())
  } finally {
    // No deletion from this retention test is committed, including any pre-existing test data.
    await client.query('ROLLBACK')
    client.release()
  }
})

test('cleanup command refuses production and does not print configuration', () => {
  const marker = 'private-configuration-must-not-be-printed'
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/cleanup-audit-logs.ts'], {
    env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: marker }, encoding: 'utf8', timeout: 10_000,
  })
  assert.equal(result.status, 1)
  assert.ok(!result.stderr.includes(marker))
  assert.ok(!result.stderr.includes('at '))
  assert.equal(result.stdout, '')
})

test('cleanup accepts only the matching local learning database without URL overrides', () => {
  assert.equal(auditCleanupConfig('test', 'postgresql://flow_test_app:synthetic@localhost:5432/phychology_flow_test').database,
    'phychology_flow_test')
  assert.equal(auditCleanupConfig('development', 'postgresql://flow_app:synthetic@[::1]/phychology_flow_dev').username, 'flow_app')
  assert.equal(new URL(auditCleanupConfig('test',
    'postgresql://flow_test_app:synthetic@localhost/phychology_flow_test').connectionString).port, '5432')
  for (const url of [
    'postgresql://flow_test_app:synthetic@192.0.2.1:5432/phychology_flow_test',
    'postgresql://flow_test_app:synthetic@localhost:5432/phychology_flow_dev',
    'postgresql://postgres:synthetic@localhost:5432/phychology_flow_test',
    'postgresql://flow_test_app:synthetic@localhost:5433/phychology_flow_test',
    'postgresql://flow_test_app:synthetic@localhost:5432/phychology_flow_test?host=192.0.2.1',
    'postgresql://flow_test_app:synthetic@localhost:5432/phychology_flow_test?dbname=other',
  ]) assert.throws(() => auditCleanupConfig('test', url))
  assert.throws(() => auditCleanupConfig('production', 'postgresql://flow_test_app:synthetic@localhost/phychology_flow_test'))
})

test('idle audit connection errors emit only a safe diagnostic', () => {
  const calls: unknown[][] = []
  const diagnostic = mock.method(console, 'error', (...args: unknown[]) => { calls.push(args) })
  try {
    assert.doesNotThrow(() => auditPool.emit('error', new Error(password)))
    assert.deepEqual(calls, [['audit_connection_failed']])
  } finally {
    diagnostic.mock.restore()
  }
})

test('rate limiting emits one denied event instead of a login failure', async () => {
  let limited: Response | undefined
  for (let i = 0; i < 21; i++) {
    const response = await request('/api/v1/admin/auth/login', post({ email, password: randomUUID() }))
    if (response.status === 429) { limited = response; break }
    await eventFor(response)
  }
  assert.ok(limited)
  const event = await eventFor(limited)
  assert.equal(event.action, 'RATE_LIMITED')
  assert.equal(event.outcome, 'DENIED')
  assert.equal(event.actor_id, null)
  assert.equal(event.error_code, 'RATE_LIMITED')
})
