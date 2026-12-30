import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { PoolClient } from 'pg'
import { pool } from '../src/db/pool.js'
import {
  ProtocolError,
  protocolRepository,
  withProtocolTransaction,
  type ProtocolActor,
  type ProtocolRepository,
} from '../src/modules/protocols/protocol.repository.js'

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
}

async function requireTestTarget(client: PoolClient) {
  const { rows } = await client.query('SELECT current_database() AS db, current_user AS role')
  assert.deepEqual(rows[0], { db: 'phychology_flow_test', role: 'flow_test_app' })
}

before(requireTestConfiguration)
after(async () => { await pool.end() })

async function fixtureActor(client: PoolClient, role: ProtocolActor['role']): Promise<ProtocolActor> {
  const id = randomUUID()
  const email = `protocol-${id}@example.test`
  const table = role === 'ADMIN' ? 'admin_accounts' : 'users'
  await client.query(`
    INSERT INTO ${table} (id, email_normalized, display_name, password_hash)
    VALUES ($1, $2, 'Synthetic protocol test', 'not-a-login-hash')
  `, [id, email])
  return { role, id }
}

async function rolledBack(run: (repository: ProtocolRepository, client: PoolClient) => Promise<void>) {
  const rollback = new Error('Synthetic fixture rollback')
  await assert.rejects(withProtocolTransaction(pool, async (repository, client) => {
    await requireTestTarget(client)
    await run(repository, client)
    throw rollback
  }), error => error === rollback)
}

const errorCode = (code: ProtocolError['code']) => (value: unknown) =>
  value instanceof ProtocolError && value.code === code

