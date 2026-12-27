import { Pool } from 'pg'
import { listAccounts as listAccountRows } from '../src/modules/admin/admin.repository.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { after, before, mock, test } from 'node:test'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'
import { adminCommands } from '../src/modules/admin/admin.service.js'
import { replaceAdminPassword } from '../src/modules/admin/admin.repository.js'
import { hashPassword } from '../src/modules/auth/password.js'
import { auditPool, auditService } from '../src/modules/audit/audit.service.js'
import { hashSessionToken, newSessionToken } from '../src/modules/auth/session.js'

const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173'
const address = randomUUID() + '@example.test'
const psychologistEmail = randomUUID() + '@example.test'
const password = ' ' + randomUUID() + ' '
let adminId = ''
let psychologistId = ''
let server: Server | undefined
let base = ''
let activeCookie = ''
let psychologistCookie = ''
const requestIds = new Set<string>()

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

function cookieFrom(response: Response, name = 'pf_admin_session') {
  const header = response.headers.get('set-cookie') ?? ''
  const cookie = header.match(new RegExp(`${name}=[a-f\\d]{64}`, 'i'))?.[0]
  assert.ok(cookie, 'Expected an opaque session cookie')
  return cookie
}

async function me(cookie?: string) {
  return request('/api/v1/admin/auth/me', { headers: cookie ? { Cookie: cookie } : {} })
}

async function login(cookie?: string) {
  return request('/api/v1/admin/auth/login', post({ email: address, password }, cookie))
}

before(async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  const database = await pool.query('SELECT current_database() AS db, current_user AS role')
  assert.deepEqual(database.rows[0], { db: 'phychology_flow_test', role: 'flow_test_app' })
  assert.equal((await pool.query('SELECT 1 FROM admin_accounts LIMIT 1')).rowCount, 0)
  const admin = await adminCommands(pool).createAdmin({ email: address, password, displayName: 'HTTP admin' })
  adminId = admin.id
  server = createServer(app)
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', resolve)
  })
  const bound = server.address()
  assert.ok(bound && typeof bound !== 'string')
  base = `http://127.0.0.1:${bound.port}`
  const registration = await request('/api/v1/auth/register', post({
    email: psychologistEmail, displayName: 'HTTP psychologist', password,
  }))
  assert.equal(registration.status, 201)
  psychologistId = (await registration.json() as { user: { id: string } }).user.id
  const signedIn = await request('/api/v1/auth/login', post({ email: psychologistEmail, password }))
  assert.equal(signedIn.status, 200)
  psychologistCookie = cookieFrom(signedIn, 'pf_session')
})

after(async () => {
  try {
    mock.restoreAll()
    if (server?.listening) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()))
    await auditService.flush()
    if (requestIds.size) await pool.query('DELETE FROM audit_logs WHERE request_id = ANY($1::uuid[])', [[...requestIds]])
    if (adminId) {
      await pool.query("DELETE FROM audit_logs WHERE resource_type = 'ADMIN' AND resource_id = $1", [adminId])
      await pool.query('DELETE FROM admin_sessions WHERE admin_id = $1', [adminId])
      await pool.query('DELETE FROM admin_accounts WHERE id = $1', [adminId])
    }
    if (psychologistId) {
      await pool.query('DELETE FROM auth_sessions WHERE user_id = $1', [psychologistId])
      await pool.query('DELETE FROM users WHERE id = $1', [psychologistId])
    }
  } finally {
    await Promise.all([auditPool.end(), pool.end()])
  }
})

test('OpenAPI documents admin routes and every local reference resolves', async () => {
  const response = await request('/api/docs/openapi.json')
  assert.equal(response.status, 200)
  const doc = await response.json() as {
    paths: Record<string, { get?: { security: unknown }; post?: unknown }>
    components: { securitySchemes: { adminCookie: { name: string } } }
  }
  assert.ok(doc.paths['/api/v1/admin/auth/login'].post)
  assert.deepEqual(doc.paths['/api/v1/admin/auth/me'].get?.security, [{ adminCookie: [] }])
  assert.ok(doc.paths['/api/v1/admin/auth/logout'].post)
  assert.deepEqual(doc.paths['/api/v1/admin/accounts'].get?.security, [{ adminCookie: [] }])
  assert.deepEqual(doc.paths['/api/v1/admin/audit-logs'].get?.security, [{ adminCookie: [] }])
  assert.equal(doc.components.securitySchemes.adminCookie.name, 'pf_admin_session')
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return
    if ('$ref' in value && typeof value.$ref === 'string' && value.$ref.startsWith('#/')) {
      let target: unknown = doc
      for (const key of value.$ref.slice(2).split('/')) {
        assert.ok(target && typeof target === 'object' && key in target, 'Unresolved OpenAPI reference')
        target = Reflect.get(target, key)
      }
    }
    for (const child of Object.values(value)) visit(child)
  }
  visit(doc)
})

