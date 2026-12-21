import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { setTimeout, clearTimeout } from 'node:timers'
import { Pool } from 'pg'
import { after, test } from 'node:test'
import * as argon2 from 'argon2'
import { ZodError } from 'zod'
import { pool } from '../src/db/pool.js'
import { adminCommands } from '../src/modules/admin/admin.service.js'
import { hashSessionToken, newSessionToken } from '../src/modules/auth/session.js'
import { adminSessions, inTransaction, replaceAdminPassword } from '../src/modules/admin/admin.repository.js'
import { createRequireAdmin, requireAdmin, requireAdminReadOnly } from '../src/modules/admin/admin.middleware.js'
import { adminCookie, adminCookieOptions, adminMaxAge } from '../src/modules/admin/admin.session.js'
import { AuthError } from '../src/modules/auth/auth.errors.js'
import { findUserBySession } from '../src/modules/auth/auth.repository.js'
import type { Request, Response, RequestHandler } from 'express'

after(async () => { await pool.end() })

test('admin input validation runs before database writes', async () => {
  const commands = adminCommands(pool)
  const fields = { email: 'demo@example.test', displayName: 'Test', password: randomUUID() }
  await assert.rejects(commands.createAdmin({ ...fields, role: 'ADMIN' }), ZodError)
  await assert.rejects(commands.createAdmin({ ...fields, displayName: '  ' }), ZodError)
  await assert.rejects(commands.resetAdminPassword({ email: fields.email, password: 'short' }), ZodError)
  await assert.rejects(commands.createAdmin({ ...fields, displayName: 'Demo\u0000' }), ZodError)
  await assert.rejects(commands.resetAdminPassword({ email: fields.email, password: 'long-password-123\u0000' }), ZodError)
})

test('admin cookie and middleware reject missing or malformed credentials before lookup', async () => {
  assert.equal(adminCookie, 'pf_admin_session')
  assert.deepEqual(adminCookieOptions, {
    httpOnly: true, secure: false, sameSite: 'strict', path: '/api/v1/admin',
  })
  assert.equal(adminMaxAge, 8 * 60 * 60 * 1000)
  let calls = 0
  const guard = createRequireAdmin(async () => { calls++; return null })
  for (const cookies of [undefined, {}, { pf_session: newSessionToken() },
    { pf_admin_session: ['invalid'] }, { pf_admin_session: 'x'.repeat(64) }]) {
    await assert.rejects(invokeGuard(guard, cookies), isUnauthenticated)
  }
  assert.equal(calls, 0)
  await assert.rejects(invokeGuard(guard, { pf_admin_session: newSessionToken() }), isUnauthenticated)
  assert.equal(calls, 1)
  const failure = new Error('synthetic database failure')
  await assert.rejects(invokeGuard(createRequireAdmin(async () => { throw failure }),
    { pf_admin_session: newSessionToken() }), error => error === failure)
})

test('production admin cookie requires HTTPS and clearing keeps the same scope', () => {
  const child = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `import { adminCookieOptions } from './src/modules/admin/admin.session.ts';
     console.log(JSON.stringify(adminCookieOptions))`], {
    env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8', timeout: 10_000,
  })
  assert.equal(child.status, 0)
  assert.deepEqual(JSON.parse(child.stdout), {
    httpOnly: true, secure: true, sameSite: 'strict', path: '/api/v1/admin',
  })
  assert.equal('maxAge' in adminCookieOptions, false)
  assert.equal('expires' in adminCookieOptions, false)
  assert.equal(pool.options.connectionTimeoutMillis, 10_000)
})

test('admin middleware drops stale identity and exposes only the public DTO', async () => {
  const admin = { id: randomUUID(), email: 'synthetic@example.test', displayName: 'Test',
    role: 'ADMIN' as const, passwordHash: 'synthetic-private-field', tokenHash: 'synthetic-private-field' }
  const token = newSessionToken()
  const guard = createRequireAdmin(async hash => {
    assert.equal(hash, hashSessionToken(token))
    return admin
  })
  assert.deepEqual(await invokeGuard(guard, { pf_admin_session: token, pf_session: newSessionToken() }), {
    id: admin.id, email: admin.email, displayName: admin.displayName, role: 'ADMIN',
  })
  const res = { locals: {} } as Response
  res.locals.admin = admin
  const req: Partial<Request> = { cookies: { pf_admin_session: token } }
  let nextCalled = false
  await assert.rejects(Promise.resolve(createRequireAdmin(async () => null)(
    req as Request, res, () => { nextCalled = true },
  )), isUnauthenticated)
  assert.equal(nextCalled, false)
  assert.equal(res.locals.admin, undefined)
})