function sqlCode(code: string) {
  return (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value && value.code === code
}

async function rejectedSql(client: PoolClient, query: string, values: unknown[], code = '23514') {
  await client.query('SAVEPOINT expected_rejection')
  try {
    await assert.rejects(client.query(query, values), sqlCode(code))
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT expected_rejection')
    await client.query('RELEASE SAVEPOINT expected_rejection')
  }
}

const example = { title: 'Example protocol', stageTitles: ['First', 'Second', 'Third'] }

test('published protocol catalog enforces actor scope and preserves ordered historical versions', async () => {
  await rolledBack(async (repo, client) => {
    const admin = await fixtureActor(client, 'ADMIN')
    const owner = await fixtureActor(client, 'PSYCHOLOGIST')
    const stranger = await fixtureActor(client, 'PSYCHOLOGIST')
    const global = await repo.createPublishedProtocol(admin, example)
    const personal = await repo.createPublishedProtocol(owner, { title: 'Personal example', stageTitles: ['One'] })
    assert.equal(global.scope, 'GLOBAL')
    assert.equal(personal.scope, 'PERSONAL')
    assert.equal(global.versionNumber, 1)
    assert.deepEqual(global.stages.map(stage => [stage.position, stage.title]), [[1, 'First'], [2, 'Second'], [3, 'Third']])
    assert.equal(new Set(global.stages.map(stage => stage.id)).size, 3)
    assert.equal(new Date(global.publishedAt).toISOString(), global.publishedAt)
    assert.deepEqual(await repo.getAccessibleVersion(owner, global.versionId), global)
    assert.deepEqual(await repo.getAccessibleVersion(owner, personal.versionId), personal)
    assert.equal(await repo.getAccessibleVersion(admin, personal.versionId), null)
    assert.equal(await repo.getAccessibleVersion(stranger, personal.versionId), null)
    assert.equal(await repo.getAccessibleVersion(stranger, randomUUID()), null)
    await assert.rejects(repo.publishNextVersion(owner, global.templateId, example), errorCode('NOT_FOUND'))
    await assert.rejects(repo.publishNextVersion(admin, personal.templateId, example), errorCode('NOT_FOUND'))
    await assert.rejects(repo.publishNextVersion(stranger, personal.templateId, example), errorCode('NOT_FOUND'))
    await assert.rejects(repo.listAccessiblePublished({ role: 'ADMIN', id: owner.id }), errorCode('FORBIDDEN'))
    await assert.rejects(repo.getAccessibleVersion({ role: 'PSYCHOLOGIST', id: randomUUID() }, global.versionId), errorCode('FORBIDDEN'))
    await assert.rejects(repo.createPublishedProtocol(owner, { ...example, stageTitles: [] }), errorCode('INVALID_INPUT'))
    await assert.rejects(repo.createPublishedProtocol(owner, { ...example, title: '  ' }), errorCode('INVALID_INPUT'))
    await assert.rejects(repo.createPublishedProtocol(owner, { ...example, stageTitles: ['x'.repeat(201)] }), errorCode('INVALID_INPUT'))
    await assert.rejects(repo.createPublishedProtocol(owner, Object.assign({}, example, { scope: 'GLOBAL' })), errorCode('INVALID_INPUT'))

    const updated = await repo.publishNextVersion(admin, global.templateId, { title: 'Next example', stageTitles: ['Third', 'First'] })
    assert.equal(updated.templateId, global.templateId)
    assert.equal(updated.versionNumber, 2)
    assert.notEqual(updated.versionId, global.versionId)
    assert.deepEqual(updated.stages.map(stage => [stage.position, stage.title]), [[1, 'Third'], [2, 'First']])
    assert.ok(updated.stages.every(stage => !global.stages.some(old => stage.id === old.id)))
    assert.deepEqual(await repo.getAccessibleVersion(stranger, global.versionId), global)
    assert.deepEqual(await repo.getAccessibleVersion(stranger, updated.versionId), updated)
    const ownedIds = [global.templateId, personal.templateId]
    const visible = async (actor: ProtocolActor) =>
      (await repo.listAccessiblePublished(actor)).filter(protocol => ownedIds.includes(protocol.templateId)).map(protocol => protocol.versionId).sort()
    assert.deepEqual(await visible(owner), [updated.versionId, personal.versionId].sort())
    assert.deepEqual(await visible(stranger), [updated.versionId])
    assert.deepEqual(await visible(admin), [updated.versionId])
  })
})

test('DB guards reject invalid ownership, published mutation, stage insert and incomplete sealing', async () => {
  await rolledBack(async (repo, client) => {
    const admin = await fixtureActor(client, 'ADMIN')
    const owner = await fixtureActor(client, 'PSYCHOLOGIST')
    const global = await repo.createPublishedProtocol(admin, example)

    await rejectedSql(client, "INSERT INTO protocol_templates (id, scope, created_by_admin_id) VALUES ($1, 'PERSONAL', $2)", [randomUUID(), admin.id])
    await rejectedSql(client, "INSERT INTO protocol_templates (id, scope, owner_psychologist_id) VALUES ($1, 'PERSONAL', $2)", [randomUUID(), admin.id], '23503')
    await rejectedSql(client, "UPDATE protocol_templates SET scope='PERSONAL', created_by_admin_id=NULL, owner_psychologist_id=$1 WHERE id=$2", [owner.id, global.templateId])
    await rejectedSql(client, 'UPDATE protocol_versions SET title=$1 WHERE id=$2', ['Changed', global.versionId])
    await rejectedSql(client, 'UPDATE protocol_versions SET published_at=published_at WHERE id=$1', [global.versionId])
    await rejectedSql(client, 'DELETE FROM protocol_versions WHERE id=$1', [global.versionId])
    await rejectedSql(client, "INSERT INTO protocol_stages (id, version_id, position, title) VALUES ($1, $2, 4, 'Extra')", [randomUUID(), global.versionId])
    await rejectedSql(client, "UPDATE protocol_stages SET title='Changed' WHERE id=$1", [global.stages[0].id])
    await rejectedSql(client, 'DELETE FROM protocol_stages WHERE id=$1', [global.stages[0].id])
    assert.deepEqual(await repo.getAccessibleVersion(admin, global.versionId), global)

    const insertVersion = 'INSERT INTO protocol_versions (id, template_id, version_number, title) VALUES ($1, $2, $3, $4)'
    await rejectedSql(client, insertVersion, [randomUUID(), global.templateId, 0, 'Example'])
    await rejectedSql(client, insertVersion, [randomUUID(), global.templateId, 1, 'Example'], '23505')
    await rejectedSql(client, insertVersion, [randomUUID(), global.templateId, 2, '\t\n'])
    await rejectedSql(client, insertVersion, [randomUUID(), global.templateId, 2, 'x'.repeat(201)])
    await rejectedSql(client, "INSERT INTO protocol_versions (id, template_id, version_number, title, published_at) VALUES ($1, $2, 2, 'Prefilled', now())", [randomUUID(), global.templateId])

    const draft = randomUUID()
    await client.query(insertVersion, [draft, global.templateId, 2, 'Unsealed example'])
    assert.equal(await repo.getAccessibleVersion(admin, draft), null)
    assert.ok(!(await repo.listAccessiblePublished(owner)).some(protocol => protocol.versionId === draft))
    const seal = 'UPDATE protocol_versions SET published_at=clock_timestamp() WHERE id=$1'
    await rejectedSql(client, seal, [draft]) // empty
    const insertStage = 'INSERT INTO protocol_stages (id, version_id, position, title) VALUES ($1, $2, $3, $4)'
    await rejectedSql(client, insertStage, [randomUUID(), draft, 0, 'Zero'])
    await rejectedSql(client, insertStage, [randomUUID(), draft, 1, '   '])
    const stage2 = randomUUID()
    await client.query(insertStage, [stage2, draft, 2, 'Second'])
    await rejectedSql(client, insertStage, [randomUUID(), draft, 2, 'Duplicate'], '23505')
    await rejectedSql(client, seal, [draft]) // gap
    await client.query(insertStage, [randomUUID(), draft, 1, 'First'])
    await client.query(seal, [draft])
    assert.deepEqual((await repo.getAccessibleVersion(admin, draft))?.stages.map(stage => stage.position), [1, 2])
    await rejectedSql(client, 'DELETE FROM protocol_stages WHERE id=$1', [stage2])
  })
})

test('an error after creating a published protocol rolls the entire new version and fixture back', async () => {
  let actualActorId: string | undefined
  let actualTemplateId: string | undefined
  let actualVersionId: string | undefined
  await rolledBack(async (repo, client) => {
    const actor = await fixtureActor(client, 'PSYCHOLOGIST')
    const published = await repo.createPublishedProtocol(actor, example)
    actualActorId = actor.id
    actualTemplateId = published.templateId
    actualVersionId = published.versionId
    assert.ok(await repo.getAccessibleVersion(actor, published.versionId))
  })
  assert.ok(actualActorId && actualTemplateId && actualVersionId)
  const client = await pool.connect()
  try {
    await requireTestTarget(client)
    const { rows } = await client.query(`
      SELECT (SELECT count(*)::int FROM users WHERE id=$1) AS actors,
             (SELECT count(*)::int FROM protocol_templates WHERE id=$2) AS templates,
             (SELECT count(*)::int FROM protocol_versions WHERE id=$3) AS versions,
             (SELECT count(*)::int FROM protocol_stages WHERE version_id=$3) AS stages
    `, [actualActorId, actualTemplateId, actualVersionId])
    assert.deepEqual(rows[0], { actors: 0, templates: 0, versions: 0, stages: 0 })
  } finally {
    client.release()
  }
})

// The only fixtures committed across connections are a synthetic psychologist,
// an empty template and an unsealed draft; scoped cleanup removes just those IDs.
// No published versions survive either concurrency test.
async function withConcurrencyFixture(run: (fixture: {
  actor: ProtocolActor; templateId: string; versionId: string; coordinator: PoolClient
}) => Promise<void>) {
  const templateId = randomUUID()
  const versionId = randomUUID()
  let actor: ProtocolActor | undefined
  const coordinator = await pool.connect()
  try {
    await requireTestTarget(coordinator)
    await coordinator.query('BEGIN')
    actor = await fixtureActor(coordinator, 'PSYCHOLOGIST')
    await coordinator.query("INSERT INTO protocol_templates (id, scope, owner_psychologist_id) VALUES ($1,'PERSONAL',$2)", [templateId, actor.id])
    await coordinator.query("INSERT INTO protocol_versions (id, template_id, version_number, title) VALUES ($1,$2,1,'Race fixture')", [versionId, templateId])
    await coordinator.query("INSERT INTO protocol_stages (id, version_id, position, title) VALUES ($1,$2,1,'First')", [randomUUID(), versionId])
    await coordinator.query('COMMIT')
    await run({ actor, templateId, versionId, coordinator })
  } finally {
    try {
      await coordinator.query('ROLLBACK')
      // Cleanup only known synthetic records; fail rather than bypass immutable guards.
      if (actor) {
        await coordinator.query('BEGIN')
        await coordinator.query('DELETE FROM protocol_stages WHERE version_id=$1', [versionId])
        await coordinator.query('DELETE FROM protocol_versions WHERE id=$1 AND template_id=$2', [versionId, templateId])
        await coordinator.query('DELETE FROM protocol_templates WHERE id=$1 AND owner_psychologist_id=$2', [templateId, actor.id])
        await coordinator.query('DELETE FROM users WHERE id=$1', [actor.id])
        await coordinator.query('COMMIT')
      }
    } catch (error) {
      await coordinator.query('ROLLBACK')
      throw error
    } finally {
      coordinator.release()
    }
  }
}

async function waitForRowLock(coordinator: PoolClient, blocked: PoolClient) {
  const { rows: [pid] } = await blocked.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
  return async () => {
    for (let i = 0; i < 100; i++) {
      const { rows } = await coordinator.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [pid.pid])
      if (rows[0]?.wait_event_type === 'Lock') return
      await delay(20)
    }
    assert.fail('Expected second connection to wait for a database lock')
  }
}

