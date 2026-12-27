import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { after, before, test } from 'node:test'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'
import { hashSessionToken, newSessionToken } from '../src/modules/auth/session.js'
import { auditPool, auditService } from '../src/modules/audit/audit.service.js'

const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173'
const runId = randomUUID()
const password = 'A-long-test-password-2026'
const createdEmails = new Set<string>()
const requestIds = new Set<string>()
let server: Server
let baseUrl = ''

function email(label: string) {
  return `it-${label}-${runId}@example.test`
}

async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, init)
  const id = response.headers.get('x-request-id')
  if (id) requestIds.add(id)
  return response
}

function jsonPost(body: unknown, requestOrigin = origin) {
  return {
    method: 'POST',
    headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function registerAccount(address: string) {
  const response = await request('/api/v1/auth/register', jsonPost({
    displayName: 'Учебный психолог',
    email: address,
    password,
  }))
  if (response.status === 201) createdEmails.add(address.trim().toLowerCase())
  return response
}

async function createAccount(address: string) {
  const response = await registerAccount(address)
  assert.equal(response.status, 201)
  return (await response.json() as { user: { id: string; email: string; role: string } }).user
}

async function loginAccount(address: string) {
  return request('/api/v1/auth/login', jsonPost({ email: address, password }))
}

before(async () => {
  assert.equal(process.env.NODE_ENV, 'test', 'API integration tests require NODE_ENV=test')
  const connection = new URL(process.env.DATABASE_URL ?? '')
  assert.equal(connection.protocol, 'postgresql:')
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname), 'Integration tests require local PostgreSQL')
  assert.equal(connection.username, 'flow_test_app', 'Integration tests require the isolated test role')
  assert.equal(connection.pathname.slice(1), 'phychology_flow_test', 'Refusing to run integration tests outside phychology_flow_test')
  const database = await pool.query<{ name: string; role: string }>('SELECT current_database() AS name, current_user AS role')
  assert.equal(database.rows[0]?.name, 'phychology_flow_test')
  assert.equal(database.rows[0]?.role, 'flow_test_app')

  server = createServer(app)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  baseUrl = `http://127.0.0.1:${address.port}`
})

after(async () => {
  try {
    if (server?.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await auditService.flush()
    if (requestIds.size) await pool.query('DELETE FROM audit_logs WHERE request_id = ANY($1::uuid[])', [[...requestIds]])
    if (createdEmails.size > 0) {
      await pool.query('DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE email_normalized = ANY($1::text[]))', [[...createdEmails]])
      await pool.query('DELETE FROM users WHERE email_normalized = ANY($1::text[])', [[...createdEmails]])
    }
  } finally {
    await Promise.all([auditPool.end(), pool.end()])
  }
})

test('health checks PostgreSQL', async () => {
  const response = await request('/api/v1/health')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { status: 'ok' })
})

test('Swagger UI serves local assets and the current OpenAPI contract', async () => {
  const page = await request('/api/docs/')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /swagger-ui/)
  assert.equal(page.headers.get('cache-control'), 'no-store')
  const spec = await request('/api/docs/openapi.json')
  assert.equal(spec.status, 200)
  const document = await spec.json() as { openapi: string; paths: Record<string, unknown> }
  assert.equal(document.openapi, '3.1.0')
  assert.ok(document.paths['/api/v1/auth/me'])
  const script = await request('/api/docs/swagger-ui-init.js')
  assert.equal(script.status, 200)
  const source = await script.text()
  assert.match(source, /"withCredentials": true/)
  assert.match(source, /"validatorUrl": null/)
  const asset = await request('/api/docs/swagger-ui-bundle.js')
  assert.equal(asset.status, 200)
})

test('register creates one psychologist and returns no credential or session', async () => {
  const address = email('register')
  const response = await registerAccount(address)
  assert.equal(response.status, 201)
  assert.equal(response.headers.get('set-cookie'), null)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = await response.json() as { user: Record<string, unknown> }
  assert.deepEqual(Object.keys(body.user).sort(), ['displayName', 'email', 'id', 'role'])
  assert.equal(body.user.role, 'PSYCHOLOGIST')
  const { rows } = await pool.query('SELECT id, password_hash FROM users WHERE email_normalized = $1', [address])
  assert.equal(rows.length, 1)
  assert.match(rows[0].password_hash, /^\$argon2id\$/)
  const sessions = await pool.query('SELECT id FROM auth_sessions WHERE user_id = $1', [body.user.id])
  assert.equal(sessions.rowCount, 0)
})

test('validation rejects malformed fields and client-supplied role', async () => {
  for (const body of [
    { displayName: 'A', email: 'not-an-email', password },
    { displayName: 'A', email: email('short'), password: 'too-short' },
    { displayName: 'A', email: email('role'), password, role: 'ADMIN' },
  ]) {
    const response = await request('/api/v1/auth/register', jsonPost(body))
    assert.equal(response.status, 422)
    assert.equal((await response.json() as { error: { code: string } }).error.code, 'VALIDATION_ERROR')
  }
})

