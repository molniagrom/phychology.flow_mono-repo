import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { ApiError, ProtocolError } from '../src/shared/api/http.ts'
import { ADMIN_SESSION_KEY } from '../src/entities/admin-session/index.ts'
import { SESSION_KEY } from '../src/entities/session/model/session.ts'
import {
  clearProtocolCache, createProtocol, decodeProtocol, decodeProtocolPage, getProtocols, getProtocolVersion,
  protocolDraftSchema, protocolKey, publishProtocolVersion,
} from '../src/entities/protocol/index.ts'

const actor = 'bb8aa7e7-e803-4640-bca2-a3748eddfe49'
const secondActor = '1412751a-1f75-44f3-82ef-6dba1ed01539'
const template = '17018088-041b-4bc3-87bf-9ddf277d4f43'
const version = 'c697e4a2-3282-4855-a00f-9d747a3b45f2'
const newer = 'd2bc39e4-c029-4fd6-8762-c39ddd44d490'
const protocol = {
  templateId: template, scope: 'PERSONAL', versionId: version, versionNumber: 1, title: 'Synthetic protocol',
  publishedAt: '2026-12-30T10:00:00.000Z',
  stages: [
    { id: '6c46f1ff-ef80-40ff-a66d-77f2bc64645b', position: 1, title: 'First' },
    { id: 'c229e36a-efec-40ea-a4db-84e47af0db58', position: 2, title: 'Second' },
  ],
}
const page = { items: [protocol], page: 1, limit: 20, total: 1 }
const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('protocol DTO is strict, ordered and rejects duplicate stage or protocol identifiers', () => {
  assert.deepEqual(decodeProtocol({ protocol }), protocol)
  assert.deepEqual(decodeProtocolPage(page, 1, 20), page)
  assert.throws(() => decodeProtocol({ protocol: { ...protocol, privateField: 'unexpected' } }), ProtocolError)
  assert.throws(() => decodeProtocol({ protocol: { ...protocol, stages: [...protocol.stages].reverse() } }), ProtocolError)
  assert.throws(() => decodeProtocol({ protocol: { ...protocol, stages: [protocol.stages[0], {...protocol.stages[0],position: 2}] } }), ProtocolError)
  assert.throws(() => decodeProtocolPage({ ...page, items: [protocol, protocol], total: 2 }, 1, 20), ProtocolError)
  assert.throws(() => decodeProtocolPage(page, 2, 20), ProtocolError)
  assert.throws(() => decodeProtocol({ protocol: { ...protocol, scope: 'CLIENT' } }), ProtocolError)
  assert.equal(protocolDraftSchema.safeParse({ title: 'test', stageTitles: Array.from({length:31}, ()=>'Stage') }).success, false)
  assert.equal(protocolDraftSchema.safeParse({ title: '\u0000', stageTitles: ['Stage'] }).success, false)
})

test('all methods use verified actor precondition and only contract body/params; reads forward AbortSignal', async () => {
  const signal = new AbortController().signal
  const calls: Array<{url: string; init: RequestInit | undefined}> = []
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'), actor)
    assert.equal(init?.credentials, 'include')
    assert.equal(init?.cache, 'no-store')
    calls.push({url: String(url),init})
    const path = String(url)
    const value = path.includes('?page=') ? page : {protocol: path.endsWith('/versions') ? { ...protocol, versionId: newer, versionNumber: 2 } : protocol}
    return new Response(JSON.stringify(value), {status: init?.method === 'POST' ? 201 : 200})
  }
  await getProtocols(actor, 1, 20, signal)
  await getProtocolVersion(actor, version, signal)
  await createProtocol(actor, { title: ' Synthetic protocol ', stageTitles: [' First ', 'Second'] })
  await publishProtocolVersion(actor, template, version, { title: 'Synthetic protocol', stageTitles: ['Second', 'First'] })
  assert.deepEqual(calls.map(call => call.url), [
    '/api/v1/psychologist/protocols?page=1&limit=20',
    '/api/v1/psychologist/protocols/versions/' + version,
    '/api/v1/psychologist/protocols',
    '/api/v1/psychologist/protocols/' + template + '/versions',
  ])
  assert.ok(calls.slice(0,2).every(call => call.init?.signal === signal))
  assert.deepEqual(JSON.parse(String(calls[2].init?.body)), { title: 'Synthetic protocol', stageTitles: ['First','Second'] })
  assert.deepEqual(JSON.parse(String(calls[3].init?.body)), { expectedVersionId: version, title: 'Synthetic protocol', stageTitles: ['Second','First'] })
})

test('session changed stays distinct from version conflict and neither write automatically repeats', async () => {
  for (const code of ['SESSION_CHANGED', 'VERSION_CONFLICT']) {
    let count = 0
    globalThis.fetch = async () => { count++; return new Response(JSON.stringify({error:{code}}),{status:409}) }
    await assert.rejects(publishProtocolVersion(actor, template, version, { title:'Synthetic protocol',stageTitles:['First'] }),
      error => error instanceof ApiError && error.status === 409 && error.code === code)
    assert.equal(count, 1)
  }
})

test('logout/switch clears old private protocol data and aborts late read, preserving admin and new actor', async () => {
  const client = new QueryClient()
  const oldKey = [...protocolKey(actor),'page',1] as const
  const newKey = [...protocolKey(secondActor),'page',1] as const
  client.setQueryData(oldKey, 'retired')
  client.setQueryData(newKey, 'current')
  client.setQueryData(ADMIN_SESSION_KEY, 'admin')
  client.setQueryData(SESSION_KEY, 'session')
  const deferred = Promise.withResolvers<string>()
  let lateSignal: AbortSignal | undefined
  const lateKey = [...protocolKey(actor),'page',2]
  const late = client.fetchQuery({queryKey:lateKey,queryFn: ({signal}) => {
    lateSignal=signal; return deferred.promise
  }}).catch(() => null)
  const cache = client.getMutationCache()
  const oldMutation = cache.build(client,{mutationKey:[...protocolKey(actor),'publish'],mutationFn: async () => 'old'})
  const otherMutation = cache.build(client,{mutationKey:['admin','publish'],mutationFn: async () => 'admin'})
  await clearProtocolCache(client, secondActor)
  deferred.resolve('late old data')
  await late
  assert.equal(lateSignal?.aborted,true)
  assert.equal(client.getQueryData(oldKey),undefined)
  assert.equal(client.getQueryData(lateKey),undefined)
  assert.equal(client.getQueryData(newKey),'current')
  assert.equal(client.getQueryData(ADMIN_SESSION_KEY),'admin')
  assert.equal(client.getQueryData(SESSION_KEY),'session')
  assert.ok(!cache.getAll().includes(oldMutation))
  assert.ok(cache.getAll().includes(otherMutation))
  await clearProtocolCache(client)
  assert.equal(client.getQueryData(newKey),undefined)
  assert.equal(client.getQueryData(ADMIN_SESSION_KEY),'admin')
  client.clear()
})