test('template row serialization blocks a concurrent publisher; rollback leaves no allocated version', async () => {
  await withConcurrencyFixture(async ({ actor, templateId, coordinator }) => {
    const first = await pool.connect()
    const second = await pool.connect()
    let pending: Promise<PromiseSettledResult<Awaited<ReturnType<ProtocolRepository['publishNextVersion']>>>> | undefined
    try {
      await requireTestTarget(first)
      await requireTestTarget(second)
      await first.query('BEGIN')
      await second.query('BEGIN')
      await second.query("SET LOCAL lock_timeout = '5s'")
      const wait = await waitForRowLock(coordinator, second)
      const firstResult = await protocolRepository(first).publishNextVersion(actor, templateId, example)
      assert.equal(firstResult.versionNumber, 2)
      pending = protocolRepository(second).publishNextVersion(actor, templateId, example).then(
        value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }),
      )
      await wait()
      await first.query('ROLLBACK')
      const result = await pending
      assert.equal(result.status, 'fulfilled')
      if (result.status === 'fulfilled') {
        assert.equal(result.value.versionNumber, 2)
        assert.notEqual(result.value.versionId, firstResult.versionId)
      }
      await second.query('ROLLBACK')
    } finally {
      await first.query('ROLLBACK')
      await pending
      await second.query('ROLLBACK')
      first.release()
      second.release()
    }
  })
})