test('admin login returns only the DTO, commits a hashed session and sets its own scoped cookie', async () => {
  assert.equal((await me()).status, 401)
  const response = await request('/api/v1/admin/auth/login', post({ email: ' ' + address.toUpperCase() + ' ', password }))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { admin: { id: adminId, email: address, displayName: 'HTTP admin', role: 'ADMIN' } })
  const header = response.headers.get('set-cookie') ?? ''
  assert.match(header, /HttpOnly/i)
  assert.match(header, /SameSite=Strict/i)
  assert.match(header, /Path=\/api\/v1\/admin(?:;|$)/i)
  assert.match(header, /Max-Age=28800/i)
  assert.doesNotMatch(header, /; Secure/i)
  activeCookie = cookieFrom(response)
  const hash = hashSessionToken(activeCookie.split('=')[1])
  const session = await pool.query('SELECT token_hash, expires_at - created_at AS lifetime FROM admin_sessions WHERE token_hash=$1', [hash])
  assert.equal(session.rowCount, 1)
  assert.equal(session.rows[0].token_hash, hash)
  assert.equal(session.rows[0].lifetime.hours, 8)
  await pool.query("UPDATE admin_sessions SET last_activity_at=clock_timestamp()-interval '5 minutes' WHERE token_hash=$1", [hash])
  const before = (await pool.query('SELECT last_activity_at FROM admin_sessions WHERE token_hash=$1', [hash])).rows[0].last_activity_at
  const current = await me(activeCookie)
  assert.equal(current.status, 200)
  assert.equal(current.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await current.json(), { admin: { id: adminId, email: address, displayName: 'HTTP admin', role: 'ADMIN' } })
  assert.equal(current.headers.get('set-cookie'), null)
  const after = (await pool.query('SELECT last_activity_at FROM admin_sessions WHERE token_hash=$1', [hash])).rows[0].last_activity_at
  assert.equal(after.getTime(), before.getTime())
})

test('unsupported methods and subpaths do not consume the administrative login budget', async () => {
  for (const path of ['/api/v1/admin/auth/login', '/api/v1/auth/login', '/api/v1/auth/register']) {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const response = await request(path, { method })
      assert.equal(response.headers.get('ratelimit-remaining'), null)
      assert.equal(response.headers.get('retry-after'), null)
      assert.ok(response.status === 404 || (method === 'OPTIONS' && response.status === 200))
    }
  }
  const response = await request('/api/v1/admin/auth/login/unknown', post({}))
  assert.equal(response.status, 404)
  assert.equal(response.headers.get('ratelimit-remaining'), null)
})

