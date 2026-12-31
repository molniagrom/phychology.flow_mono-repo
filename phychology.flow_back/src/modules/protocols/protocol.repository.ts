import {authorizePsychSession} from '../auth/psych-lock.service.js'
import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { protocolIdSchema, protocolInputSchema, protocolPageSchema, type ProtocolInput, type ProtocolPageInput } from './protocol.schemas.js'

/** A server-authenticated actor; never construct this from request body fields. */
export type ProtocolActor =
  | { role: 'ADMIN'; id: string }
  | { role: 'PSYCHOLOGIST'; id: string }

export type PublishedProtocol = {
  templateId: string
  scope: 'GLOBAL' | 'PERSONAL'
  versionId: string
  versionNumber: number
  title: string
  publishedAt: string
  stages: Array<{ id: string; position: number; title: string }>
}

type PublishedRow = Omit<PublishedProtocol, 'publishedAt'> & { publishedAt: Date }
type PageRow = { total: number } & (PublishedRow | Record<keyof PublishedRow, null>)

export type PublishedProtocolPage = { items: PublishedProtocol[]; page: number; limit: number; total: number }

export class ProtocolError extends Error {
  constructor(public readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID_INPUT' | 'VERSION_CONFLICT') {
    super(code)
  }
}

const publishedProjection = `
  t.id AS "templateId", t.scope, v.id AS "versionId",
  v.version_number AS "versionNumber", v.title, v.published_at AS "publishedAt",
  (
    SELECT jsonb_agg(jsonb_build_object('id', s.id, 'position', s.position, 'title', s.title) ORDER BY s.position)
    FROM protocol_stages s WHERE s.version_id = v.id
  ) AS stages
`
const readableScope = `
  (t.scope = 'GLOBAL' OR
    ($1::text = 'PSYCHOLOGIST' AND t.scope = 'PERSONAL' AND t.owner_psychologist_id = $2::uuid))
`
const writableScope = `
  (($1::text = 'ADMIN' AND t.scope = 'GLOBAL') OR
    ($1::text = 'PSYCHOLOGIST' AND t.scope = 'PERSONAL' AND t.owner_psychologist_id = $2::uuid))
`

function publishedDto(row: PublishedRow): PublishedProtocol {
  return {
    templateId: row.templateId, scope: row.scope, versionId: row.versionId,
    versionNumber: row.versionNumber, title: row.title, publishedAt: row.publishedAt.toISOString(),
    stages: row.stages,
  }
}

function inputOf(value: unknown): ProtocolInput {
  const parsed = protocolInputSchema.safeParse(value)
  if (!parsed.success) throw new ProtocolError('INVALID_INPUT')
  return parsed.data
}

function validId(value: unknown): string {
  const parsed = protocolIdSchema.safeParse(value)
  if (!parsed.success) throw new ProtocolError('INVALID_INPUT')
  return parsed.data
}

/**
 * Construct the repository on a caller-owned transaction. No nested BEGINs:
 * create/append and their stage publication MUST use the same client/transaction.
 * Normal consumers enter through withProtocolTransaction. The shared database
 * service role is not RLS: authorization is applied by these repository queries.
 */
