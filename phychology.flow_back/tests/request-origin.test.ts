import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isRequestOriginAllowed } from '../src/modules/auth/request-origin.js'

const expected = 'https://app.example.test'

test('second local origin requires explicit development configuration and a primary origin', () => {
  const primary = 'http://localhost:5173'
  const extra = 'http://127.0.0.1:5190'
  for (const origin of [primary, extra]) {
    assert.equal(isRequestOriginAllowed('POST', origin, primary, 'development', extra), true)
  }
  for (const origin of [undefined, 'http://127.0.0.1:5191', 'http://localhost:5190', extra + '/login']) {
    assert.equal(isRequestOriginAllowed('POST', origin, primary, 'development', extra), false)
  }
  assert.equal(isRequestOriginAllowed('POST', extra, primary, 'production', extra), false)
  assert.equal(isRequestOriginAllowed('POST', extra, undefined, 'development', extra), false)
  assert.equal(isRequestOriginAllowed('POST', expected, primary, 'development', expected), false)
})

test('safe methods do not require Origin, even when APP_ORIGIN is not configured', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    for (const origin of [undefined, 'https://other.example.test', expected]) {
      assert.equal(isRequestOriginAllowed(method, origin, undefined), true)
      assert.equal(isRequestOriginAllowed(method, origin, expected), true)
    }
  }
})

test('unsafe methods reject missing, foreign, malformed and unconfigured Origin', () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'TRACE', 'CONNECT']) {
    for (const origin of [undefined, '', 'null', 'http://app.example.test', 'https://app.example.test.evil.test', 'https://app.example.test:8443', expected + '/path', expected + ', https://evil.test']) {
      assert.equal(isRequestOriginAllowed(method, origin, expected), false, method)
    }
    assert.equal(isRequestOriginAllowed(method, expected, undefined), false, method)
    assert.equal(isRequestOriginAllowed(method, expected, ''), false, method)
  }
})

test('all unsafe methods require an exact configured Origin', () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'TRACE', 'CONNECT']) {
    assert.equal(isRequestOriginAllowed(method, expected, expected), true, method)
  }
})
