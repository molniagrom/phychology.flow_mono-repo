import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { after, before, test } from 'node:test'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { app, createApp } from '../src/app.js'
import { pool } from '../src/db/pool.js'
import { auditPool, auditService } from '../src/modules/audit/audit.service.js'
import { hashSessionToken, newSessionToken } from '../src/modules/auth/session.js'
import { protocolRepository, type PublishedProtocol } from '../src/modules/protocols/protocol.repository.js'
import type { ProtocolTransactionRunner } from '../src/modules/protocols/protocol.routes.js'

const path = '/api/v1/psychologist/protocols'
const origin = process.env.APP_ORIGIN ?? ''
const authFixtures: Array<{ id: string; token: string; role: 'PSYCHOLOGIST' | 'ADMIN' }> = []
const requestIds = new Set<string>()
let client: PoolClient | undefined
let server: Server | undefined
let productionServer: Server | undefined
let baseUrl = ''
let productionUrl = ''
let owner: typeof authFixtures[number]
let other: typeof authFixtures[number]
let admin: typeof authFixtures[number]
let globalProtocol: PublishedProtocol
let foreignProtocol: PublishedProtocol
let created: PublishedProtocol
let updated: PublishedProtocol
let executing = false

function requireTestConfiguration() {
  assert.equal(process.env.NODE_ENV, 'test')
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol))
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  assert.equal(url.port, '5432')
  assert.equal(url.username, 'flow_test_app')
  assert.equal(url.pathname, '/phychology_flow_test')
  assert.equal(url.search, '')
  assert.equal(url.hash, '')
  assert.ok(origin, 'APP_ORIGIN required for HTTP tests')
}

async function requireTestTarget(connection: PoolClient) {
  const { rows } = await connection.query('SELECT current_database() AS db,current_user AS role')
  assert.deepEqual(rows[0], { db: 'phychology_flow_test', role: 'flow_test_app' })
}

async function syntheticSession(connection: PoolClient, role: 'PSYCHOLOGIST' | 'ADMIN') {
  const id = randomUUID()
  const token = newSessionToken()
  const email = `protocol-http-${id}@example.test`
  if (role === 'ADMIN') {
    await connection.query("INSERT INTO admin_accounts (id,email_normalized,display_name,password_hash) VALUES ($1,$2,'Synthetic HTTP admin','not-a-login-hash')", [id, email])
    await connection.query("INSERT INTO admin_sessions (id,admin_id,token_hash,expires_at) VALUES ($1,$2,$3,now()+interval '1 hour')", [randomUUID(), id, hashSessionToken(token)])
  } else {
    await connection.query("INSERT INTO users (id,email_normalized,display_name,password_hash) VALUES ($1,$2,'Synthetic HTTP psychologist','not-a-login-hash')", [id, email])
    await connection.query("INSERT INTO auth_sessions (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,now()+interval '1 hour')", [randomUUID(), id, hashSessionToken(token)])
  }
  const fixture = { id, role, token }
  authFixtures.push(fixture)
  return fixture
}

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

/**
 * Only test seam: actual repository queries use a single rollback-only
 * transaction; production routes/auth/middleware remain identical.
 * Each request gets a savepoint to simulate normal transaction rollback.
 */
const rolledBackTransaction: ProtocolTransactionRunner = async work => {
  if (!client || executing) throw new Error('Sequential fixture transaction required')
  executing = true
  try {
    await client.query('SAVEPOINT protocol_http_request')
    try {
      const result = await work(protocolRepository(client))
      await client.query('RELEASE SAVEPOINT protocol_http_request')
      return result
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT protocol_http_request')
      await client.query('RELEASE SAVEPOINT protocol_http_request')
      throw error
    }
  } finally {
    executing = false
  }
}

before(async () => {
  requireTestConfiguration()
  client = await pool.connect()
  await requireTestTarget(client)
  assert.equal((await client.query('SELECT count(*)::int AS total FROM protocol_templates')).rows[0].total, 0,
    'HTTP integration tests require the empty synthetic protocol catalog')
  await client.query('BEGIN')
  owner = await syntheticSession(client, 'PSYCHOLOGIST')
  other = await syntheticSession(client, 'PSYCHOLOGIST')
  admin = await syntheticSession(client, 'ADMIN')
  await client.query('COMMIT') // real authentication checks use separate pooled connections
  await client.query('BEGIN')
  globalProtocol = await protocolRepository(client).createPublishedProtocol({ role: 'ADMIN', id: admin.id },
    { title: 'B Shared example', stageTitles: ['Shared first'] })
  foreignProtocol = await protocolRepository(client).createPublishedProtocol({ role: 'PSYCHOLOGIST', id: other.id },
    { title: 'C Other example', stageTitles: ['Other first'] })
  server = createServer(createApp(rolledBackTransaction))
  baseUrl = await listen(server)
  productionServer = createServer(app)
  productionUrl = await listen(productionServer)
})

