import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { ApiError, ProtocolError, request } from '../src/shared/api/http.ts'

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('successful JSON uses configured relative API path and cookie credentials', async () => {
  let seen: { url: string; init: RequestInit } | undefined
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), init: init ?? {} }
    return new Response(JSON.stringify({ user: { id: 'test' } }), { status: 200 })
  }
  assert.deepEqual(await request('/auth/me'), { user: { id: 'test' } })
  assert.equal(seen?.url, '/api/v1/auth/me')
  assert.equal(seen?.init.credentials, 'include')
  assert.equal(seen?.init.cache, 'no-store')
})

test('server failure keeps status and valid field errors', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'FAILED', fields: { email: 'bad', password: 12 } } }), { status: 500 })
  await assert.rejects(request('/auth/login'), error => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 500)
    assert.equal(error.code, 'FAILED')
    assert.deepEqual(error.fields, { email: 'bad' })
    return true
  })
})

test('unavailable backend is a network error, not an authentication error', async () => {
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(request('/auth/me'), TypeError)
})

test('204 is empty and partial successful responses are rejected', async () => {
  globalThis.fetch = async () => new Response(null, { status: 204 })
  assert.equal(await request('/auth/logout', { method: 'POST' }), undefined)
  globalThis.fetch = async () => new Response('', { status: 200 })
  await assert.rejects(request('/auth/me'), ProtocolError)
})