export function protocolRepository(client: PoolClient) {
  async function assertActor(actor: ProtocolActor): Promise<void> {
    if (!protocolIdSchema.safeParse(actor?.id).success) throw new ProtocolError('FORBIDDEN')
    if (actor.role !== 'ADMIN' && actor.role !== 'PSYCHOLOGIST') {
      throw new ProtocolError('FORBIDDEN')
    }
    const query = actor.role === 'ADMIN'
      ? 'SELECT 1 FROM admin_accounts WHERE id = $1'
      : "SELECT 1 FROM users WHERE id = $1 AND role = 'PSYCHOLOGIST'"
    const result = await client.query(query, [actor.id])
    if (result.rowCount !== 1) throw new ProtocolError('FORBIDDEN')
  }

  async function readVersion(actor: ProtocolActor, versionId: string): Promise<PublishedProtocol | null> {
    const { rows } = await client.query<PublishedRow>(`
      SELECT ${publishedProjection}
      FROM protocol_versions v JOIN protocol_templates t ON t.id = v.template_id
      WHERE ${readableScope} AND v.id = $3 AND v.published_at IS NOT NULL
    `, [actor.role, actor.id, versionId])
    return rows[0] ? publishedDto(rows[0]) : null
  }

  async function appendVersion(actor: ProtocolActor, templateId: string, input: ProtocolInput, expectedVersionId?: string): Promise<PublishedProtocol> {
    // The stable template row serializes version allocation across connections.
    const template = await client.query(`
      SELECT t.id FROM protocol_templates t
      WHERE ${writableScope} AND t.id = $3
      FOR UPDATE
    `, [actor.role, actor.id, templateId])
    if (template.rowCount !== 1) throw new ProtocolError('NOT_FOUND')
    if (expectedVersionId !== undefined) {
      const { rows } = await client.query<{ id: string }>(`
        SELECT id FROM protocol_versions
        WHERE template_id = $1 AND published_at IS NOT NULL
        ORDER BY version_number DESC LIMIT 1
      `, [templateId])
      if (rows[0]?.id !== expectedVersionId) throw new ProtocolError('VERSION_CONFLICT')
    }

    const versionId = randomUUID()
    await client.query(`
      INSERT INTO protocol_versions (id, template_id, version_number, title)
      SELECT $1, $2, COALESCE(max(version_number), 0) + 1, $3
      FROM protocol_versions WHERE template_id = $2
    `, [versionId, templateId, input.title])
    await client.query(`
      INSERT INTO protocol_stages (id, version_id, position, title)
      SELECT stage_id, $1, position::integer, title
      FROM unnest($2::uuid[], $3::text[]) WITH ORDINALITY AS s(stage_id, title, position)
    `, [versionId, input.stageTitles.map(() => randomUUID()), input.stageTitles])
    const sealed = await client.query(`
      UPDATE protocol_versions SET published_at = clock_timestamp()
      WHERE id = $1 AND published_at IS NULL
    `, [versionId])
    if (sealed.rowCount !== 1) throw new Error('Protocol publication failed')
    const result = await readVersion(actor, versionId)
    if (!result) throw new Error('Published protocol version is not accessible')
    return result
  }

  return {
    authorizePsych:(token:unknown,owner:string)=>authorizePsychSession(client,token,owner),
    async createPublishedProtocol(actor: ProtocolActor, value: ProtocolInput): Promise<PublishedProtocol> {
      await assertActor(actor)
      const input = inputOf(value)
      const templateId = randomUUID()
      const admin = actor.role === 'ADMIN'
      await client.query(`
        INSERT INTO protocol_templates (id, scope, created_by_admin_id, owner_psychologist_id)
        VALUES ($1, $2, $3, $4)
      `, [templateId, admin ? 'GLOBAL' : 'PERSONAL', admin ? actor.id : null, admin ? null : actor.id])
      return appendVersion(actor, templateId, input)
    },

    async publishNextVersion(actor: ProtocolActor, templateId: string, value: ProtocolInput, expectedVersionId?: string): Promise<PublishedProtocol> {
      await assertActor(actor)
      const input = inputOf(value)
      return appendVersion(actor, validId(templateId), input, expectedVersionId === undefined ? undefined : validId(expectedVersionId))
    },

    /** One current published version per visible template. Older versions remain readable by ID. */
    async listAccessiblePublished(actor: ProtocolActor): Promise<PublishedProtocol[]> {
      await assertActor(actor)
      const { rows } = await client.query<PublishedRow>(`
        SELECT ${publishedProjection}
        FROM protocol_templates t
        JOIN LATERAL (
          SELECT * FROM protocol_versions
          WHERE template_id = t.id AND published_at IS NOT NULL
          ORDER BY version_number DESC LIMIT 1
        ) v ON true
        WHERE ${readableScope}
        ORDER BY v.title, t.id
      `, [actor.role, actor.id])
      return rows.map(publishedDto)
    },

    /** Count and page in one statement/snapshot, without aggregating stages outside the page. */
    async listAccessiblePublishedPage(actor: ProtocolActor, input: ProtocolPageInput): Promise<PublishedProtocolPage> {
      await assertActor(actor)
      const parsed = protocolPageSchema.safeParse(input)
      if (!parsed.success) throw new ProtocolError('INVALID_INPUT')
      const { page, limit } = parsed.data
      const { rows } = await client.query<PageRow>(`
        WITH latest AS MATERIALIZED (
          SELECT t.id AS template_id, v.id AS version_id, v.title
          FROM protocol_templates t
          JOIN LATERAL (
            SELECT id, title FROM protocol_versions
            WHERE template_id = t.id AND published_at IS NOT NULL
            ORDER BY version_number DESC LIMIT 1
          ) v ON true
          WHERE ${readableScope}
        ), selected AS (
          SELECT * FROM latest ORDER BY title, template_id LIMIT $3 OFFSET $4
        )
        SELECT totals.total, ${publishedProjection}
        FROM (SELECT count(*)::int AS total FROM latest) totals
        LEFT JOIN selected ON true
        LEFT JOIN protocol_templates t ON t.id = selected.template_id
        LEFT JOIN protocol_versions v ON v.id = selected.version_id
        ORDER BY v.title, t.id
      `, [actor.role, actor.id, limit, (page - 1) * limit])
      if (!rows[0]) throw new Error('Protocol page count missing')
      return {
        items: rows.flatMap(row => row.templateId === null ? [] : [publishedDto(row)]),
        page, limit, total: rows[0].total,
      }
    },

    async getAccessibleVersion(actor: ProtocolActor, versionId: string): Promise<PublishedProtocol | null> {
      await assertActor(actor)
      return readVersion(actor, validId(versionId))
    },
  }
}

export type ProtocolRepository = ReturnType<typeof protocolRepository>

/** Transaction entry for server operations: a failed publication rolls back all inserted rows. */
export async function withProtocolTransaction<T>(
  pool: Pool,
  run: (repository: ProtocolRepository, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  let discard = false
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await client.query("SET LOCAL lock_timeout = '5s'")
    await client.query("SET LOCAL statement_timeout = '10s'")
    const result = await run(protocolRepository(client), client)
    const commit = await client.query('COMMIT')
    if (commit.command !== 'COMMIT') throw new Error('Protocol transaction did not commit')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      discard = true
    }
    throw error
  } finally {
    client.release(discard)
  }
}