function isUnauthenticated(error: unknown) {
  return error instanceof AuthError && error.status === 401 && error.code === 'UNAUTHENTICATED'
}

test('pool acquisition is bounded and a timed-out waiter does not consume a released connection', async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  const isolated = new Pool({ connectionString: process.env.DATABASE_URL,
    max: 1, connectionTimeoutMillis: pool.options.connectionTimeoutMillis })
  const held = await isolated.connect()
  try {
    await assert.rejects(isolated.connect(), /timeout exceeded when trying to connect/)
    assert.equal(isolated.waitingCount, 0)
  } finally {
    held.release()
    try {
      assert.equal((await isolated.query('SELECT 1 AS usable')).rows[0].usable, 1)
    } finally {
      await isolated.end()
    }
  }
})

test('all admin session lookups and revocation stop waiting for a table lock', async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  const database = await pool.query('SELECT current_database() AS db, current_user AS role')
  assert.deepEqual(database.rows[0], { db: 'phychology_flow_test', role: 'flow_test_app' })
  const blocker = await pool.connect()
  const sessions = adminSessions(pool)
  let operations: Promise<unknown>[] = []
  let deadline: ReturnType<typeof setTimeout> | undefined
  let result: PromiseSettledResult<unknown>[] | undefined
  try {
    await blocker.query('BEGIN')
    await blocker.query('LOCK TABLE admin_sessions IN ACCESS EXCLUSIVE MODE')
    const hash = hashSessionToken(newSessionToken())
    operations = [sessions.findAdminBySession(hash), sessions.touchAdminSession(hash), sessions.revokeAdminSession(hash)]
    result = await Promise.race([
      Promise.allSettled(operations),
      new Promise<undefined>(resolve => { deadline = setTimeout(() => resolve(undefined), 6500) }),
    ])
  } finally {
    if (deadline) clearTimeout(deadline)
    await blocker.query('ROLLBACK')
    blocker.release()
    await Promise.allSettled(operations)
  }
  assert.ok(result, 'Session operations exceeded their lock timeout')
  for (const operation of result) {
    assert.equal(operation.status, 'rejected')
    if (operation.status === 'rejected') assert.equal(operation.reason.code, '55P03')
  }
  assert.equal((await pool.query('SELECT 1 AS usable')).rows[0].usable, 1)
})

async function invokeGuard(guard: RequestHandler, cookies: unknown) {
  const req = { cookies } as Request
  const res = { locals: {} } as Response
  let called = false
  await guard(req, res, () => { called = true })
  assert.equal(called, true)
  return res.locals.admin
}

