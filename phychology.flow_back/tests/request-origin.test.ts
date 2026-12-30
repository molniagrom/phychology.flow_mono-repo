import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isRequestOriginAllowed } from '../src/modules/auth/request-origin.js'

const expected = 'https://app.example.test'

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
