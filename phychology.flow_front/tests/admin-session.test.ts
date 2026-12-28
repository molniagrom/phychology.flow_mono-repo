import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import { SESSION_KEY } from '../src/entities/session/model/session.ts'
import { ADMIN_SESSION_KEY } from '../src/entities/admin-session/index.ts'
import { logoutAdmin } from '../src/features/admin-auth/api/adminAuth.ts'

const fetchOriginal = globalThis.fetch
const doc = JSON.parse(readFileSync('../phychology.flow_back/docs/openapi.json','utf8'))
const example = doc.components.responses.AdminSuccess.content['application/json'].example

afterEach(() => { globalThis.fetch = fetchOriginal })

test('failed logout keeps state, successful logout cancels late reads and preserves psychologist', async () => {
  const client = new QueryClient()
  client.setQueryData(SESSION_KEY, 'keep')
  client.setQueryData(ADMIN_SESSION_KEY, example.admin)
  globalThis.fetch = async () => new Response('{}', { status: 500 })
  await assert.rejects(logoutAdmin(client))
  assert.ok(client.getQueryData(ADMIN_SESSION_KEY))
  const key = ['admin','accounts',example.admin.id]
  const deferred = Promise.withResolvers<string>()
  const late = client.fetchQuery({ queryKey: key, queryFn: () => deferred.promise }).catch(() => null)
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/v1/admin/auth/logout')
    assert.equal(init?.body, undefined)
    return new Response(null, { status: 204 })
  }
  await logoutAdmin(client)
  deferred.resolve('old data')
  await late
  assert.equal(client.getQueryData(key), undefined)
  assert.equal(client.getQueryData(ADMIN_SESSION_KEY), null)
  assert.equal(client.getQueryData(SESSION_KEY), 'keep')
  client.clear()
})