test('admin session lifecycle, rotation, rollback, idle expiry and password-reset locking', async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  const database = await pool.query('SELECT current_database() AS db, current_user AS role')
  assert.deepEqual(database.rows[0], { db: 'phychology_flow_test', role: 'flow_test_app' })
  const id = randomUUID()
  const otherId = randomUUID()
  const psychologistId = randomUUID()
  const email = randomUUID() + '@example.test'
  const originalHash = await argon2.hash(randomUUID())
  const changedHash = await argon2.hash(randomUUID())
  const sessions = adminSessions(pool)
  const token = newSessionToken()
  const hash = hashSessionToken(token)
  const nextHash = () => hashSessionToken(newSessionToken())
  const expected = { id, email, displayName: 'Session test', role: 'ADMIN' }
  const sessionRow = async (value = hash) => (await pool.query(
    'SELECT * FROM admin_sessions WHERE token_hash = $1', [value],
  )).rows[0]
  try {
    await pool.query(
      'INSERT INTO admin_accounts (id, email_normalized, display_name, password_hash) VALUES ($1,$2,$3,$4)',
      [id, email, 'Session test', originalHash],
    )
    await sessions.createAdminSession(id, originalHash, hash)
    await pool.query(
      'INSERT INTO admin_accounts (id, email_normalized, display_name, password_hash) VALUES ($1,$2,$3,$4)',
      [otherId, randomUUID() + '@example.test', 'Other session test', originalHash],
    )
    const otherHash = nextHash()
    await sessions.createAdminSession(otherId, originalHash, otherHash)
    await sessions.createAdminSession(id, originalHash, nextHash(), otherHash)
    assert.equal((await sessions.findAdminBySession(otherHash))?.id, otherId)
    const row = await sessionRow()
    assert.equal(row.expires_at.getTime() - row.created_at.getTime(), adminMaxAge)
    assert.equal(row.token_hash, hash)
    assert.deepEqual(await sessions.findAdminBySession(hash), expected)
    await pool.query("UPDATE admin_sessions SET last_activity_at = clock_timestamp() - interval '5 minutes' WHERE token_hash = $1", [hash])
    const before = await sessionRow()
    assert.deepEqual(await invokeGuard(requireAdminReadOnly, { pf_admin_session: token }), expected)
    assert.equal((await sessionRow()).last_activity_at.getTime(), before.last_activity_at.getTime())
    assert.deepEqual(await invokeGuard(requireAdmin, { pf_admin_session: token }), expected)
    assert.ok((await sessionRow()).last_activity_at > before.last_activity_at)
    assert.equal((await sessionRow()).expires_at.getTime(), row.expires_at.getTime())
    assert.equal(await findUserBySession(hash), null)

    // A real psychologist session is not an administrative credential, even under the admin cookie name.
    await pool.query(`INSERT INTO users (id,email_normalized,display_name,password_hash,role)
      VALUES ($1,$2,'Synthetic psychologist',$3,'PSYCHOLOGIST')`, [psychologistId, randomUUID() + '@example.test', originalHash])
    const psychologistToken = newSessionToken()
    await pool.query(`INSERT INTO auth_sessions (id,user_id,token_hash,expires_at)
      VALUES ($1,$2,$3,clock_timestamp() + interval '1 hour')`, [randomUUID(), psychologistId, hashSessionToken(psychologistToken)])
    await assert.rejects(invokeGuard(requireAdmin, { pf_admin_session: psychologistToken }), isUnauthenticated)
    assert.equal((await findUserBySession(hashSessionToken(psychologistToken)))?.id, psychologistId)

    for (const [field, age] of [['last_activity_at', '15 minutes'], ['expires_at', '0 seconds']] as const) {
      await pool.query(`UPDATE admin_sessions SET created_at = clock_timestamp() - interval '9 hours',
        last_activity_at = clock_timestamp(), expires_at = clock_timestamp() + interval '1 hour' WHERE token_hash = $1`, [hash])
      // Identifiers/intervals below are fixed test constants, never request input.
      await pool.query(`UPDATE admin_sessions SET ${field} = clock_timestamp() - interval '${age}' WHERE token_hash = $1`, [hash])
      const expired = await sessionRow()
      assert.equal(await sessions.findAdminBySession(hash), null)
      assert.equal(await sessions.touchAdminSession(hash), null)
      assert.equal((await sessionRow()).last_activity_at.getTime(), expired.last_activity_at.getTime())
    }
    // Expiry must be checked after waiting even if the locking transaction changes no data.
    await pool.query(`UPDATE admin_sessions SET created_at = clock_timestamp() - interval '1 hour',
      last_activity_at = clock_timestamp(), expires_at = clock_timestamp() + interval '150 milliseconds'
      WHERE token_hash = $1`, [hash])
    const sessionBlocker = await pool.connect()
    try {
      await sessionBlocker.query('BEGIN')
      await sessionBlocker.query('SELECT id FROM admin_sessions WHERE token_hash = $1 FOR UPDATE', [hash])
      const pending = sessions.touchAdminSession(hash)
      await waitForAccountLock('WITH locked AS MATERIALIZED')
      await new Promise(resolve => setTimeout(resolve, 200))
      await sessionBlocker.query('COMMIT')
      assert.equal(await pending, null)
    } finally {
      await sessionBlocker.query('ROLLBACK')
      sessionBlocker.release()
    }
    await pool.query(`UPDATE admin_sessions SET created_at = clock_timestamp(), last_activity_at = clock_timestamp(),
      expires_at = clock_timestamp() + interval '8 hours' WHERE token_hash = $1`, [hash])
    // A touch already waiting for a revocation must observe the committed revoked row.
    const revoker = await pool.connect()
    try {
      await revoker.query('BEGIN')
      await revoker.query('UPDATE admin_sessions SET revoked_at = clock_timestamp() WHERE token_hash = $1', [hash])
      const pending = sessions.touchAdminSession(hash)
      const outcome = Promise.allSettled([pending])
      await waitForAccountLock('WITH locked AS MATERIALIZED')
      await revoker.query('COMMIT')
      assert.deepEqual(await outcome, [{ status: 'fulfilled', value: null }])
      assert.equal(await sessions.findAdminBySession(hash), null)
    } finally {
      await revoker.query('ROLLBACK')
      revoker.release()
    }
    await pool.query('UPDATE admin_sessions SET revoked_at = NULL WHERE token_hash = $1', [hash])
    const rotated = nextHash()
    await sessions.createAdminSession(id, originalHash, rotated, hash)
    assert.equal(await sessions.findAdminBySession(hash), null)
    assert.deepEqual(await sessions.findAdminBySession(rotated), expected)
    // Failed insertion must roll back the preceding revocation.
    await assert.rejects(sessions.createAdminSession(id, originalHash, rotated, rotated))
    assert.deepEqual(await sessions.findAdminBySession(rotated), expected)
    await sessions.revokeAdminSession(rotated)
    const revoked = await sessionRow(rotated)
    await sessions.revokeAdminSession(rotated)
    assert.equal((await sessionRow(rotated)).revoked_at.getTime(), revoked.revoked_at.getTime())
    assert.equal(await sessions.touchAdminSession(rotated), null)
    await sessions.revokeAdminSession(nextHash())
    await assert.rejects(sessions.createAdminSession(randomUUID(), originalHash, nextHash()),
      error => error instanceof AuthError && error.code === 'INVALID_CREDENTIALS')

    // Hold reset's account lock while login attempts to create a session using the old hash.
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await replaceAdminPassword(client, email, changedHash)
      const pending = sessions.createAdminSession(id, originalHash, nextHash())
      const rejected = assert.rejects(pending, error => error instanceof AuthError && error.code === 'INVALID_CREDENTIALS')
      await waitForAccountLock('SELECT password_hash FROM admin_accounts')
      await client.query('COMMIT')
      await rejected
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
    // Queue the real login first and reset second behind a barrier account lock.
    const blocker = await pool.connect()
    const issued = nextHash()
    try {
      await blocker.query('BEGIN')
      await blocker.query('SELECT id FROM admin_accounts WHERE id = $1 FOR UPDATE', [id])
      const login = sessions.createAdminSession(id, changedHash, issued)
      await waitForAccountLock('SELECT password_hash FROM admin_accounts')
      const pending = inTransaction(pool, client => replaceAdminPassword(client, email, originalHash))
      await waitForAccountLock('SELECT id FROM admin_accounts')
      await blocker.query('COMMIT')
      await login
      await pending
      assert.equal(await sessions.findAdminBySession(issued), null)
    } finally {
      await blocker.query('ROLLBACK')
      blocker.release()
    }
  } finally {
    await pool.query('DELETE FROM admin_sessions WHERE admin_id = ANY($1::uuid[])', [[id, otherId]])
    await pool.query('DELETE FROM admin_accounts WHERE id = ANY($1::uuid[])', [[id, otherId]])
    await pool.query('DELETE FROM auth_sessions WHERE user_id = $1', [psychologistId])
    await pool.query('DELETE FROM users WHERE id = $1', [psychologistId])
  }
})

