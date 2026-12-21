import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, test } from 'node:test'
import * as argon2 from 'argon2'
import { ZodError } from 'zod'
import { pool } from '../src/db/pool.js'
import { adminCommands } from '../src/modules/admin/admin.service.js'
import { hashSessionToken, newSessionToken } from '../src/modules/auth/session.js'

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