test('concurrent stage insert and seal serialize; stale repeatable-read seal cannot miss a stage revision', async () => {
  await withConcurrencyFixture(async ({ versionId, coordinator }) => {
    const writer = await pool.connect()
    const sealer = await pool.connect()
    let pending: Promise<PromiseSettledResult<unknown>> | undefined
    try {
      await requireTestTarget(writer)
      await requireTestTarget(sealer)
      await writer.query('BEGIN')
      await sealer.query('BEGIN')
      await sealer.query("SET LOCAL lock_timeout = '5s'")
      const wait = await waitForRowLock(coordinator, sealer)
      const insert = "INSERT INTO protocol_stages (id,version_id,position,title) VALUES ($1,$2,3,'Gap')"
      const seal = 'UPDATE protocol_versions SET published_at=clock_timestamp() WHERE id=$1'
      await writer.query(insert, [randomUUID(), versionId])
      pending = sealer.query(seal, [versionId]).then(
        value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }),
      )
      await wait()
      await writer.query('COMMIT')
      const result = await pending
      assert.equal(result.status, 'rejected')
      if (result.status === 'rejected') assert.ok(sqlCode('23514')(result.reason))
      await sealer.query('ROLLBACK')
      await coordinator.query('DELETE FROM protocol_stages WHERE version_id=$1 AND position=3', [versionId])

      // Read a contiguous snapshot, then let another transaction insert a gap.
      // Parent row revision forces a serialization failure rather than stale sealing.
      await sealer.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
      await sealer.query('SELECT * FROM protocol_versions WHERE id=$1', [versionId])
      await sealer.query('SELECT position FROM protocol_stages WHERE version_id=$1', [versionId])
      await writer.query('BEGIN')
      await writer.query(insert, [randomUUID(), versionId])
      await writer.query('COMMIT')
      await assert.rejects(sealer.query(seal, [versionId]), sqlCode('40001'))
      await sealer.query('ROLLBACK')

      // Reverse lock order: an uncommitted seal blocks a stage writer. The
      // seal is rolled back rather than leaving an immutable test fixture.
      await coordinator.query('DELETE FROM protocol_stages WHERE version_id=$1 AND position=3', [versionId])
      await sealer.query('BEGIN')
      await writer.query('BEGIN')
      await writer.query("SET LOCAL lock_timeout = '5s'")
      const waitForSeal = await waitForRowLock(coordinator, writer)
      assert.equal((await sealer.query(seal, [versionId])).rowCount, 1)
      pending = writer.query(insert, [randomUUID(), versionId]).then(
        value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }),
      )
      await waitForSeal()
      await sealer.query('ROLLBACK')
      const afterRollback = await pending
      assert.equal(afterRollback.status, 'fulfilled')
      await writer.query('ROLLBACK')
    } finally {
      await writer.query('ROLLBACK')
      await pending
      await sealer.query('ROLLBACK')
      writer.release()
      sealer.release()
    }
  })
})