test('unsupported JSON charset and content encoding are safe 415 errors', async () => {
  const encodings: Record<string, string>[] = [
    { 'Content-Type': 'application/json; charset=iso-8859-1' },
    { 'Content-Type': 'application/json', 'Content-Encoding': 'unsupported' },
  ]
  for (const extra of encodings) {
    const response = await request('/api/v1/admin/auth/login', {
      method: 'POST', headers: { Origin: origin, ...extra }, body: '{}',
    })
    assert.equal(response.status, 415)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('set-cookie'), null)
    assert.deepEqual(await response.json(), { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Неподдерживаемая кодировка запроса' } })
  }
})

test('auth POST fails closed if the embedded app has no APP_ORIGIN configuration', async () => {
  const configured = process.env.APP_ORIGIN
  try {
    delete process.env.APP_ORIGIN
    for (const path of ['/api/v1/admin/auth/logout', '/api/v1/auth/logout']) {
      const response = await request(path, { method: 'POST' })
      assert.equal(response.status, 403)
      assert.equal(response.headers.get('set-cookie'), null)
      assert.equal(response.headers.get('cache-control'), 'no-store')
    }
  } finally {
    if (configured === undefined) delete process.env.APP_ORIGIN
    else process.env.APP_ORIGIN = configured
  }
})

test('credentials are generic, strict input prevents role injection and passwords are not trimmed', async () => {
  let expected: unknown
  for (const input of [{ email: address, password: randomUUID() },
    { email: randomUUID() + '@example.test', password }, { email: address, password: password.trim() },
    { email: psychologistEmail, password }]) {
    const response = await request('/api/v1/admin/auth/login', post(input))
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('set-cookie'), null)
    const body = await response.json()
    expected ??= body
    assert.deepEqual(body, expected)
    assert.deepEqual(body, { error: { code: 'INVALID_CREDENTIALS', message: 'Неверный email или пароль' } })
  }
  for (const input of [{ email: address, password, role: 'ADMIN' }, { email: 'invalid', password }, { email: address }]) {
    const response = await request('/api/v1/admin/auth/login', post(input))
    assert.equal(response.status, 422)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.doesNotMatch(await response.text(), /passwordHash|password_hash|token_hash/)
  }
  const psychologistLogin = await request('/api/v1/auth/login', post({ email: address, password }))
  assert.equal(psychologistLogin.status, 401)
})

test('admin POST requests require exact Origin and login accepts only bounded JSON', async () => {
  const origins: Record<string, string>[] = [{}, { Origin: 'https://untrusted.example.test' }, { Origin: 'null' }]
  for (const path of ['/api/v1/admin/auth/login', '/api/v1/admin/auth/logout']) {
    for (const headers of origins) {
      const response = await request(path, { method: 'POST', headers })
      assert.equal(response.status, 403)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('set-cookie'), null)
    }
  }
  for (const [headers, body, status] of [
    [{ Origin: origin, 'Content-Type': 'text/plain' }, '{}', 415],
    [{ Origin: origin, 'Content-Type': 'application/json' }, '{', 400],
    [{ Origin: origin, 'Content-Type': 'application/json' }, JSON.stringify({ email: address, password: 'x'.repeat(17000) }), 413],
  ] as const) {
    const response = await request('/api/v1/admin/auth/login', { method: 'POST', headers, body })
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('set-cookie'), null)
  }
})

test('admin and psychologist sessions remain separate even if cookie names are substituted', async () => {
  assert.equal((await me(psychologistCookie)).status, 401)
  assert.equal((await me(psychologistCookie.replace('pf_session=', 'pf_admin_session='))).status, 401)
  const wrong = activeCookie.replace('pf_admin_session=', 'pf_session=')
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: wrong } })).status, 401)
  assert.equal((await me(`${activeCookie}; ${psychologistCookie}`)).status, 200)
  assert.equal((await me('pf_admin_session=invalid')).status, 401)
  assert.equal((await me(`pf_admin_session=${newSessionToken()}`)).status, 401)
  assert.equal((await request('/api/v1/admin/auth/register', post({ email: address, password }))).status, 404)
})

test('HTTP me rejects both expiry boundaries and a committed password reset', async () => {
  const hash = hashSessionToken(activeCookie.split('=')[1])
  for (const [field, age] of [['last_activity_at', '15 minutes'], ['expires_at', '0 seconds']] as const) {
    await pool.query(`UPDATE admin_sessions SET created_at=clock_timestamp()-interval '9 hours',
      last_activity_at=clock_timestamp(), expires_at=clock_timestamp()+interval '1 hour' WHERE token_hash=$1`, [hash])
    await pool.query(`UPDATE admin_sessions SET ${field}=clock_timestamp()-interval '${age}' WHERE token_hash=$1`, [hash])
    const response = await me(activeCookie)
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }
  await pool.query(`UPDATE admin_sessions SET last_activity_at=clock_timestamp(),
    expires_at=clock_timestamp()+interval '1 hour' WHERE token_hash=$1`, [hash])
  await adminCommands(pool).resetAdminPassword({ email: address, password })
  assert.equal((await me(activeCookie)).status, 401)
  const signedIn = await login()
  assert.equal(signedIn.status, 200)
  activeCookie = cookieFrom(signedIn)
})