async function waitForAccountLock(queryPrefix: string) {
  const deadline = Date.now() + 3000
  while (Date.now() < deadline) {
    const { rowCount } = await pool.query(
      `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user
       AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE $1`, [queryPrefix + '%'],
    )
    if (rowCount) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.fail('Expected concurrent operation to wait for the account lock')
}

test('admin commands enforce the shared limit, revoke only own sessions and commit with audit', async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  const db = await pool.query('SELECT current_database() AS db, current_user AS role')
  assert.deepEqual(db.rows[0], { db: 'phychology_flow_test', role: 'flow_test_app' })
  assert.equal((await pool.query('SELECT 1 FROM admin_accounts LIMIT 1')).rowCount, 0,
    'Admin tests require an empty test admin table')

  const commands = adminCommands(pool)
  const failing = adminCommands(pool, async () => { throw new Error('audit unavailable') })
  const emails = [1, 2, 3].map(() => randomUUID() + '@example.test')
  const password = ' ' + randomUUID() + ' '
  const input = (email: string) => ({ displayName: '  Demo  ', email, password })
  const ids = 'SELECT id FROM admin_accounts WHERE email_normalized = ANY($1::text[])'
  const sessions = async (id: string) => (await pool.query(
    'SELECT id FROM admin_sessions WHERE admin_id = $1 AND revoked_at IS NULL', [id],
  )).rowCount
  const matches = async (id: string, value: string) => {
    const result = await pool.query('SELECT password_hash FROM admin_accounts WHERE id = $1', [id])
    return argon2.verify(result.rows[0].password_hash, value)
  }

  try {
    await assert.rejects(failing.createAdmin(input(emails[0])), /audit unavailable/)
    assert.equal((await pool.query(ids, [emails])).rowCount, 0)
    const first = await commands.createAdmin(input(' ' + emails[0].toUpperCase() + ' '))
    assert.deepEqual(first, { id: first.id, displayName: 'Demo', role: 'ADMIN', email: emails[0] })
    await assert.rejects(commands.createAdmin(input(emails[0])), /уже существует/)
    const results = await Promise.allSettled(emails.slice(1).map(email => commands.createAdmin(input(email))))
    const winner = results.find(r => r.status === 'fulfilled')
    assert.ok(winner)
    assert.match(results.find(r => r.status === 'rejected')?.reason.message, /два администратора/)
    assert.equal((await pool.query(ids, [emails])).rowCount, 2)

    const second = winner.value
    for (const id of [first.id, first.id, second.id]) {
      await pool.query(
        `INSERT INTO admin_sessions (id, admin_id, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + interval '1 hour')`, [randomUUID(), id, hashSessionToken(newSessionToken())],
      )
    }
    const change = { email: first.email.toUpperCase(), password: randomUUID() }
    await assert.rejects(commands.resetAdminPassword({ ...change, email: 'missing@example.test' }), /не найден/)
    await assert.rejects(failing.resetAdminPassword(change), /audit unavailable/)
    assert.equal(await matches(first.id, password), true)
    assert.equal(await sessions(first.id), 2)
    await commands.resetAdminPassword(change)
    assert.equal(await matches(first.id, password), false)
    assert.equal(await matches(first.id, change.password), true)
    assert.equal(await sessions(first.id), 0)
    assert.equal(await sessions(second.id), 1)
    const events = await pool.query(
      `SELECT action, resource_id, request_id FROM audit_logs WHERE resource_id IN (${ids})
       AND resource_type = 'ADMIN' AND actor_type = 'SYSTEM' AND actor_id IS NULL
       AND outcome = 'SUCCESS' AND http_status IS NULL`, [emails],
    )
    assert.equal(new Set(events.rows.map(row => row.request_id)).size, 3)
    assert.deepEqual(events.rows.map(row => row.action).sort(),
      ['ADMIN_CREATED', 'ADMIN_CREATED', 'ADMIN_PASSWORD_RESET'])
    assert.equal(events.rows.find(row => row.action === 'ADMIN_PASSWORD_RESET').resource_id, first.id)
  } finally {
    await pool.query(`DELETE FROM audit_logs WHERE resource_type = 'ADMIN' AND resource_id IN (${ids})`, [emails])
    await pool.query(`DELETE FROM admin_sessions WHERE admin_id IN (${ids})`, [emails])
    await pool.query('DELETE FROM admin_accounts WHERE email_normalized = ANY($1::text[])', [emails])
  }
})
