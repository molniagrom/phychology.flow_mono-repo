import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { HttpAuditEvent } from './audit.types.js'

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