test('login rotates the presented session and logout clears only the admin cookie', async () => {
  const old = activeCookie
  const replacement = await login(old)
  assert.equal(replacement.status, 200)
  activeCookie = cookieFrom(replacement)
  assert.notEqual(activeCookie, old)
  assert.equal((await me(old)).status, 401)
  assert.equal((await me(activeCookie)).status, 200)
  for (const cookie of [`${activeCookie}; ${psychologistCookie}`, activeCookie, undefined,
    'pf_admin_session=invalid', `pf_admin_session=${newSessionToken()}`]) {
    const response = await request('/api/v1/admin/auth/logout', {
      method: 'POST', headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    })
    assert.equal(response.status, 204)
    assert.equal(await response.text(), '')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const header = response.headers.get('set-cookie') ?? ''
    assert.match(header, /^pf_admin_session=;/)
    assert.match(header, /Path=\/api\/v1\/admin(?:;|$)/)
    assert.match(header, /Expires=Thu, 01 Jan 1970/i)
    assert.doesNotMatch(header, /pf_session=|Max-Age=28800/)
  }
  assert.equal((await me(activeCookie)).status, 401)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: psychologistCookie } })).status, 200)
  const signedIn = await login()
  assert.equal(signedIn.status, 200)
  activeCookie = cookieFrom(signedIn)
})

test('dependency errors return generic 500 without setting or clearing cookies', async () => {
  const replacement = mock.method(pool, 'connect', async () => { throw new Error('synthetic failure with private details') })
  try {
    for (const response of [await login(activeCookie), await me(activeCookie),
      await request('/api/v1/admin/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: activeCookie } })]) {
      assert.equal(response.status, 500)
      assert.equal(response.headers.get('set-cookie'), null)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } })
    }
  } finally {
    replacement.mock.restore()
  }
  assert.equal((await me(activeCookie)).status, 200)
})

test('failed INSERT rolls back rotation and does not send a session cookie', async () => {
  const suffix = randomUUID().replaceAll('-', '')
  const fn = `admin_http_fail_${suffix}`
  const trigger = `admin_http_trigger_${suffix}`
  try {
    await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$`)
    await pool.query(`CREATE TRIGGER ${trigger} BEFORE INSERT ON admin_sessions FOR EACH ROW EXECUTE FUNCTION ${fn}()`)
    const response = await login(activeCookie)
    assert.equal(response.status, 500)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.deepEqual(await response.json(), { error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } })
    assert.equal((await me(activeCookie)).status, 200)
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS ${trigger} ON admin_sessions`)
    await pool.query(`DROP FUNCTION IF EXISTS ${fn}()`)
  }
})