test('email normalization and database uniqueness reject duplicates', async () => {
  const address = email('duplicate')
  assert.equal((await registerAccount(address.toUpperCase())).status, 201)
  const duplicate = await registerAccount(`  ${address.toUpperCase()}  `)
  assert.equal(duplicate.status, 409)
  const result = await pool.query('SELECT id FROM users WHERE email_normalized = $1', [address])
  assert.equal(result.rowCount, 1)
})

test('concurrent registration of the same normalized email has one winner', async () => {
  const address = email('race')
  const responses = await Promise.all([registerAccount(address), registerAccount(` ${address.toUpperCase()} `)])
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409])
  const result = await pool.query('SELECT id FROM users WHERE email_normalized = $1', [address])
  assert.equal(result.rowCount, 1)
})

test('unknown email and wrong password return identical credentials errors', async () => {
  const address = email('wrong-password')
  await createAccount(address)
  const known = await request('/api/v1/auth/login', jsonPost({ email: address, password: 'incorrect-password-value' }))
  const unknown = await request('/api/v1/auth/login', jsonPost({ email: email('unknown'), password: 'incorrect-password-value' }))
  assert.equal(known.status, 401)
  assert.equal(unknown.status, 401)
  assert.deepEqual(await known.json(), await unknown.json())
  assert.equal(known.headers.get('set-cookie'), null)
  assert.equal(unknown.headers.get('set-cookie'), null)
})

test('login, /me, logout and repeated logout use a revocable server session', async () => {
  const address = email('cycle')
  const user = await createAccount(address)
  const login = await loginAccount(address)
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie')?.match(/pf_session=([a-f\d]{64})/i)?.[0]
  assert.ok(cookie)
  const rawToken = cookie.slice('pf_session='.length)
  const storedToken = await pool.query<{ token_hash: string }>(
    'SELECT token_hash FROM auth_sessions WHERE user_id = $1', [user.id],
  )
  assert.equal(storedToken.rows.length, 1)
  assert.equal(storedToken.rows[0].token_hash, hashSessionToken(rawToken))
  assert.notEqual(storedToken.rows[0].token_hash, rawToken)
  const body = await login.json() as { user: Record<string, unknown> }
  assert.equal(body.user.id, user.id)
  assert.equal('passwordHash' in body.user, false)

  const me = await request('/api/v1/auth/me', { headers: { Cookie: cookie } })
  assert.equal(me.status, 200)
  assert.deepEqual((await me.json() as { user: unknown }).user, body.user)

  const replacedLogin = await request('/api/v1/auth/login', {
    ...jsonPost({ email: address, password }),
    headers: { ...jsonPost({ email: address, password }).headers, Cookie: cookie },
  })
  assert.equal(replacedLogin.status, 200)
  const replacementCookie = replacedLogin.headers.get('set-cookie')?.match(/pf_session=([a-f\d]{64})/i)?.[0]
  assert.ok(replacementCookie)
  assert.notEqual(replacementCookie, cookie)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: cookie } })).status, 401)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: replacementCookie } })).status, 200)
  const activeSessions = await pool.query(
    'SELECT id FROM auth_sessions WHERE user_id = $1 AND revoked_at IS NULL', [user.id],
  )
  assert.equal(activeSessions.rowCount, 1)

  const logout = await request('/api/v1/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: replacementCookie } })
  assert.equal(logout.status, 204)
  assert.equal(await logout.text(), '')
  assert.match(logout.headers.get('set-cookie') ?? '', /pf_session=;/)
  const oldCookie = await request('/api/v1/auth/me', { headers: { Cookie: replacementCookie } })
  assert.equal(oldCookie.status, 401)

  const repeatedLogout = await request('/api/v1/auth/logout', { method: 'POST', headers: { Origin: origin } })
  assert.equal(repeatedLogout.status, 204)
})

test('/me denies absent, malformed, expired and revoked sessions', async () => {
  assert.equal((await request('/api/v1/auth/me')).status, 401)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: 'pf_session=not-a-token' } })).status, 401)
  const address = email('expiry')
  const user = await createAccount(address)
  const expired = newSessionToken()
  const revoked = newSessionToken()
  await pool.query(
    'INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, revoked_at, created_at) VALUES ' +
      '($1, $2, $3, now() - interval \'1 hour\', NULL, now() - interval \'2 hours\'), ' +
      '($4, $2, $5, now() + interval \'1 hour\', now(), now() - interval \'1 hour\')',
    [randomUUID(), user.id, hashSessionToken(expired), randomUUID(), hashSessionToken(revoked)],
  )
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: `pf_session=${expired}` } })).status, 401)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: `pf_session=${revoked}` } })).status, 401)
})

