import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { hashSessionToken, isSessionToken, newSessionToken, SESSION_TTL_MS, sessionCookieOptions } from '../src/modules/auth/session.js'

test('session tokens are random 32-byte hex values and hashes are one-way identifiers', () => {
  const first = newSessionToken()
  const second = newSessionToken()
  assert.match(first, /^[a-f\d]{64}$/)
  assert.notEqual(first, second)
  assert.equal(hashSessionToken(first), createHash('sha256').update(first).digest('hex'))
  assert.notEqual(hashSessionToken(first), first)
  assert.equal(isSessionToken(first), true)
})

test('session token validation rejects malformed values and TTL remains one day', () => {
  for (const token of [undefined, null, '', 'f'.repeat(63), 'g'.repeat(64), 123]) {
    assert.equal(isSessionToken(token), false)
  }
  assert.equal(SESSION_TTL_MS, 24 * 60 * 60 * 1000)
})

test('session cookie cannot be read by browser JavaScript and is path scoped', () => {
  assert.equal(sessionCookieOptions.httpOnly, true)
  assert.equal(sessionCookieOptions.sameSite, 'lax')
  assert.equal(sessionCookieOptions.path, '/')
  assert.equal(sessionCookieOptions.secure, process.env.NODE_ENV === 'production')
})