after(async () => {
  try {
    for (const running of [server, productionServer]) {
      if (running?.listening) await new Promise<void>((resolve, reject) => running.close(error => error ? reject(error) : resolve()))
    }
    if (client) {
      await client.query('ROLLBACK') // no published fixture remains committed
      await auditService.flush()
      await requireTestTarget(client)
      await client.query('BEGIN')
      try {
        if (requestIds.size) await client.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])', [[...requestIds]])
        const users = authFixtures.filter(fixture => fixture.role === 'PSYCHOLOGIST').map(fixture => fixture.id)
        const admins = authFixtures.filter(fixture => fixture.role === 'ADMIN').map(fixture => fixture.id)
        if (users.length) {
          await client.query('DELETE FROM auth_sessions WHERE user_id=ANY($1::uuid[])', [users])
          await client.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users])
        }
        if (admins.length) {
          await client.query('DELETE FROM admin_sessions WHERE admin_id=ANY($1::uuid[])', [admins])
          await client.query('DELETE FROM admin_accounts WHERE id=ANY($1::uuid[])', [admins])
        }
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    client?.release()
    await Promise.all([pool.end(), auditPool.end()])
  }
})

function session(fixture: typeof authFixtures[number], expected = fixture.id): Headers {
  return new Headers({
    Cookie: `${fixture.role === 'ADMIN' ? 'pf_admin_session' : 'pf_session'}=${fixture.token}`,
    'X-Expected-Psychologist-Id': expected,
  })
}

function post(fixture: typeof authFixtures[number], body: unknown, expected = fixture.id): RequestInit {
  const headers = session(fixture, expected)
  headers.set('Origin', origin)
  headers.set('Content-Type', 'application/json')
  return { method: 'POST', headers, body: JSON.stringify(body) }
}

async function req(suffix = '', init?: RequestInit, serverUrl = baseUrl, target = path) {
  const response = await fetch(serverUrl + target + suffix, init)
  const id = z.uuid().parse(response.headers.get('X-Request-Id'))
  requestIds.add(id)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  return response
}

async function denied(response: Response, status: number, code: string) {
  assert.equal(response.status, status)
  const body = await response.json()
  assert.equal(body.error?.code, code)
  assert.equal(typeof body.error?.message, 'string')
}

const stageDto = z.strictObject({ id: z.uuid(), position: z.number().int().min(1), title: z.string() })
const protocolDto = z.strictObject({
  templateId: z.uuid(), scope: z.enum(['GLOBAL', 'PERSONAL']), versionId: z.uuid(),
  versionNumber: z.number().int().positive(), title: z.string(), publishedAt: z.iso.datetime(),
  stages: z.array(stageDto).min(1),
})
const protocolResponse = z.strictObject({ protocol: protocolDto })
const pageDto = z.strictObject({
  items: z.array(protocolDto), page: z.number().int(), limit: z.number().int(), total: z.number().int(),
})
const body = { title: 'A Personal example', stageTitles: ['First', 'Second'] }

async function getPage(fixture: typeof authFixtures[number], suffix = '') {
  const response = await req(suffix, { headers: session(fixture) })
  assert.equal(response.status, 200)
  return pageDto.parse(await response.json())
}