test('auth POST requests require the exact configured Origin', async () => {
  const address = email('origin')
  assert.equal((await request('/api/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'A', email: address, password }),
  })).status, 403)
  assert.equal((await request('/api/v1/auth/register', jsonPost({ displayName: 'A', email: address, password }, 'http://localhost:5173.evil.example'))).status, 403)
  assert.equal((await pool.query('SELECT id FROM users WHERE email_normalized = $1', [address])).rowCount, 0)

  await createAccount(address)
  const blockedLogin = await request('/api/v1/auth/login', {
    ...jsonPost({ email: address, password }, 'http://localhost:5173.attacker.invalid'),
  })
  assert.equal(blockedLogin.status, 403)
  assert.equal(blockedLogin.headers.get('set-cookie'), null)
  assert.equal((await pool.query('SELECT id FROM auth_sessions WHERE user_id = (SELECT id FROM users WHERE email_normalized = $1)', [address])).rowCount, 0)
  const login = await loginAccount(address)
  const cookie = login.headers.get('set-cookie')?.match(/pf_session=([a-f\d]{64})/i)?.[0]
  assert.ok(cookie)
  assert.equal((await request('/api/v1/auth/logout', { method: 'POST', headers: { Cookie: cookie } })).status, 403)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: cookie } })).status, 200)
})

test('auth input rejects unsupported media type, malformed JSON and oversized bodies', async () => {
  const noJson = await request('/api/v1/auth/register', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'text/plain' }, body: 'text' })
  assert.equal(noJson.status, 415)
  const malformed = await request('/api/v1/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{' })
  assert.equal(malformed.status, 400)
  const large = await request('/api/v1/auth/register', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ padding: 'x'.repeat(17 * 1024) }) })
  assert.equal(large.status, 413)
})

test('database failures stay generic and failed session replacement rolls back', async () => {
  const address = email('database-failure')
  const user = await createAccount(address)
  const initialLogin = await loginAccount(address)
  const cookie = initialLogin.headers.get('set-cookie')?.match(/pf_session=([a-f\d]{64})/i)?.[0]
  assert.ok(cookie)

  try {
    await pool.query(`CREATE OR REPLACE FUNCTION auth_test_fail_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$`)
    await pool.query('CREATE TRIGGER auth_test_fail_insert_trigger BEFORE INSERT ON auth_sessions FOR EACH ROW EXECUTE FUNCTION auth_test_fail_insert()')
    const replacement = await request('/api/v1/auth/login', {
      ...jsonPost({ email: address, password }),
      headers: { ...jsonPost({ email: address, password }).headers, Cookie: cookie },
    })
    assert.equal(replacement.status, 500)
    assert.equal(replacement.headers.get('set-cookie'), null)
    assert.equal((await replacement.json() as { error: { message: string } }).error.message, 'Внутренняя ошибка сервера')
    assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: cookie } })).status, 200)
  } finally {
    await pool.query('DROP TRIGGER IF EXISTS auth_test_fail_insert_trigger ON auth_sessions')
    await pool.query('DROP FUNCTION IF EXISTS auth_test_fail_insert()')
  }

  try {
    await pool.query(`CREATE OR REPLACE FUNCTION auth_test_fail_read() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$`)
    await pool.query('ALTER TABLE users ENABLE ROW LEVEL SECURITY')
    await pool.query('ALTER TABLE users FORCE ROW LEVEL SECURITY')
    await pool.query('CREATE POLICY auth_test_fail_read_policy ON users USING (auth_test_fail_read())')
    const failedMe = await request('/api/v1/auth/me', { headers: { Cookie: cookie } })
    assert.equal(failedMe.status, 500)
    assert.doesNotMatch(await failedMe.text(), /synthetic failure|SELECT|users/i)
  } finally {
    await pool.query('DROP POLICY IF EXISTS auth_test_fail_read_policy ON users')
    await pool.query('ALTER TABLE users NO FORCE ROW LEVEL SECURITY')
    await pool.query('ALTER TABLE users DISABLE ROW LEVEL SECURITY')
    await pool.query('DROP FUNCTION IF EXISTS auth_test_fail_read()')
  }

  try {
    await pool.query(`CREATE OR REPLACE FUNCTION auth_test_fail_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$`)
    await pool.query('CREATE TRIGGER auth_test_fail_update_trigger BEFORE UPDATE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION auth_test_fail_update()')
    const failedLogout = await request('/api/v1/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: cookie } })
    assert.equal(failedLogout.status, 500)
    assert.equal(failedLogout.headers.get('set-cookie'), null)
  } finally {
    await pool.query('DROP TRIGGER IF EXISTS auth_test_fail_update_trigger ON auth_sessions')
    await pool.query('DROP FUNCTION IF EXISTS auth_test_fail_update()')
  }

  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: cookie } })).status, 200)
  assert.equal(user.role, 'PSYCHOLOGIST')
})

test('auth endpoints are rate limited after the configured threshold', async () => {
  let loginLimited = false
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const response = await request('/api/v1/auth/login', jsonPost({ email: email('limited'), password }))
    if (response.status === 429) {
      loginLimited = true
      assert.ok(response.headers.has('retry-after'))
      break
    }
  }
  assert.equal(loginLimited, true)

  let registerLimited = false
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const response = await registerAccount(email('limited-register'))
    if (response.status === 429) {
      registerLimited = true
      assert.ok(response.headers.has('retry-after'))
      break
    }
  }
  assert.equal(registerLimited, true)
})
