import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { decodeUser, getSession } from '../src/entities/session/model/session.ts'
import { loginPsychologist, registerPsychologist } from '../src/features/auth/api/auth.ts'
import { ApiError, ProtocolError } from '../src/shared/api/http.ts'

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })
const user = { id: '8ff696e4-880b-4b89-bcaa-e6f834c846a9', displayName: 'Test', email: 'test@example.test', role: 'PSYCHOLOGIST' }

test('session accepts valid DTO and rejects missing or wrong role', () => {
  assert.deepEqual(decodeUser({ user }), user)
  assert.throws(() => decodeUser({ user: { ...user, role: 'ADMIN' } }), ProtocolError)
  assert.throws(() => decodeUser({ user: { ...user, id: undefined } }), ProtocolError)
})

test('only HTTP 401 means signed out; 500 and network errors remain errors', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }), { status: 401 })
  assert.equal(await getSession(), null)
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'INTERNAL_ERROR' } }), { status: 500 })
  await assert.rejects(getSession(), error => error instanceof ApiError && error.status === 500)
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(getSession(), TypeError)
})

test('registration and login send only backend contract fields', async () => {
  const sent: string[] = []
  globalThis.fetch = async (_url, init) => {
    sent.push(String(init?.body))
    return new Response(JSON.stringify({ user }), { status: 200 })
  }
  await registerPsychologist({ displayName: 'Test', email: 'test@example.test', password: 'test-password-123' })
  await loginPsychologist({ email: 'test@example.test', password: 'test-password-123' })
  assert.deepEqual(JSON.parse(sent[0]), { displayName: 'Test', email: 'test@example.test', password: 'test-password-123' })
  assert.deepEqual(JSON.parse(sent[1]), { email: 'test@example.test', password: 'test-password-123' })
})
