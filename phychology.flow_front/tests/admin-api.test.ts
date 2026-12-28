import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import { ADMIN_SESSION_KEY, decodeAdmin } from '../src/entities/admin-session/index.ts'
import { loginAdmin } from '../src/features/admin-auth/api/adminAuth.ts'
import { getAdminAccounts } from '../src/entities/admin-account/index.ts'
import { parseAudit, getAuditLogs } from '../src/entities/audit-event/index.ts'
import { actionName, adminCopy } from '../src/shared/i18n/adminCopy.ts'
import { ProtocolError } from '../src/shared/api/http.ts'
import { actions } from '../src/shared/config/audit.ts'

const fetchOriginal = globalThis.fetch
const doc = JSON.parse(readFileSync('../phychology.flow_back/docs/openapi.json','utf8'))
const example = doc.components.responses.AdminSuccess.content['application/json'].example
const sample = (path: string) => doc.paths['/api/v1/admin/' + path].get.responses[200].content['application/json'].example
afterEach(() => { globalThis.fetch = fetchOriginal })

test('admin identity rejects psychologist and preserves password spacing only on the wire', async () => {
  const client = new QueryClient()
  assert.throws(() => decodeAdmin({ admin: sample('accounts').items[0] }), ProtocolError)
  const password = '  example  '
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/v1/admin/auth/login')
    assert.equal(init?.credentials, 'include')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(init?.body)), { email: 'a@example.test', password })
    return Response.json(example)
  }
  await loginAdmin(client, { email: ' a@example.test ', password })
  assert.deepEqual(client.getQueryData(ADMIN_SESSION_KEY), example.admin)
  client.clear()
})

test('live OpenAPI examples decode, search is encoded, invalid pages fail closed', async () => {
  const signal = new AbortController().signal
  globalThis.fetch = async (url,init) => {
    assert.equal(init?.signal, signal)
    assert.equal(new URL(String(url),'http://localhost').searchParams.get('search'),'я+@')
    return Response.json(sample('accounts'))
  }
  assert.equal((await getAdminAccounts(1,'я+@',signal)).items[0].role,'PSYCHOLOGIST')
  const filters = parseAudit(new URLSearchParams('actorType=GUEST&lang=en&outcome=DENIED'))!
  globalThis.fetch = async url => {
    assert.ok(!String(url).includes('lang'))
    return Response.json(sample('audit-logs'))
  }
  assert.equal((await getAuditLogs(filters,signal)).items[0].resourceId,null)
  for (const bad of [{ ...sample('audit-logs'), limit: 101 },{ ...sample('audit-logs'), items: [{}] }]) {
    globalThis.fetch = async () => Response.json(bad)
    await assert.rejects(getAuditLogs(filters,signal),ProtocolError)
  }
  assert.deepEqual([...actions].sort(),doc.components.schemas.AuditEventDto.properties.action.enum.sort())
  for (const c of Object.values(adminCopy)) {
    for (const code of actions) assert.ok(c[code])
    assert.equal(actionName(c,'constructor'), c.other + ' (constructor)')
  }
})