test('failed logout UPDATE leaves the session and browser cookie intact', async () => {
  const suffix = randomUUID().replaceAll('-', '')
  const fn = `admin_http_fail_${suffix}`
  const trigger = `admin_http_trigger_${suffix}`
  try {
    await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$`)
    await pool.query(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON admin_sessions FOR EACH ROW EXECUTE FUNCTION ${fn}()`)
    const response = await request('/api/v1/admin/auth/logout', {
      method: 'POST', headers: { Origin: origin, Cookie: activeCookie },
    })
    assert.equal(response.status, 500)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } })
    assert.equal((await me(activeCookie)).status, 200)
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS ${trigger} ON admin_sessions`)
    await pool.query(`DROP FUNCTION IF EXISTS ${fn}()`)
  }
})

test('HTTP login cannot issue a session from a password hash replaced while it waits', async () => {
  const newHash = await hashPassword(password)
  const blocker = await pool.connect()
  let pending: Promise<Response> | undefined
  try {
    await blocker.query('BEGIN')
    // Rehashing even the same password invalidates a login's previously verified hash.
    await replaceAdminPassword(blocker, address, newHash)
    pending = login(activeCookie)
    const deadline = Date.now() + 3000
    let waiting = false
    while (Date.now() < deadline) {
      const result = await pool.query(`SELECT 1 FROM pg_stat_activity
        WHERE datname=current_database() AND usename=current_user AND wait_event_type='Lock'
          AND query LIKE 'SELECT password_hash FROM admin_accounts%'`)
      if (result.rowCount) { waiting = true; break }
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(waiting, true, 'Expected login to reach the password-hash recheck lock')
    await blocker.query('COMMIT')
    const response = await pending
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.deepEqual(await response.json(), { error: { code: 'INVALID_CREDENTIALS', message: 'Неверный email или пароль' } })
    assert.equal((await me(activeCookie)).status, 401)
  } finally {
    await blocker.query('ROLLBACK')
    blocker.release()
    await pending
  }
  const response = await login()
  assert.equal(response.status, 200)
  activeCookie = cookieFrom(response)
})

test('admin login limit is independent and does not block me or logout', async () => {
  let limited: Response | undefined
  for (let attempt = 0; attempt < 21; attempt++) {
    const response = await request('/api/v1/admin/auth/login', post({ email: randomUUID() + '@example.test', password }))
    if (response.status === 429) { limited = response; break }
    assert.equal(response.status, 401)
  }
  assert.ok(limited)
  assert.equal(limited.headers.get('cache-control'), 'no-store')
  assert.ok(limited.headers.has('retry-after'))
  assert.equal(limited.headers.get('set-cookie'), null)
  assert.equal((await me(activeCookie)).status, 200)
  const psychologist = await request('/api/v1/auth/login', post({ email: psychologistEmail, password }))
  assert.equal(psychologist.status, 200)
  const both = activeCookie + '; ' + cookieFrom(psychologist, 'pf_session')
  const signOut = await request('/api/v1/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: both } })
  assert.equal(signOut.status, 204)
  assert.equal((await request('/api/v1/auth/me', { headers: { Cookie: both } })).status, 401)
  assert.equal((await me(both)).status, 200)
  const logout = await request('/api/v1/admin/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: activeCookie } })
  assert.equal(logout.status, 204)
  assert.equal((await me(activeCookie)).status, 401)
})


test('accounts list enforces access, validates query, paginates literally and records a safe audit', async () => {
  assert.equal((await request('/api/v1/admin/accounts')).status, 401)
  assert.equal((await request('/api/v1/admin/accounts', { headers: { Cookie: psychologistCookie } })).status, 401)
  const token = newSessionToken()
  await pool.query("INSERT INTO admin_sessions (id, admin_id, token_hash, expires_at) VALUES ($1,$2,$3,now()+interval '8 hours')", [randomUUID(), adminId, hashSessionToken(token)])
  const headers = { Cookie: 'pf_admin_session=' + token }
  for (const query of ['page=0','page=-1','page=1.5','page=1&page=2','limit=101','limit=','page=9007199254740992','page=9007199254740991&limit=100','search=a&search=b','search=%00','other=x','search='+ 'a'.repeat(255)]) {
    assert.equal((await request('/api/v1/admin/accounts?' + query, { headers })).status, 422, query)
  }
  const marker = randomUUID()
  const ids = [randomUUID(), randomUUID(), randomUUID()].sort().reverse()
  try {
    for (let i=0;i<ids.length;i++) await pool.query(
      "INSERT INTO users (id, display_name, email_normalized, password_hash, role, created_at) VALUES ($1,$2,$3,'unused','PSYCHOLOGIST','2026-01-01T00:00:00Z')",
      [ids[i], i === 0 ? 'АнНа %_' : 'Test name', marker + '+' + i + '@example.test'],
    )
    async function page(search: string, page = 1, limit = 2) {
      const query = new URLSearchParams({ search, page: String(page), limit: String(limit) })
      const response = await request('/api/v1/admin/accounts?' + query, { headers })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      return response.json() as Promise<{ items: { id: string; createdAt: string }[]; total: number; page: number; limit: number }>
    }
    const first = await page(marker)
    assert.deepEqual(first.items.map(row => row.id), ids.slice(0,2))
    assert.equal(first.total, 3)
    assert.deepEqual(Object.keys(first).sort(), ['items','limit','page','total'])
    assert.deepEqual(Object.keys(first.items[0]).sort(), ['createdAt','displayName','email','id','role'])
    assert.equal(first.items[0].createdAt, '2026-01-01T00:00:00.000Z')
    assert.deepEqual(await page(marker), first)
    assert.deepEqual((await page(marker,2)).items.map(row => row.id), ids.slice(2))
    assert.deepEqual(await page(marker,3), {items:[],total:3,page:3,limit:2})
    assert.equal((await page(marker + '+0')).total, 1)
    assert.ok((await page('  аНнА  ')).items.some(row => row.id === ids[0]))
    assert.ok((await page('%_')).items.some(row => row.id === ids[0]))
    assert.equal((await page(randomUUID())).total, 0)
    const defaults = await request('/api/v1/admin/accounts?search=', { headers })
    const body = await defaults.json() as {page:number;limit:number}
    assert.equal(body.page,1);assert.equal(body.limit,20)
    const id = defaults.headers.get('x-request-id')
    await auditService.flush()
    const event = await pool.query('SELECT * FROM audit_logs WHERE request_id=$1',[id])
    assert.equal(event.rowCount,1)
    assert.equal(event.rows[0].action,'ADMIN_ACCOUNTS_VIEW')
    assert.equal(event.rows[0].actor_id,adminId)
    assert.ok(!JSON.stringify(event.rows).includes(marker))
    await pool.query("UPDATE admin_sessions SET last_activity_at=now()-interval '16 minutes' WHERE token_hash=$1",[hashSessionToken(token)])
    assert.equal((await request('/api/v1/admin/accounts',{headers})).status,401)
    await pool.query('UPDATE admin_sessions SET last_activity_at=now() WHERE token_hash=$1',[hashSessionToken(token)])
    const failure = mock.method(pool,'connect',async () => { throw new Error('private-database-detail') })
    try {
      const response = await request('/api/v1/admin/accounts',{headers})
      assert.equal(response.status,500)
      const error = await response.json()
      assert.equal(error.error.code,'INTERNAL_ERROR')
      assert.ok(!JSON.stringify(error).includes('private-database-detail'))
    } finally { failure.mock.restore() }
    await pool.query("UPDATE admin_sessions SET revoked_at=now() WHERE token_hash=$1",[hashSessionToken(token)])
    assert.equal((await request('/api/v1/admin/accounts',{headers})).status,401)
  } finally {
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids])
  }
})


test('audit history requires an admin, validates filters and records one view after the response', async () => {
  const path = '/api/v1/admin/audit-logs'
  const guest = await request(path)
  assert.equal(guest.status, 401)
  assert.equal((await request(path, { headers: { Cookie: psychologistCookie } })).status, 401)
  const token = newSessionToken()
  await pool.query("INSERT INTO admin_sessions (id, admin_id, token_hash, expires_at) VALUES ($1,$2,$3,now()+interval '8 hours')",
    [randomUUID(), adminId, hashSessionToken(token)])
  const headers = { Cookie: 'pf_admin_session=' + token }
  const get = (query = '') => request(path + '?' + query, { headers })
  const from = '2020-01-01T00:00:00Z'
  const to = '2020-01-02T00:00:00Z'
  for (const query of [
    'actorId=bad', 'requestId=', 'actorType=USER', 'action=UNKNOWN', 'outcome=OK', 'resourceId=x',
    'page=0', 'limit=101', 'page=9007199254740991&limit=2', 'action=ADMIN_LOGIN&action=ADMIN_LOGIN',
    'limit=1' + '&'.repeat(1001) + 'limit=2',
    'from=2023-02-29T00:00:00Z', 'from=0000-01-01T00:00:00Z', 'to=2020-01-01T00:00:00%2B01:00',
    'from=' + to + '&to=' + from, 'from=' + from + '&to=2020-01-01T00:00:00.000Z',
  ]) assert.equal((await get(query)).status, 422, query)

  const response = await get()
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const defaults = await response.json()
  assert.equal(defaults.page, 1)
  assert.equal(defaults.limit, 50)
  const viewId = response.headers.get('x-request-id')
  assert.ok(viewId)
  await auditService.flush()
  const denied = await (await get('actorType=GUEST&outcome=DENIED&requestId=' + guest.headers.get('x-request-id'))).json()
  assert.equal(denied.total, 1)
  assert.equal(denied.items[0].actorId, null)
  assert.equal(denied.items[0].action, 'ACCESS_DENIED')
  const view = await (await get('requestId=' + viewId)).json()
  assert.equal(view.total, 1)
  assert.equal(view.items[0].action, 'ADMIN_AUDIT_VIEW')
  assert.equal(view.items[0].actorId, adminId)
  assert.equal(view.items[0].requestId, viewId)
  assert.deepEqual(Object.keys(view.items[0]).sort(), [
    'action', 'actorId', 'actorType', 'createdAt', 'errorCode', 'httpStatus', 'id', 'outcome',
    'requestId', 'resourceId', 'resourceType',
  ])
  const system = await (await get('actorType=SYSTEM&action=ADMIN_CREATED')).json()
  assert.ok(system.items.some((row: { resourceId: string; actorId: null; httpStatus: null }) =>
    row.resourceId === adminId && row.actorId === null && row.httpStatus === null))

  const actor = randomUUID()
  const ids = Array.from({ length: 4 }, () => randomUUID()).sort()
  const times = [from, from, '2020-01-01T23:59:59.999999Z', to]
  for (const [i, id] of ids.entries()) {
    const rid = randomUUID()
    requestIds.add(rid)
    await pool.query(`INSERT INTO audit_logs(id,actor_type,actor_id,action,outcome,request_id,created_at)
      VALUES ($1,'PSYCHOLOGIST',$2,'PSYCHOLOGIST_LOGIN','SUCCESS',$3,$4)`, [id, actor, rid, times[i]])
  }
  const filter = `actorType=PSYCHOLOGIST&actorId=${actor}&action=PSYCHOLOGIST_LOGIN&outcome=SUCCESS&from=${from}&to=${to}`
  const first = await (await get(filter + '&limit=2')).json()
  assert.equal(first.total, 3)
  assert.deepEqual(first.items.map((row: { id: string }) => row.id), [ids[2], ids[1]])
  assert.equal(first.items[0].createdAt, times[2])
  const second = await (await get(filter + '&limit=2&page=2')).json()
  assert.deepEqual(second.items.map((row: { id: string }) => row.id), [ids[0]])
  assert.equal((await (await get(filter + '&requestId=' + first.items[0].requestId)).json()).total, 1)
  assert.equal((await (await get(filter.replace('SUCCESS', 'FAILURE'))).json()).total, 0)
  assert.equal((await (await get(filter.replace('PSYCHOLOGIST_LOGIN', 'ADMIN_LOGIN'))).json()).total, 0)
  assert.equal((await (await get(filter.replace('PSYCHOLOGIST', 'GUEST'))).json()).total, 0)
  const micro = await get('actorId=' + actor + '&from=2020-01-01T00:00:00.000001Z&to=2020-01-01T00:00:00.000002Z')
  assert.deepEqual(await micro.json(), { items: [], page: 1, limit: 50, total: 0 })
  const narrow = await (await get('actorId=' + actor + '&from=' + from + '&to=2020-01-01T00:00:00.000001Z')).json()
  assert.equal(narrow.total, 2)
  await pool.query('UPDATE admin_sessions SET revoked_at=now() WHERE token_hash=$1', [hashSessionToken(token)])
  assert.equal((await get()).status, 401)
})

test('account count and items share a read-only repeatable snapshot during concurrent insertion', async () => {
  const marker = randomUUID()
  const id = randomUUID()
  const isolatedPool = new Pool({connectionString: process.env.DATABASE_URL, max:1})
  const client = await isolatedPool.connect()
  const query = client.query
  const observed: string[] = []
  let inserted = false
  const interception = mock.method(client, 'query', async (...args: unknown[]) => {
    const result = await Reflect.apply(query, client, args)
    const sql = String(args[0])
    observed.push(sql)
    if (sql.startsWith('SELECT count(*)::int AS total FROM users')) {
      await pool.query("INSERT INTO users(id,display_name,email_normalized,password_hash,role) VALUES($1,'Snapshot',$2,'unused','PSYCHOLOGIST')",[id,marker+'@example.test'])
      inserted = true
    }
    return result
  })
  client.release()
  try {
    const page = await listAccountRows(isolatedPool,marker,20,0)
    assert.equal(inserted,true)
    assert.deepEqual(page,{items:[],total:0})
    assert.ok(observed.includes('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))
    interception.mock.restore()
    assert.equal((await listAccountRows(isolatedPool,marker,20,0)).total,1)
  } finally {
    interception.mock.restore()
    await isolatedPool.end()
    await pool.query('DELETE FROM users WHERE id=$1',[id])
  }
})
