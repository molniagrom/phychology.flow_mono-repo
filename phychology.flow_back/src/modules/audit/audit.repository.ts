import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { HttpAuditEvent } from './audit.types.js'
import type { AuditQuery } from './audit.schemas.js'

type AuditRow = Omit<HttpAuditEvent, 'actorType' | 'httpStatus'> & {
  id: string
  actorType: HttpAuditEvent['actorType'] | 'SYSTEM'
  httpStatus: number | null
  createdAt: string
}

export async function readAuditLogs(client: PoolClient, input: AuditQuery) {
  const values: string[] = []
  const conditions: string[] = []
  function add(expression: string, value?: string) {
    if (value === undefined) return
    values.push(value)
    conditions.push(`${expression} $${values.length}`)
  }
  add('actor_type =', input.actorType)
  add('actor_id =', input.actorId)
  add('action =', input.action)
  add('outcome =', input.outcome)
  add('request_id =', input.requestId)
  add('created_at >=', input.from)
  add('created_at <', input.to)
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
  const count = await client.query<{ total: string }>(`SELECT count(*) AS total FROM audit_logs ${where}`, values)
  const result = await client.query<AuditRow>(
    `SELECT id, actor_type AS "actorType", actor_id AS "actorId", action,
            resource_type AS "resourceType", resource_id AS "resourceId", outcome,
            error_code AS "errorCode", http_status AS "httpStatus", request_id AS "requestId",
            to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
       FROM audit_logs ${where}
      ORDER BY created_at DESC, id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, input.limit, (input.page - 1) * input.limit],
  )
  return { items: result.rows, total: Number(count.rows[0].total) }
}

type AdminEvent = {
  action: 'ADMIN_CREATED' | 'ADMIN_PASSWORD_RESET'
  resourceId: string
}

export async function insertAuditEvent(client: PoolClient, event: AdminEvent): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (id, actor_type, action, resource_type, resource_id, outcome, request_id)
     VALUES ($1, 'SYSTEM', $2, 'ADMIN', $3, 'SUCCESS', $4)`,
    [randomUUID(), event.action, event.resourceId, randomUUID()],
  )
}

export async function insertHttpAuditEvent(client: Pick<PoolClient, 'query'>, event: HttpAuditEvent): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (id, actor_type, actor_id, action, resource_type, resource_id,
       outcome, error_code, http_status, request_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [randomUUID(), event.actorType, event.actorId, event.action, event.resourceType, event.resourceId,
      event.outcome, event.errorCode, event.httpStatus, event.requestId],
  )
}

export async function deleteExpiredAuditLogs(client: PoolClient): Promise<number> {
  const result = await client.query("DELETE FROM public.audit_logs WHERE created_at < now() - interval '90 days'")
  return result.rowCount ?? 0
}