test('real psychologist session required, same-origin and expected-identity changes fail closed', async () => {
  await denied(await req(), 401, 'UNAUTHENTICATED')
  // A real admin session must never authenticate a psychologist route.
  await denied(await req('', { headers: session(admin) }), 401, 'UNAUTHENTICATED')
  const me = await req('', { headers: session(owner) }, baseUrl, '/api/v1/auth/me')
  assert.equal(me.status, 200)
  assert.equal((await me.json()).user.id, owner.id)
  const missing = session(owner)
  missing.delete('X-Expected-Psychologist-Id')
  await denied(await req('', { headers: missing }), 409, 'SESSION_CHANGED')
  await denied(await req('', { headers: session(owner, 'malformed') }), 409, 'SESSION_CHANGED')
  await denied(await req('', { headers: session(other, owner.id) }), 409, 'SESSION_CHANGED')
  await denied(await req('', post(other, body, owner.id)), 409, 'SESSION_CHANGED')
  await denied(await req('/' + foreignProtocol.templateId + '/versions',
    post(other, { ...body, expectedVersionId: foreignProtocol.versionId }, owner.id)), 409, 'SESSION_CHANGED')
  const headers = session(owner)
  headers.set('Content-Type', 'application/json')
  await denied(await req('', { method: 'POST', headers, body: JSON.stringify(body) }), 403, 'ORIGIN_FORBIDDEN')
  const foreignOrigin = post(owner, body)
  ;(foreignOrigin.headers as Headers).set('Origin', 'https://foreign.example.test')
  await denied(await req('', foreignOrigin), 403, 'ORIGIN_FORBIDDEN')
  assert.equal((await getPage(owner)).total, 1) // global only; mismatched requests wrote nothing
  assert.equal((await getPage(other)).total, 2)
  // Actual production singleton executor is not replaced; uncommitted test data is invisible.
  const real = await req('', { headers: session(owner) }, productionUrl)
  assert.equal(real.status, 200)
  assert.deepEqual(pageDto.parse(await real.json()), { items: [], page: 1, limit: 20, total: 0 })
})

test('strict request validation rejects unknown/repeated query parameters, actor injection and malformed bodies', async () => {
  for (const suffix of ['?page=0', '?page=01', '?page=10001', '?limit=51', '?limit=1&limit=2', '?scope=GLOBAL', '?page=1&%70age=2', '?__proto__=x']) {
    await denied(await req(suffix, { headers: session(owner) }), 422, 'VALIDATION_ERROR')
  }
  for (const invalid of [
    { ...body, role: 'ADMIN' },
    { ...body, scope: 'GLOBAL' },
    { ...body, actor: owner.id },
    { ...body, title: ' ' },
    { ...body, stageTitles: [] },
    { ...body, stageTitles: Array.from({ length: 31 }, () => 'X') },
    { ...body, stageTitles: ['x'.repeat(201)] },
    { ...body, stageTitles: ['\u0000'] },
  ]) {
    await denied(await req('', post(owner, invalid)), 422, 'VALIDATION_ERROR')
  }
  await denied(await req('/versions/not-a-uuid', { headers: session(owner) }), 422, 'VALIDATION_ERROR')
  await denied(await req('/not-a-uuid/versions', post(owner, { ...body, expectedVersionId: randomUUID() })), 422, 'VALIDATION_ERROR')
  const badType = session(owner)
  badType.set('Origin', origin)
  badType.set('Content-Type', 'text/plain')
  await denied(await req('', { method: 'POST', headers: badType, body: 'not JSON' }), 415, 'UNSUPPORTED_MEDIA_TYPE')
  const malformed = post(owner, body)
  await denied(await req('', { ...malformed, body: '{invalid' }), 400, 'INVALID_JSON')
  const huge = post(owner, { ...body, title: 'x'.repeat(66_000) })
  await denied(await req('', huge), 413, 'PAYLOAD_TOO_LARGE')
  assert.equal((await getPage(owner)).total, 1)
})

test('real HTTP create persists ordered personal protocol inside transaction; list and exact read enforce isolation', async () => {
  const response = await req('', post(owner, { title: '  A Personal example ', stageTitles: [' First ', 'Second'] }))
  assert.equal(response.status, 201)
  created = protocolResponse.parse(await response.json()).protocol
  assert.equal(created.scope, 'PERSONAL')
  assert.equal(created.versionNumber, 1)
  assert.deepEqual(created.stages.map(stage => [stage.position, stage.title]), [[1, 'First'], [2, 'Second']])
  const stored = await client!.query('SELECT scope, owner_psychologist_id FROM protocol_templates WHERE id=$1', [created.templateId])
  assert.deepEqual(stored.rows[0], { scope: 'PERSONAL', owner_psychologist_id: owner.id })

  const page1 = await getPage(owner, '?page=1&limit=1')
  const page2 = await getPage(owner, '?page=2&limit=1')
  const empty = await getPage(owner, '?page=3&limit=1')
  assert.deepEqual(page1, { items: [created], page: 1, limit: 1, total: 2 })
  assert.deepEqual(page2, { items: [globalProtocol], page: 2, limit: 1, total: 2 })
  assert.deepEqual(empty, { items: [], page: 3, limit: 1, total: 2 })
  assert.deepEqual((await getPage(other)).items.map(item => item.versionId), [globalProtocol.versionId, foreignProtocol.versionId])
  const own = await req('/versions/' + created.versionId, { headers: session(owner) })
  assert.equal(own.status, 200)
  assert.deepEqual(protocolResponse.parse(await own.json()).protocol, created)
  const shared = await req('/versions/' + globalProtocol.versionId, { headers: session(owner) })
  assert.equal(shared.status, 200)
  assert.deepEqual(protocolResponse.parse(await shared.json()).protocol, globalProtocol)
  await denied(await req('/versions/' + created.versionId, { headers: session(other) }), 404, 'NOT_FOUND')
  await denied(await req('/versions/' + foreignProtocol.versionId, { headers: session(owner) }), 404, 'NOT_FOUND')
  await denied(await req('/versions/' + randomUUID(), { headers: session(owner) }), 404, 'NOT_FOUND')
})

test('only owned personal protocols may append; latest-version precondition prevents stale writes and preserves history', async () => {
  const suffix = '/' + created.templateId + '/versions'
  await denied(await req(suffix, post(owner, body)), 422, 'VALIDATION_ERROR')
  await denied(await req('/' + globalProtocol.templateId + '/versions', post(owner, { ...body, expectedVersionId: globalProtocol.versionId })), 404, 'NOT_FOUND')
  await denied(await req('/' + foreignProtocol.templateId + '/versions', post(owner, { ...body, expectedVersionId: foreignProtocol.versionId })), 404, 'NOT_FOUND')
  await denied(await req(suffix, post(other, { ...body, expectedVersionId: created.versionId })), 404, 'NOT_FOUND')
  await denied(await req('/' + randomUUID() + '/versions', post(owner, { ...body, expectedVersionId: randomUUID() })), 404, 'NOT_FOUND')
  const append = { title: 'A Revised example', stageTitles: ['Second', 'First'], expectedVersionId: created.versionId }
  const response = await req(suffix, post(owner, append))
  assert.equal(response.status, 201)
  updated = protocolResponse.parse(await response.json()).protocol
  assert.equal(updated.templateId, created.templateId)
  assert.equal(updated.versionNumber, 2)
  assert.notEqual(updated.versionId, created.versionId)
  assert.deepEqual(updated.stages.map(stage => stage.title), ['Second', 'First'])
  await denied(await req(suffix, post(owner, append)), 409, 'VERSION_CONFLICT')
  const old = await req('/versions/' + created.versionId, { headers: session(owner) })
  assert.deepEqual(protocolResponse.parse(await old.json()).protocol, created)
  const current = await getPage(owner)
  assert.deepEqual(current.items, [updated, globalProtocol])
  assert.equal(current.total, 2)
  assert.equal((await client!.query('SELECT count(*)::int AS total FROM protocol_versions WHERE template_id=$1', [created.templateId])).rows[0].total, 2)
})

test('OpenAPI documents all live routes, expected-identity precondition and exact DTO examples', async () => {
  const response = await req('', undefined, baseUrl, '/api/docs/openapi.json')
  assert.equal(response.status, 200)
  const doc = await response.json()
  for (const [url, method] of [[path, 'get'], [path, 'post'], [path + '/versions/{versionId}', 'get'], [path + '/{templateId}/versions', 'post']]) {
    const operation = doc.paths[url][method]
    assert.deepEqual(operation.security, [{ PfSession: [] }])
    assert.ok(operation.parameters.some((parameter: { name: string; required?: boolean }) => parameter.name === 'X-Expected-Psychologist-Id' && parameter.required))
    assert.ok(operation.responses['409'])
    assert.ok(operation.responses['401'])
  }
  pageDto.parse(doc.paths[path].get.responses['200'].content['application/json'].example)
  protocolResponse.parse(doc.paths[path].post.responses['201'].content['application/json'].example)
  protocolResponse.parse(doc.paths[path + '/{templateId}/versions'].post.responses['201'].content['application/json'].example)
})
